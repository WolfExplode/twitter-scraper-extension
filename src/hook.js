'use strict';

// Runs inside the page. Hands a copy of the timelines that X loads to run.js.
// It sends nothing anywhere and changes nothing.
(() => {
    const TIMELINE = /\/graphql\/[^/]+\/(\w*Timeline|\w*Tweets\w*|TweetDetail|TweetResult\w*)(?:\?|$)/;
    const wanted = (url) => TIMELINE.test(url);

    // `header` reads a header of the answer, and gives null if it isn't there.
    const number = (text) => text === null || text === '' || isNaN(text) ? null : Number(text);
    const report = (url, status, header, body) => window.postMessage({
        from: 'twitter-scraper-hook',
        op: url.match(TIMELINE)[1],
        status, body,
        reset: number(header('x-rate-limit-reset')) || 0,
        limit: number(header('x-rate-limit-limit')),
        remaining: number(header('x-rate-limit-remaining'))
    }, location.origin);

    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    const urls = new WeakMap();
    XMLHttpRequest.prototype.open = function (method, url) {
        urls.set(this, String(url));
        return open.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
        const url = urls.get(this) || '';
        if (wanted(url)) {
            this.addEventListener('load', () => {
                try {
                    const body = typeof this.response === 'string' ? this.response : JSON.stringify(this.response);
                    report(url, this.status, (name) => this.getResponseHeader(name), body);
                } catch { /* never get in X's way */ }
            });
        }
        return send.apply(this, arguments);
    };

    const fetch = window.fetch;
    window.fetch = function (input) {
        const answer = fetch.apply(this, arguments);
        const url = String(input?.url || input);
        if (wanted(url)) {
            answer.then(async (r) => {
                const copy = r.clone();
                report(url, r.status, (name) => r.headers.get(name), await copy.text());
            }).catch(() => {});
        }
        return answer;
    };
})();
