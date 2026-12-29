'use strict';

(() => {
    const read = async (key) => (await chrome.storage.local.get(key))[key];
    const today = () => new Date().toISOString().slice(0, 10);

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
  input:not([type=checkbox]), select { width: 100%; margin-top: 3px; padding: 6px 8px; color: #e7e9ea; background: #000; border: 1px solid #3a3f44; border-radius: 6px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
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
  .pill { border-radius: 99px; background: #16181c; box-shadow: 0 2px 10px #0008; }
</style>
<button class="pill" id="open" hidden>Scraper</button>
<div class="box" id="box">
  <header><h1>Twitter Scraper</h1><button class="plain" id="close" aria-label="Minimize">Minimize</button></header>
  <div id="setup">
    <label>Account<input id="handle" placeholder="username" autocomplete="off" spellcheck="false"></label>
    <div class="two">
      <label>From<input id="from" type="date"></label>
      <label>To<input id="to" type="date"></label>
    </div>
    <label>Search one<select id="step"><option value="week">week at a time</option><option value="month" selected>month at a time</option><option value="quarter">quarter at a time</option></select></label>
    <label>Save in Downloads\\twitter\\<input id="folder" autocomplete="off" spellcheck="false"></label>
    <label class="check"><input type="checkbox" id="threads" checked><span>Open posts to get all replies <span class="dim">(slower)</span></span></label>
    <label class="check"><input type="checkbox" id="new" checked><span>Only what I don't have yet</span></label>
    <div class="row"><button class="main" id="start">Start</button><button id="page">Only this page</button></div>
    <p class="bad" id="problem" hidden></p>
    <details>
      <summary>What I already have</summary>
      <p class="dim" id="known"></p>
      <div class="row"><button id="learn">Read a folder…</button><button id="forget">Forget</button></div>
      <p class="dim">Pick this account's folder, and what is in it won't be saved again. New files then go into a folder of that name. Your browser calls it an upload, but nothing leaves your PC.</p>
      <input id="files" type="file" webkitdirectory multiple hidden>
    </details>
  </div>
  <div id="run" hidden>
    <p id="what"></p>
    <progress id="bar" max="1"></progress>
    <p class="dim" id="count"></p>
    <p id="status"></p>
    <div class="row">
      <button id="pause">Pause</button><button class="main" id="resume">Resume</button>
      <button id="save">Save what's there</button><button id="discard">Discard</button><button class="main" id="again">New run</button>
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

    const touched = new Set();
    let handle = null;
    let account = null;

    async function loadAccount(name) {
        handle = name;
        account = name ? await read(`account:${name.toLowerCase()}`) : null;
        const files = Object.keys(account?.files || {}).length;
        const known = Object.keys(account?.posts || {}).length + Object.keys(account?.old || {}).length;
        $('known').textContent = !name ? 'Enter an account first.' : files || known ? `@${name}: ${known} posts and ${files} files.` : `Nothing yet for @${name}.`;
        if (!touched.has('folder')) $('folder').value = '';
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
        if (!touched.has('folder') && !$('folder').value && handle) {
            const title = nameOnPage();
            const onProfile = TS.handleOf(location.href).toLowerCase() === handle.toLowerCase();
            $('folder').value = account?.folder || (onProfile && title && !title.startsWith('@') ? TS.folderName(`${title} (@${handle})`) : '');
        }
        if (!touched.has('from')) {
            const joined = document.querySelector('[data-testid="UserJoinDate"]')?.innerText.match(/(\w+ \d{4})$/)?.[1];
            const d = joined ? new Date(`1 ${joined} UTC`) : null;
            if (d && !isNaN(d)) $('from').value = d.toISOString().slice(0, 10);
        }
        if (!touched.has('to')) $('to').value = today();
    }

    function follow() {
        if ($('setup').hidden || touched.has('handle')) return fill();
        const here = TS.handleOf(location.href);
        if (here && here !== handle) {
            $('handle').value = here;
            if (!touched.has('from')) $('from').value = '';
            loadAccount(here);
        } else fill();
    }

    function problem(text) {
        $('problem').textContent = text;
        show('problem', !!text);
    }

    async function start(page) {
        const name = $('handle').value.trim().replace(/^@/, '');
        if (!/^\w{1,15}$/.test(name)) return problem('Enter a username of letters, digits and _.');
        const options = {
            handle: name,
            folder: TS.folderName($('folder').value) || `@${name}`,
            withThreads: $('threads').checked,
            everything: !$('new').checked
        };
        if (page) Object.assign(options, { phase: 'page', page: location.href });
        else {
            const spans = $('from').value && $('to').value ? TS.spans($('from').value, $('to').value, $('step').value) : [];
            if (!spans.length) return problem('Choose a From date that is before To.');
            Object.assign(options, { phase: 'search', spans, to: $('to').value });
        }
        problem('');
        await chrome.storage.local.set({ choices: { step: $('step').value, threads: $('threads').checked, new: $('new').checked } });
        await TS.start(options);
    }

    function draw(job) {
        show('setup', !job);
        show('run', !!job);
        if (!job) return;
        const { state, phase, at } = job;
        const all = phase === 'search' ? job.spans.length : phase === 'threads' ? job.threads.length : 0;
        $('what').textContent = state === 'done' ? `@${job.handle}: finished`
            : phase === 'search' ? `@${job.handle}: ${job.spans[at].since} to ${job.spans[at].until} (${at + 1} of ${all})`
                : phase === 'threads' ? `@${job.handle}: replies of post ${at + 1} of ${all}` : `@${job.handle}: this page`;
        show('bar', state !== 'done');
        if (all) $('bar').value = at / all; else $('bar').removeAttribute('value');
        $('count').textContent = `${job.count} posts found`;
        const r = job.result;
        $('status').textContent = state !== 'done' ? job.status : [
            r.conversations ? `Saved ${r.conversations} conversations with ${r.files} new files.` : 'Nothing new to save.',
            job.unsure.length ? `${job.unsure.length} pages may have more posts than X loaded.` : ''
        ].filter(Boolean).join(' ');
        show('pause', state === 'running');
        show('resume', state === 'paused');
        show('save', state !== 'done' && job.count > 0);
        show('discard', state === 'paused');
        show('again', state === 'done');
    }

    function drawDownloads(d) {
        const left = d ? d.queue.length + Object.keys(d.active).length : 0;
        show('downloads', !!d && (left > 0 || d.done > 0 || d.failed.length > 0));
        if (!d) return;
        $('saving').textContent = left ? `Downloading: ${d.done} done, ${left} to go` : `${d.done} files downloaded`;
        show('failed', d.failed.length > 0);
        $('failed').textContent = d.failed.length ? `${d.failed.length} failed. First: ${d.failed[0].path.split('/').pop()} (${d.failed[0].error})` : '';
        show('retryRow', d.failed.length > 0);
    }

    function drawUi(ui = {}) {
        host.style.display = ui.hidden ? 'none' : '';
        show('box', !ui.small);
        show('open', !!ui.small);
    }

    async function learn(list) {
        const files = [];
        const posts = new Set();
        for (const f of list) {
            if (/\.(jpe?g|png|webp|gif|mp4|m4a|mov)$/i.test(f.name)) files.push(f.name);
            // Posts at the left edge, not those that are only quoted.
            else if (/\.md$/i.test(f.name)) {
                for (const m of (await f.text()).matchAll(/^(?:!\[[^\n]*?)?\*\*@[^\n]*?\/status\/(\d+)/gm)) posts.add(m[1]);
            }
        }
        const folder = TS.folderName(list[0]?.webkitRelativePath.split('/')[0] || '');
        await TS.ask({ type: 'learn', handle, folder, files, posts: [...posts] });
    }

    const run = (work) => () => Promise.resolve(work()).catch((e) => problem(e.message));
    const small = (on) => async () => chrome.storage.local.set({ ui: { ...(await read('ui')), small: on } });
    $('close').onclick = small(true);
    $('open').onclick = small(false);
    $('start').onclick = run(() => start(false));
    $('page').onclick = run(() => start(true));
    $('pause').onclick = run(() => TS.pause());
    $('resume').onclick = run(() => TS.resume());
    $('save').onclick = run(() => TS.saveNow());
    $('discard').onclick = run(() => TS.discard());
    $('again').onclick = run(() => TS.discard());
    $('retry').onclick = run(() => TS.ask({ type: 'retry' }));
    $('forget').onclick = run(() => handle && TS.ask({ type: 'forget', handle }));
    $('learn').onclick = () => handle ? $('files').click() : problem('Enter the account first.');
    $('files').onchange = run(async () => { await learn([...$('files').files]); $('files').value = ''; });
    for (const id of ['handle', 'from', 'to', 'folder']) $(id).addEventListener('input', () => touched.add(id));
    $('handle').addEventListener('change', () => loadAccount($('handle').value.trim().replace(/^@/, '')));
    // X listens to keys everywhere, so typing here would trigger its shortcuts.
    for (const type of ['keydown', 'keypress', 'keyup']) host.addEventListener(type, (e) => e.stopPropagation());

    chrome.storage.onChanged.addListener((changes) => {
        if (changes.job) draw(changes.job.newValue);
        if (changes.downloads) drawDownloads(changes.downloads.newValue);
        if (changes.ui) drawUi(changes.ui.newValue);
        if (handle && changes[`account:${handle.toLowerCase()}`]) loadAccount(handle);
    });

    (async () => {
        const { job, downloads, ui, choices } = await chrome.storage.local.get(['job', 'downloads', 'ui', 'choices']);
        if (choices) {
            $('step').value = choices.step;
            $('threads').checked = choices.threads;
            $('new').checked = choices.new;
        }
        draw(job);
        drawDownloads(downloads);
        drawUi(ui);
        await loadAccount('');
        const place = () => document.body.append(host);
        if (document.body) place(); else document.addEventListener('DOMContentLoaded', place, { once: true });
        setInterval(follow, 1000);
    })();
})();
