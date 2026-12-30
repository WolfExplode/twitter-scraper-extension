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

    // Finds the ids of replies, which notes don't have, as a Map from entry to id. An id tells the minute of its post.
    // In the same minute, like in a thread posted at once, the order tells: what answers a post comes after it.
    function nameReplies(blocks, ids) {
        const linked = new Set(blocks.map((b) => b.entries[0].id));
        const byMinute = (list, minuteOf) => {
            const out = new Map();
            for (const x of list) out.set(minuteOf(x), [...out.get(minuteOf(x)) || [], x]);
            return out;
        };
        const idsAt = byMinute(ids.filter((id) => !linked.has(id)), (id) => Math.floor(TS.timeOfPost(id) / 60e3));
        const all = blocks.flatMap((b) => b.entries.slice(1).map((entry) => ({ entry, b })));
        const names = new Map();
        for (const [minute, found] of byMinute(all, ({ entry }) => Date.parse(entry.time) / 60e3)) {
            const here = idsAt.get(minute) || [];
            const sure = here.length === found.length && found.every((f, i) => !i || f.b === found[0].b && f.entry.depth >= found[i - 1].entry.depth);
            if (!sure) continue;
            here.sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).forEach((id, i) => names.set(found[i].entry, id));
        }
        return names;
    }

    // The posts in a note, each with how many replies to it are there as `got`: [at least, at most].
    // They differ if it can't be told what a reply answers, as replies to replies are all written at one depth.
    // It is null if nothing can be told, and undefined in the oldest notes, which had no depths.
    // ids and parents are what scraped.json has. Without an id, only the account and the minute tell which reply it is.
    function readNote(text, ids = [], parents = {}) {
        const blocks = readBlocks(text);
        const names = nameReplies(blocks, ids);
        const keys = new Map();
        const keyOf = (e) => postKey(e.handle, e.time);
        for (const { entries } of blocks) for (const e of entries) if (!names.has(e)) keys.set(keyOf(e), (keys.get(keyOf(e)) || 0) + 1);
        const count = (entries, i) => {
            const e = entries[i];
            const id = e.id || names.get(e);
            if (e.depth === 0) return Array(2).fill(entries.filter((o) => o.depth === 1).length);
            if (!id && keys.get(keyOf(e)) > 1) return null;
            const below = [];
            while (entries[i + 1 + below.length]?.depth === 2) below.push(entries[i + 1 + below.length]);
            const known = below.map((o) => parents[names.get(o)]);
            const sure = id ? known.filter((p) => p === id).length : 0;
            const open = known.filter((p) => !p || !id).length;
            // The first one below a reply to the top post always answers it.
            return [Math.max(sure, e.depth === 1 && below.length ? 1 : 0), sure + open];
        };
        return blocks.flatMap(({ entries, nested }) => entries.map((e, i) => ({ id: e.id || names.get(e) || '', key: keyOf(e), got: nested ? count(entries, i) : undefined })));
    }

    // How many replies to a post are saved, from all notes: [at least, at most], or null.
    const gotOf = (replies, id, key) => (id in replies ? replies[id] : replies[key]) ?? null;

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

    // Which post each reply answers, by their ids.
    const readParents = (text) => JSON.parse(text).replyTo || {};

    // The old notes that are in the account's note by now, with their lengths, as one that changed counts as new.
    const readMerged = (text) => JSON.parse(text).merged || {};

    // Ids go up with time.
    const compareIds = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

    const writeStatus = (handle, posts, checked = {}, parents = {}, merged = {}) => JSON.stringify({
        account: handle,
        posts: [...new Set(posts)].sort((a, b) => b.length - a.length || (a < b ? 1 : -1)),
        ...(Object.keys(checked).length ? { checked } : {}),
        ...(Object.keys(parents).length ? { replyTo: parents } : {}),
        ...(Object.keys(merged).length ? { merged } : {})
    }, null, 1) + '\n';

    Object.assign(TS, { STATUS, fileUrl, readOutput, readListing, noteIds, readBlocks, readNote, gotOf, postKey, folderFor, readStatus, readChecked, readParents, readMerged, compareIds, nameReplies, writeStatus });
})();
