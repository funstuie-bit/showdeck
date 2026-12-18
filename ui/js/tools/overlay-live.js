// BACKSTAGE — OBS overlay route (#/overlay-live).
//
// No human sees this page: OBS loads it as a 1920x1080 browser source.
// On mount it strips the app chrome (transparent background, sidebar and
// status bar hidden, #panel padding gone), builds a fixed 1920x1080 stage
// centered and scaled to fit the source, and fills four widgets from the
// bridge event stream: goal bar (bottom), latest follower (top-right),
// gift ticker (bottom-left) and likes counter (top-left). Brand accent
// and text color come from the brand store; the goal target comes from
// localStorage, shared with the Live Panel.

import { registerTool } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import { startBridge, onEvent } from '../live/ws.js';
import { parseWidgetUrl } from '../core/widget-url.js';

const GOAL_KEY = 'backstage.goal';
const GOAL_DEFAULT = 5000;
const DESIGN_W = 1920;
const DESIGN_H = 1080;

let chromeCleanupWired = false;

function ensureStyles() {
  if (document.getElementById('overlay-live-css')) return;
  const style = document.createElement('style');
  style.id = 'overlay-live-css';
  style.textContent = `
/* OBS mode: the app shell disappears, only the transparent stage stays. */
html:has(body.obs-mode),
html:has(body.obs-mode) body { background: transparent !important; }
body.obs-mode { background: transparent !important; }
body.obs-mode nav.sidebar { display: none !important; }
body.obs-mode footer.statusbar { display: none !important; }
body.obs-mode #panel {
  margin: 0 !important; padding: 0 !important;
  max-width: none !important; background: transparent !important;
  overflow: hidden;
}

.obs-stage {
  position: fixed; left: 50%; top: 50%;
  width: 1920px; height: 1080px;
  pointer-events: none; z-index: 5;
}
.obs-corner {
  position: absolute; text-align: center;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.65);
}
.obs-likes { left: 48px; top: 44px; }
.obs-follow { right: 48px; top: 44px; }
.obs-gift { left: 48px; bottom: 120px; text-align: left; }
.obs-goal { position: absolute; left: 48px; right: 48px; bottom: 44px; }

.obs-w-label {
  font-size: 22px; letter-spacing: 0.18em;
  font-weight: 700; opacity: 0.9;
}
.obs-w-value { font-size: 46px; font-weight: 800; line-height: 1.15; }
.obs-likes-text { font-size: 40px; font-weight: 800; }
.obs-gift-text { font-size: 34px; font-weight: 800; }
.obs-goal-text {
  font-size: 20px; font-weight: 700; letter-spacing: 0.12em;
  margin-bottom: 8px; text-align: center;
}
.obs-goal-track {
  height: 26px; border-radius: 999px; overflow: hidden;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.28);
}
.obs-goal-fill { height: 100%; width: 0%; border-radius: 999px; transition: width 0.4s ease; }

@keyframes obs-ticker-in {
  from { opacity: 0; transform: translateY(16px); }
  to   { opacity: 1; transform: none; }
}
.obs-gift-in { animation: obs-ticker-in 0.45s ease both; }

.obs-featured {
  left: 50%; bottom: 130px; transform: translateX(-50%);
  max-width: 46%; text-align: center;
}
.obs-featured-user { font-size: 22px; font-weight: 800; opacity: 0.9; }
.obs-featured-text { font-size: 32px; font-weight: 800; line-height: 1.25; }

/* Light theme: wins over the brand color because !important beats the
   normal inline style on each widget box. */
.obs-light .obs-corner,
.obs-light .obs-goal { color: #101418 !important; }
.obs-light .obs-corner { text-shadow: 0 2px 14px rgba(255, 255, 255, 0.6); }
.obs-light .obs-goal .obs-goal-text { color: #101418 !important; }
.obs-light .obs-goal-track {
  background: rgba(0, 0, 0, 0.10);
  border-color: rgba(0, 0, 0, 0.25);
}
`;
  document.head.appendChild(style);
}

function readGoal() {
  const n = Number(localStorage.getItem(GOAL_KEY));
  return Number.isFinite(n) && n > 0 ? n : GOAL_DEFAULT;
}

function currentRoute() {
  return location.hash.replace(/^#\/?/, '').split('?')[0].trim() || 'home';
}

// Widget params ride the hash (#/overlay-live?widgets=likes,goal&theme=light),
// not location.search, because the whole app is hash-routed.
function hashQuery() {
  const h = location.hash;
  const qi = h.indexOf('?');
  return qi >= 0 ? h.slice(qi) : '';
}

// A human poking at the OBS URL in a normal tab may navigate away; the
// chrome has to come back with them. (OBS itself never navigates, so this
// only ever fires for humans.)
function wireChromeCleanup() {
  if (chromeCleanupWired) return;
  chromeCleanupWired = true;
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'overlay-live') document.body.classList.remove('obs-mode');
  });
}

registerTool('overlay-live', {
  title: 'Overlay Live',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    document.body.classList.add('obs-mode');
    wireChromeCleanup();
    startBridge(); // idempotent — safe on every mount

    const brand = getBrand();
    const accent = brand.accent || '#e63946';
    const textColor = brand.textColor || '#ffffff';

    // Widget selection from the hash query: no ?widgets= param means all
    // four corners (today's behavior); a list means only those render.
    const params = parseWidgetUrl(hashQuery());
    const show = (name) => params.widgets === null || params.widgets.includes(name);

    // -- stage: fixed 1920x1080, centered, scaled to the browser source --
    const stage = document.createElement('div');
    stage.className = 'obs-stage';
    if (params.theme === 'light') stage.classList.add('obs-light');

    const fit = () => {
      const s = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
      stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    };
    fit();
    const onResize = () => {
      if (!stage.isConnected) {
        window.removeEventListener('resize', onResize); // panel swapped out
        return;
      }
      fit();
    };
    window.addEventListener('resize', onResize);

    // (d) likes counter, top-left
    const likesBox = document.createElement('div');
    likesBox.className = 'obs-corner obs-likes';
    likesBox.style.color = textColor;
    const likesText = document.createElement('div');
    likesText.className = 'obs-likes-text';
    likesText.textContent = 'LIKES 0';
    likesBox.appendChild(likesText);

    // (b) latest follower, top-right
    const followBox = document.createElement('div');
    followBox.className = 'obs-corner obs-follow';
    followBox.style.color = textColor;
    const followLabel = document.createElement('div');
    followLabel.className = 'obs-w-label';
    followLabel.textContent = 'LATEST FOLLOWER';
    const followName = document.createElement('div');
    followName.className = 'obs-w-value obs-follow-name';
    followName.textContent = 'waiting...';
    followBox.appendChild(followLabel);
    followBox.appendChild(followName);

    // (c) gift ticker, bottom-left — fades in on every new gift
    const giftBox = document.createElement('div');
    giftBox.className = 'obs-corner obs-gift';
    giftBox.style.color = textColor;
    const giftText = document.createElement('div');
    giftText.className = 'obs-gift-text';
    giftText.style.opacity = '0'; // nothing to show until the first gift
    giftBox.appendChild(giftText);

    // (a) goal bar, along the bottom
    const target = readGoal();
    let diamonds = 0;
    const goalBox = document.createElement('div');
    goalBox.className = 'obs-goal';
    goalBox.style.color = textColor;
    const goalText = document.createElement('div');
    goalText.className = 'obs-goal-text';
    const goalTrack = document.createElement('div');
    goalTrack.className = 'obs-goal-track';
    const goalFill = document.createElement('div');
    goalFill.className = 'obs-goal-fill';
    goalFill.style.background = accent; // brand accent, inline style
    goalTrack.appendChild(goalFill);
    goalBox.appendChild(goalText);
    goalBox.appendChild(goalTrack);

    function renderGoal() {
      goalText.textContent = 'GOAL ' + diamonds + '/' + target + ' diamonds';
      goalFill.style.width = Math.min(100, (diamonds / target) * 100) + '%';
    }

    function retriggerFade() {
      giftText.style.opacity = '1';
      giftText.classList.remove('obs-gift-in');
      void giftText.offsetWidth; // restart the keyframe animation
      giftText.classList.add('obs-gift-in');
    }

    renderGoal();

    // (e) featured comment, centered low — fed by the bridge's /featured
    // relay (the Live Panel stars a comment, POSTs it, this polls it).
    // Hidden until something is there; OBS's browser cannot share
    // localStorage with the app page, hence the relay.
    const featuredBox = document.createElement('div');
    featuredBox.className = 'obs-corner obs-featured';
    featuredBox.style.color = textColor;
    featuredBox.style.display = 'none';
    const featuredLabel = document.createElement('div');
    featuredLabel.className = 'obs-w-label';
    featuredLabel.textContent = 'FEATURED';
    const featuredUser = document.createElement('div');
    featuredUser.className = 'obs-featured-user';
    const featuredTextEl = document.createElement('div');
    featuredTextEl.className = 'obs-featured-text';
    featuredBox.appendChild(featuredLabel);
    featuredBox.appendChild(featuredUser);
    featuredBox.appendChild(featuredTextEl);

    if (show('likes')) stage.appendChild(likesBox);
    if (show('follow')) stage.appendChild(followBox);
    if (show('gift')) stage.appendChild(giftBox);
    if (show('goal')) stage.appendChild(goalBox);
    if (show('featured')) stage.appendChild(featuredBox);
    el.appendChild(stage);

    // The router has no unmount hook, so the handler checks its own stage
    // and detaches itself once this panel is swapped out.
    let likesSum = 0;
    const offEvents = onEvent((ev) => {
      if (!stage.isConnected) { offEvents(); return; }
      if (ev.type === 'gift') {
        diamonds += Number(ev.diamonds) || 0;
        renderGoal();
        giftText.textContent = ev.user + ' sent ' + ev.gift + ' x' + ev.count;
        retriggerFade();
      } else if (ev.type === 'like') {
        likesSum += Number(ev.count) || 0;
        likesText.textContent = 'LIKES ' + likesSum;
      } else if (ev.type === 'follow') {
        followName.textContent = ev.user || 'someone';
      }
      // comments, shares, subscribes and system events are not overlay
      // material — the Live Panel and future rules engine handle those.
    });

    // Featured-comment relay poll: every 2s, detach with the panel.
    // Bridge down → keep hidden, retry next tick (no console spam).
    const featuredPoll = setInterval(async () => {
      if (!stage.isConnected) { clearInterval(featuredPoll); return; }
      try {
        const res = await fetch('/featured');
        if (res.status === 204) { featuredBox.style.display = 'none'; return; }
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.text) { featuredBox.style.display = 'none'; return; }
        featuredUser.textContent = data.user || '';
        featuredTextEl.textContent = String(data.text).slice(0, 300);
        featuredBox.style.display = '';
      } catch {
        featuredBox.style.display = 'none';
      }
    }, 2000);
  },
});
