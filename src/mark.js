'use strict';

// Outlines the tweets on X that are in the output folder, and tells how many of their comments are too.
(() => {
    let posts = new Set();
    let unnamed = new Set();
    let replies = {};
    let checked = {};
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

    function describe(got, all, seen) {
        if (all === 0) return ['all', 'Saved. No comments'];
        if (got === null || all === null) return ['unsure', 'Saved. Can\'t tell how many of its comments are'];
        if (got < all && seen >= all) return ['all', `Saved, with ${got} of ${all} comments. X didn't show more`];
        if (got < all) return ['some', `Saved, with ${got} of ${all} comments`];
        return ['all', all === 1 ? 'Saved, with its comment' : `Saved, with all ${all} comments`];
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
            const saved = !!post && (posts.has(post.id) || unnamed.has(post.key));
            const tile = el.matches('li');
            const [state, text] = !saved ? [null, null] : tile ? ['all', null]
                : describe(replies[post.id] ?? replies[post.key] ?? null, commentsOnX(el), checked[post.id]);
            set(el, 'data-ts-saved', state);
            set(el, 'data-ts-comments', text);
        }
    }
    const soon = () => { waiting ||= setTimeout(mark, 150); };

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
