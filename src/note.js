'use strict';

// Writes posts as an Obsidian note.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const DEEPEST = 2;
    const two = (n) => String(n).padStart(2, '0');
    const link = (id) => `https://x.com/i/web/status/${id}`;

    function time(ms) {
        const d = new Date(ms);
        return `${MONTHS[d.getUTCMonth()]} ${two(d.getUTCDate())} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
    }

    const escape = (s) => s.replace(/[\\*_`[\]]/g, '\\$&');
    const YOUTUBE = /https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\/\S*/gi;

    function escapeLine(line) {
        return line.replace(YOUTUBE, '').split(/(https?:\/\/[^\s)]+)/)
            .map((part, i) => i % 2 ? `(${part})` : escape(part)).join('').trimEnd();
    }

    const EMBED = { photo: '400', video: 'vid-20', voice: 'aud' };

    function postLines(post, withLink = false) {
        const when = time(post.at);
        const avatar = post.avatar ? `![[${post.avatar.file}|18]]` : '';
        const lines = [`${avatar}**${escape('@' + post.handle)}** [${when}]${withLink ? `(${link(post.id)})` : ''}`];

        const body = post.text.split('\n').map(escapeLine).filter((l) => l.trim());
        let cut = body.length;
        while (cut > 0 && /^#\S/.test(body[cut - 1].trim())) cut--;
        if (cut === 0) cut = body.length;
        lines.push(...body.slice(0, cut));

        if (post.poll) {
            const all = post.poll.options.reduce((n, o) => n + o.votes, 0);
            lines.push(`Poll: ${all} votes${post.poll.final ? ' · Final results' : ''}`);
            for (const o of post.poll.options) {
                lines.push(`- ${escape(o.label)} — ${all ? Math.round(o.votes / all * 1000) / 10 : 0}%`);
            }
        }
        for (const m of post.media) lines.push(`![[${m.file}|${EMBED[m.kind]}]]`);
        lines.push(...body.slice(cut));
        if (post.quote) {
            lines.push('> [!Quote]-', ...postLines(post.quote, true).map((l) => `> ${l}`));
        }
        return lines;
    }

    // Conversations that the account takes part in, newest first. Each is a list of { post, depth }.
    function conversations(posts, handle) {
        const byId = new Map(posts.map((p) => [p.id, p]));
        const children = new Map();
        const tops = [];
        for (const p of posts) {
            if (p.replyTo && p.replyTo !== p.id && byId.has(p.replyTo)) {
                if (!children.has(p.replyTo)) children.set(p.replyTo, []);
                children.get(p.replyTo).push(p);
            } else tops.push(p);
        }
        const mine = handle.toLowerCase();
        return tops.sort((a, b) => b.at - a.at).map((top) => {
            const out = [];
            const stack = [{ post: top, depth: 0 }];
            while (stack.length) {
                const item = stack.pop();
                out.push(item);
                const below = (children.get(item.post.id) || []).sort((a, b) => b.at - a.at);
                for (const post of below) stack.push({ post, depth: Math.min(item.depth + 1, DEEPEST) });
            }
            return out;
        }).filter((c) => c.some(({ post }) => post.handle.toLowerCase() === mine));
    }

    function writeNote(list) {
        return list.map((conversation) => {
            // A line after a quote has to leave the callout first, and can't be indented then.
            const quoted = !!conversation[0].post.quote;
            return conversation.map(({ post, depth }, i) => {
                const tabs = '\t'.repeat(quoted && depth ? depth - 1 : depth);
                const lines = postLines(post, depth === 0).map((l) => tabs + l);
                if (i === 0 && quoted && conversation.length > 1) lines.push('---');
                return lines.join('\n');
            }).join('\n');
        }).join('\n\n') + '\n';
    }

    // Everything that a note shows, each file once.
    function filesOf(list) {
        const files = new Map();
        const add = (post) => {
            if (post.avatar) files.set(post.avatar.file, post.avatar.url);
            for (const m of post.media) files.set(m.file, m.url);
            if (post.quote) add(post.quote);
        };
        for (const c of list) for (const { post } of c) add(post);
        return [...files].map(([file, url]) => ({ file, url }));
    }

    Object.assign(TS, { noteTime: time, postLines, conversations, writeNote, filesOf });
})();
