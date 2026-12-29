'use strict';

// Downloads files a few at a time, and reads the output folder to tell what is there already.
// Chrome may stop this at any time, so what is still to do is in storage. What was done is only
// in the folder itself.
importScripts('plan.js', 'note.js', 'shelf.js', 'fix.js');

const AT_ONCE = 4;
const TRIES = 3;

const read = async (key, other) => (await chrome.storage.local.get(key))[key] ?? other;
const write = (key, value) => chrome.storage.local.set({ [key]: value });
const emptyDownloads = () => ({ queue: [], active: {}, failed: [], done: 0 });

// One change at a time, or two would read the same state and one would be lost.
let line = Promise.resolve();
function inLine(work) {
    const result = line.then(work);
    line = result.catch(() => {});
    return result;
}

function dataUrl(bytes, type) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(s)}`;
}
function textUrl(text, type) {
    const url = dataUrl(new TextEncoder().encode(text), `${type};charset=utf-8`);
    if (url.length > 2e6) throw new Error('This is too long for the browser to save');
    return url;
}

// Where the browser saves to. It only tells by saving something.
async function downloadsFolder() {
    const known = await read('downloadsFolder', '');
    if (known) return known;
    const name = `twitter-scraper-${Date.now()}.txt`;
    const id = await chrome.downloads.download({ url: 'data:text/plain,Finding%20the%20downloads%20folder', filename: name, saveAs: false });
    for (let i = 0; i < 100; i++) {
        const [item] = await chrome.downloads.search({ id });
        if (item?.state === 'complete') {
            const folder = item.filename.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
            await chrome.downloads.removeFile(id).catch(() => {});
            await chrome.downloads.erase({ id });
            await write('downloadsFolder', folder);
            return folder;
        }
        if (item?.state === 'interrupted') break;
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('Could not find the downloads folder');
}

// { name } is a folder in Downloads. { path } is one elsewhere, that LINK in Downloads leads to.
const LINK = 'twitter-scraper-link';
const output = () => read('output', { name: 'twitter', path: '' });
const saveName = async () => { const { name, path } = await output(); return path ? LINK : name; };
const outputFolder = async () => { const { name, path } = await output(); return path || `${await downloadsFolder()}/${name}`; };

// Has host.ps1 make the link, or make it anew.
async function linkTo(path) {
    let answer;
    try {
        answer = await chrome.runtime.sendNativeMessage('com.twitter_scraper.link', { downloads: await downloadsFolder(), target: path });
    } catch (e) {
        if (!/not found/i.test(e.message)) throw e;
        throw new Error('To save outside of Downloads, first run install.cmd once. It is in the folder "link" of this extension');
    }
    if (answer.error) throw new Error(answer.error);
    return answer.path.replace(/\\/g, '/').replace(/(?<=[^:])\/$/, '');
}

async function list(path) {
    const answer = await fetch(TS.fileUrl(`${path}/`));
    return TS.readListing(await answer.text());
}
const readText = async (path) => (await fetch(TS.fileUrl(path), { cache: 'no-store' })).text();

// The folders of all accounts. None if the output folder isn't there yet.
async function accountFolders() {
    if (!await chrome.extension.isAllowedFileSchemeAccess()) {
        throw new Error('To see what you have, open this extension\'s details in the browser and turn on "Allow access to file URLs"');
    }
    const { name, path } = await output();
    if (path) {
        const inside = await list(path).catch(() => { throw new Error(`Can't open ${path}`); });
        return inside.filter((f) => f.folder).map((f) => f.name);
    }
    let at = await downloadsFolder();
    for (const part of name.split('/')) {
        const inside = await list(at);
        if (!inside.some((f) => f.folder && f.name.toLowerCase() === part.toLowerCase())) return [];
        at += `/${part}`;
    }
    return (await list(at)).filter((f) => f.folder).map((f) => f.name);
}

// posts: those in scraped.json. old: those that only a note has, from before there was a scraped.json.
// files: names of all files, in folders inside as well.
// replies: how many replies the notes have to a post, as [at least, at most], by its id, or its account and time if
// that isn't known.
// unnamed: replies in notes that scraped.json doesn't tell the id of.
// parents: which post each reply answers.
// checked: how many replies X counted for a post when its page was read.
// notes: { file, text } of each.
async function readAccount(folder) {
    const top = `${await outputFolder()}/${folder}`;
    const files = [];
    const old = new Set();
    const notes = [];
    let posts = [];
    let checked = {};
    let parents = {};
    const visit = async (path) => {
        await Promise.all((await list(path)).map(async (f) => {
            const at = `${path}/${f.name}`;
            if (f.folder) return visit(at);
            if (path === top && f.name === TS.STATUS) {
                const text = await readText(at);
                posts = TS.readStatus(text);
                checked = TS.readChecked(text);
                parents = TS.readParents(text);
            }
            else if (/\.md$/i.test(f.name)) {
                const text = await readText(at);
                for (const id of TS.noteIds(text)) old.add(id);
                notes.push({ file: at.slice(top.length + 1), text });
            }
            else files.push(f.name);
        }));
    };
    await visit(top);
    for (const id of posts) old.delete(id);
    const replies = {};
    const unnamed = new Set();
    for (const { text } of notes) {
        for (const { id, key, got } of TS.readNote(text, posts, parents)) {
            if (!id) unnamed.add(key);
            if (got === undefined) continue;
            const name = id || key;
            const before = replies[name];
            replies[name] = got === null || before === null ? null : got.map((n, i) => Math.max(n, before?.[i] || 0));
        }
    }
    return { posts, old: [...old], files, replies, unnamed: [...unnamed], checked, parents, notes };
}

const nothing = () => ({ posts: [], old: [], files: [], replies: {}, unnamed: [], checked: {}, parents: {}, notes: [] });

async function lookAt(folder) {
    return (await accountFolders()).some((f) => f.toLowerCase() === folder.toLowerCase()) ? readAccount(folder) : nothing();
}

const same = (a, b) => a.folder === b.folder && a.file === b.file;

// Voice posts come as video/mp4, and the browser would name them .mp4 whatever is asked for.
// The notes link to .m4a, so hand them over as the audio that they are.
async function audioUrl(url) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`X answered with error ${answer.status}`);
    return dataUrl(new Uint8Array(await answer.arrayBuffer()), 'audio/mp4');
}

async function begin(item) {
    let url = item.url;
    if (/\.m4a$/.test(item.file)) url = await audioUrl(item.url);
    if (item.note) url = textUrl(item.note, 'text/markdown');
    // Read again right before writing, so that nothing in it gets lost. If it can't be read, this throws.
    if (item.posts) {
        const there = await lookAt(item.folder);
        url = textUrl(TS.writeStatus(item.handle, [...there.posts, ...item.posts], { ...there.checked, ...item.checked }, { ...there.parents, ...item.parents }), 'application/json');
    }
    if (item.fix) {
        const text = await readText(`${await outputFolder()}/${item.folder}/${item.file}`);
        if (text.includes('\ufffd')) throw new Error('This note is not in UTF-8, so it was left as it is');
        url = textUrl(TS.fixNote(text, item.fix.list, new Set(item.fix.add)), 'text/markdown');
    }
    return chrome.downloads.download({
        url,
        filename: `${await saveName()}/${item.folder}/${item.file}`,
        conflictAction: item.posts || item.fix ? 'overwrite' : 'uniquify',
        saveAs: false
    });
}

async function pump() {
    const d = await read('downloads', emptyDownloads());
    while (Object.keys(d.active).length < AT_ONCE && d.queue.length) {
        // While one status is being written it can't be read, and the next has to add to it.
        if (d.queue[0].posts && Object.values(d.active).some((a) => a.posts)) break;
        // The same goes for a note that is being changed.
        if (d.queue[0].fix && Object.values(d.active).some((a) => same(a, d.queue[0]))) break;
        const item = d.queue.shift();
        try {
            d.active[await begin(item)] = item;
        } catch (e) {
            d.failed.push({ ...item, error: String(e.message || e) });
        }
        // Each time, as Chrome may stop this while a voice post is still being fetched.
        await write('downloads', d);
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
        // The browser may save elsewhere by now.
        const [saved] = await chrome.downloads.search({ id: Number(id) });
        const [folder, rest] = (saved?.filename || '').replace(/\\/g, '/').split(`/${await saveName()}/${item.folder}/`);
        if (rest) await write('downloadsFolder', folder);
        // Only a note that is there makes its posts saved.
        if (item.noted) d.queue.unshift({ handle: item.handle, folder: item.folder, file: TS.STATUS, posts: item.noted, checked: item.checked, parents: item.parents });
        if (item.posts) await write('savedAt', Date.now());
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

    // list: conversations. checked: how many replies X counted for the posts whose pages were read.
    // everything: writes all of them in a new note, also what there is already.
    async save({ handle, folder, name, list, everything, checked = {} }) {
        // Without the link, the browser would make a real folder in its place.
        const { path } = await output();
        if (path) await linkTo(path);
        const account = await lookAt(folder);
        const saved = new Set([...account.posts, ...account.old]);
        const unnamed = new Set(account.unnamed);
        const isKnown = (p) => saved.has(p.id) || unnamed.has(TS.postKey(p.handle, TS.noteTime(p.at)));
        const plan = everything ? { fresh: list, there: [], fixes: [], files: [] } : TS.planSave(account.notes, list, handle, isKnown);
        const files = [...new Map([...TS.filesOf(plan.fresh), ...plan.files].map((f) => [f.file, f])).values()];
        const checkedOf = (ids) => Object.fromEntries(ids.filter((id) => id in checked).map((id) => [id, checked[id]]));
        const answered = new Map(list.flat().filter(({ post }) => post.replyTo).map(({ post }) => [post.id, post.replyTo]));
        const parentsOf = (ids) => Object.fromEntries(ids.filter((id) => answered.has(id)).map((id) => [id, answered.get(id)]));
        const d = await read('downloads', emptyDownloads());
        if (!d.queue.length && !Object.keys(d.active).length) Object.assign(d, { failed: [], done: 0 });
        const have = new Set(account.files);
        const coming = [...d.queue, ...Object.values(d.active)];
        const fresh = files
            .map((f) => ({ handle, folder, url: f.url, file: `attachments/${f.file}`, name: f.file }))
            .filter((f) => !have.has(f.name) && !coming.some((c) => same(c, f)));
        if (plan.fresh.length) {
            const ids = plan.fresh.flat().map(({ post }) => post.id);
            d.queue.push({ handle, folder, note: TS.writeNote(plan.fresh), file: name, noted: ids, checked: checkedOf(ids), parents: parentsOf(ids) });
        }
        for (const { file, list, add, ids } of plan.fixes) {
            d.queue.push({ handle, folder, file, fix: { list, add }, noted: ids, checked: checkedOf(ids), parents: parentsOf(ids) });
        }
        // Also what was learned of posts that need nothing.
        const news = plan.there.filter((id) => id in checked || answered.has(id) && !(id in account.parents));
        if (news.length) d.queue.push({ handle, folder, file: TS.STATUS, posts: news, checked: checkedOf(news), parents: parentsOf(news) });
        d.queue.push(...fresh);
        await write('downloads', d);
        await pump();
        return { conversations: plan.fresh.length, files: fresh.length, added: plan.fixes.reduce((n, f) => n + f.add.length, 0), notes: plan.fixes.length };
    },

    // Tells the output folder, or changes it to what was typed.
    async output({ typed }) {
        if (typed !== undefined) {
            const d = await read('downloads', emptyDownloads());
            if (d.queue.length || Object.keys(d.active).length) throw new Error('Wait until the downloads are done');
            const chosen = TS.readOutput(typed, await downloadsFolder());
            if (chosen.path) chosen.path = await linkTo(chosen.path);
            await write('output', chosen);
            await write('savedAt', Date.now());
        }
        return outputFolder();
    },

    // What the output folder has of an account. `folder` is found by the account if left out.
    async look({ handle, folder }) {
        const name = folder || TS.folderFor(handle, await accountFolders());
        const { notes, ...account } = name ? await lookAt(name) : nothing();
        return { root: await outputFolder(), folder: name, ...account };
    },

    // Every post there is, of all accounts, and how many replies there are to them.
    async known() {
        const all = await Promise.all((await accountFolders()).map((f) => readAccount(f).catch(nothing)));
        return {
            posts: [...new Set(all.flatMap((a) => [...a.posts, ...a.old]))],
            unnamed: all.flatMap((a) => a.unnamed),
            replies: Object.assign({}, ...all.map((a) => a.replies)),
            checked: Object.assign({}, ...all.map((a) => a.checked))
        };
    },

    async retry() {
        const { path } = await output();
        if (path) await linkTo(path);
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

// Earlier versions kept what was saved in here.
chrome.runtime.onInstalled.addListener(async () => {
    const all = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(all.filter((k) => k.startsWith('account:')));
});

chrome.action.onClicked.addListener(async () => {
    const ui = await read('ui', {});
    await write('ui', { ...ui, hidden: !ui.hidden });
});
