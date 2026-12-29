'use strict';

// Runs inside the page. Hands a copy of the timelines that X loads to run.js.
// It sends nothing anywhere and changes nothing.
(() => {
    const TIMELINE = /\/graphql\/[^/]+\/(\w*Timeline|\w*Tweets\w*|TweetDetail|TweetResult\w*)(?:\?|$)/;
    const wanted = (url) => TIMELINE.test(url);

    const report = (url, status, reset, body) => window.postMessage({
        from: 'twitter-scraper-hook',
        op: url.match(TIMELINE)[1],
        status, reset: Number(reset) || 0, body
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
                    report(url, this.status, this.getResponseHeader('x-rate-limit-reset'), body);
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
                report(url, r.status, r.headers.get('x-rate-limit-reset'), await copy.text());
            }).catch(() => {});
        }
        return answer;
    };
})();
