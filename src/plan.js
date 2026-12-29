'use strict';

// Works out which pages to visit.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const day = (d) => d.toISOString().slice(0, 10);
    const date = (s) => new Date(`${s}T00:00:00Z`);

    function addMonths(d, n) {
        const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
        const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
        out.setUTCDate(Math.min(d.getUTCDate(), last));
        return out;
    }

    // Spans from `from` up to and with `to`, newest first. The day `until` isn't in the span itself.
    function spans(from, to, step) {
        const start = date(from);
        const end = date(to);
        end.setUTCDate(end.getUTCDate() + 1);
        if (!(start < end)) return [];
        const out = [];
        let until = end;
        for (let n = 1; until > start; n++) {
            const since = step === 'week' ? new Date(end - n * 7 * 864e5) : addMonths(end, step === 'quarter' ? -3 * n : -n);
            const cut = since < start ? start : since;
            out.push({ since: day(cut), until: day(until) });
            until = cut;
        }
        return out;
    }

    const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    // When a post was made, which its id tells since November 2010.
    const timeOfPost = (id) => Number(BigInt(id) >> 22n) + 1288834974657;
    const dayOfPost = (id) => localDay(new Date(timeOfPost(id)));

    // since: and until: go half a day or more past their dates, so this gives the exact times of local days.
    const seconds = (day) => new Date(`${day}T00:00:00`) / 1000;

    // Top gives the posts that a reply answers as well, which Latest leaves out.
    function searchUrl(handle, { since, until }) {
        return `https://x.com/search?q=${encodeURIComponent(`(from:${handle}) since_time:${seconds(since)} until_time:${seconds(until)}`)}&src=typed_query&f=top`;
    }

    const NOT_NAMES = new Set(['home', 'explore', 'search', 'notifications', 'messages', 'settings', 'compose', 'i', 'login', 'tos', 'privacy', 'jobs', 'hashtag', 'intent']);

    function handleOf(href) {
        const url = new URL(href);
        const from = (url.searchParams.get('q') || '').match(/from:@?(\w{1,15})/i);
        if (from) return from[1];
        const first = url.pathname.split('/')[1] || '';
        return /^\w{1,15}$/.test(first) && !NOT_NAMES.has(first.toLowerCase()) ? first : '';
    }

    // Posts of the account that have more replies than were found so far, or answer a post that wasn't found.
    // Its replies count too, as others may have answered those. The newest conversation comes first, and its
    // oldest post before the rest, as the page of that one often has all of it.
    function openThreads(posts, handle) {
        const ids = new Set(posts.map((p) => p.id));
        const newest = new Map();
        for (const p of posts) newest.set(p.conversation, Math.max(p.at, newest.get(p.conversation) || 0));
        const found = new Map();
        for (const p of posts) if (p.replyTo) found.set(p.replyTo, (found.get(p.replyTo) || 0) + 1);
        return posts
            .filter((p) => p.handle.toLowerCase() === handle.toLowerCase() &&
                ((p.replyTo && !ids.has(p.replyTo)) || p.replies > (found.get(p.id) || 0)))
            .sort((a, b) => a.conversation === b.conversation ? a.at - b.at : newest.get(b.conversation) - newest.get(a.conversation))
            .map((p) => p.id);
    }

    // Safe as a Windows folder.
    function folderName(s) {
        return String(s).replace(/[<>:"/\\|?*\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '_').replace(/\s+/g, ' ').trim().replace(/^[.~]+|[. ]+$/g, '').slice(0, 100);
    }

    Object.assign(TS, { spans, localDay, timeOfPost, dayOfPost, searchUrl, handleOf, openThreads, folderName });
})();
