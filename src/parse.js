'use strict';

// Turns what X sends into plain posts. No page and no browser needed.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

    // links: [t.co address, real address], where '' means that it only points to media or a quote.
    function cleanText(text, links) {
        let s = String(text || '');
        for (const [short, real] of links) if (short) s = s.split(short).join(real);
        return decode(s).replace(/[ \t]+$/gm, '').trim();
    }

    const fileOf = (url) => {
        try { return new URL(url).pathname.split('/').pop(); } catch { return ''; }
    };

    function readMedia(list, id, voice) {
        const out = [];
        for (const m of list || []) {
            const best = (m.video_info?.variants || [])
                .filter((v) => v.content_type === 'video/mp4' && v.url)
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
            if (best) {
                out.push(voice
                    ? { kind: 'voice', url: best.url, file: `voice_${id}${out.length ? `_${out.length + 1}` : ''}.m4a` }
                    : { kind: 'video', url: best.url, file: fileOf(best.url) });
            } else if (m.type === 'photo' && m.media_url_https) {
                const file = fileOf(m.media_url_https);
                const dot = file.lastIndexOf('.');
                const base = m.media_url_https.slice(0, m.media_url_https.lastIndexOf('.'));
                out.push({ kind: 'photo', url: `${base}?format=${file.slice(dot + 1)}&name=orig`, file });
            }
        }
        return out;
    }

    function readPoll(card) {
        const name = card?.legacy?.name || card?.name || '';
        if (!/poll\dchoice/.test(name)) return null;
        const raw = card.legacy?.binding_values || card.binding_values || [];
        const v = {};
        for (const b of raw) v[b.key] = b.value?.string_value ?? b.value?.boolean_value;
        const options = [];
        for (let i = 1; v[`choice${i}_label`] !== undefined; i++) {
            options.push({ label: v[`choice${i}_label`], votes: Number(v[`choice${i}_count`]) || 0 });
        }
        const final = v.counts_are_final === true || v.counts_are_final === 'true';
        return options.length ? { options, final } : null;
    }

    function readAvatar(url, handle) {
        if (!url) return null;
        if (/default_profile/.test(url)) {
            return { url: url.replace(/_(normal|bigger|mini)\./, '_200x200.'), file: 'avatar_default_profile_200x200.png' };
        }
        const big = url.replace(/(?:_(?:normal|bigger|mini|x96|400x400|200x200|reasonably_small))?(\.\w+)$/, '_200x200$1');
        return { url: big, file: `avatar_${handle}_${fileOf(big).replace(/\.jpeg$/, '.jpg')}` };
    }

    const isTweet = (n) => !!(n.rest_id && n.core?.user_results && (n.legacy || n.details));
    const unwrap = (n) => n?.tweet && !isTweet(n) ? n.tweet : n;

    // X has two versions of its site. The one for signed-in people keeps most things in
    // `legacy`, the newer one in `details` and `media_entities2`.
    function readTweet(n, withQuote = true) {
        const legacy = n.legacy || {};
        const details = n.details || {};
        const user = n.core.user_results.result;
        const handle = user?.core?.screen_name || user?.legacy?.screen_name;
        if (!handle) return null;

        const note = n.note_tweet?.note_tweet_results?.result;
        const mediaList = legacy.extended_entities?.media || n.media_entities2 || legacy.entities?.media || [];
        const links = [
            ...(legacy.entities?.urls || n.url_entities || []),
            ...(note?.entity_set?.urls || [])
        ].map((u) => [u.url, u.expanded_url || u.display_url || '']);
        for (const m of mediaList) links.push([m.url, '']);
        const quoteLink = legacy.quoted_status_permalink;
        if (quoteLink) {
            links.unshift([quoteLink.url, '']);
            for (const l of links) if (l[1] && l[1] === quoteLink.expanded) l[1] = '';
        }

        // The range leaves out the @names that a reply starts with. It counts characters, not UTF-16 units.
        const short = legacy.full_text ?? details.full_text ?? '';
        const [start] = legacy.display_text_range || details.display_text_range || [0];
        let raw = [...(note?.text || short)].slice(start).join('');
        // The newer site doesn't tell which link stands for the media, but it is always the last.
        if (mediaList.length && !mediaList[0].url) raw = raw.replace(/\s*https:\/\/t\.co\/\w+$/, '');

        const quoted = unwrap(n.quoted_status_result?.result || n.quoted_tweet_results?.result);
        return {
            id: n.rest_id,
            at: details.created_at_ms || Date.parse(legacy.created_at) || 0,
            handle,
            name: user.core?.name || user.legacy?.name || handle,
            avatar: readAvatar(user.avatar?.image_url || user.legacy?.profile_image_url_https, handle),
            text: cleanText(raw, links),
            replyTo: legacy.in_reply_to_status_id_str || n.reply_to_results?.rest_id || '',
            conversation: legacy.conversation_id_str || n.rest_id,
            replies: legacy.reply_count ?? n.counts?.reply_count ?? 0,
            media: readMedia(mediaList, n.rest_id, !!n.voiceInfo),
            poll: readPoll(n.card),
            quote: withQuote && quoted && isTweet(quoted) ? readTweet(quoted, false) : null
        };
    }

    // All posts in one answer of X, without ads and reposts. `ended` means nothing comes after it.
    function readTimeline(json) {
        const posts = [];
        let ended = false;
        (function visit(n) {
            if (!n || typeof n !== 'object') return;
            if (Array.isArray(n)) return n.forEach(visit);
            if (n.promotedMetadata || n.promoted_metadata) return;
            if (n.type === 'TimelineTerminateTimeline' && n.direction !== 'Top') ended = true;
            if (isTweet(n)) {
                if (n.legacy?.retweeted_status_result || n.repost_results || n.retweeted_status_result) return;
                const post = readTweet(n);
                if (post) posts.push(post);
                return;
            }
            Object.values(n).forEach(visit);
        })(json);
        return { posts, ended };
    }

    // The same post comes several times, sometimes with less. Keep what was there.
    function mergePost(old, now) {
        if (!old) return now;
        return { ...now, quote: now.quote || old.quote, poll: now.poll || old.poll, media: now.media.length ? now.media : old.media };
    }

    Object.assign(TS, { readTimeline, mergePost });
})();
