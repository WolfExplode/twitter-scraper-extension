'use strict';

// Decides how much to ask of X, and when to wait or stop.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const MINUTE = 60e3;
    const PAGES_A_DAY = 200;
    const EXTRA = [1, 15, 45].map((n) => n * MINUTE);   // on top of what X asks, for each limit in a row
    const FORGET = 6 * 60 * MINUTE;

    // When to go on if few requests are left, or 0 if there are enough or X didn't tell.
    function restUntil({ remaining, limit, reset }) {
        if (remaining === null || !reset) return 0;
        return remaining <= Math.max(2, Math.ceil((limit || 0) * 0.1)) ? reset * 1000 + 5000 : 0;
    }

    // `before` has the times of earlier limits. `until` is 0 if there were too many to go on.
    function afterLimit(before, now, reset) {
        const limits = [...(before || []).filter((t) => now - t < FORGET), now];
        const extra = EXTRA[limits.length - 1];
        const base = reset ? Math.max(reset * 1000, now) : now + 15 * MINUTE;
        return { limits, until: extra ? base + extra : 0 };
    }

    const isRefusal = (status) => status === 401 || status === 403;

    const pagesOn = (pages, day) => pages?.day === day ? pages.count : 0;

    // What was typed as the most pages a day, or the usual if that is no use.
    const readLimit = (typed) => /^\s*[1-9]\d{0,5}\s*$/.test(typed ?? '') ? Number(typed) : PAGES_A_DAY;

    // Before the next page. Every 25 pages there is a longer break.
    const restAfter = (count) => count > 0 && count % 25 === 0 ? 2 * MINUTE : 5000 + Math.random() * 5000;

    Object.assign(TS, { restUntil, afterLimit, isRefusal, pagesOn, readLimit, restAfter });
})();
