'use strict';

// Finds what the notes lack of a conversation, and adds it. It only ever adds lines, so what was edited stays.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const DEEPEST = 2;
    const plain = (s) => s.replace(/[\\\s()]/g, '');

    // Notes by the posts that their conversations start with.
    function byTop(notes) {
        const tops = new Map();
        for (const note of notes) {
            for (const block of TS.readBlocks(note.text)) {
                const { id } = block.entries[0];
                if (!tops.has(id)) tops.set(id, []);
                tops.get(id).push({ ...block, note });
            }
        }
        return tops;
    }

    // Where each post of a conversation is, as a Map from its id to { block, entry }.
    // Replies in notes have no id. When in doubt a post counts as there, as a gap is better than a double.
    function locate(conversation, tops) {
        const posts = conversation.map(({ post }) => ({ post, id: post.id, handle: post.handle.toLowerCase(), time: TS.noteTime(post.at), text: plain(TS.postLines(post).slice(1).join('')) }));
        const handles = new Set(posts.map((p) => p.handle));
        const ids = new Set(posts.flatMap((p) => [p.id, p.post.conversation]));
        const blocks = [...ids].flatMap((id) => tops.get(id) || []).sort((a, b) => b.entries.length - a.entries.length);
        const at = new Map();
        for (const block of blocks) {
            const free = new Set(block.entries);
            const taken = new Set();
            const match = (test) => {
                for (const p of posts) {
                    if (taken.has(p.id)) continue;
                    const entry = [...free].find((e) => test(p, e));
                    if (!entry) continue;
                    free.delete(entry);
                    taken.add(p.id);
                    if (!at.has(p.id)) at.set(p.id, { block, entry });
                }
            };
            match((p, e) => e.id === p.id);
            const reply = (p, e) => !e.id && e.time === p.time;
            match((p, e) => reply(p, e) && e.handle === p.handle && plain(e.text) === p.text);
            match((p, e) => reply(p, e) && e.handle === p.handle);
            // The account may have another name by now.
            match((p, e) => reply(p, e) && !handles.has(e.handle));
        }
        return at;
    }

    // What is missing below posts that are there, each as { block, entry, items } with the entry that it goes below.
    function gaps(conversation, at) {
        const groups = [];
        const groupOf = new Map();
        const depths = new Map();
        for (const { post } of conversation) {
            if (at.has(post.id) || !post.replyTo) continue;
            const above = at.get(post.replyTo);
            let group = groupOf.get(post.replyTo);
            if (above) groups.push(group = { ...above, items: [] });
            if (!group) continue;
            const depth = Math.min((above ? above.entry.depth : depths.get(post.replyTo)) + 1, DEEPEST);
            group.items.push({ post, depth });
            groupOf.set(post.id, group);
            depths.set(post.id, depth);
        }
        return groups;
    }

    // Where a group goes: among the other replies by time, or after them.
    function placeOf({ block, entry, items: [{ post, depth }] }) {
        const { entries } = block;
        const time = Date.parse(TS.noteTime(post.at));
        let last = entry;
        for (let i = entries.indexOf(entry) + 1; i < entries.length; i++) {
            const e = entries[i];
            if (e.depth < depth) break;
            if (e.depth === depth && Date.parse(e.time) > time) return e.line;
            last = e;
        }
        return last.end;
    }

    // Adds the posts whose ids are in `add` to the text of one note.
    function fixNote(text, conversations, add) {
        const tops = byTop([{ text }]);
        const lines = text.split('\n');
        const places = [];
        for (const c of conversations) {
            for (const group of gaps(c, locate(c, tops))) {
                const items = group.items.filter(({ post }) => add.has(post.id));
                if (!items.length) continue;
                const { block } = group;
                const top = block.entries[0];
                const out = items.flatMap(({ post, depth }) => TS.postLines(post).map((l) => '\t'.repeat(block.quoted ? depth - 1 : depth) + l));
                const line = placeOf({ ...group, items });
                // A line after a quote has to leave the callout first.
                const rule = block.quoted && block.entries.length === 1 && lines[top.end - 1].trim() !== '---' && !places.some((p) => p.top === top.line);
                if (rule) out.unshift('---');
                places.push({ line, depth: items[0].depth, out, top: top.line });
            }
        }
        // From the end, so that the places stay right. At the same place, the deeper ones belong to what is above.
        places.map((p, i) => ({ ...p, i })).sort((a, b) => b.line - a.line || a.depth - b.depth || b.i - a.i).forEach(({ line, out }) => {
            const cr = lines[line - 1].endsWith('\r') ? '\r' : '';
            lines.splice(line, 0, ...out.map((l) => l + cr));
        });
        return lines.join('\n');
    }

    // Sorts conversations into new ones and those that notes have a part of.
    // fixes: { file, list, add, ids } for each note to change. files: what notes show, to see if any are missing.
    // `isKnown` tells of a post if it was saved, also if no note has it anymore.
    function planSave(notes, list, handle, isKnown) {
        const tops = byTop(notes);
        const mine = (p) => p.handle.toLowerCase() === handle.toLowerCase();
        const fresh = [];
        const there = [];       // ids of posts that need nothing
        const fixes = new Map();
        const files = [];
        for (const c of list) {
            const at = locate(c, tops);
            const added = new Set();
            for (const { block, items } of gaps(c, at)) {
                const { file } = block.note;
                if (!fixes.has(file)) fixes.set(file, { file, list: [], add: [], ids: [] });
                const fix = fixes.get(file);
                if (!fix.list.includes(c)) {
                    fix.list.push(c);
                    fix.ids.push(...c.filter(({ post }) => at.has(post.id)).map(({ post }) => post.id));
                }
                for (const { post } of items) {
                    added.add(post.id);
                    fix.add.push(post.id);
                    fix.ids.push(post.id);
                }
                files.push(...TS.filesOf([items]));
            }
            for (const { post } of c) {
                const place = at.get(post.id);
                if (!place) continue;
                if (!added.size) there.push(post.id);
                files.push(...TS.filesOf([[{ post }]]).filter((f) => place.block.note.text.includes(`[[${f.file}`)));
            }
            if (c.some(({ post }) => mine(post) && !at.has(post.id) && !added.has(post.id) && !isKnown(post))) fresh.push(c);
        }
        return { fresh, there, fixes: [...fixes.values()], files };
    }

    // If X has more replies to a post than the output folder, and showed them when it was last opened.
    function lacksReplies(post, { replies = {}, checked = {} }) {
        const got = replies[post.id] ?? replies[TS.postKey(post.handle, TS.noteTime(post.at))];
        return typeof got === 'number' && post.replies > got && post.replies > (checked[post.id] ?? -1);
    }

    Object.assign(TS, { planSave, fixNote, lacksReplies });
})();
