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

    const HISTORY = 50;         // runs to remember

    let job = null;             // the run, if this tab is doing it
    let posts = new Map();
    let early = [];             // what X loaded before we knew if there is a run
    let answers = 0;            // timelines loaded on this page
    let lastCount = 0;
    let ended = false;
    let badStatus = 0;
    let limited = null;         // X's answer that there were too many requests
    let restUntil = 0;          // set when few requests are left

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
            if (data.status === 429) limited = data;
            return;
        }
        let json;
        try { json = JSON.parse(data.body); } catch { return; }
        const page = TS.readTimeline(json);
        keep(page.posts);
        if (main) {
            answers++;
            badStatus = 0;
            restUntil = TS.restUntil(data);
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
                for (let i = 0; i < 40 && going() && answers === before && !badStatus; i++) await sleep(250);
                await soon(400, 800);
                return true;
            }
        }
        return false;
    }

    async function waitUntil(time, status) {
        await say(status);
        while (Date.now() < time && going()) await sleep(1000);
    }

    const clock = (time) => new Date(time).toLocaleTimeString();

    // Every page of a run is opened here, so that all of them count.
    async function load() {
        const { pages, pageLimit } = await chrome.storage.local.get(['pages', 'pageLimit']);
        if (!going()) return;
        const day = TS.localDay(new Date());
        const count = TS.pagesOn(pages, day);
        const most = TS.readLimit(pageLimit);
        if (count >= most) return update({ state: 'paused', status: `Paused, as ${most} pages were opened today. Resume tomorrow, or save what's there.` });
        await chrome.storage.local.set({ pages: { day, count: count + 1 } });
        if (!going()) return;
        if (onRightPage()) location.reload();
        else location.assign(pageUrl());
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
            if (limited) {
                const { limits, until } = TS.afterLimit(await read('limits'), Date.now(), limited.reset);
                await chrome.storage.local.set({ limits });
                if (!going()) return 'stopped';
                if (!until) {
                    await update({ state: 'paused', status: `Paused, as X asked to slow down ${limits.length} times in a few hours. Better resume tomorrow.` });
                    return 'stopped';
                }
                await waitUntil(until, `X asked to slow down. Going on at ${clock(until)}`);
                return going() ? 'reload' : 'stopped';
            }
            if (TS.isRefusal(badStatus)) {
                await update({ state: 'paused', status: `Paused, as X refused with error ${badStatus}. Check that your account is fine before you resume.` });
                return 'stopped';
            }
            // A search that has ended needs nothing more, so any waiting is left to go().
            if (restUntil > Date.now() && !(ended && !/\/status\//.test(location.pathname))) {
                await waitUntil(restUntil, `Few requests are left. Going on at ${clock(restUntil)}`);
                still = 0;
                continue;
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
        const rest = Date.now() + TS.restAfter(TS.pagesOn(await read('pages'), TS.localDay(new Date())));
        const until = Math.max(rest, restUntil);
        await waitUntil(until, until - Date.now() > 15e3 ? `Taking a break. Going on at ${clock(until)}` : '');
        if (going()) await load();
    }

    async function next() {
        if (job.phase === 'search' && job.at + 1 < job.spans.length) await update({ at: job.at + 1, tries: 0 });
        else {
            // A page often completes other conversations too, so look again each time.
            const complete = await isComplete();
            const open = new Set(TS.openThreads([...posts.values()], job.handle).filter((id) => !complete(posts.get(id))));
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

    // Tells of a post if the output folder has it with all its replies.
    async function isComplete() {
        if (job.everything) return () => false;
        const there = await ask({ type: 'look', handle: job.handle, folder: job.folder });
        const known = new Set([...there.posts, ...there.old]);
        const unnamed = new Set(there.unnamed);
        return (p) => (known.has(p.id) || unnamed.has(TS.postKey(p.handle, TS.noteTime(p.at)))) && !TS.lacksReplies(p, there);
    }

    // Writes what was found, notes the run in the history, and ends it.
    async function save() {
        const list = TS.conversations([...posts.values()], job.handle);
        const checked = job.checked || {};
        const complete = await isComplete();
        const open = new Set(TS.openThreads([...posts.values()], job.handle));
        const missing = [...posts.values()].filter((p) => open.has(p.id) && !(p.id in checked) && !complete(p)).length;
        const label = job.spans ? `${job.spans.at(-1).since} to ${job.to}` : new Date().toISOString().slice(0, 10);
        const saved = list.length ? await ask({
            type: 'save',
            handle: job.handle,
            folder: job.folder,
            name: `@${job.handle} ${label}.md`,
            list, checked,
            everything: job.everything
        }) : { conversations: 0, files: 0, added: 0, notes: 0 };
        const { handle, page, from, to, unsure } = job;
        const entry = { at: Date.now(), handle, page, from, to, count: posts.size, ...saved, missing, unsure: unsure.length };
        await chrome.storage.local.set({ history: [entry, ...await read('history') || []].slice(0, HISTORY) });
        await end();
    }

    async function runPage() {
        try {
            if (!onRightPage()) {
                return await update({ state: 'paused', status: /login|onboarding/.test(location.href) ? 'X wants you to sign in. Do that, then resume.' : 'Paused, as this tab went to another page.' });
            }
            const result = await scrollThrough();
            if (result === 'reload') return await load();
            if (result === 'done') {
                const read = posts.get(location.pathname.match(/\/status\/(\d+)/)?.[1]);
                if (read) await update({ checked: { ...job.checked, [read.id]: read.replies } });
                await next();
            }
        } catch (e) {
            if (!going()) return;
            if ((job.tries || 0) < 2) {
                await update({ tries: (job.tries || 0) + 1, status: `${e.message}. Trying again.` });
                await sleep(5000);
                if (going()) await load();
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

    async function end() {
        job = null;
        await chrome.storage.local.remove('job');
        await clearPosts();
    }

    Object.assign(TS, {
        ask,
        async start(options) {
            const tab = await ask({ type: 'hello' });
            await clearPosts();
            job = { ...options, tab, at: 0, tries: 0, count: 0, unsure: [], state: 'running', status: '' };
            await chrome.storage.local.set({ job });
            await load();
        },
        async pause() {
            const stored = await read('job');
            job = stored;
            await update({ state: 'paused', status: 'Paused.' });
        },
        async resume() {
            job = await read('job');
            await update({ tab: await ask({ type: 'hello' }), state: 'running', status: '', tries: 0 });
            await load();
        },
        // Ends the run here and writes what there is.
        async saveNow() {
            job = await read('job');
            await update({ state: 'paused' });
            await loadPosts();
            await save();
        },
        discard: end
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
