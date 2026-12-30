'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['parse', 'note', 'plan', 'pace', 'shelf', 'fix', 'merge']) require(`../src/${f}.js`);
const TS = globalThis.TS;

const user = (name) => ({ user_results: { result: { core: { screen_name: name, name }, avatar: { image_url: `https://pbs.twimg.com/profile_images/1/${name}Pic_normal.jpg` } } } });
const tweet = (id, name, text, more = {}, legacy = {}) => ({
    __typename: 'Tweet', rest_id: id, core: user(name), ...more,
    legacy: { full_text: text, created_at: `Mon Sep 01 00:${id.padStart(2, '0')}:00 +0000 2025`, lang: 'ja', display_text_range: [0, 999], ...legacy }
});
const page = (...tweets) => ({ instructions: [{ type: 'TimelineAddEntries', entries: tweets.map((result) => ({ content: { itemContent: { tweet_results: { result } } } })) }] });
const read = (...tweets) => TS.readTimeline(page(...tweets)).posts;
const video = { type: 'video', url: 'https://t.co/m', video_info: { variants: [
    { content_type: 'application/x-mpegURL', url: 'https://v/pl/x.m3u8' },
    { content_type: 'video/mp4', bitrate: 5, url: 'https://v/vid/low.mp4?tag=1' },
    { content_type: 'video/mp4', bitrate: 9, url: 'https://v/vid/high.mp4?tag=1' }] } };

test('takes the best video, the original photo, and no link to them in the text', () => {
    const photo = { type: 'photo', url: 'https://t.co/m', media_url_https: 'https://pbs.twimg.com/media/Ab_c.png' };
    const [p] = read(tweet('1', 'me', 'a &amp; b https://t.co/m', {}, { extended_entities: { media: [video, photo] } }));
    assert.equal(p.text, 'a & b');
    assert.deepEqual(p.media.map((m) => m.file), ['high.mp4', 'Ab_c.png']);
    assert.equal(p.media[1].url, 'https://pbs.twimg.com/media/Ab_c?format=png&name=orig');
});

test('names voice posts like before', () => {
    const [p] = read(tweet('7', 'me', '', { voiceInfo: {} }, { extended_entities: { media: [video] } }));
    assert.equal(p.media[0].file, 'voice_7.m4a');
});

test('reads posts behind a warning, long posts, and leaves out ads and reposts', () => {
    const { __typename, ...inner } = tweet('1', 'me', 'x');
    const long = tweet('2', 'me', 'short…', { note_tweet: { note_tweet_results: { result: { text: 'the whole text' } } } });
    const posts = read({ __typename: 'TweetWithVisibilityResults', tweet: inner }, long, tweet('3', 'me', 'RT', {}, { retweeted_status_result: { result: tweet('4', 'you', 'theirs') } }));
    assert.deepEqual(posts.map((p) => p.text), ['x', 'the whole text']);
    assert.equal(TS.readTimeline({ promotedMetadata: {}, a: tweet('5', 'ad', 'buy') }).posts.length, 0);
});

test('cuts the @names that a reply starts with, counting emoji as one', () => {
    const [p] = read(tweet('2', 'me', '@you 🫀 hi', {}, { display_text_range: [5, 9], in_reply_to_status_id_str: '1' }));
    assert.equal(p.text, '🫀 hi');
});

test('reads the newer site', () => {
    const [p] = read({ __typename: 'Tweet', rest_id: '9', core: user('me'), legacy: { lang: 'ja' },
        details: { full_text: 'hey https://t.co/m', created_at_ms: 5, display_text_range: [0, 3] },
        media_entities2: [{ ...video, url: undefined }] });
    assert.equal(p.text, 'hey');
    assert.equal(p.at, 5);
    assert.equal(p.media[0].file, 'high.mp4');
});

test('knows when a timeline ends', () => {
    assert.equal(TS.readTimeline({ instructions: [{ type: 'TimelineTerminateTimeline', direction: 'Top' }] }).ended, false);
    assert.equal(TS.readTimeline({ instructions: [{ type: 'TimelineTerminateTimeline', direction: 'Bottom' }] }).ended, true);
});

test('keeps the original text when X adds a translation', () => {
    const [p] = read(tweet('1', 'me', 'あ', { grok_translated_post_with_availability: { is_available: true, data: { translation: 'a' } } }));
    assert.equal(p.text, 'あ');
});

test('writes conversations with replies below, newest first', () => {
    const posts = read(
        tweet('1', 'me_x', 'first #tag\n\n#only', {}, { extended_entities: { media: [video] } }),
        tweet('2', 'you', 'reply', {}, { in_reply_to_status_id_str: '1' }),
        tweet('3', 'me_x', 'answer', {}, { in_reply_to_status_id_str: '2' }),
        tweet('4', 'you', 'deeper', {}, { in_reply_to_status_id_str: '3' }),
        tweet('5', 'me_x', 'see https://t.co/l', {}, { entities: { urls: [{ url: 'https://t.co/l', expanded_url: 'https://a.b/c_d' }] } }),
        tweet('6', 'you', 'not about me')
    );
    const list = TS.conversations(posts, 'ME_X');
    assert.equal(TS.writeNote(list), `![[avatar_me_x_me_xPic_200x200.jpg|18]]**@me\\_x** [Sep 01 2025 00:05 UTC](https://x.com/i/web/status/5)
see (https://a.b/c_d)

![[avatar_me_x_me_xPic_200x200.jpg|18]]**@me\\_x** [Sep 01 2025 00:01 UTC](https://x.com/i/web/status/1)
first #tag
![[high.mp4|vid-20]]
#only
	![[avatar_you_youPic_200x200.jpg|18]]**@you** [Sep 01 2025 00:02 UTC]
	reply
		![[avatar_me_x_me_xPic_200x200.jpg|18]]**@me\\_x** [Sep 01 2025 00:03 UTC]
		answer
		![[avatar_you_youPic_200x200.jpg|18]]**@you** [Sep 01 2025 00:04 UTC]
		deeper
`);
    assert.deepEqual(TS.filesOf(list).map((f) => f.file), ['avatar_me_x_me_xPic_200x200.jpg', 'high.mp4', 'avatar_you_youPic_200x200.jpg']);
});

test('writes polls and quotes', () => {
    const b = (key, v) => ({ key, value: { string_value: v } });
    const poll = { legacy: { name: 'poll2choice_text_only', binding_values: [b('choice1_label', 'A'), b('choice1_count', '1'), b('choice2_label', 'B'), b('choice2_count', '2'), { key: 'counts_are_final', value: { boolean_value: true } }] } };
    const note = TS.writeNote(TS.conversations(read(tweet('2', 'me', 'vote', { card: poll, quoted_status_result: { result: tweet('1', 'you', 'old') } })), 'me'));
    assert.match(note, /Poll: 3 votes · Final results\n- A — 33\.3%\n- B — 66\.7%\n> \[!Quote\]-\n> .*\*\*@you\*\* .*status\/1\)\n> old\n/);
});

test('knows the day after', () => {
    assert.equal(TS.dayAfter('2026-12-31'), '2027-01-01');
    assert.equal(TS.dayAfter('2028-02-28'), '2028-02-29');
});

test('finds the account of a page', () => {
    assert.equal(TS.handleOf('https://x.com/Some_One/media'), 'Some_One');
    assert.equal(TS.handleOf(TS.searchUrl('Some_One', { since: '2025-01-01', until: '2025-02-01' })), 'Some_One');
    assert.equal(TS.handleOf('https://x.com/home'), '');
});

test('opens posts with replies that are missing, and replies to a post that is missing', () => {
    const posts = read(
        tweet('1', 'me', 'a', {}, { reply_count: 1 }), tweet('2', 'you', 'b', {}, { in_reply_to_status_id_str: '1' }),
        tweet('3', 'me', 'c', {}, { reply_count: 2 }), tweet('4', 'me', 'd', {}, { in_reply_to_status_id_str: '99' }));
    assert.deepEqual(TS.openThreads(posts, 'me'), ['4', '3']);
});

test('opens a reply of the account that someone answered, after the post it belongs to', () => {
    const c = { conversation_id_str: '1' };
    const posts = read(
        tweet('1', 'me', 'a', {}, { ...c, reply_count: 2 }), tweet('2', 'you', 'b', {}, { ...c, in_reply_to_status_id_str: '1' }),
        tweet('3', 'me', 'c', {}, { ...c, in_reply_to_status_id_str: '2', reply_count: 1 }));
    assert.deepEqual(TS.openThreads(posts, 'me'), ['1', '3']);
    const more = read(tweet('4', 'you', 'd', {}, { ...c, in_reply_to_status_id_str: '3' }), tweet('5', 'you', 'e', {}, { ...c, in_reply_to_status_id_str: '1' }));
    assert.deepEqual(TS.openThreads([...posts, ...more], 'me'), []);
});

test('makes names that Windows takes', () => {
    assert.equal(TS.folderName('あやめ@心臓🫀 / x: (@me).'), 'あやめ@心臓🫀 _ x_ (@me)');
});

test('reads a folder as Chrome shows it', () => {
    const html = `<script>start("C:\\x\\");</script>
<script>addRow("..","..",1,0,"0 B",1,"");</script>
<script>addRow("心臓🫀 \\"a\\" (@me)","%E5",1,0,"0 B",1,"1/1/26");</script>
<script>addRow("a.mp4","a.mp4",0,5,"5 B",1,"1/1/26");</script>`;
    assert.deepEqual(TS.readListing(html), [{ name: '心臓🫀 "a" (@me)', folder: true }, { name: 'a.mp4', folder: false }]);
    assert.equal(TS.fileUrl('C:\\Down loads\\a#b%.md'), 'file:///C:/Down%20loads/a%23b%25.md');
    assert.equal(TS.fileUrl('D://'), 'file:///D:/');
});

test('finds the folder of an account by its @name only', () => {
    const folders = ['x (@me_2)', 'フェチ @Me', '@you'];
    assert.equal(TS.folderFor('me', folders), 'フェチ @Me');
    assert.equal(TS.folderFor('yo', folders), '');
});

test('takes posts from a note, but not quoted ones', () => {
    const posts = read(tweet('2', 'me', 'a', { quoted_status_result: { result: tweet('1', 'you', 'q') } }));
    assert.deepEqual(TS.noteIds('intro\n' + TS.writeNote(TS.conversations(posts, 'me'))), ['2']);
});

test('keeps a status, and refuses a broken one', () => {
    assert.deepEqual(TS.readStatus(TS.writeStatus('me', ['9', '10', '9'])), ['10', '9']);
    assert.throws(() => TS.readStatus('{}'));
    assert.throws(() => TS.readStatus('{"posts": ['));
});

test('searches exact local days, and knows the day of a post', () => {
    const q = new URL(TS.searchUrl('me', { since: '2025-09-01', until: '2025-10-01' })).searchParams.get('q');
    const at = (y, m, d) => new Date(y, m - 1, d) / 1000;
    assert.equal(q, `(from:me) since_time:${at(2025, 9, 1)} until_time:${at(2025, 10, 1)}`);
    // 2136500462115557596 was made on Dec 25 2026 at 16:32 UTC.
    assert.equal(TS.dayOfPost('2136500462115557596'), TS.localDay(new Date('2026-12-25T16:32:59Z')));
});

test('takes any folder to save in', () => {
    const read = (typed) => TS.readOutput(typed, 'C:/Users/me/Downloads');
    assert.deepEqual(read('"D:\\My notes\\twitter\\"'), { name: '', path: 'D:/My notes/twitter' });
    assert.deepEqual(read('D:\\'), { name: '', path: 'D:/' });
    assert.deepEqual(read('c:\\users\\me\\downloads\\a\\b'), { name: 'a/b', path: '' });
    assert.deepEqual(read('C:\\Users\\me\\Downloads2'), { name: '', path: 'C:/Users/me/Downloads2' });
    assert.deepEqual(read('twitter'), { name: 'twitter', path: '' });
    assert.deepEqual(read(''), { name: 'twitter', path: '' });
    assert.throws(() => read('C:\\Users\\me\\Downloads'));
});

test('rests before X runs out of requests', () => {
    assert.equal(TS.restUntil({ remaining: 6, limit: 50, reset: 100 }), 0);
    assert.equal(TS.restUntil({ remaining: 5, limit: 50, reset: 100 }), 105000);
    assert.equal(TS.restUntil({ remaining: 0, limit: null, reset: 100 }), 105000);
    assert.equal(TS.restUntil({ remaining: null, limit: null, reset: 100 }), 0);
});

test('waits longer for each limit, then stops, and forgets old ones', () => {
    const min = 60e3;
    const now = 1e12;
    const reset = now / 1000 + 600;
    let limits;
    const waits = [1, 2, 3, 4].map(() => {
        const r = TS.afterLimit(limits, now, reset);
        limits = r.limits;
        return r.until && (r.until - now) / min;
    });
    assert.deepEqual(waits, [11, 25, 55, 0]);
    assert.equal(TS.afterLimit(limits, now + 361 * min, 0).until, now + (361 + 16) * min);
});

test('counts pages by day, and takes only a sensible limit', () => {
    assert.equal(TS.pagesOn({ day: '2026-01-01', count: 7 }, '2026-01-01'), 7);
    assert.equal(TS.pagesOn({ day: '2026-01-01', count: 7 }, '2026-01-02'), 0);
    assert.equal(TS.pagesOn(undefined, '2026-01-02'), 0);
    assert.equal(TS.readLimit('50'), 50);
    for (const bad of [undefined, '', '0', '-1', '1.5', 'x']) assert.equal(TS.readLimit(bad), 200);
    assert.equal(TS.restAfter(25), 120000);
    assert.ok(TS.restAfter(26) <= 10000);
});

test('counts the replies that a note has', () => {
    const reply = (to) => ({ in_reply_to_status_id_str: to });
    const list = (...tweets) => TS.readNote(TS.writeNote(TS.conversations(read(...tweets), 'me_x')));
    const plain = list(tweet('1', 'me_x', 'a'), tweet('2', 'me_x', 'b', {}, reply('1')), tweet('3', 'you', 'c', {}, reply('1')),
        tweet('4', 'me_x', 'd', {}, reply('3')), tweet('5', 'x', 'e', {}, reply('1')), tweet('6', 'me_x', 'f', {}, reply('5')), tweet('7', 'x', 'g', {}, reply('6')),
        tweet('8', 'me_x', 'h'));
    assert.deepEqual(plain.map((p) => [p.id || p.key, p.got]), [
        ['8', [0, 0]], ['1', [3, 3]], ['me_x Sep 01 2025 00:02 UTC', [0, 0]], ['you Sep 01 2025 00:03 UTC', [1, 1]], ['me_x Sep 01 2025 00:04 UTC', [0, 0]],
        ['x Sep 01 2025 00:05 UTC', [1, 2]], ['me_x Sep 01 2025 00:06 UTC', [0, 1]], ['x Sep 01 2025 00:07 UTC', [0, 0]]]);
    const quoting = list(tweet('2', 'me_x', 'a', { quoted_status_result: { result: tweet('1', 'you', 'q') } }),
        tweet('3', 'you', 'b', {}, reply('2')), tweet('4', 'me_x', 'c', {}, reply('3')), tweet('5', 'you', 'd', {}, reply('2')));
    assert.deepEqual(quoting.map((p) => p.got[1]), [2, 1, 0, 0]);
    assert.equal(TS.readNote('**@me** [Dec 08 2025 11:03 UTC](https://x.com/me/status/1)\na\n\t**@me** [Dec 08 2025 11:15 UTC]\n\tb')[0].got, undefined);
});

const re = (to, more = {}) => ({ in_reply_to_status_id_str: to, conversation_id_str: '1', ...more });
const fix = (text, posts, known = () => false) => {
    const list = TS.conversations(posts, 'me');
    const plan = TS.planSave([{ file: 'a.md', text }], list, 'me', known);
    return { ...plan, text: plan.fixes.reduce((s, f) => TS.fixNote(s, f.list, new Set(f.add)), text) };
};

test('adds missing replies where they belong, and only once', () => {
    for (const top of [{}, { quoted_status_result: { result: tweet('20', 'q', 'quoted') } }]) {
        const all = read(tweet('1', 'me', 'top', top), tweet('2', 'you', 'b', {}, re('1')), tweet('3', 'me', 'c', {}, re('2')), tweet('4', 'x', 'd', {}, re('3')),
            tweet('5', 'x', 'e', {}, re('1')), tweet('6', 'me', 'f', {}, re('5')), tweet('7', 'you', 'g', {}, re('1')));
        const whole = TS.writeNote(TS.conversations(all, 'me'));
        for (let gone = 0; gone < 64; gone++) {
            // Without a post, what is below it isn't there either.
            const left = all.filter((p) => { for (let q = p; q; q = all.find((o) => o.id === q.replyTo)) if (q.id !== '1' && gone >> (q.id - 2) & 1) return false; return true; });
            const r = fix(TS.writeNote(TS.conversations(left, 'me')), all);
            assert.equal(r.text, whole, `without ${gone}`);
            assert.equal(r.fresh.length, 0);
            assert.equal(fix(r.text, all).fixes.length, 0);
        }
    }
});

test('keeps edits, translations and other names, and adds no doubles', () => {
    const all = read(tweet('1', 'me', 'top'), tweet('2', 'new_name', 'b', {}, re('1')), tweet('3', 'you', 'c', {}, re('1')), tweet('4', 'x', 'd', {}, re('1')));
    const text = '# Mine\r\n\r\n**@me** [Sep 01, 2025 00:01 UTC](https://x.com/i/web/status/1)\r\ntranslated\r\n\t**@old** [Sep 01 2025 00:02 UTC]\r\n\tb!\r\n\t**@you** [Sep 01 2025 00:03 UTC]\r\n\tother words\r\n\r\nmy own words\r\n';
    const r = fix(text, all);
    assert.deepEqual(r.fixes[0].add, ['4']);
    assert.equal(r.text, text.replace('other words\r\n', (s) => `${s}\t${TS.postLines(all[3]).join('\r\n\t')}\r\n`));
});

test('tells posts of the same minute apart by their text', () => {
    const at = { created_at: 'Mon Sep 01 00:02:00 +0000 2025' };
    const all = read(tweet('1', 'me', 'top'), tweet('2', 'me', 'b', {}, re('1', at)), tweet('3', 'me', 'c', {}, re('1', at)));
    assert.deepEqual(fix(TS.writeNote(TS.conversations([all[0], all[2]], 'me')), all).fixes[0].add, ['2']);
});

test('tells what no note has, and files only if a note shows them', () => {
    const all = read(tweet('1', 'me', 'a', {}, { extended_entities: { media: [video] } }), tweet('8', 'me', 'new'), tweet('9', 'me', 'known'));
    const r = fix(TS.writeNote(TS.conversations([all[0]], 'me')).replace('me_mePic', 'me_older'), all, (p) => p.id === '9');
    assert.deepEqual(r.fresh.map((c) => c[0].post.id), ['8']);
    assert.deepEqual(r.files.map((f) => f.file), ['high.mp4']);
});

test('opens a post again only if X may have more', () => {
    const [p] = read(tweet('1', 'me', 'a', {}, { reply_count: 3 }));
    assert.equal(TS.lacksReplies(p, { replies: { 1: [2, 2] } }), true);
    assert.equal(TS.lacksReplies(p, { replies: { 1: [1, 3] } }), false);
    assert.equal(TS.lacksReplies(p, { replies: { 1: [2, 2] }, checked: { 1: 3 } }), false);
    assert.equal(TS.lacksReplies(p, { replies: { 1: null } }), false);
    assert.equal(TS.lacksReplies(p, { replies: { 'me Sep 01 2025 00:01 UTC': [0, 0] } }), true);
    assert.deepEqual(TS.readChecked(TS.writeStatus('me', ['1'], { 1: 3 })), { 1: 3 });
});

test('names a reply in a note like its post on X', () => {
    assert.equal(TS.postKey('AkikoAtakodo', TS.noteTime(TS.timeOfPost('2135607893315690739'))), 'akikoatakodo Dec 23 2026 05:26 UTC');
});

test('tells posts of a thread apart that were posted in the same minute', () => {
    const ids = ['2127370709987180895', '2127370720061821304', '2127370732325970286', '2127370740000000000'];
    const at = { created_at: 'Mon Nov 30 11:54:00 +0000 2026' };
    const post = (i, to) => tweet(ids[i], 'me', 'part ' + i, {}, { ...at, conversation_id_str: ids[0], in_reply_to_status_id_str: ids[to] });
    const note = (...posts) => TS.writeNote(TS.conversations(read(...posts), 'me'));
    const got = (...args) => TS.readNote(...args).map((p) => [ids.indexOf(p.id), p.got]);
    const three = note(post(0), post(1, 0), post(2, 1));
    assert.deepEqual(got(three), [[0, [1, 1]], [-1, null], [-1, null]]);
    assert.deepEqual(got(three, ids.slice(0, 3)), [[0, [1, 1]], [1, [1, 1]], [2, [0, 0]]]);
    // One that is known but not in the note could be any of them.
    assert.equal(got(three, ids)[1][0], -1);
    const four = note(post(0), post(1, 0), post(2, 1), post(3, 2));
    assert.deepEqual(got(four, ids), [[0, [1, 1]], [1, [1, 2]], [2, [0, 1]], [3, [0, 0]]]);
    const parents = { [ids[1]]: ids[0], [ids[2]]: ids[1], [ids[3]]: ids[2] };
    assert.deepEqual(got(four, ids, parents), [[0, [1, 1]], [1, [1, 1]], [2, [1, 1]], [3, [0, 0]]]);
    assert.deepEqual(TS.readParents(TS.writeStatus('me', ids, {}, parents)), parents);
});

test('reads the days back from the search that it opens', () => {
    assert.deepEqual(TS.daysOf(TS.searchUrl('me', { since: '2026-11-01', until: '2026-12-01' })), { from: '2026-11-01', to: '2026-11-30' });
    assert.equal(TS.daysOf('https://x.com/me'), null);
    assert.equal(TS.daysOf('https://x.com/search?q=from%3Ame'), null);
});

test('adds new conversations to a note by date, and only once', () => {
    const all = read(tweet('1', 'me', 'a'), tweet('2', 'me', 'b', { quoted_status_result: { result: tweet('20', 'q', 'quoted') } }), tweet('3', 'you', 'c', {}, re('2')),
        tweet('4', 'me', 'd'), tweet('5', 'me', 'e'), tweet('6', 'me', 'f'));
    const list = TS.conversations(all, 'me');
    const whole = TS.writeNote(list);
    for (let has = 0; has < 1 << list.length; has++) {
        const text = TS.writeNote(list.filter((_, i) => has >> i & 1));
        assert.equal(TS.addNew(text, list), whole, `with ${has}`);
        assert.equal(TS.addNew(text.replaceAll('\n', '\r\n'), list).replaceAll('\r\n', '\n'), whole);
    }
    assert.equal(TS.addNew(whole, list), whole);
});

test('keeps what was written by hand around new conversations', () => {
    const list = TS.conversations(read(tweet('1', 'me', 'a'), tweet('2', 'me', 'b'), tweet('3', 'me', 'c'), tweet('4', 'me', 'd')), 'me');
    const [d, c, b, a] = list.map((x) => TS.writeNote([x]));
    assert.equal(TS.addNew(`# Mine\r\n${c}\nmy words\n${b}\nthe end`.replace(/\r?\n/g, '\r\n'), list),
        `# Mine\n\n${d}\n${c}\nmy words\n${b}\nthe end\n\n${a}`.replaceAll('\n', '\r\n'));
});

test('goes on with the note of the account, or the only one', () => {
    const note = (file) => ({ file, text: '**@me** [Sep 01 2025 00:01 UTC](https://x.com/i/web/status/1)\na\n' });
    assert.equal(TS.noteFor('me', []), '@me.md');
    assert.equal(TS.noteFor('me', [note('b.md'), note('@Me.md')]), '@Me.md');
    assert.equal(TS.noteFor('me', [note('old.md'), note('more/x.md'), { file: 'ideas.md', text: 'mine' }]), 'old.md');
    assert.equal(TS.noteFor('me', [note('a.md'), note('b.md')]), '@me.md');
});

test('joins the notes of earlier runs, and puts split conversations back together', () => {
    // Ids that tell the time, as real ones do.
    const at = (i) => 1756684800000 + i * 60e3;
    const id = (i) => String(BigInt(at(i) - 1288834974657) << 22n);
    const post = (i, to, more) => tweet(id(i), 'me', `part ${i}`, more, { created_at: new Date(at(i)).toUTCString(), in_reply_to_status_id_str: to && id(to) });
    for (const top of [{}, { quoted_status_result: { result: tweet('20', 'q', 'quoted') } }]) {
        const all = read(post(1, 0, top), post(2, 1), post(3, 2, top), post(4, 1), post(5), post(6));
        const pick = (...is) => TS.writeNote(TS.conversations(all.filter((p) => is.some((i) => id(i) === p.id)), 'me'));
        const parents = Object.fromEntries(all.filter((p) => p.replyTo).map((p) => [p.id, p.replyTo]));
        const ids = all.map((p) => p.id);
        const whole = pick(1, 2, 3, 4, 5, 6);
        const splits = [[[1, 2, 3, 4], [5], [6]], [[1, 2], [3, 6], [4, 5]], [[3], [2, 3], [1, 5], [4, 6]], [[1, 4, 6], [1, 2, 3, 5]], [[2, 3, 6], [1, 2, 4, 5]]];
        for (const split of splits) {
            const notes = split.map((s) => pick(...s));
            assert.equal(TS.mergeNotes('', notes, ids, parents), whole, JSON.stringify(split));
            assert.equal(TS.mergeNotes(whole, notes, ids, parents), whole);
        }
        assert.equal(TS.mergeNotes(`# Mine\r\n\r\n${pick(5)}\r\nmy words\r\n`.replace(/\r?\n/g, '\r\n'), [pick(1), pick(6)], ids, parents),
            `# Mine\n\n${pick(6)}\n${pick(5)}\nmy words\n\n${pick(1)}`.replaceAll('\n', '\r\n'));
    }
});

test('joins only notes that a run wrote, and each once', () => {
    const text = '**@me** [Sep 01 2025 00:01 UTC](https://x.com/i/web/status/1)\na\n';
    const files = ['@me 2025-01-01 to 2025-02-01.md', '@Me 2025-01-01.md', '@me 2025-01-01 (1).md', '@me.md', '@me En.md', 'old/@me 2025-01-01.md', '@me_2 2025-01-01.md'];
    const names = (merged) => TS.notesToMerge('me', files.map((file) => ({ file, text })), merged).map((n) => files.indexOf(n.file));
    assert.deepEqual(names({}), [0, 1, 2]);
    assert.deepEqual(names({ [files[0]]: text.length, [files[1]]: 5 }), [1, 2]);
    assert.deepEqual(TS.notesToMerge('me', [{ file: files[1], text: `# Mine\n${text}` }], {}), []);
    assert.deepEqual(TS.readMerged(TS.writeStatus('me', ['1'], {}, {}, { a: 1 })), { a: 1 });
});
