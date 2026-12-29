'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['parse', 'note', 'plan', 'shelf']) require(`../src/${f}.js`);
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

test('splits dates without gaps, newest first', () => {
    assert.deepEqual(TS.spans('2025-08-10', '2025-10-31', 'month'), [
        { since: '2025-10-01', until: '2025-11-01' }, { since: '2025-09-01', until: '2025-10-01' }, { since: '2025-08-10', until: '2025-09-01' }]);
    for (const step of ['week', 'month', 'quarter']) {
        const s = TS.spans('2020-06-10', '2026-12-31', step);
        assert.equal(s[0].until, '2027-01-01');
        assert.equal(s.at(-1).since, '2020-06-10');
        for (let i = 1; i < s.length; i++) assert.equal(s[i].until, s[i - 1].since);
    }
    assert.deepEqual(TS.spans('2025-02-02', '2025-01-01', 'month'), []);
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
