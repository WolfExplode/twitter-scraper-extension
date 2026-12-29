'use strict';

// A calendar to choose a range of days in. Days are texts like 2025-12-31, in local time.
var TS = globalThis.TS || (globalThis.TS = {});

TS.calendarStyle = `
  .cal { margin-top: 10px; user-select: none; }
  .cal .top { display: flex; align-items: center; gap: 4px; }
  .cal .top button { padding: 4px 9px; }
  .cal .title { flex: 1; font-weight: 600; text-align: center; background: none; border-color: transparent; }
  .cal .grid { display: grid; grid-template-columns: repeat(7, 1fr); row-gap: 2px; margin-top: 6px; touch-action: none; }
  .cal .grid.months { grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .cal .grid span { text-align: center; color: #9aa0a6; font-size: 11px; }
  .cal .grid button { position: relative; padding: 5px 0 8px; background: none; border: 0; border-radius: 6px; font-variant-numeric: tabular-nums; }
  .cal .grid button:hover:enabled { background: #363b41; }
  .cal .grid button:disabled { color: #555b61; cursor: default; }
  .cal .grid.days button.in { background: #1b3a57; border-radius: 0; }
  .cal .grid.days button.first { background: #1d6fb8; border-radius: 6px 0 0 6px; }
  .cal .grid.days button.last { background: #1d6fb8; border-radius: 0 6px 6px 0; }
  .cal .grid.days button.first.last { border-radius: 6px; }
  .cal .grid.months button { background: #2a2e33; }
  .cal .grid.months button.in { background: #1b3a57; }
  .cal .grid button.today { font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
  .cal .grid button.has::after { content: ''; position: absolute; left: 50%; bottom: 3px; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: #10b981; }
`;

// onMonth is told if the month that is shown is still to come. onChange gets what to give to restore() later,
// each time that the user chooses days or another month.
TS.calendar = (box, onMonth, onChange) => {
    const two = (n) => String(n).padStart(2, '0');
    const today = () => TS.localDay(new Date());
    const parts = (day) => day.split('-').map(Number);
    const nice = (day, options) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, options);
    const firstDay = (new Intl.Locale(navigator.language).getWeekInfo?.().firstDay ?? 7) % 7;

    let from = '';
    let to = '';
    let anchor = '';        // the day that was clicked first, while the last one is still to come
    let dragged = false;
    let pressed = '';
    let saved = new Map();  // day to number of posts
    let [year, month] = parts(today());
    let choosingMonth = false;

    box.className = 'cal';
    box.innerHTML = '<div class="top"><button data-go="-1" aria-label="Earlier">‹</button><button class="title" title="Choose a month"></button><button data-go="1" aria-label="Later">›</button></div><div class="grid"></div>';
    const title = box.querySelector('.title');
    const grid = box.querySelector('.grid');

    function button(value, text, name) {
        const b = document.createElement('button');
        b.dataset.value = value;
        b.textContent = text;
        b.setAttribute('aria-label', name);
        return b;
    }

    function drawDays() {
        title.textContent = nice(`${year}-${two(month)}-01`, { month: 'long', year: 'numeric' });
        for (let i = 0; i < 7; i++) {
            const s = document.createElement('span');
            // 4 January 2026 was a Sunday.
            s.textContent = nice(`2026-01-${two(4 + (firstDay + i) % 7)}`, { weekday: 'short' }).slice(0, 2);
            grid.append(s);
        }
        const before = (new Date(year, month - 1, 1).getDay() - firstDay + 7) % 7;
        for (let i = 0; i < before; i++) grid.append(document.createElement('span'));
        const count = new Date(year, month, 0).getDate();
        for (let d = 1; d <= count; d++) {
            const day = `${year}-${two(month)}-${two(d)}`;
            const n = saved.get(day) || 0;
            const have = n ? `${n} saved` : '';
            const b = button(day, d, [nice(day, { dateStyle: 'long' }), have].filter(Boolean).join(', '));
            b.disabled = day > today();
            b.title = have;
            b.classList.toggle('today', day === today());
            b.classList.toggle('has', n > 0);
            grid.append(b);
        }
    }

    function drawMonths() {
        title.textContent = year;
        const have = new Set([...saved.keys()].map((day) => day.slice(0, 7)));
        for (let m = 1; m <= 12; m++) {
            const key = `${year}-${two(m)}`;
            const b = button(key, nice(`${key}-01`, { month: 'short' }), nice(`${key}-01`, { month: 'long', year: 'numeric' }));
            b.disabled = key > today().slice(0, 7);
            b.classList.toggle('has', have.has(key));
            grid.append(b);
        }
    }

    // Leaves the buttons in place, as the browser loses track of a drag if the pressed one goes away.
    function drawRange() {
        for (const b of grid.querySelectorAll('button')) {
            const { value } = b.dataset;
            const size = value.length;
            const inside = !!from && value >= from.slice(0, size) && value <= to.slice(0, size);
            b.classList.toggle('in', inside);
            b.classList.toggle('first', value === from);
            b.classList.toggle('last', value === to);
            b.setAttribute('aria-pressed', inside);
        }
    }

    function draw() {
        // Keep the focus for those who use the keyboard.
        const focused = box.getRootNode().activeElement?.dataset?.value;
        grid.textContent = '';
        grid.className = `grid ${choosingMonth ? 'months' : 'days'}`;
        if (choosingMonth) drawMonths(); else drawDays();
        drawRange();
        if (focused) grid.querySelector(`[data-value="${focused}"]`)?.focus();
        onMonth(`${year}-${two(month)}-01` > today());
    }

    function set(a, b) {
        [from, to] = a <= b ? [a, b] : [b, a];
        if (to > today()) to = today();
        drawRange();
    }

    const changed = () => onChange({ from, to, shown: `${year}-${two(month)}` });

    function click(day) {
        if (anchor) { set(anchor, day); anchor = ''; } else { set(day, day); anchor = day; }
        changed();
    }

    const dayAt = (e) => {
        const b = e.composedPath()[0];
        return !choosingMonth && b.dataset?.value && !b.disabled ? b.dataset.value : '';
    };
    grid.addEventListener('pointerdown', (e) => {
        pressed = e.button === 0 ? dayAt(e) : '';
        dragged = false;
    });
    grid.addEventListener('pointerover', (e) => {
        if (!e.buttons) pressed = '';
        const day = pressed && dayAt(e);
        if (!day || (!dragged && day === pressed)) return;
        dragged = true;
        anchor = '';
        set(pressed, day);
        changed();
    });
    // Not a click event, as that comes after a drag as well. A key press has detail 0.
    window.addEventListener('pointerup', () => {
        if (pressed && !dragged) click(pressed);
        pressed = '';
    });
    grid.addEventListener('click', (e) => {
        const value = e.target.closest('button')?.dataset.value;
        if (!value) return;
        if (choosingMonth) {
            [year, month] = parts(value);
            choosingMonth = false;
            draw();
            changed();
        } else if (e.detail === 0) click(value);
    });
    title.addEventListener('click', () => { choosingMonth = !choosingMonth; draw(); });
    box.querySelector('.top').addEventListener('click', (e) => {
        const step = Number(e.target.dataset.go);
        if (!step) return;
        if (choosingMonth) year += step;
        else [year, month] = parts(TS.localDay(new Date(year, month - 1 + step, 1)));
        draw();
        changed();
    });
    draw();

    return {
        get: () => ({ from, to }),
        restore(saved) { ({ from, to } = saved); [year, month] = parts(saved.shown); draw(); },
        wholeMonth() { anchor = ''; set(`${year}-${two(month)}-01`, TS.localDay(new Date(year, month, 0))); changed(); },
        mark(days) { saved = days; draw(); }
    };
};
