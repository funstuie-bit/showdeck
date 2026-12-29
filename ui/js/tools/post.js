// SHOWDECK — Post Checker tool (route #/post).
//
// Paste one title + one caption; the panel shows every platform's character
// limit, highlights flagged advertiser-unfriendly words, renders the brand
// handles line and lists the hashtags, each with a copy button. Counting,
// matching and line-building live in ../core/post-core.js (pure,
// node-tested). This file only renders, persists flag-word overrides under
// localStorage key showdeck.post.flags, and copies to the clipboard.

import { registerTool, emitStatus } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import {
  PLATFORM_LIMITS,
  DEFAULT_FLAG_WORDS,
  countStatus,
  findFlags,
  buildHandlesLine,
  parseHashtags,
} from '../core/post-core.js';

const FLAGS_KEY = 'showdeck.post.flags';

// -- styles ----------------------------------------------------------------

function ensureStyles() {
  if (document.getElementById('post-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'post-tool-css';
  style.textContent = `
.post-tool { max-width: 880px; }
.post-lede { color: var(--muted); margin: -6px 0 20px; max-width: 600px; }
.post-block { margin: 0 0 22px; }
.post-label {
  font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted); margin-bottom: 6px;
}
.post-input {
  width: 100%; background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 8px 10px; font: inherit;
}
.post-input:focus, .post-caption:focus {
  outline: none; border-color: var(--accent);
}
.post-caption {
  width: 100%; min-height: 220px; resize: vertical;
  background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 10px 12px;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12.5px; line-height: 1.6;
}
.post-copy-row { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
.post-btn {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 5px 14px; font: inherit; font-size: 12.5px;
  cursor: pointer;
}
.post-btn:hover { border-color: var(--accent); color: #fff; }
.post-copy-note { font-size: 11.5px; color: var(--muted); }
.post-platforms { display: flex; flex-direction: column; gap: 6px; }
.post-plat {
  display: grid; grid-template-columns: 170px 120px auto 1fr;
  gap: 12px; align-items: center;
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 6px; padding: 7px 12px;
}
.post-plat-label { font-size: 12.5px; color: var(--text); }
.post-plat-count {
  font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums;
}
.post-bar {
  height: 6px; background: var(--bg); border: 1px solid var(--border);
  border-radius: 999px; overflow: hidden;
}
.post-bar-fill { height: 100%; width: 0%; background: var(--ok); transition: width 0.15s ease; }
.post-bar-fill.over { background: var(--accent); }
.post-flag-summary { margin-bottom: 8px; font-size: 12.5px; color: var(--muted); }
.post-flag-summary b { color: var(--warn); font-weight: 600; margin-right: 4px; }
.post-preview {
  background: var(--panel); border: 1px solid var(--border); border-radius: 6px;
  padding: 10px 12px; max-height: 170px; overflow-y: auto;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px;
  line-height: 1.65; white-space: pre-wrap; word-break: break-word;
}
.post-preview mark {
  background: rgba(224, 179, 65, 0.25); color: var(--warn);
  border-radius: 3px; padding: 0 2px;
}
.post-handles-line {
  background: var(--panel); border: 1px solid var(--border); border-radius: 6px;
  padding: 8px 12px; font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12.5px; color: var(--text); word-break: break-word;
}
.post-tags { display: flex; flex-wrap: wrap; gap: 6px; min-height: 24px; }
.post-tag {
  background: var(--accent-dim); border: 1px solid rgba(230, 57, 70, 0.35);
  border-radius: 999px; padding: 1px 10px; font-size: 12px; color: var(--text);
}
.post-tags-empty { color: var(--muted); font-size: 12px; }
.post-hint { font-size: 11.5px; color: var(--muted); margin-top: 6px; }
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

async function copyText(text, okMsg) {
  if (!text) {
    emitStatus('nothing to copy', 'warn');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    emitStatus(okMsg, 'ok');
    return;
  } catch {
    // clipboard API blocked (permission / non-secure context) — the
    // textarea + execCommand fallback keeps the buttons working
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    ta.remove();
    emitStatus(copied ? okMsg : 'copy blocked by the browser', copied ? 'ok' : 'err');
  }
}

function parseFlagWords(raw) {
  const parsed = String(raw ?? '')
    .split(',')
    .map(w => w.trim().toLowerCase())
    .filter(Boolean);
  return parsed.length ? [...new Set(parsed)] : [...DEFAULT_FLAG_WORDS];
}

// Flag words from localStorage, falling back to the module defaults. An
// empty or missing value means "use the defaults".
function readFlagWords() {
  let raw = null;
  try {
    raw = localStorage.getItem(FLAGS_KEY);
  } catch {
    raw = null;
  }
  return parseFlagWords(raw);
}

// -- tool -------------------------------------------------------------------

function mount(root) {
  ensureStyles();

  const wrap = el('div', 'post-tool');
  root.appendChild(wrap);

  wrap.appendChild(el('h1', 'panel-title', 'Post Checker'));
  wrap.appendChild(
    el(
      'p',
      'post-lede',
      'Write it once, check it everywhere: per-platform character limits, ' +
        'flagged words, your handles line and the hashtags of one caption.'
    )
  );

  // -- title ----
  const titleBlock = el('div', 'post-block');
  titleBlock.appendChild(el('div', 'post-label', 'Title'));
  const titleInput = el('input', 'post-input');
  titleInput.id = 'post-title';
  titleInput.placeholder = 'stream title / post headline';
  titleBlock.appendChild(titleInput);
  const titleCopyRow = el('div', 'post-copy-row');
  const copyTitleBtn = el('button', 'post-btn', 'Copy title');
  titleCopyRow.appendChild(copyTitleBtn);
  titleCopyRow.appendChild(
    el('span', 'post-copy-note', 'counted against the title fields (YouTube, Kick)')
  );
  titleBlock.appendChild(titleCopyRow);
  wrap.appendChild(titleBlock);

  // -- caption ----
  const captionBlock = el('div', 'post-block');
  captionBlock.appendChild(el('div', 'post-label', 'Caption'));
  const captionInput = el('textarea', 'post-caption');
  captionInput.id = 'post-caption';
  captionInput.placeholder =
    'paste the caption once - limits, flags, handles and hashtags update live';
  captionBlock.appendChild(captionInput);
  const captionCopyRow = el('div', 'post-copy-row');
  const copyCaptionBtn = el('button', 'post-btn', 'Copy caption');
  captionCopyRow.appendChild(copyCaptionBtn);
  captionCopyRow.appendChild(
    el(
      'span',
      'post-copy-note',
      'counted against the caption fields (TikTok, Instagram, YouTube description, X)'
    )
  );
  captionBlock.appendChild(captionCopyRow);
  wrap.appendChild(captionBlock);

  // -- platform limit rows ----
  const platBlock = el('div', 'post-block');
  platBlock.appendChild(el('div', 'post-label', 'Platform limits'));
  const platWrap = el('div', 'post-platforms');
  platWrap.id = 'post-platforms';
  const rows = [];
  for (const def of PLATFORM_LIMITS) {
    const row = el('div', 'post-plat');
    row.dataset.plat = def.id;
    const count = el('span', 'post-plat-count', '0 / ' + def.limit);
    const pill = el('span', 'pill ok', 'fits');
    const fill = el('div', 'post-bar-fill');
    const bar = el('div', 'post-bar');
    bar.appendChild(fill);
    row.append(el('span', 'post-plat-label', def.label), count, pill, bar);
    platWrap.appendChild(row);
    rows.push({ def, count, pill, fill });
  }
  platBlock.appendChild(platWrap);
  wrap.appendChild(platBlock);

  // -- flagged words ----
  const flagsBlock = el('div', 'post-block');
  flagsBlock.appendChild(el('div', 'post-label', 'Flagged words (caption)'));
  const flagsSummary = el('div', 'post-flag-summary', 'no flagged words');
  flagsSummary.id = 'post-flags-summary';
  const flagsPreview = el('div', 'post-preview', '(caption preview with matches highlighted)');
  flagsPreview.id = 'post-preview';
  flagsBlock.append(flagsSummary, flagsPreview);
  wrap.appendChild(flagsBlock);

  // -- flag word editor ----
  const editorBlock = el('div', 'post-block');
  editorBlock.appendChild(el('div', 'post-label', 'Flag words'));
  let activeFlagWords = readFlagWords();
  const flagsInput = el('input', 'post-input');
  flagsInput.id = 'post-flag-input';
  flagsInput.placeholder = DEFAULT_FLAG_WORDS.join(', ');
  flagsInput.value = activeFlagWords.join(', ');
  flagsInput.addEventListener('change', () => {
    const hasCustom = flagsInput.value.split(',').some(w => w.trim());
    activeFlagWords = parseFlagWords(flagsInput.value);
    if (!hasCustom) {
      flagsInput.value = DEFAULT_FLAG_WORDS.join(', ');
    }
    let saved = true;
    try {
      localStorage.setItem(FLAGS_KEY, flagsInput.value);
    } catch {
      saved = false;
    }
    recompute();
    emitStatus(
      saved ? 'flag words saved' : 'flag words applied in memory (browser storage blocked)',
      saved ? 'ok' : 'err'
    );
  });
  editorBlock.appendChild(flagsInput);
  editorBlock.appendChild(
    el(
      'div',
      'post-hint',
      'Comma-separated, whole-word matches only, case-insensitive. Empty ' +
        'restores the defaults. Stored under localStorage key ' +
        FLAGS_KEY + '.'
    )
  );
  wrap.appendChild(editorBlock);

  // -- handles line ----
  const handlesLine = buildHandlesLine(getBrand());
  const handlesBlock = el('div', 'post-block');
  handlesBlock.appendChild(el('div', 'post-label', 'Handles line'));
  const handlesEl = el('div', 'post-handles-line', handlesLine);
  handlesEl.id = 'post-handles';
  const handlesCopyRow = el('div', 'post-copy-row');
  const copyHandlesBtn = el('button', 'post-btn', 'Copy handles line');
  handlesCopyRow.appendChild(copyHandlesBtn);
  handlesBlock.append(handlesEl, handlesCopyRow);
  wrap.appendChild(handlesBlock);

  // -- hashtags ----
  const tagsBlock = el('div', 'post-block');
  tagsBlock.appendChild(el('div', 'post-label', 'Hashtags'));
  const tagsWrap = el('div', 'post-tags');
  tagsWrap.id = 'post-tags';
  const tagsCopyRow = el('div', 'post-copy-row');
  const copyTagsBtn = el('button', 'post-btn', 'Copy all hashtags');
  copyTagsBtn.id = 'post-copy-tags';
  tagsCopyRow.appendChild(copyTagsBtn);
  tagsBlock.append(tagsWrap, tagsCopyRow);
  wrap.appendChild(tagsBlock);

  // -- copy wiring ----
  copyTitleBtn.addEventListener('click', () => copyText(titleInput.value, 'copied title'));
  copyCaptionBtn.addEventListener('click', () => copyText(captionInput.value, 'copied caption'));
  copyHandlesBtn.addEventListener('click', () => copyText(handlesLine, 'copied handles line'));
  copyTagsBtn.addEventListener('click', () => {
    const tags = parseHashtags(captionInput.value);
    if (!tags.length) {
      emitStatus('no hashtags to copy yet', 'warn');
      return;
    }
    copyText(tags.map(t => '#' + t).join(' '), 'copied ' + tags.length + ' hashtags');
  });

  // -- live recompute ----
  titleInput.addEventListener('input', recompute);
  captionInput.addEventListener('input', recompute);

  function renderFlags(caption) {
    const matches = findFlags(caption, activeFlagWords);
    if (!matches.length) {
      flagsSummary.textContent = 'no flagged words';
    } else {
      const counts = new Map();
      for (const m of matches) {
        counts.set(m.word, (counts.get(m.word) || 0) + 1);
      }
      flagsSummary.replaceChildren(
        el('b', null, 'flagged:'),
        document.createTextNode(
          [...counts.entries()].map(([w, n]) => w + ' x' + n).join(', ')
        )
      );
    }

    // caption preview with one <mark> per match; overlapping ranges keep
    // the first match
    flagsPreview.replaceChildren();
    let pos = 0;
    for (const m of matches) {
      if (m.index < pos) continue;
      if (m.index > pos) {
        flagsPreview.appendChild(document.createTextNode(caption.slice(pos, m.index)));
      }
      flagsPreview.appendChild(
        el('mark', null, caption.slice(m.index, m.index + m.word.length))
      );
      pos = m.index + m.word.length;
    }
    if (pos < caption.length) {
      flagsPreview.appendChild(document.createTextNode(caption.slice(pos)));
    }
    if (!caption.length) {
      flagsPreview.appendChild(
        document.createTextNode('(caption preview with matches highlighted)')
      );
    }
  }

  function renderTags(caption) {
    const tags = parseHashtags(caption);
    tagsWrap.replaceChildren();
    if (!tags.length) {
      tagsWrap.appendChild(el('span', 'post-tags-empty', 'no hashtags yet'));
    } else {
      for (const tag of tags) {
        tagsWrap.appendChild(el('span', 'post-tag', '#' + tag));
      }
    }
  }

  function recompute() {
    const titleText = titleInput.value;
    const captionText = captionInput.value;
    for (const row of rows) {
      const st = countStatus(
        row.def.field === 'title' ? titleText : captionText,
        row.def.limit
      );
      row.count.textContent = st.count + ' / ' + row.def.limit;
      row.pill.textContent = st.ok ? 'fits' : 'over';
      row.pill.className = 'pill ' + (st.ok ? 'ok' : 'err');
      row.fill.style.width = Math.min(st.pct, 100) + '%';
      row.fill.className = 'post-bar-fill' + (st.ok ? '' : ' over');
    }
    renderFlags(captionText);
    renderTags(captionText);
  }

  recompute();
}

registerTool('post', { title: 'Post Checker', group: 'POST', mount });
