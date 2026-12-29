'use strict';

// Goes through the pages of a run in this tab: scrolls, collects what X loads, and moves on.
// Every page is loaded anew, so the run is kept in storage and picked up from there.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const soon = (from, to) => sleep(from + Math.random() * (to - from));
    const read = async (key) => (await chrome.storage.local.get(key))[key];

    async function ask(message) {
        const { value, error } = await chrome.runtime.sendMessage(message);
        if (error) throw new Error(error);
        return value;
    }

    let job = null;             // the run, if this tab is doing it
    let posts = new Map();
    let early = [];             // what X loaded before we knew if there is a run
    let answers = 0;            // timelines loaded on this page
    let lastCount = 0;
    let ended = false;
    let badStatus = 0;
    let limitedUntil = 0;

    const update = (change) => {
        Object.assign(job, change);
        return chrome.storage.local.set({ job });
    };

    function pageUrl() {
        if (job.phase === 'search') return TS.searchUrl(job.handle, job.spans[job.at]);
        if (job.phase === 'threads') return `https://x.com/${job.handle}/status/${job.threads[job.at]}`;
        return job.page;
    }

    function onRightPage() {
        const here = new URL(location.href);
        const there = new URL(pageUrl());
        if (job.phase === 'search') return here.searchParams.get('q') === there.searchParams.get('q');
        if (job.phase === 'threads') return here.pathname.includes(`/status/${job.threads[job.at]}`);
        return here.pathname === there.pathname && here.searchParams.get('q') === there.searchParams.get('q');
    }

    function isMainTimeline(op) {
        if (job.phase === 'search' || location.pathname === '/search') return op === 'SearchTimeline';
        if (/\/status\//.test(location.pathname)) return op === 'TweetDetail';
        return op !== 'TweetDetail' && !/^TweetResult|^Home/.test(op);
    }

    function keep(found) {
        const change = {};
        for (const p of found) {
            const merged = TS.mergePost(posts.get(p.id), p);
            posts.set(p.id, merged);
            change[`post:${p.id}`] = merged;
        }
        if (found.length) chrome.storage.local.set(change);
    }

    function take(data) {
        const main = isMainTimeline(data.op);
        if (data.status !== 200) {
            if (!main) return;
            badStatus = data.status;
            if (data.status === 429) limitedUntil = (data.reset * 1000 || Date.now() + 15 * 60e3) + 5000;
            return;
        }
        let json;
        try { json = JSON.parse(data.body); } catch { return; }
        const page = TS.readTimeline(json);
        keep(page.posts);
        if (main) {
            answers++;
            badStatus = 0;
            lastCount = page.posts.length;
            ended = ended || page.ended;
        }
    }

    window.addEventListener('message', (e) => {
        if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'twitter-scraper-hook') return;
        if (early) early.push(e.data);
        else if (job?.state === 'running') take(e.data);
    });

    const going = () => job?.state === 'running';

    // Presses "Show replies" and the like. Returns if there was one.
    async function openMoreReplies() {
        for (const b of document.querySelectorAll('[data-testid="primaryColumn"] button, [data-testid="primaryColumn"] [role="button"]')) {
            if (/^show ((more |additional |\d+ )?(replies|reply)|probable spam)/i.test(b.innerText.trim()) && !b.dataset.tsOpened) {
                const before = answers;
                b.dataset.tsOpened = '1';
                b.click();
                for (let i = 0; i < 40 && going() && answers === before && !limitedUntil; i++) await sleep(250);
                await soon(400, 800);
                return true;
            }
        }
        return false;
    }

    // Returns 'done', 'reload' or 'stopped'. Throws if X doesn't load.
    async function scrollThrough() {
        const began = Date.now();
        let still = 0;
        let seen = 0;
        while (going()) {
            if (document.hidden) {
                await say('Waiting: X only loads while this tab is visible');
                while (document.hidden && going()) await sleep(1000);
                continue;
            }
            if (limitedUntil) {
                await say(`X asked to slow down. Going on at ${new Date(limitedUntil).toLocaleTimeString()}`);
                while (Date.now() < limitedUntil && going()) await sleep(1000);
                return going() ? 'reload' : 'stopped';
            }
            if (!answers) {
                if (badStatus || Date.now() - began > 30e3) throw new Error(badStatus ? `X answered with error ${badStatus}` : 'X loaded no posts here. Are you signed in?');
                await sleep(400);
                continue;
            }
            await say('');
            // All that are on screen, as X takes them away once they are scrolled past.
            const opened = /\/status\//.test(location.pathname) && await openMoreReplies();
            if (opened) { still = 0; continue; }
            const y = scrollY;
            const height = document.documentElement.scrollHeight;
            window.scrollBy(0, innerHeight * 0.8);
            await soon(700, 1200);
            const moved = Math.abs(scrollY - y) > 2 || document.documentElement.scrollHeight !== height || answers !== seen;
            seen = answers;
            still = moved ? 0 : still + 1;
            if (still >= (ended || lastCount === 0 ? 3 : 10)) {
                if (badStatus) throw new Error(`X answered with error ${badStatus}`);
                if (!ended && lastCount > 0) await update({ unsure: [...job.unsure, location.href] });
                return 'done';
            }
        }
        return 'stopped';
    }

    let said = null;
    async function say(status) {
        const count = posts.size;
        if (said === status && job.count === count) return;
        said = status;
        await update({ status, count });
    }

    async function go() {
        await soon(1000, 2500);
        if (!going()) return;
        if (onRightPage()) location.reload();
        else location.assign(pageUrl());
    }

    async function next() {
        if (job.phase === 'search' && job.at + 1 < job.spans.length) await update({ at: job.at + 1, tries: 0 });
        else {
            // A page often completes other conversations too, so look again each time.
            const known = await knownPosts();
            const open = new Set(TS.openThreads([...posts.values()], job.handle).filter((id) => !known.has(id)));
            if (job.phase === 'threads') {
                const threads = [...new Set([...job.threads, ...open])];
                const at = threads.findIndex((id, i) => i > job.at && open.has(id));
                if (at < 0) return save();
                await update({ threads, at, tries: 0 });
            } else {
                if (!open.size || !job.withThreads || /\/status\//.test(job.page || '')) return save();
                await update({ phase: 'threads', threads: [...open], at: 0, tries: 0 });
            }
        }
        return go();
    }

    // What the output folder has.
    async function knownPosts() {
        if (job.everything) return new Set();
        const { posts: known, old } = await ask({ type: 'look', handle: job.handle, folder: job.folder });
        return new Set([...known, ...old]);
    }

    async function save() {
        const mine = (p) => p.handle.toLowerCase() === job.handle.toLowerCase();
        let list = TS.conversations([...posts.values()], job.handle);
        if (!job.everything) {
            const there = await ask({ type: 'look', handle: job.handle, folder: job.folder });
            const known = new Set(there.posts);
            const old = new Set(there.old);
            // An old note doesn't tell which replies it has, so what is in one counts as complete.
            list = list.filter((c) => !c.some(({ post }) => old.has(post.id)) &&
                c.some(({ post }) => mine(post) && !known.has(post.id)));
        }
        if (!list.length) return update({ state: 'done', status: '', count: posts.size, result: { conversations: 0, files: 0 } });

        const all = list.flat().map(({ post }) => post);
        const label = job.spans ? `${job.spans.at(-1).since} to ${job.to}` : new Date().toISOString().slice(0, 10);
        const files = await ask({
            type: 'save',
            handle: job.handle,
            folder: job.folder,
            name: `@${job.handle} ${label}.md`,
            note: TS.writeNote(list),
            posts: all.map((p) => p.id),
            files: TS.filesOf(list)
        });
        await update({
            state: 'done', status: '', count: posts.size,
            result: { conversations: list.length, files }
        });
    }

    async function runPage() {
        try {
            if (!onRightPage()) {
                return await update({ state: 'paused', status: /login|onboarding/.test(location.href) ? 'X wants you to sign in. Do that, then resume.' : 'Paused, as this tab went to another page.' });
            }
            const result = await scrollThrough();
            if (result === 'reload') return location.reload();
            if (result === 'done') await next();
        } catch (e) {
            if (!going()) return;
            if ((job.tries || 0) < 2) {
                await update({ tries: (job.tries || 0) + 1, status: `${e.message}. Trying again.` });
                await sleep(5000);
                if (going()) location.reload();
            } else {
                await update({ state: 'paused', status: `${e.message}.` });
            }
        }
    }

    async function loadPosts() {
        const all = await chrome.storage.local.get(null);
        posts = new Map(Object.entries(all).filter(([k]) => k.startsWith('post:')).map(([, p]) => [p.id, p]));
    }

    async function clearPosts() {
        const all = await chrome.storage.local.get(null);
        await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('post:')));
        posts = new Map();
    }

    Object.assign(TS, {
        ask,
        async start(options) {
            const tab = await ask({ type: 'hello' });
            await clearPosts();
            job = { ...options, tab, at: 0, tries: 0, count: 0, unsure: [], state: 'running', status: '' };
            await chrome.storage.local.set({ job });
            if (onRightPage()) location.reload();
            else location.assign(pageUrl());
        },
        async pause() {
            const stored = await read('job');
            job = stored;
            await update({ state: 'paused', status: 'Paused.' });
        },
        async resume() {
            job = await read('job');
            await update({ tab: await ask({ type: 'hello' }), state: 'running', status: '', tries: 0 });
            if (onRightPage()) location.reload();
            else location.assign(pageUrl());
        },
        // Ends the run here and writes what there is.
        async saveNow() {
            job = await read('job');
            await update({ state: 'paused' });
            await loadPosts();
            await save();
        },
        async discard() {
            job = null;
            await clearPosts();
            await chrome.storage.local.remove('job');
        }
    });

    // Another tab may have paused or taken over the run.
    chrome.storage.onChanged.addListener((changes) => {
        if (!changes.job || !job) return;
        const now = changes.job.newValue;
        if (!now || now.tab !== job.tab) job = null;
        else if (now.state !== 'running') job.state = now.state;
    });

    (async () => {
        const [stored, tab] = await Promise.all([read('job'), ask({ type: 'hello' })]);
        if (stored?.state !== 'running' || stored.tab !== tab) { early = null; return; }
        await loadPosts();
        job = stored;
        const missed = early;
        early = null;
        missed.forEach(take);
        if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
        runPage();
    })();
})();
