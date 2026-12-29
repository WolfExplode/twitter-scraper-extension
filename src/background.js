'use strict';

// Downloads files a few at a time, and remembers per account what was saved.
// Chrome may stop this at any time, so all state is in storage.
const AT_ONCE = 4;
const TRIES = 3;

const read = async (key, other) => (await chrome.storage.local.get(key))[key] ?? other;
const write = (key, value) => chrome.storage.local.set({ [key]: value });
const accountKey = (handle) => `account:${handle.toLowerCase()}`;
const emptyAccount = () => ({ folder: '', files: {}, posts: {}, old: {} });
const emptyDownloads = () => ({ queue: [], active: {}, failed: [], done: 0 });

// One change at a time, or two would read the same state and one would be lost.
let line = Promise.resolve();
function inLine(work) {
    const result = line.then(work);
    line = result.catch(() => {});
    return result;
}

function noteUrl(text) {
    const bytes = new TextEncoder().encode(text);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:text/markdown;charset=utf-8;base64,${btoa(s)}`;
}

async function pump() {
    const d = await read('downloads', emptyDownloads());
    while (Object.keys(d.active).length < AT_ONCE && d.queue.length) {
        const item = d.queue.shift();
        try {
            const id = await chrome.downloads.download({
                url: item.note ? noteUrl(item.note) : item.url,
                filename: item.path,
                conflictAction: 'uniquify',
                saveAs: false
            });
            d.active[id] = item;
        } catch (e) {
            d.failed.push({ ...item, error: String(e.message || e) });
        }
    }
    await write('downloads', d);
}

async function settle(id, state, error) {
    const d = await read('downloads', emptyDownloads());
    const item = d.active[id];
    if (!item) return;
    delete d.active[id];
    if (state === 'complete') {
        d.done++;
        const account = await read(accountKey(item.handle), emptyAccount());
        if (item.file) account.files[item.file] = 1;
        for (const post of item.posts || []) account.posts[post] = 1;
        await write(accountKey(item.handle), account);
    } else if (error !== 'USER_CANCELED' && (item.tries || 0) + 1 < TRIES) {
        d.queue.push({ ...item, tries: (item.tries || 0) + 1 });
    } else {
        d.failed.push({ ...item, error: error || 'interrupted' });
    }
    await write('downloads', d);
    await pump();
}

chrome.downloads.onChanged.addListener((change) => {
    const state = change.state?.current;
    if (state === 'complete' || state === 'interrupted') inLine(() => settle(change.id, state, change.error?.current));
});

// Downloads that ended while the browser was closed.
async function catchUp() {
    const d = await read('downloads', emptyDownloads());
    for (const id of Object.keys(d.active)) {
        const [found] = await chrome.downloads.search({ id: Number(id) });
        if (!found || found.state !== 'in_progress') await settle(id, found?.state || 'interrupted', found?.error);
    }
    await pump();
}
chrome.runtime.onStartup.addListener(() => inLine(catchUp));

const answers = {
    hello: async (_, sender) => sender.tab.id,

    async save({ handle, folder, name, note, posts, files }) {
        const account = await read(accountKey(handle), emptyAccount());
        account.folder = folder;
        await write(accountKey(handle), account);

        const d = await read('downloads', emptyDownloads());
        const idle = !d.queue.length && !Object.keys(d.active).length;
        if (idle) Object.assign(d, { failed: [], done: 0 });
        const coming = new Set([...d.queue, ...Object.values(d.active)].map((i) => `${i.handle}/${i.file}`));
        const fresh = files.filter((f) => !account.files[f.file] && !coming.has(`${handle}/${f.file}`));
        d.queue.push({ handle, note, posts, path: `twitter/${folder}/${name}` });
        d.queue.push(...fresh.map((f) => ({ handle, ...f, path: `twitter/${folder}/attachments/${f.file}` })));
        await write('downloads', d);
        await pump();
        return fresh.length;
    },

    // What a folder from before already has.
    async learn({ handle, folder, files, posts }) {
        const account = await read(accountKey(handle), emptyAccount());
        if (folder) account.folder = folder;
        for (const f of files) account.files[f] = 1;
        for (const p of posts) account.old[p] = 1;
        await write(accountKey(handle), account);
    },

    async forget({ handle }) {
        await chrome.storage.local.remove(accountKey(handle));
    },

    async retry() {
        const d = await read('downloads', emptyDownloads());
        d.queue.push(...d.failed.map(({ error, ...item }) => ({ ...item, tries: 0 })));
        d.failed = [];
        await write('downloads', d);
        await pump();
    }
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    const answer = answers[message.type];
    if (!answer) return false;
    inLine(() => answer(message, sender)).then((value) => reply({ value }), (e) => reply({ error: String(e.message || e) }));
    return true;
});

chrome.action.onClicked.addListener(async () => {
    const ui = await read('ui', {});
    await write('ui', { ...ui, hidden: !ui.hidden });
});
