'use strict';

(() => {
    const read = async (key) => (await chrome.storage.local.get(key))[key];

    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
<style>
  :host { all: initial; position: fixed; top: 12px; right: 12px; z-index: 2147483000; color-scheme: dark; }
  * { box-sizing: border-box; font: 13px/1.4 "Segoe UI", system-ui, sans-serif; }
  [hidden] { display: none !important; }
  .box { width: 300px; max-height: calc(100vh - 24px); overflow: auto; padding: 14px; color: #e7e9ea; background: #16181c; border: 1px solid #2f3336; border-radius: 12px; box-shadow: 0 6px 24px #0008; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  h1 { margin: 0; font-size: 14px; font-weight: 600; }
  label { display: block; margin-top: 10px; color: #9aa0a6; }
  label.check { display: flex; gap: 8px; align-items: flex-start; color: #e7e9ea; }
  input:not([type=checkbox]) { width: 100%; margin-top: 3px; padding: 6px 8px; color: #e7e9ea; background: #000; border: 1px solid #3a3f44; border-radius: 6px; }
  button { padding: 7px 12px; color: #e7e9ea; background: #2a2e33; border: 1px solid #3a3f44; border-radius: 6px; cursor: pointer; }
  button:hover { background: #363b41; }
  button.main { background: #1d6fb8; border-color: #1d6fb8; font-weight: 600; }
  button.main:hover { background: #2580cf; }
  button.plain { padding: 2px 6px; background: none; border: 0; color: #9aa0a6; text-align: left; }
  button.plain:hover { color: #e7e9ea; }
  :focus-visible { outline: 2px solid #4aa3ee; outline-offset: 1px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  p { margin: 8px 0 0; }
  .dim { color: #9aa0a6; }
  .bad { color: #ff9b8f; }
  progress { width: 100%; height: 6px; margin-top: 10px; accent-color: #4aa3ee; }
  details { margin-top: 12px; border-top: 1px solid #2f3336; padding-top: 10px; }
  summary { cursor: pointer; color: #9aa0a6; }
  #runs { max-height: 220px; overflow: auto; margin: 0; padding: 0; list-style: none; }
  #runs li { margin-top: 10px; }
  #runs a { color: #6cb8f5; }
  .quick { display: flex; gap: 6px; margin-top: 8px; }
  .quick button { flex: 1; padding: 4px 4px; font-size: 12px; }
  .quick button:disabled, .row button:disabled { opacity: .5; cursor: default; }
  ${TS.calendarStyle}
  .pill { border-radius: 99px; background: #16181c; box-shadow: 0 2px 10px #0008; }
</style>
<button class="pill" id="open" hidden>Scraper</button>
<div class="box" id="box">
  <header><h1>Twitter Scraper</h1><button class="plain" id="close" aria-label="Minimize">Minimize</button></header>
  <div id="setup">
    <label>Account<input id="handle" placeholder="username" autocomplete="off" spellcheck="false"></label>
    <div id="calendar"></div>
    <div class="quick"><button id="month">Whole month</button></div>
    <label class="check"><input type="checkbox" id="threads" checked><span>Open posts to get all replies <span class="dim">(slower)</span></span></label>
    <label class="check"><input type="checkbox" id="new" checked><span>Only what's missing <span class="dim">(adds it to my note, where it belongs)</span></span></label>
    <div class="row"><button class="main" id="start">Start</button><button id="search">Search on X</button></div>
    <p class="bad" id="problem" hidden></p>
    <p class="bad" id="unread" hidden></p>
    <details id="history" open hidden>
      <summary>History</summary>
      <ul id="runs"></ul>
      <button class="plain" id="forget">Clear history</button>
    </details>
    <details>
      <summary>Options</summary>
      <label class="check"><input type="checkbox" id="mark"><span>Outline tweets on X that I have, and tell how many of their comments</span></label>
      <label class="check"><input type="checkbox" id="noReposts"><span>Hide reposts on X</span></label>
      <label>Most pages to open a day<input id="pageLimit" type="number" min="1" step="1"></label>
      <label>Folder of this account<input id="folder" autocomplete="off" spellcheck="false"></label>
      <label>Folder to save in<input id="output" autocomplete="off" spellcheck="false" placeholder="D:\\Archive\\twitter"></label>
      <p class="bad" id="outputProblem" hidden></p>
    </details>
  </div>
  <div id="run" hidden>
    <p id="what"></p>
    <progress id="bar" max="1"></progress>
    <p class="dim" id="count"></p>
    <p id="status"></p>
    <div class="row">
      <button id="pause">Pause</button><button class="main" id="resume">Resume</button>
      <button id="save">Save what's there</button><button id="discard">Discard</button>
    </div>
  </div>
  <div id="downloads" hidden>
    <p id="saving"></p>
    <p class="bad" id="failed" hidden></p>
    <div class="row" id="retryRow" hidden><button id="retry">Try failed files again</button></div>
  </div>
</div>`;
    const $ = (id) => root.getElementById(id);
    const show = (id, on) => { $(id).hidden = !on; };

    const nice = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' });
    const touched = new Set();

    const calendar = TS.calendar($('calendar'), (future) => { $('month').disabled = future; },
        (days) => chrome.storage.local.set({ days }));
    let handle = null;
    let there = null;     // what the output folder has of the account

    async function loadAccount(name) {
        handle = name;
        there = null;
        if (!touched.has('folder')) $('folder').value = '';
        show('unread', false);
        calendar.mark(new Map());
        if (!name) return;
        try {
            const found = await TS.ask({ type: 'look', handle: name });
            if (handle !== name) return;
            there = found;
            const ids = [...found.posts, ...found.old];
            const days = new Map();
            for (const id of ids) {
                const day = TS.dayOfPost(id);
                days.set(day, (days.get(day) || 0) + 1);
            }
            calendar.mark(days);
        } catch (e) {
            if (handle !== name) return;
            there = {};
            $('unread').textContent = `${e.message}.`;
            show('unread', true);
        }
        fill();
    }

    // X draws emoji as pictures, with the emoji itself as their description.
    function nameOnPage() {
        const el = document.querySelector('[data-testid="UserName"] [dir="ltr"], [data-testid="UserName"] [dir="auto"]');
        const text = (n) => n.nodeName === 'IMG' ? n.alt : n.childNodes.length ? [...n.childNodes].map(text).join('') : n.textContent;
        return el ? text(el).trim() : '';
    }

    // Fills in what the page tells, but never over what was typed.
    function fill() {
        if (!touched.has('folder') && !$('folder').value && handle && there) {
            const title = nameOnPage();
            const onProfile = TS.handleOf(location.href).toLowerCase() === handle.toLowerCase();
            $('folder').value = there.folder || (onProfile && title && !title.startsWith('@') ? TS.folderName(`${title} (@${handle})`) : '');
        }
    }

    function follow() {
        if ($('setup').hidden || touched.has('handle')) return fill();
        const here = TS.handleOf(location.href);
        if (here && here !== handle) {
            $('handle').value = here;
            loadAccount(here);
        } else fill();
    }

    function problem(text) {
        $('problem').textContent = text;
        show('problem', !!text);
    }

    function account() {
        const name = $('handle').value.trim().replace(/^@/, '');
        const ok = /^\w{1,15}$/.test(name);
        problem(ok ? '' : 'Enter a username of letters, digits and _.');
        return ok ? name : '';
    }

    const span = ({ from, to }) => ({ since: from, until: TS.dayAfter(to) });

    // Only opens the search, for all selected days at once.
    function search() {
        const name = account();
        if (!name) return;
        const days = calendar.get();
        if (!days.from) return problem('Choose days in the calendar first.');
        location.assign(TS.searchUrl(name, span(days)));
    }

    // Goes through the page that is open.
    async function start() {
        const name = account();
        if (!name) return;
        const options = {
            handle: name,
            folder: TS.folderName($('folder').value) || `@${name}`,
            withThreads: $('threads').checked,
            everything: !$('new').checked
        };
        const query = (href) => new URL(href).searchParams.get('q');
        const days = TS.daysOf(location.href);
        // A search for days of the account has them in the history.
        if (days && query(TS.searchUrl(name, span(days))) === query(location.href)) {
            Object.assign(options, { phase: 'search', spans: [span(days)], ...days });
        } else Object.assign(options, { phase: 'page', page: location.href });
        await chrome.storage.local.set({ choices: { threads: $('threads').checked, new: $('new').checked } });
        await TS.start(options);
    }

    const many = (n, thing) => `${n} ${thing}${n === 1 ? '' : 's'}`;

    function drawHistory(runs = []) {
        show('history', runs.length > 0);
        $('runs').replaceChildren(...runs.map((r) => {
            const line = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
            const what = line('div', `@${r.handle}: `);
            if (r.page) what.append(Object.assign(line('a', 'one page'), { href: r.page }));
            else what.append(r.from === r.to ? nice(r.from) : `${nice(r.from)} to ${nice(r.to)}`);
            const item = line('li', '');
            item.append(what, line('div', [
                r.conversations ? `${many(r.conversations, 'new conversation')}.` : '',
                r.added ? `${many(r.added, 'missing post')} added to ${many(r.notes, 'note')}.` : '',
                r.merged ? `${many(r.merged, 'old note')} merged into one. You can delete ${r.merged === 1 ? 'it' : 'them'}.` : '',
                r.files ? `${many(r.files, 'file')}.` : '',
                r.conversations || r.added || r.files || r.merged ? '' : 'Nothing was missing.',
                r.missing ? `${many(r.missing, 'unopened post')} may have more comments on X.` : '',
                r.unsure ? `${many(r.unsure, 'page')} may have more posts than X loaded.` : ''
            ].filter(Boolean).join(' ')), line('div', `${new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, ${many(r.count, 'post')} found`, 'dim'));
            return item;
        }));
    }

    function draw(job) {
        if (job?.state === 'done') job = null;      // from earlier versions
        show('setup', !job);
        show('run', !!job);
        if (!job) return;
        const { state, phase, at } = job;
        const all = phase === 'search' ? job.spans.length : phase === 'threads' ? job.threads.length : 0;
        $('what').textContent = phase === 'search' ? `@${job.handle}: ${job.spans[at].since} to ${at ? job.spans[at - 1].since : job.to} (${at + 1} of ${all})`
                : phase === 'threads' ? `@${job.handle}: replies of post ${at + 1} of ${all}` : `@${job.handle}: this page`;
        if (all) $('bar').value = at / all; else $('bar').removeAttribute('value');
        $('count').textContent = `${job.count} posts found`;
        $('status').textContent = job.status;
        show('pause', state === 'running');
        show('resume', state === 'paused');
        show('save', job.count > 0);
        show('discard', state === 'paused');
    }

    function drawDownloads(d) {
        const left = d ? d.queue.length + Object.keys(d.active).length : 0;
        show('downloads', !!d && (left > 0 || d.done > 0 || d.failed.length > 0));
        if (!d) return;
        $('saving').textContent = left ? `Downloading: ${d.done} done, ${left} to go` : `${d.done} files downloaded`;
        show('failed', d.failed.length > 0);
        $('failed').textContent = d.failed.length ? `${d.failed.length} failed. First: ${d.failed[0].file.split('/').pop()} (${d.failed[0].error})` : '';
        show('retryRow', d.failed.length > 0);
    }

    function drawUi(ui = {}) {
        host.style.display = ui.hidden ? 'none' : '';
        show('box', !ui.small);
        show('open', !!ui.small);
        $('mark').checked = ui.mark !== false;
        $('noReposts').checked = ui.noReposts === true;
    }

    const run = (work) => () => Promise.resolve(work()).catch((e) => problem(e.message));
    const small = (on) => async () => chrome.storage.local.set({ ui: { ...(await read('ui')), small: on } });
    $('close').onclick = small(true);
    $('open').onclick = small(false);
    $('start').onclick = run(start);
    $('search').onclick = run(search);
    $('pause').onclick = run(() => TS.pause());
    $('resume').onclick = run(() => TS.resume());
    $('save').onclick = run(() => TS.saveNow());
    $('discard').onclick = run(() => TS.discard());
    $('forget').onclick = run(() => chrome.storage.local.remove('history'));
    $('retry').onclick = run(() => TS.ask({ type: 'retry' }));
    $('mark').onchange = run(async () => chrome.storage.local.set({ ui: { ...(await read('ui')), mark: $('mark').checked } }));
    $('noReposts').onchange = run(async () => chrome.storage.local.set({ ui: { ...(await read('ui')), noReposts: $('noReposts').checked } }));
    // Keeps what was typed if it can't be used, so that it can be corrected.
    async function output(typed) {
        let text = '';
        try {
            const path = await TS.ask({ type: 'output', typed });
            $('output').value = $('output').title = path.replace(/\//g, '\\');
        } catch (e) {
            text = `${e.message}. Still saving in ${$('output').title}.`;
        }
        $('outputProblem').textContent = text;
        show('outputProblem', !!text);
    }
    $('output').onchange = () => output($('output').value);
    $('pageLimit').onchange = run(() => {
        const pageLimit = $('pageLimit').value = TS.readLimit($('pageLimit').value);
        return chrome.storage.local.set({ pageLimit });
    });
    $('month').onclick = () => calendar.wholeMonth();
    for (const id of ['handle', 'folder']) $(id).addEventListener('input', () => touched.add(id));
    $('handle').addEventListener('change', () => loadAccount($('handle').value.trim().replace(/^@/, '')));
    // X listens to keys everywhere, so typing here would trigger its shortcuts.
    for (const type of ['keydown', 'keypress', 'keyup']) host.addEventListener(type, (e) => e.stopPropagation());

    chrome.storage.onChanged.addListener((changes) => {
        if (changes.job) draw(changes.job.newValue);
        if (changes.downloads) drawDownloads(changes.downloads.newValue);
        if (changes.history) drawHistory(changes.history.newValue);
        if (changes.ui) drawUi(changes.ui.newValue);
        if (handle && changes.savedAt) loadAccount(handle);
    });

    (async () => {
        const { job, downloads, ui, choices, pageLimit, history, days } = await chrome.storage.local.get(['job', 'downloads', 'ui', 'choices', 'pageLimit', 'history', 'days']);
        if (days) calendar.restore(days);
        $('pageLimit').value = TS.readLimit(pageLimit);
        if (choices) {
            $('threads').checked = choices.threads;
            $('new').checked = choices.new;
        }
        draw(job);
        drawHistory(history);
        drawDownloads(downloads);
        drawUi(ui);
        await loadAccount('');
        output();
        const place = () => document.body.append(host);
        if (document.body) place(); else document.addEventListener('DOMContentLoaded', place, { once: true });
        setInterval(follow, 1000);
    })();
})();
