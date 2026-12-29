'use strict';

// Outlines the tweets on X that are in the output folder, and tells how many of their comments are too.
(() => {
    let posts = new Set();
    let unnamed = new Set();
    let replies = {};
    let checked = {};
    const seen = new Map();     // posts that X loaded, as they tell what they answer
    let on = false;
    let waiting = 0;

    const postOf = (el) => {
        const links = [...el.querySelectorAll('a[href*="/status/"]')];
        // A quoted tweet has a time too, but no link around it.
        const link = links.find((a) => a.querySelector('time')) || (el.matches('li') ? links[0] : null);
        const [, handle, id] = link?.getAttribute('href').match(/(\w+)\/status\/(\d+)/) || [];
        return id && { id, key: TS.postKey(handle, TS.noteTime(TS.timeOfPost(id))) };
    };

    // How many comments X counts, or null if it doesn't tell. The button itself shortens it, like 1.2K.
    function commentsOnX(el) {
        const number = el.querySelector('[data-testid="reply"]')?.getAttribute('aria-label')?.match(/\d[\d.,\s]*/);
        return number ? Number(number[0].replace(/\D/g, '')) : null;
    }

    const isSaved = (post) => posts.has(post.id) || unnamed.has(post.key);

    // The comments of a post among those that X loaded: how many are saved, and how many aren't.
    function loaded(id) {
        const all = [...seen.values()].filter((p) => p.replyTo === id);
        const saved = all.filter(isSaved).length;
        return { saved, unsaved: all.length - saved };
    }

    // got: [at least, at most] from the notes, or null. read: how many X counted when all that it shows was saved.
    function describe(got, counted, read, { saved, unsaved }) {
        // The number on X can lag behind.
        const all = counted === null ? null : Math.max(counted, saved + unsaved);
        if (all === 0) return ['all', 'Saved. No comments'];
        if (all === null) return ['unsure', 'Saved. Can\'t tell how many of its comments are'];
        const least = Math.max(got?.[0] || 0, saved);
        const most = Math.max(least, Math.min(got?.[1] ?? all, all - unsaved));
        if (least >= all && !unsaved) return ['all', all === 1 ? 'Saved, with its comment' : `Saved, with all ${all} comments`];
        if (read >= all && !unsaved) return ['all', least === most ? `Saved, with ${least} of ${all} comments. X didn't show more` : 'Saved, with all comments that X showed'];
        if (least === most) return ['some', `Saved, with ${least} of ${all} comments`];
        if (most < all) return ['some', `Saved, with ${least} to ${most} of ${all} comments`];
        return ['unsure', least ? `Saved, with at least ${least} of ${all} comments` : 'Saved. Can\'t tell how many of its comments are'];
    }

    function set(el, name, value) {
        if (value === null) el.removeAttribute(name);
        else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    }

    function mark() {
        waiting = 0;
        // Tweets, and the tiles that the photos of a profile are shown as.
        for (const el of document.querySelectorAll('article, [data-testid="cellInnerDiv"] li')) {
            const post = on ? postOf(el) : null;
            const saved = !!post && isSaved(post);
            const tile = el.matches('li');
            const [state, text] = !saved ? [null, null] : tile ? ['all', null]
                : describe(TS.gotOf(replies, post.id, post.key), commentsOnX(el), checked[post.id], loaded(post.id));
            set(el, 'data-ts-saved', state);
            set(el, 'data-ts-comments', text);
        }
    }
    const soon = () => { waiting ||= setTimeout(mark, 150); };

    window.addEventListener('message', (e) => {
        if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'twitter-scraper-hook' || e.data.status !== 200) return;
        try {
            for (const p of TS.readTimeline(JSON.parse(e.data.body)).posts) {
                seen.set(p.id, { id: p.id, key: TS.postKey(p.handle, TS.noteTime(p.at)), replyTo: p.replyTo });
            }
        } catch { return; }
        soon();
    });

    async function load() {
        const { ui } = await chrome.storage.local.get('ui');
        on = ui?.mark !== false;
        if (on) {
            const known = (await chrome.runtime.sendMessage({ type: 'known' })).value;
            posts = new Set(known?.posts);
            unnamed = new Set(known?.unnamed);
            replies = known?.replies || {};
            checked = known?.checked || {};
        }
        soon();
    }

    chrome.storage.onChanged.addListener((changes) => {
        if (changes.savedAt || changes.ui && changes.ui.newValue?.mark !== changes.ui.oldValue?.mark) load();
    });

    function begin() {
        const style = document.createElement('style');
        style.textContent = `
[data-ts-saved] { --ts: #10b981; outline: 2px solid var(--ts) !important; outline-offset: -2px; }
[data-ts-saved="some"] { --ts: #f59e0b; }
[data-ts-saved="unsure"] { --ts: #8b98a5; }
article[data-ts-comments] { flex-wrap: wrap; }
article[data-ts-comments]::after { content: attr(data-ts-comments); flex: 0 0 100%; padding: 0 0 8px; color: var(--ts); font: 600 13px/1.4 "Segoe UI", system-ui, sans-serif; }`;
        document.head.append(style);
        new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
        load();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
})();
