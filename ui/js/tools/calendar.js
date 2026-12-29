// SHOWDECK — Calendar tool (route #/calendar).
//
// Week view over localStorage entries (key showdeck.calendar): seven
// Monday-to-Sunday columns for the current week (prev/next buttons move a
// week), entries as blocks positioned by time (top from minutes since
// midnight, height from durMin). Click an empty slot to open the new-entry
// form, click an entry to edit or delete it, drag a block vertically to move
// its start time with a 15-minute snap. Exports the visible week — or just
// the ticked entries — as showdeck-calendar.ics (Blob download,
// text/calendar) via ../core/ics.js, which is pure and node-tested. The
// exported text also lands in an on-page preview so it can be checked
// without opening a calendar app.

import { registerTool, emitStatus } from '../main.js';
import { buildIcs } from '../core/ics.js';

const CAL_KEY = 'showdeck.calendar';
const PX_PER_HOUR = 48;
const PX_PER_MIN = PX_PER_HOUR / 60;
const DAY_PX = 24 * PX_PER_HOUR;
const SNAP_MIN = 15;
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Module state: ctx is the live mount (rebuilt on every route mount), drag
// is the pointer-drag in flight. Window listeners are wired once and act
// on the current ctx/drag, so re-mounting never stacks listeners.
let ctx = null;
let drag = null;
let windowWired = false;

// -- styles ----------------------------------------------------------------

function ensureStyles() {
  if (document.getElementById('calendar-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'calendar-tool-css';
  style.textContent = `
.cal-tool { max-width: 980px; }
.cal-lede { color: var(--muted); margin: -6px 0 16px; max-width: 620px; }
.cal-head {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  margin: 0 0 14px;
}
.cal-btn {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 5px 12px; font: inherit; font-size: 12.5px;
  cursor: pointer;
}
.cal-btn:hover { border-color: var(--accent); color: #fff; }
.cal-btn-quiet { color: var(--muted); }
.cal-range { font-weight: 600; margin: 0 8px; }
.cal-count { color: var(--muted); font-size: 12px; margin-left: auto; }
.cal-grid {
  display: flex; background: var(--panel); border: 1px solid var(--border);
  border-radius: 8px; overflow: hidden;
}
.cal-gutter {
  width: 46px; flex: none;
  border-right: 1px solid var(--border);
  display: flex; flex-direction: column;
}
.cal-gutter-head {
  padding: 4px 6px; font-size: 11px;
  border-bottom: 1px solid var(--border);
}
.cal-gutter-slots { position: relative; }
.cal-hour {
  position: absolute; right: 6px;
  font-size: 10px; color: var(--muted);
}
.cal-day {
  flex: 1 1 0; min-width: 0; border-right: 1px solid var(--border);
  display: flex; flex-direction: column;
}
.cal-day:last-child { border-right: none; }
.cal-day-head {
  padding: 4px 6px; font-size: 11px; color: var(--muted);
  border-bottom: 1px solid var(--border); text-align: center; white-space: nowrap;
}
.cal-day-head.today { color: var(--accent); font-weight: 600; }
.cal-slots { position: relative; cursor: copy; }
.cal-entry {
  position: absolute; left: 2px; right: 2px;
  background: var(--accent-dim); border: 1px solid rgba(230, 57, 70, 0.4);
  border-radius: 5px; padding: 2px 4px 2px 20px; overflow: hidden;
  cursor: grab; touch-action: none; user-select: none;
}
.cal-entry:hover { border-color: var(--accent); }
.cal-check {
  position: absolute; left: 4px; top: 3px; margin: 0;
  accent-color: var(--accent);
}
.cal-entry-title {
  font-size: 11px; font-weight: 600; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis;
}
.cal-entry-time { font-size: 10px; color: var(--muted); white-space: nowrap; }
.cal-form {
  margin-top: 16px; background: var(--panel); border: 1px solid var(--border);
  border-radius: 8px; padding: 14px 16px;
}
.cal-form h3 { margin: 0 0 10px; font-size: 14px; }
.cal-form-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
.cal-field {
  display: flex; flex-direction: column; gap: 4px;
  font-size: 11px; color: var(--muted);
}
.cal-field input, .cal-field textarea {
  background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 5px 8px; font: inherit; font-size: 12.5px;
}
.cal-field input:focus, .cal-field textarea:focus {
  outline: none; border-color: var(--accent);
}
.cal-field textarea { width: 100%; resize: vertical; }
.cal-weekly { flex-direction: row; align-items: center; gap: 6px; }
.cal-form-actions { display: flex; gap: 8px; margin-top: 12px; }
.cal-ics-wrap { margin-top: 16px; }
.cal-ics-label {
  font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted); margin-bottom: 6px;
}
.cal-ics-preview {
  margin: 0; background: var(--panel); border: 1px solid var(--border);
  border-radius: 6px; padding: 10px 12px; max-height: 240px; overflow: auto;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px;
  line-height: 1.5; color: var(--muted); white-space: pre-wrap;
  word-break: break-all;
}
`;
  document.head.appendChild(style);
}

// -- helpers ----------------------------------------------------------------

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fmtDay(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function addDays(d, n) {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  c.setDate(c.getDate() + n);
  return c;
}

// Monday 00:00 of d's week; Mon=0 .. Sun=6.
function mondayOf(d) {
  return addDays(d, -((d.getDay() + 6) % 7));
}

function timeToMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function minToTime(min) {
  const m = Math.max(0, Math.min(1439, Math.round(min)));
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
}

function minToEndTime(min) {
  const total = Math.max(0, Math.round(min));
  const m = total % 1440;
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60) + (total >= 1440 ? ' (+1d)' : '');
}

// Weekday index (Mon=0) of a YYYY-MM-DD string, parsed as a local date.
function dowIndex(dateIso) {
  const d = new Date(String(dateIso) + 'T00:00:00');
  return Number.isFinite(d.getTime()) ? (d.getDay() + 6) % 7 : -1;
}

function newId() {
  return globalThis.crypto && globalThis.crypto.randomUUID
    ? globalThis.crypto.randomUUID()
    : 'C' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

let entriesCache = null;

function loadEntries() {
  if (entriesCache !== null) return entriesCache.map((en) => ({ ...en }));
  try {
    const raw = JSON.parse(localStorage.getItem(CAL_KEY));
    entriesCache = Array.isArray(raw) ? raw : [];
  } catch {
    entriesCache = [];
  }
  return entriesCache.map((en) => ({ ...en }));
}

function saveEntries(list) {
  entriesCache = list.map((en) => ({ ...en }));
  try {
    localStorage.setItem(CAL_KEY, JSON.stringify(entriesCache));
    return true;
  } catch {
    // storage blocked (private mode etc.) — keep in-memory cache and report failure
    return false;
  }
}

// -- pointer drag (window listeners wired once) -------------------------------

function wireWindow() {
  if (windowWired) return;
  windowWired = true;
  window.addEventListener('pointermove', (e) => {
    if (!drag || !ctx) return;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dy) > 3) drag.moved = true;
    drag.block.style.transform = 'translateY(' + dy + 'px)';
    const snapped = Math.round(dy / PX_PER_MIN / SNAP_MIN) * SNAP_MIN;
    const preview = Math.max(
      0,
      Math.min(1440 - drag.durMin, drag.startMin + snapped)
    );
    drag.timeLabel.textContent =
      minToTime(preview) + '-' + minToEndTime(preview + drag.durMin);
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag || !ctx) return;
    const d = drag;
    drag = null;
    d.block.style.transform = '';
    const snapped = Math.round((e.clientY - d.startY) / PX_PER_MIN / SNAP_MIN) * SNAP_MIN;
    if (d.moved && snapped !== 0) {
      const entries = loadEntries();
      const hit = entries.find(en => en.id === d.id);
      if (hit) {
        const durMin = Math.max(15, Number(hit.durMin) || 60);
        hit.time = minToTime(
          Math.max(0, Math.min(1440 - durMin, d.startMin + snapped))
        );
        const saved = saveEntries(entries);
        ctx.rerender();
        emitStatus(
          saved ? 'moved to ' + hit.time : 'moved to ' + hit.time + ' (browser storage blocked)',
          saved ? 'ok' : 'err'
        );
      }
    }
    if (d.moved) {
      // a real click follows the pointerup — swallow it so a drag does not
      // also open the edit form
      ctx.suppressClick = true;
      setTimeout(() => {
        if (ctx) ctx.suppressClick = false;
      }, 300);
    }
  });
  window.addEventListener('pointercancel', () => {
    if (drag) {
      drag.block.style.transform = '';
      drag = null;
    }
  });
}

// -- ics conversion -----------------------------------------------------------

// One stored entry -> one ics event. Weekly entries keep their stable series
// UID and canonical start date so repeated weekly exports never duplicate
// endless RRULE:FREQ=WEEKLY series across imports.
function entryToIcsEvent(en) {
  const iso = String(en.date || '');
  return {
    id: en.id,
    title: en.title || 'Untitled',
    dateYYYYMMDD: iso.replace(/-/g, ''),
    timeHHMM: String(en.time || '12:00').replace(':', ''),
    durMin: Math.max(15, Number(en.durMin) || 60),
    desc: en.desc || '',
    weekly: Boolean(en.weekly),
  };
}

// -- tool ---------------------------------------------------------------------

function mount(root) {
  ensureStyles();

  const wrap = el('div', 'cal-tool');
  root.appendChild(wrap);

  wrap.appendChild(el('h1', 'panel-title', 'Calendar'));
  wrap.appendChild(
    el(
      'p',
      'cal-lede',
      'Plan the week: click a slot to add, click an entry to edit, drag one ' +
        'up or down to move its time. Exports land as showdeck-calendar.ics.'
    )
  );

  // -- header ----
  const head = el('div', 'cal-head');
  const prevBtn = el('button', 'cal-btn', '< prev');
  const nextBtn = el('button', 'cal-btn', 'next >');
  const rangeEl = el('span', 'cal-range');
  const exportWeekBtn = el('button', 'cal-btn', 'Export week .ics');
  exportWeekBtn.id = 'cal-export-week';
  const exportSelBtn = el('button', 'cal-btn cal-btn-quiet', 'Export selected .ics');
  exportSelBtn.id = 'cal-export-selected';
  const countEl = el('span', 'cal-count');
  countEl.id = 'cal-count';
  head.append(prevBtn, nextBtn, rangeEl, exportWeekBtn, exportSelBtn, countEl);
  wrap.appendChild(head);

  // -- week grid ----
  const grid = el('div', 'cal-grid');
  grid.id = 'cal-grid';
  wrap.appendChild(grid);

  // -- entry form ----
  const form = el('div', 'cal-form');
  form.id = 'cal-form';
  form.hidden = true;
  const formTitle = el('h3', null, 'New entry');
  const row1 = el('div', 'cal-form-row');
  const fTitle = el('input');
  fTitle.id = 'cal-f-title';
  fTitle.placeholder = 'stream title';
  const fDate = el('input');
  fDate.type = 'date';
  fDate.id = 'cal-f-date';
  const fTime = el('input');
  fTime.type = 'time';
  fTime.id = 'cal-f-time';
  const fDur = el('input');
  fDur.type = 'number';
  fDur.min = '15';
  fDur.step = '15';
  fDur.value = '60';
  fDur.id = 'cal-f-dur';
  const fWeekly = document.createElement('input');
  fWeekly.type = 'checkbox';
  fWeekly.id = 'cal-f-weekly';
  const weeklyWrap = el('label', 'cal-field cal-weekly');
  weeklyWrap.append(fWeekly, el('span', null, 'Weekly'));
  const titleField = el('label', 'cal-field');
  titleField.append(el('span', null, 'Title'), fTitle);
  const dateField = el('label', 'cal-field');
  dateField.append(el('span', null, 'Date'), fDate);
  const timeField = el('label', 'cal-field');
  timeField.append(el('span', null, 'Start'), fTime);
  const durField = el('label', 'cal-field');
  durField.append(el('span', null, 'Minutes'), fDur);
  row1.append(titleField, dateField, timeField, durField, weeklyWrap);
  const fDesc = el('textarea');
  fDesc.id = 'cal-f-desc';
  fDesc.rows = '2';
  fDesc.placeholder = 'notes (exported as the ics description)';
  const descField = el('label', 'cal-field');
  descField.style.marginTop = '10px';
  descField.append(el('span', null, 'Description'), fDesc);
  const actionsRow = el('div', 'cal-form-actions');
  const fSave = el('button', 'cal-btn', 'Save');
  fSave.id = 'cal-f-save';
  const fDel = el('button', 'cal-btn', 'Delete');
  fDel.id = 'cal-f-del';
  fDel.hidden = true;
  const fCancel = el('button', 'cal-btn cal-btn-quiet', 'Cancel');
  fCancel.id = 'cal-f-cancel';
  actionsRow.append(fSave, fDel, fCancel);
  form.append(formTitle, row1, descField, actionsRow);
  wrap.appendChild(form);

  // -- ics preview ----
  const previewWrap = el('div', 'cal-ics-wrap');
  const previewLabel = el('div', 'cal-ics-label', 'export preview');
  const previewEl = el('pre', 'cal-ics-preview');
  previewEl.id = 'cal-ics-preview';
  previewEl.hidden = true;
  previewWrap.append(previewLabel, previewEl);
  wrap.appendChild(previewWrap);

  ctx = {
    weekOffset: 0,
    selected: new Set(),
    editingId: null,
    suppressClick: false,
    days: [],
    rerender,
  };

  wireWindow();

  prevBtn.addEventListener('click', () => {
    ctx.weekOffset--;
    rerender();
  });
  nextBtn.addEventListener('click', () => {
    ctx.weekOffset++;
    rerender();
  });
  exportWeekBtn.addEventListener('click', exportWeek);
  exportSelBtn.addEventListener('click', exportSelected);
  fSave.addEventListener('click', saveForm);
  fDel.addEventListener('click', deleteEntry);
  fCancel.addEventListener('click', () => {
    form.hidden = true;
    ctx.editingId = null;
  });

  rerender();

  // -- rendering ----

  function rerender() {
    const today = new Date();
    const weekStart = addDays(mondayOf(today), ctx.weekOffset * 7);
    ctx.days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      ctx.days.push({ d, iso: fmtDay(d), dow: i });
    }
    const fmt = { month: 'short', day: 'numeric' };
    rangeEl.textContent =
      weekStart.toLocaleDateString(undefined, fmt) +
      ' - ' +
      ctx.days[6].d.toLocaleDateString(undefined, fmt) +
      ', ' +
      ctx.days[6].d.getFullYear();

    const entries = loadEntries();
    grid.replaceChildren();

    // hour gutter (header spacer matches .cal-day-head so hour lines align)
    const gutter = el('div', 'cal-gutter');
    gutter.appendChild(el('div', 'cal-gutter-head', '\u00A0'));
    const gutterSlots = el('div', 'cal-gutter-slots');
    gutterSlots.style.height = DAY_PX + 'px';
    for (let h = 0; h < 24; h += 2) {
      const lab = el('div', 'cal-hour', pad2(h) + ':00');
      lab.style.top = h * PX_PER_HOUR + 'px';
      // center labels on their hour line, except midnight (00:00), which sits
      // flush at the top edge without clipping
      if (h > 0) lab.style.transform = 'translateY(-6px)';
      gutterSlots.appendChild(lab);
    }
    gutter.appendChild(gutterSlots);
    grid.appendChild(gutter);

    let shown = 0;
    const todayIso = fmtDay(today);
    for (const day of ctx.days) {
      const col = el('div', 'cal-day');
      col.dataset.date = day.iso;
      const headEl = el(
        'div',
        'cal-day-head' + (day.iso === todayIso ? ' today' : ''),
        DOW[day.dow] + ' ' + day.d.getDate()
      );
      const slots = el('div', 'cal-slots');
      slots.style.height = DAY_PX + 'px';
      // one rule line at the top of every hour
      slots.style.backgroundImage =
        'linear-gradient(to bottom, var(--border) 1px, transparent 1px)';
      slots.style.backgroundSize = '100% ' + PX_PER_HOUR + 'px';

      // occurrences: weekly entries land on their weekday every week,
      // one-offs only on their stored date
      const occ = [];
      for (const en of entries) {
        if (en.weekly ? dowIndex(en.date) === day.dow : en.date === day.iso) {
          occ.push(en);
        }
      }
      occ.sort((a, b) => timeToMin(a.time) - timeToMin(b.time));
      shown += occ.length;

      for (const en of occ) {
        const startMin = timeToMin(en.time);
        const durMin = Math.max(15, Number(en.durMin) || 60);
        const block = el('div', 'cal-entry');
        block.dataset.id = en.id;
        block.style.top = startMin * PX_PER_MIN + 'px';
        block.style.height = durMin * PX_PER_MIN + 'px';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'cal-check';
        check.checked = ctx.selected.has(en.id);
        check.addEventListener('click', e => e.stopPropagation());
        check.addEventListener('change', () => {
          if (check.checked) ctx.selected.add(en.id);
          else ctx.selected.delete(en.id);
          updateCount();
        });
        const timeLbl = el(
          'div',
          'cal-entry-time',
          en.time + '-' + minToEndTime(startMin + durMin)
        );
        const titleEl = el('div', 'cal-entry-title', en.title || 'Untitled');
        block.append(check, titleEl, timeLbl);
        block.addEventListener('pointerdown', e => {
          if (e.button !== 0 || e.target === check) return;
          drag = {
            id: en.id,
            startY: e.clientY,
            startMin,
            durMin,
            block,
            timeLabel: timeLbl,
            moved: false,
          };
          try {
            block.setPointerCapture(e.pointerId);
          } catch {
            // unowned pointer id (synthetic events) — the window listeners
            // still see the whole drag
          }
          e.preventDefault();
        });
        block.addEventListener('click', () => {
          if (ctx.suppressClick) {
            ctx.suppressClick = false;
            return;
          }
          openForm(en);
        });
        slots.appendChild(block);
      }

      // click an empty slot: prefill date + the clicked time, snapped to 15
      slots.addEventListener('click', e => {
        if (e.target.closest('.cal-entry')) return;
        const rect = slots.getBoundingClientRect();
        let min = (e.clientY - rect.top) / PX_PER_MIN;
        min = Math.max(0, Math.min(1440 - SNAP_MIN, Math.round(min / SNAP_MIN) * SNAP_MIN));
        openForm({
          id: null,
          title: '',
          date: day.iso,
          time: minToTime(min),
          durMin: 60,
          desc: '',
          weekly: false,
        });
      });

      col.append(headEl, slots);
      grid.appendChild(col);
    }

    updateCount();

    function updateCount() {
      countEl.textContent =
        shown +
        ' this week, ' +
        entries.length +
        ' stored, ' +
        ctx.selected.size +
        ' selected';
    }
  }

  // -- form ----

  function openForm(entry) {
    ctx.editingId = entry.id || null;
    formTitle.textContent = ctx.editingId ? 'Edit entry' : 'New entry';
    fTitle.value = entry.title || '';
    fDate.value = entry.date || '';
    fTime.value = entry.time || '12:00';
    fDur.value = String(entry.durMin || 60);
    fDesc.value = entry.desc || '';
    fWeekly.checked = Boolean(entry.weekly);
    fDel.hidden = !ctx.editingId;
    form.hidden = false;
    fTitle.focus();
  }

  function saveForm() {
    const date = fDate.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      emitStatus('pick a date first', 'err');
      return;
    }
    const time = /^\d{2}:\d{2}$/.test(fTime.value) ? fTime.value : '12:00';
    const durMin = Math.max(15, Math.round(Number(fDur.value) || 60));
    const entries = loadEntries();
    const entry = {
      id: ctx.editingId || newId(),
      title: fTitle.value.trim() || 'Untitled',
      date,
      time,
      durMin,
      desc: fDesc.value,
      weekly: fWeekly.checked,
    };
    if (ctx.editingId) {
      const i = entries.findIndex(en => en.id === ctx.editingId);
      if (i >= 0) entries[i] = entry;
      else entries.push(entry);
    } else {
      entries.push(entry);
    }
    const saved = saveEntries(entries);
    if (saved) {
      form.hidden = true;
      ctx.editingId = null;
      rerender();
      emitStatus('entry saved', 'ok');
    } else {
      ctx.editingId = entry.id;
      fDel.hidden = false;
      rerender();
      emitStatus('entry kept in memory (browser storage blocked)', 'err');
    }
  }

  function deleteEntry() {
    if (!ctx.editingId) return;
    const saved = saveEntries(loadEntries().filter(en => en.id !== ctx.editingId));
    ctx.selected.delete(ctx.editingId);
    form.hidden = true;
    ctx.editingId = null;
    rerender();
    emitStatus(saved ? 'entry deleted' : 'entry removed in memory (browser storage blocked)', saved ? 'ok' : 'err');
  }

  // -- exports ----

  function exportWeek() {
    const entries = loadEntries();
    const events = [];
    const seenWeekly = new Set();
    for (const day of ctx.days) {
      for (const en of entries) {
        if (en.weekly) {
          if (dowIndex(en.date) !== day.dow || seenWeekly.has(en.id)) continue;
          seenWeekly.add(en.id);
          events.push(entryToIcsEvent(en));
        } else if (en.date === day.iso) {
          events.push(entryToIcsEvent(en));
        }
      }
    }
    if (!events.length) {
      emitStatus('nothing this week to export', 'warn');
      return;
    }
    runExport(events, 'week ' + rangeEl.textContent);
  }

  function exportSelected() {
    const entries = loadEntries().filter(en => ctx.selected.has(en.id));
    if (!entries.length) {
      emitStatus('tick some entries first', 'warn');
      return;
    }
    runExport(
      entries.map(en => entryToIcsEvent(en)),
      ctx.selected.size + ' selected'
    );
  }

  function runExport(events, label) {
    const text = buildIcs(events);
    const blob = new Blob([text], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'showdeck-calendar.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    previewLabel.textContent =
      'export preview - ' + label + ' (' + events.length + ' events, showdeck-calendar.ics)';
    previewEl.hidden = false;
    previewEl.textContent = text;
    emitStatus('exported ' + events.length + ' events to showdeck-calendar.ics', 'ok');
  }
}

registerTool('calendar', { title: 'Calendar', group: 'POST', mount });
