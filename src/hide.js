'use strict';

// Hides reposts on X. Runs aren't affected, as they leave out reposts anyway.
(() => {
    let on = false;

    // The tab of a profile that lists only reposts would be empty.
    function apply() {
        document.documentElement.toggleAttribute('data-ts-no-reposts', on && !/^\/\w+\/reposts\/?$/.test(location.pathname));
    }

    async function load() {
        const { ui } = await chrome.storage.local.get('ui');
        on = ui?.noReposts === true;
        apply();
    }

    chrome.storage.onChanged.addListener((changes) => { if (changes.ui) load(); });

    function begin() {
        // Only the line above a repost links to an account. "Pinned" has no link, and topics and communities are below /i/.
        // The cell itself stays, as X measures it to place the ones below.
        const style = document.createElement('style');
        style.textContent = '[data-ts-no-reposts] [data-testid="cellInnerDiv"]:has(a[href]:not([href^="/i/"]) > [data-testid="socialContext"]) > * { display: none !important; }';
        document.head.append(style);
        // X changes the address without loading a page.
        new MutationObserver(apply).observe(document.body, { childList: true, subtree: true });
        load();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
    else begin();
})();
