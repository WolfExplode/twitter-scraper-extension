'use strict';

// Puts a green line around the tweets on X that are in the output folder.
(() => {
    let saved = new Set();
    let on = false;
    let waiting = 0;

    const idOf = (el) => {
        const links = [...el.querySelectorAll('a[href*="/status/"]')];
        // A quoted tweet has a time too, but no link around it.
        const link = links.find((a) => a.querySelector('time')) || (el.matches('li') ? links[0] : null);
        return link?.getAttribute('href').match(/\/status\/(\d+)/)?.[1];
    };

    function mark() {
        waiting = 0;
        // Tweets, and the tiles that the photos of a profile are shown as.
        for (const el of document.querySelectorAll('article, [data-testid="cellInnerDiv"] li')) {
            el.toggleAttribute('data-ts-saved', on && saved.has(idOf(el)));
        }
    }
    const soon = () => { waiting ||= setTimeout(mark, 150); };

    async function load() {
        const { ui } = await chrome.storage.local.get('ui');
        on = ui?.mark !== false;
        if (on) saved = new Set((await chrome.runtime.sendMessage({ type: 'known' })).value || []);
        soon();
    }

    chrome.storage.onChanged.addListener((changes) => {
        if (changes.savedAt || changes.ui && changes.ui.newValue?.mark !== changes.ui.oldValue?.mark) load();
    });

    function begin() {
        const style = document.createElement('style');
        style.textContent = '[data-ts-saved] { outline: 2px solid #10b981 !important; outline-offset: -2px; }';
        document.head.append(style);
        new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
        load();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
})();
