'use strict';

// Understands the output folder: what Chrome's folder listings, notes and scraped.json say.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const STATUS = 'scraped.json';

    const fileUrl = (path) => {
        const [first, ...rest] = path.replace(/[\\/]+/g, '/').replace(/^\//, '').split('/');
        return `file:///${[/^[a-z]:$/i.test(first) ? first : encodeURIComponent(first), ...rest.map(encodeURIComponent)].join('/')}`;
    };

    // What was typed as the output folder. Gives its place in Downloads as `name`, or its full `path` if elsewhere.
    function readOutput(text, downloads) {
        const typed = text.trim().replace(/^"(.*)"$/, '$1').replace(/\\/g, '/').replace(/(?<=[^:/])\/+$/, '');
        const root = `${downloads}/`;
        if (`${typed}/`.toLowerCase() === root.toLowerCase()) throw new Error('Choose a folder inside of Downloads, not Downloads itself');
        const inside = typed.toLowerCase().startsWith(root.toLowerCase());
        if (!inside && /^([a-z]:|\/)/i.test(typed)) return { name: '', path: typed };
        const name = (inside ? typed.slice(root.length) : typed).split('/').map(TS.folderName).filter(Boolean).join('/');
        return { name: name || 'twitter', path: '' };
    }

    // Chrome shows a folder as a page with one addRow("name","address",isFolder,…) for each thing in it.
    function readListing(html) {
        const out = [];
        for (const m of html.matchAll(/^<script>addRow\((.*)\);<\/script>\r?$/gm)) {
            try {
                const [name, , folder] = JSON.parse(`[${m[1]}]`);
                if (name !== '..' && name !== '.') out.push({ name, folder: !!folder });
            } catch { /* not a file */ }
        }
        return out;
    }

    // Posts at the left edge, not those that are only quoted. Replies have no link, so no id.
    const noteIds = (text) => [...text.matchAll(/^(?:!\[[^\n]*?)?\*\*@[^\n]*?\/status\/(\d+)/gm)].map((m) => m[1]);

    const HEAD = /^(\t*)(?:!\[\[[^\]]*\]\])?\*\*@((?:\\_|\w)+)\*\* \[(\w{3} \d\d),? (\d{4} \d\d:\d\d UTC)\](?:\((\S+?\/status\/(\d+))\))?/;
    const postKey = (handle, time) => `${handle.toLowerCase()} ${time}`;

    // The conversations in a note, as { entries, quoted, nested }. An entry is a post, from `line` up to `end`.
    // quoted: the first post has a quote, after which replies are one tab less deep.
    // nested: replies have depths, which the oldest notes don't tell.
    function readBlocks(text) {
        const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
        const blocks = [];
        let block = null;
        let entry = null;
        lines.forEach((line, i) => {
            const m = line.match(HEAD);
            if (!m) {
                if (entry && !line.trim()) entry = null;    // what follows a blank line was written by hand
                if (!entry) return;
                if (entry.depth === 0 && /^> \[!Quote\]/.test(line)) block.quoted = true;
                entry.end = i + 1;
                entry.text += line;
                return;
            }
            const [, tabs, handle, day, rest, url, id = ''] = m;
            if (id) blocks.push(block = { entries: [], quoted: false, nested: url.includes('/i/web/') });
            if (!block) return;
            entry = { id, handle: handle.replace(/\\/g, '').toLowerCase(), time: `${day} ${rest}`, depth: id ? 0 : Math.max(1, tabs.length + (block.quoted ? 1 : 0)), line: i, end: i + 1, text: '' };
            block.entries.push(entry);
        });
        return blocks;
    }

    // The posts in a note, each with how many replies to it are there as `got`. That is null if it can't be told,
    // as replies to replies are all written at one depth, and undefined in the oldest notes.
    // Replies have no link, so only the account and the minute tell which they are.
    function readNote(text) {
        const blocks = readBlocks(text);
        const keys = new Map();
        const keyOf = (e) => postKey(e.handle, e.time);
        for (const { entries } of blocks) for (const e of entries) keys.set(keyOf(e), (keys.get(keyOf(e)) || 0) + 1);
        return blocks.flatMap(({ entries, nested }) => entries.map((e, i) => {
            const key = keyOf(e);
            let below = 0;
            while (entries[i + 1 + below]?.depth === 2) below++;
            const got = !nested ? undefined
                : e.depth === 0 ? entries.filter((o) => o.depth === 1).length
                    : keys.get(key) > 1 || below > 1 || e.depth === 2 && below ? null : below;
            return { id: e.id, key, got };
        }));
    }

    // The folder of an account has its @name in it.
    function folderFor(handle, folders) {
        const name = new RegExp(`@${handle}(?!\\w)`, 'i');
        return folders.find((f) => name.test(f)) || '';
    }

    function readStatus(text) {
        const { posts } = JSON.parse(text);
        if (!Array.isArray(posts)) throw new Error(`${STATUS} has no list of posts`);
        return posts.map(String);
    }

    // How many replies X counted for a post when its page was read to the end. It may show fewer than it counts.
    const readChecked = (text) => JSON.parse(text).checked || {};

    const writeStatus = (handle, posts, checked = {}) => JSON.stringify({
        account: handle,
        posts: [...new Set(posts)].sort((a, b) => b.length - a.length || (a < b ? 1 : -1)),
        ...(Object.keys(checked).length ? { checked } : {})
    }, null, 1) + '\n';

    Object.assign(TS, { STATUS, fileUrl, readOutput, readListing, noteIds, readBlocks, readNote, postKey, folderFor, readStatus, readChecked, writeStatus });
})();
