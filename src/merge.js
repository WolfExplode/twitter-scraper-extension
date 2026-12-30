'use strict';

// Joins the notes that earlier versions wrote for each run into the one note of the account.
// It only adds to that note, and the old ones stay as they are.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const DEEPEST = 2;
    const plain = (s) => s.replace(/---$/, '').replace(/[\\\s()]/g, '');

    // The notes to join: named after the account and days, and not joined before. One that starts with something else
    // than a post was changed by hand into something of its own, so it is left alone.
    function notesToMerge(handle, notes, merged) {
        const dated = new RegExp(`^@${handle} \\d{4}-\\d\\d-\\d\\d( to \\d{4}-\\d\\d-\\d\\d)?( \\(\\d+\\))?\\.md$`, 'i');
        return notes.filter(({ file, text }) => {
            if (!dated.test(file) || merged[file] === text.length || text.includes('\ufffd')) return false;
            const first = TS.readBlocks(text)[0];
            return !!first && !text.split('\n').slice(0, first.entries[0].line).join('').trim();
        });
    }

    // A note in parts that make up all of its lines: what is before the first post, and for each post its own lines
    // as `body` and what follows until the next as `after`.
    function takeApart(text, ids) {
        const lines = text.split('\n');
        if (!lines.at(-1).trim()) lines.pop();
        const blocks = TS.readBlocks(text);
        const names = TS.nameReplies(blocks, ids);
        const all = blocks.flatMap((b) => b.entries);
        all.forEach((e, i) => {
            e.name = e.id || names.get(e) || '';
            e.body = lines.slice(e.line, e.end);
            e.after = lines.slice(e.end, all[i + 1]?.line ?? lines.length);
        });
        return { before: lines.slice(0, all[0]?.line ?? lines.length), blocks };
    }

    const isSame = (a, b) => a.handle === b.handle && a.time === b.time && (a.name && b.name ? a.name === b.name : plain(a.text) === plain(b.text));

    // The post that a conversation goes to, as { block, entry, below }. below: it answers that post, and isn't it.
    function hostOf(blocks, top, parents) {
        const same = blocks.find((b) => b.entries[0].id === top.id);
        if (same) return { block: same, entry: same.entries[0], below: false };
        for (const block of blocks) {
            const entry = block.entries.slice(1).find((e) => isSame(e, top));
            if (entry) return { block, entry, below: false };
        }
        const parent = parents[top.id];
        for (const block of parent ? blocks : []) {
            const entry = block.entries.find((e) => e.name === parent);
            if (entry) return { block, entry, below: true };
        }
        return null;
    }

    // Adds a post below `parent`, among the other replies by time.
    function addBelow(block, parent, entry, cr) {
        const { entries } = block;
        const depth = Math.min(parent.depth + 1, DEEPEST);
        let at = entries.indexOf(parent) + 1;
        while (at < entries.length && entries[at].depth >= depth && !(entries[at].depth === depth && Date.parse(entries[at].time) > Date.parse(entry.time))) at++;
        const tabs = entry.body[0].match(/^\t*/)[0].length;
        const body = entry.body.map((l) => l.replace(/\r$/, '').replace(new RegExp(`^\\t{0,${tabs}}`), ''));
        // Only the first post of a conversation has a link, and a line after its quote.
        if (entry.id) {
            body[0] = body[0].replace(/^(.*? UTC\])\(\S+?\/status\/\d+\)/, '$1');
            if (body.at(-1).trim() === '---') body.pop();
        }
        const top = entries[0];
        if (block.quoted && entries.length === 1 && top.body.at(-1).trim() !== '---') top.body.push('---' + cr);
        const last = entries[at - 1];
        const words = entry.after.map((l) => l.replace(/\r$/, ''));
        while (words.length && !words.at(-1).trim()) words.pop();
        const added = {
            ...entry, id: '', depth,
            body: body.map((l) => '\t'.repeat(block.quoted ? depth - 1 : depth) + l + cr),
            after: [...words.map((l) => l + cr), ...last.after]
        };
        last.after = [];
        entries.splice(at, 0, added);
        return added;
    }

    // Adds all that `others` have to the text of a note. ids and parents are what scraped.json has.
    function mergeNotes(text, others, ids, parents) {
        const { before, blocks } = takeApart(text, ids);
        const cr = /^[^\n]*\r\n/.test(text) ? '\r' : '';
        // The oldest first, so that a post is there before what answers it, and of the same ones the longest.
        const coming = others.flatMap((t) => takeApart(t, ids).blocks)
            .sort((a, b) => TS.compareIds(a.entries[0].id, b.entries[0].id) || b.entries.length - a.entries.length);
        for (const block of coming) {
            const [top, ...replies] = block.entries;
            const host = hostOf(blocks, top, parents);
            if (!host) {
                for (const e of block.entries) for (const part of ['body', 'after']) e[part] = e[part].map((l) => l.replace(/\r$/, '') + cr);
                const last = block.entries.at(-1);
                while (last.after.length && !last.after.at(-1).trim()) last.after.pop();
                last.after.push(cr);
                const at = blocks.findIndex((b) => !b.entries[0].body[0].startsWith('\t') && TS.compareIds(b.entries[0].id, top.id) < 0);
                const above = at < 0 ? blocks.at(-1) : blocks[at - 1];
                const gap = above ? above.entries.at(-1).after : before;
                if (gap.length ? gap.at(-1).trim() : above) gap.push(cr);
                blocks.splice(at < 0 ? blocks.length : at, 0, block);
                continue;
            }
            const free = new Set(host.block.entries);
            const place = new Map([[top, host.below ? addBelow(host.block, host.entry, top, cr) : host.entry]]);
            free.delete(host.entry);
            let above = top;        // the last reply to the first post
            for (const e of replies) {
                const there = [...free].find((o) => isSame(o, e));
                const answered = parents[e.name] && block.entries.find((o) => o.name === parents[e.name] && place.has(o));
                const parent = answered || (e.depth === 1 ? top : above);
                if (there) free.delete(there);
                place.set(e, there || addBelow(host.block, place.get(parent), e, cr));
                if (e.depth === 1) above = e;
            }
        }
        const lines = [...before, ...blocks.flatMap((b) => b.entries.flatMap((e) => [...e.body, ...e.after]))];
        if (coming.length) while (lines.length && !lines.at(-1).trim()) lines.pop();
        return lines.map((l) => l + '\n').join('');
    }

    Object.assign(TS, { notesToMerge, mergeNotes });
})();
