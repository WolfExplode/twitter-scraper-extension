'use strict';

// Works out which pages to visit.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    function dayAfter(day) {
        const d = new Date(`${day}T12:00:00`);
        d.setDate(d.getDate() + 1);
        return localDay(d);
    }

    // When a post was made, which its id tells since November 2010.
    const timeOfPost = (id) => Number(BigInt(id) >> 22n) + 1288834974657;
    const dayOfPost = (id) => localDay(new Date(timeOfPost(id)));

    // since: and until: go half a day or more past their dates, so this gives the exact times of local days.
    const seconds = (day) => new Date(`${day}T00:00:00`) / 1000;

    // Top gives the posts that a reply answers as well, which Latest leaves out.
    function searchUrl(handle, { since, until }) {
        return `https://x.com/search?q=${encodeURIComponent(`(from:${handle}) since_time:${seconds(since)} until_time:${seconds(until)}`)}&src=typed_query&f=top`;
    }

    // The days that such a search is for, or null.
    function daysOf(href) {
        const q = new URL(href).searchParams.get('q') || '';
        const time = (name) => Number(q.match(new RegExp(`\\b${name}:(\\d{1,10})\\b`))?.[1]) * 1000;
        const since = time('since_time');
        const until = time('until_time');
        return since < until ? { from: localDay(new Date(since)), to: localDay(new Date(until - 1)) } : null;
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

    Object.assign(TS, { localDay, dayAfter, timeOfPost, dayOfPost, searchUrl, daysOf, handleOf, openThreads, folderName });
})();
