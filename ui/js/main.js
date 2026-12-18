// BACKSTAGE — Phase 0 UI kernel: tool registry + hash router.
// Plain ES modules, no build step, no network.

const registry = {};

// -- public API -----------------------------------------------------------

/**
 * Register a tool panel.
 * @param {string} id  route id ('overlay' == hash '#/overlay')
 * @param {{title: string, group: string, mount: (el: HTMLElement) => void}} def
 */
export function registerTool(id, def) {
  registry[id] = def;
}

/**
 * Update the bridge status pill in the footer bar.
 * @param {string} text new pill text
 * @param {string} [cls] extra pill class: 'ok' | 'warn' | 'err'
 */
export function emitStatus(text, cls = '') {
  const el = document.getElementById('bridge-status');
  if (!el) return;
  el.textContent = text;
  el.className = 'pill' + (cls ? ' ' + cls : '');
}

// -- router ---------------------------------------------------------------

function routeId() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return raw || 'home';
}

function setActiveNav(id) {
  for (const link of document.querySelectorAll('.nav-item')) {
    link.classList.toggle('active', link.getAttribute('href') === '#/' + id);
  }
}

function renderTodo(el) {
  const div = document.createElement('div');
  div.className = 'todo';
  div.textContent = 'coming in a later phase';
  el.appendChild(div);
}

let renderSeq = 0;

async function render() {
  const panel = document.getElementById('panel');
  if (!panel) return;
  const id = routeId();
  const seq = ++renderSeq;
  setActiveNav(id);

  let def = registry[id];

  // Not registered yet: the tool may live in a module that simply has not
  // been loaded — ./tools/<id>.js registers itself on import. Try once; a
  // missing module degrades to the placeholder below.
  if (!def && /^[a-z0-9-]+$/i.test(id)) {
    try {
      await import('./tools/' + id + '.js');
    } catch {
      // no such module (yet) — fall through to the placeholder
    }
    if (seq !== renderSeq) return; // superseded by a newer navigation
    def = registry[id];
  }

  panel.innerHTML = '';
  if (def && typeof def.mount === 'function') {
    def.mount(panel);
  } else {
    renderTodo(panel);
  }
}

// -- built-in tools -------------------------------------------------------

// Real home panel: what the toolkit is + current bridge status.
registerTool('home', {
  title: 'Home',
  group: 'HOME',
  mount(el) {
    const h = document.createElement('h1');
    h.className = 'panel-title';
    h.textContent = 'Welcome to BACKSTAGE';

    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'A local-first creator toolkit for streamers. Everything runs in this ' +
      'window — no build step, no cloud, nothing uploaded. Pick a tool in ' +
      'the sidebar to get started.';

    const list = document.createElement('ul');
    list.className = 'tool-list';
    const groups = [
      ['MAKE', 'Overlay, Scene and Thumbnail builders for your stream look.'],
      ['POST', 'Clips library, post composer and a content calendar.'],
      ['PROTECT', 'Safety kit: moderation helpers and blocklists.'],
      ['LIVE', 'Live Panel — run the stream from a single screen.'],
    ];
    for (const [label, desc] of groups) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = label + ' — ';
      li.appendChild(strong);
      li.appendChild(document.createTextNode(desc));
      list.appendChild(li);
    }

    const statusEl = document.getElementById('bridge-status');
    const note = document.createElement('p');
    note.className = 'bridge-note';
    note.textContent =
      'Bridge status: ' +
      (statusEl ? statusEl.textContent : 'bridge: checking...') +
      '. The bridge links this UI to the desktop companion app and is wired ' +
      'up in a later phase.';

    el.appendChild(h);
    el.appendChild(lede);
    el.appendChild(list);
    el.appendChild(note);
  },
});

// No pre-registered stubs: every tool module lives in ui/js/tools/<id>.js and
// the router lazy-imports it on first route hit. Stubbing an id whose module
// exists shadows it forever; that cost a fix in phase 2.

// -- boot -----------------------------------------------------------------

window.addEventListener('hashchange', render);
if (document.readyState === 'complete') {
  render();
} else {
  window.addEventListener('load', render);
}
