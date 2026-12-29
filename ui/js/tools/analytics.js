// SHOWDECK — Stream Analytics & Viewer Loyalty Dashboard (route #/analytics).
//
// Combines multi-session history analytics (/api/analytics) with persistent
// Viewer Points, Ranks & Rewards management (/api/loyalty) — 100% local.

import { registerTool, emitStatus } from '../main.js';
import { on as busOn } from '../core/bus.js';
import { MAX_REWARDS, REWARD_ID_MAX, normalizeRewardId } from '../core/loyalty-core.js';
import {
  getState,
  fetchAnalytics,
  refreshLoyalty,
  updateLoyaltyConfig,
  adjustViewerPoints,
  resetLoyaltyPoints,
} from '../live/session.js';

const PLAT_COLORS = {
  tiktok: '#fe2c55',
  twitch: '#9146ff',
  kick: '#53fc18',
  youtube: '#ff0000',
  instagram: '#e1306c',
  facebook: '#1877f2',
  rumble: '#85c742',
  custom: '#38bdf8',
};

function fmtDur(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function fmtDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function ensureStyles() {
  if (document.getElementById('analytics-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'analytics-tool-css';
  style.textContent = `
.an-panel { max-width: 1060px; }
.an-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.an-head .panel-title { margin: 0; }
.an-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 10px; margin-bottom: 16px; }
.an-kpi {
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  padding: 13px 15px; box-shadow: var(--card-shadow); position: relative; overflow: hidden;
}
.an-kpi::before {
  content: ''; position: absolute; left: 0; top: 0; right: 0; height: 2px;
  background: linear-gradient(90deg, var(--accent), transparent 85%); opacity: 0.65;
}
.an-kpi .k { font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
.an-kpi .v { font-family: var(--font-mono); font-size: 24px; font-weight: 700; color: #fff; margin-top: 3px; font-variant-numeric: tabular-nums; }
.an-card {
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  padding: 16px 18px; margin-bottom: 16px; box-shadow: var(--card-shadow);
}
.an-sec {
  font-family: var(--font-mono); font-size: 10px; font-weight: 700; letter-spacing: 0.13em;
  text-transform: uppercase; color: var(--muted); margin-bottom: 11px;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.an-2col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
@media (max-width: 920px) { .an-2col { grid-template-columns: 1fr; } }
.an-btn {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 5px 12px; font: inherit; font-size: 12px; cursor: pointer;
}
.an-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.an-btn.primary { border-color: var(--accent); background: var(--accent-dim); color: #fff; font-weight: 600; }
.an-btn.sm { padding: 2px 7px; font-size: 11px; }
.an-input, .an-select {
  background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 6px; padding: 5px 8px; font: inherit; font-size: 12px;
}
.an-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.an-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.an-table th {
  text-align: left; font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--border);
}
.an-table td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); color: var(--text); }
.an-table tr:last-child td { border-bottom: none; }
.an-rank-pill {
  display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10.5px;
  font-weight: 700; border: 1px solid currentColor;
}
.an-plat-bar {
  display: flex; height: 18px; border-radius: 999px; overflow: hidden;
  background: var(--bg); border: 1px solid var(--border); margin-bottom: 10px;
}
.an-plat-legend { display: flex; flex-wrap: wrap; gap: 10px 16px; font-size: 12px; color: var(--muted); }
.an-plat-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }
.an-svg-wrap { width: 100%; overflow-x: auto; }
.an-svg { width: 100%; height: 180px; display: block; }
.an-muted { color: var(--muted); font-size: 12px; }
.an-link { color: var(--accent); text-decoration: none; font-weight: 600; }
.an-link:hover { text-decoration: underline; }
`;
  document.head.appendChild(style);
}

function buildTrendSvg(sessions) {
  const recent = sessions.slice(0, 14).reverse();
  const W = 520;
  const H = 170;
  const padL = 36;
  const padB = 26;
  const padT = 16;
  const padR = 12;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(10, ...recent.map((s) => Math.max(s.diamonds, s.comments * 10)));

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'an-svg');

  if (recent.length === 0) {
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', String(W / 2));
    t.setAttribute('y', String(H / 2));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('fill', '#7d8597');
    t.setAttribute('font-size', '12');
    t.textContent = 'Run a stream or Mock Mode session to populate charts';
    svg.appendChild(t);
    return svg;
  }

  // Horizontal grid lines
  for (let i = 0; i <= 3; i++) {
    const y = padT + (plotH * i) / 3;
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(padL));
    line.setAttribute('x2', String(W - padR));
    line.setAttribute('y1', String(y));
    line.setAttribute('y2', String(y));
    line.setAttribute('stroke', 'rgba(255,255,255,0.07)');
    svg.appendChild(line);
  }

  const slotW = plotW / Math.max(1, recent.length);
  const barW = Math.min(28, Math.max(8, slotW * 0.54));

  recent.forEach((s, i) => {
    const x = padL + i * slotW + (slotW - barW) / 2;
    const hDiam = (s.diamonds / maxVal) * plotH;
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(padT + plotH - hDiam));
    rect.setAttribute('width', String(barW));
    rect.setAttribute('height', String(Math.max(2, hDiam)));
    rect.setAttribute('rx', '4');
    rect.setAttribute('fill', 'var(--accent, #e63946)');
    rect.setAttribute('opacity', '0.88');
    const title = document.createElementNS(svgNS, 'title');
    title.textContent = `${s.name}: ${s.diamonds.toLocaleString()} diamonds, ${s.comments} comments`;
    rect.appendChild(title);
    svg.appendChild(rect);

    // Label (short day or #)
    const lbl = document.createElementNS(svgNS, 'text');
    lbl.setAttribute('x', String(x + barW / 2));
    lbl.setAttribute('y', String(H - 8));
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('fill', '#8b93a6');
    lbl.setAttribute('font-size', '9.5');
    const m = s.name.match(/\d{4}-(\d{2}-\d{2})/);
    lbl.textContent = m ? m[1] : '#' + (i + 1);
    svg.appendChild(lbl);
  });

  // Chat activity polyline overlay
  if (recent.length >= 2) {
    const pts = recent.map((s, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const cy = padT + plotH - ((s.comments * 10) / maxVal) * plotH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    }).join(' ');
    const poly = document.createElementNS(svgNS, 'polyline');
    poly.setAttribute('points', pts);
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', '#38bdf8');
    poly.setAttribute('stroke-width', '2.5');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(poly);
  }

  return svg;
}

function buildHoursSvg(byHour = []) {
  const W = 520;
  const H = 150;
  const padL = 12;
  const padB = 24;
  const padT = 12;
  const plotW = W - padL * 2;
  const plotH = H - padT - padB;
  const maxH = Math.max(1, ...byHour);
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'an-svg');
  svg.style.height = '150px';

  const slot = plotW / 24;
  for (let h = 0; h < 24; h++) {
    const v = byHour[h] || 0;
    const bh = (v / maxH) * plotH;
    const r = document.createElementNS(svgNS, 'rect');
    r.setAttribute('x', String(padL + h * slot + 2));
    r.setAttribute('y', String(padT + plotH - bh));
    r.setAttribute('width', String(Math.max(4, slot - 4)));
    r.setAttribute('height', String(Math.max(2, bh)));
    r.setAttribute('rx', '3');
    r.setAttribute('fill', v > 0 ? '#3dd68c' : 'rgba(255,255,255,0.08)');
    r.setAttribute('opacity', v > 0 ? String(0.35 + 0.65 * (v / maxH)) : '1');
    const title = document.createElementNS(svgNS, 'title');
    title.textContent = `${String(h).padStart(2, '0')}:00 — ${v} events`;
    r.appendChild(title);
    svg.appendChild(r);

    if (h % 4 === 0) {
      const lbl = document.createElementNS(svgNS, 'text');
      lbl.setAttribute('x', String(padL + h * slot + slot / 2));
      lbl.setAttribute('y', String(H - 6));
      lbl.setAttribute('text-anchor', 'middle');
      lbl.setAttribute('fill', '#8b93a6');
      lbl.setAttribute('font-size', '9.5');
      lbl.textContent = `${String(h).padStart(2, '0')}h`;
      svg.appendChild(lbl);
    }
  }
  return svg;
}

registerTool('analytics', {
  title: 'Analytics & Loyalty',
  group: 'POST',
  mount(el) {
    ensureStyles();

    const s = getState();
    let analyticsData = null;

    const root = document.createElement('div');
    root.className = 'an-panel';

    const head = document.createElement('div');
    head.className = 'an-head';
    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Stream Analytics & Viewer Loyalty';
    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'an-btn primary';
    refreshBtn.textContent = '↻ Refresh Data';
    head.append(title, refreshBtn);

    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Recent stream history (up to the latest 30 local session logs) plus persistent viewer points, ranks, and !redeem rewards.';
    root.append(head, lede);

    const kpiGrid = document.createElement('div');
    kpiGrid.className = 'an-kpis';
    function makeKpi(lbl) {
      const c = document.createElement('div');
      c.className = 'an-kpi';
      const k = document.createElement('div');
      k.className = 'k';
      k.textContent = lbl;
      const v = document.createElement('div');
      v.className = 'v';
      v.textContent = '0';
      c.append(k, v);
      kpiGrid.appendChild(c);
      return v;
    }
    const kStreams = makeKpi('Sessions');
    const kDiamonds = makeKpi('Diamonds');
    const kLikes = makeKpi('Likes');
    const kFollows = makeKpi('Follows');
    const kViewers = makeKpi('Unique Viewers');
    const kPeak = makeKpi('Peak Events/Min');
    root.appendChild(kpiGrid);

    const chartsRow = document.createElement('div');
    chartsRow.className = 'an-2col';

    const trendCard = document.createElement('div');
    trendCard.className = 'an-card';
    trendCard.innerHTML = '<div class="an-sec"><span>DIAMONDS &amp; CHAT TREND (RECENT STREAMS)</span><span class="an-muted">Bars: 💎 · Line: Chat</span></div>';
    const trendWrap = document.createElement('div');
    trendWrap.className = 'an-svg-wrap';
    trendCard.appendChild(trendWrap);

    const hoursCard = document.createElement('div');
    hoursCard.className = 'an-card';
    hoursCard.innerHTML = '<div class="an-sec"><span>BEST STREAMING HOURS &amp; PLATFORM MIX</span></div>';
    const platBar = document.createElement('div');
    platBar.className = 'an-plat-bar';
    const platLegend = document.createElement('div');
    platLegend.className = 'an-plat-legend';
    platLegend.style.marginBottom = '10px';
    const hoursWrap = document.createElement('div');
    hoursWrap.className = 'an-svg-wrap';
    hoursCard.append(platBar, platLegend, hoursWrap);

    chartsRow.append(trendCard, hoursCard);
    root.appendChild(chartsRow);

    // Loyalty 2-col: Top Viewers Leaderboard + Rewards & Rates Manager
    const loyRow = document.createElement('div');
    loyRow.className = 'an-2col';

    const lbCard = document.createElement('div');
    lbCard.className = 'an-card';
    const lbHead = document.createElement('div');
    lbHead.className = 'an-sec';
    lbHead.innerHTML = '<span>🏆 VIEWER LOYALTY &amp; RANKS</span>';
    const resetPtsBtn = document.createElement('button');
    resetPtsBtn.type = 'button';
    resetPtsBtn.className = 'an-btn sm';
    resetPtsBtn.textContent = 'Reset all points';
    resetPtsBtn.addEventListener('click', async () => {
      if (!confirm('Reset all viewer points and redemption history?')) return;
      try {
        await resetLoyaltyPoints();
        emitStatus('loyalty points reset', 'warn');
      } catch (err) {
        emitStatus('loyalty: reset failed — ' + (err?.message || 'request failed'), 'err');
      }
    });
    lbHead.appendChild(resetPtsBtn);
    const lbTableWrap = document.createElement('div');
    lbCard.append(lbHead, lbTableWrap);

    const cfgCard = document.createElement('div');
    cfgCard.className = 'an-card';
    cfgCard.innerHTML = '<div class="an-sec"><span>POINTS RATES &amp; !REDEEM REWARDS</span></div>';
    const ratesRow = document.createElement('div');
    ratesRow.className = 'an-row';
    ratesRow.style.marginBottom = '12px';

    function makeRate(lbl, key) {
      const wrap = document.createElement('label');
      wrap.className = 'an-muted';
      wrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
      const inp = document.createElement('input');
      inp.className = 'an-input';
      inp.type = 'number';
      inp.min = '0';
      inp.step = '1';
      inp.style.width = '58px';
      inp.addEventListener('change', () => {
        updateLoyaltyConfig({ [key]: Math.max(0, Number(inp.value) || 0) }).catch((err) => {
          emitStatus('loyalty: could not update rate — ' + (err?.message || 'request failed'), 'err');
          renderLoyalty();
        });
      });
      wrap.append(document.createTextNode(lbl), inp);
      ratesRow.appendChild(wrap);
      return inp;
    }
    const rComment = makeRate('Comment:', 'pointsPerComment');
    const rFollow = makeRate('Follow:', 'pointsPerFollow');
    const rSub = makeRate('Sub:', 'pointsPerSub');
    const rDiam = makeRate('Diamond:', 'pointsPerDiamond');

    const rewardsList = document.createElement('div');
    rewardsList.style.marginBottom = '10px';

    const addRewRow = document.createElement('div');
    addRewRow.className = 'an-row';
    const rewIdIn = document.createElement('input');
    rewIdIn.className = 'an-input';
    rewIdIn.placeholder = 'cmd (e.g. dance)';
    rewIdIn.maxLength = REWARD_ID_MAX;
    rewIdIn.style.width = '110px';
    const rewNameIn = document.createElement('input');
    rewNameIn.className = 'an-input';
    rewNameIn.placeholder = 'Reward name';
    rewNameIn.maxLength = 48;
    rewNameIn.style.flex = '1';
    const rewCostIn = document.createElement('input');
    rewCostIn.className = 'an-input';
    rewCostIn.type = 'number';
    rewCostIn.value = '200';
    rewCostIn.style.width = '68px';
    const rewActSel = document.createElement('select');
    rewActSel.className = 'an-select';
    rewActSel.innerHTML = '<option value="alert">OBS Alert</option><option value="wheel">Spin Wheel</option><option value="none">Log only</option>';
    const addRewBtn = document.createElement('button');
    addRewBtn.type = 'button';
    addRewBtn.className = 'an-btn primary';
    addRewBtn.textContent = '+ Add';
    addRewBtn.addEventListener('click', async () => {
      const cfg = (s.loyalty && s.loyalty.config) || { rewards: [] };
      const existing = cfg.rewards || [];
      const id = normalizeRewardId(rewIdIn.value);
      const name = rewNameIn.value.trim() || id;
      if (!id) {
        emitStatus('loyalty: enter a reward command (letters, numbers, - or _)', 'warn');
        return;
      }
      if (existing.length >= MAX_REWARDS) {
        emitStatus(`loyalty: maximum of ${MAX_REWARDS} rewards reached — remove one first`, 'warn');
        return;
      }
      if (existing.some((r) => normalizeRewardId(r.id) === id)) {
        emitStatus(`loyalty: !redeem ${id} already exists`, 'warn');
        return;
      }
      const next = [...existing, {
        id,
        name,
        cost: Math.max(1, Number(rewCostIn.value) || 100),
        action: rewActSel.value,
        alertText: `{user} redeemed ${name}!`,
      }];
      try {
        await updateLoyaltyConfig({ rewards: next });
        rewIdIn.value = '';
        rewNameIn.value = '';
        emitStatus(`loyalty: added !redeem ${id}`, 'ok');
      } catch (err) {
        emitStatus('loyalty: could not add reward — ' + (err?.message || 'request failed'), 'err');
      }
    });
    addRewRow.append(rewIdIn, rewNameIn, rewCostIn, rewActSel, addRewBtn);

    const redemptionsEl = document.createElement('div');
    redemptionsEl.className = 'an-muted';
    redemptionsEl.style.marginTop = '12px';

    cfgCard.append(ratesRow, rewardsList, addRewRow, redemptionsEl);
    loyRow.append(lbCard, cfgCard);
    root.appendChild(loyRow);

    const sessCard = document.createElement('div');
    sessCard.className = 'an-card';
    sessCard.innerHTML = '<div class="an-sec"><span>RECORDED STREAM SESSIONS (CLICK TO OPEN IN CLIPS)</span></div>';
    const sessWrap = document.createElement('div');
    sessCard.appendChild(sessWrap);
    root.appendChild(sessCard);

    el.appendChild(root);

    function renderAnalytics() {
      const d = analyticsData;
      if (!d) return;
      kStreams.textContent = String(d.totals.streams);
      kDiamonds.textContent = d.totals.diamonds.toLocaleString();
      kLikes.textContent = d.totals.likes.toLocaleString();
      kFollows.textContent = d.totals.follows.toLocaleString();
      kViewers.textContent = d.totals.uniqueUsers.toLocaleString();
      kPeak.textContent = String(d.totals.peakPerMin);

      trendWrap.replaceChildren(buildTrendSvg(d.sessions || []));
      hoursWrap.replaceChildren(buildHoursSvg(d.byHour || []));

      platBar.replaceChildren();
      platLegend.replaceChildren();
      const entries = Object.entries(d.platforms || {}).sort((a, b) => b[1] - a[1]);
      const pTotal = entries.reduce((acc, [, n]) => acc + n, 0) || 1;
      for (const [plat, cnt] of entries) {
        const pct = (cnt / pTotal) * 100;
        const seg = document.createElement('div');
        seg.style.width = pct + '%';
        seg.style.background = PLAT_COLORS[plat] || '#38bdf8';
        seg.title = `${plat}: ${Math.round(pct)}% (${cnt})`;
        platBar.appendChild(seg);

        const leg = document.createElement('span');
        leg.innerHTML = `<span class="an-plat-dot" style="background:${PLAT_COLORS[plat] || '#38bdf8'}"></span>${plat.toUpperCase()} ${Math.round(pct)}%`;
        platLegend.appendChild(leg);
      }

      sessWrap.replaceChildren();
      if (!d.sessions || d.sessions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'an-muted';
        empty.textContent = 'No session logs recorded yet. Start Mock Mode or connect a stream on the Live Panel.';
        sessWrap.appendChild(empty);
        return;
      }
      const tbl = document.createElement('table');
      tbl.className = 'an-table';
      tbl.innerHTML = '<thead><tr><th>Session</th><th>Started</th><th>Length</th><th>💎</th><th>Likes</th><th>Chat</th><th>Peak/m</th><th></th></tr></thead>';
      const tb = document.createElement('tbody');
      for (const sess of d.sessions.slice(0, 15)) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          `<td>${sess.name}</td>` +
          `<td>${fmtDate(sess.startedAt)}</td>` +
          `<td>${fmtDur(sess.durationSec)}</td>` +
          `<td>${sess.diamonds.toLocaleString()}</td>` +
          `<td>${sess.likes.toLocaleString()}</td>` +
          `<td>${sess.comments.toLocaleString()}</td>` +
          `<td>${sess.peakPerMin}</td>` +
          `<td><a class="an-link" href="#/clips?session=${encodeURIComponent(sess.name)}">Clips →</a></td>`;
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);
      sessWrap.appendChild(tbl);
    }

    let rewardsKey;
    let viewerRows;

    function renderLoyalty() {
      const loy = s.loyalty || { config: null, topViewers: [], recentRedemptions: [] };
      const cfg = loy.config;
      if (cfg) {
        if (document.activeElement !== rComment) rComment.value = String(cfg.pointsPerComment ?? 5);
        if (document.activeElement !== rFollow) rFollow.value = String(cfg.pointsPerFollow ?? 50);
        if (document.activeElement !== rSub) rSub.value = String(cfg.pointsPerSub ?? 250);
        if (document.activeElement !== rDiam) rDiam.value = String(cfg.pointsPerDiamond ?? 2);
      }

      // Include hidden fields (e.g. alertText) used when removing a reward.
      const key = cfg && JSON.stringify(cfg.rewards || []);
      if (cfg && key !== rewardsKey) {
        rewardsList.replaceChildren();
        const tbl = document.createElement('table');
        tbl.className = 'an-table';
        tbl.innerHTML = '<thead><tr><th>Command</th><th>Reward</th><th>Cost</th><th>Action</th><th></th></tr></thead>';
        const tb = document.createElement('tbody');
        (cfg.rewards || []).forEach((rw, idx) => {
          const tr = document.createElement('tr');
          const td1 = document.createElement('td');
          td1.innerHTML = `<code>!redeem ${rw.id}</code>`;
          const td2 = document.createElement('td');
          td2.textContent = rw.name;
          const td3 = document.createElement('td');
          td3.textContent = rw.cost + ' pts';
          const td4 = document.createElement('td');
          td4.textContent = rw.action;
          const td5 = document.createElement('td');
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'an-btn sm';
          rm.textContent = '×';
          rm.addEventListener('click', () => {
            updateLoyaltyConfig({ rewards: cfg.rewards.filter((_, i) => i !== idx) }).catch((err) => {
              emitStatus('loyalty: could not remove reward — ' + (err?.message || 'request failed'), 'err');
            });
          });
          td5.appendChild(rm);
          tr.append(td1, td2, td3, td4, td5);
          tb.appendChild(tr);
        });
        tbl.appendChild(tb);
        rewardsList.appendChild(tbl);
        rewardsKey = key;
      }

      renderLeaderboard((loy.topViewers || []).slice(0, 15));

      const recs = loy.recentRedemptions || [];
      const text = recs.length
        ? 'Recent redemptions: ' + recs.slice(0, 4).map((r) => `${r.user} → ${r.rewardName}`).join(' · ')
        : 'Viewers type !points or !redeem <cmd> in chat on any connected platform.';
      if (redemptionsEl.textContent !== text) redemptionsEl.textContent = text;
    }

    function renderLeaderboard(viewers) {
      // The adjustment buttons capture user and platform. Rebuild when either changes.
      if (viewerRows && viewerRows.length === viewers.length &&
          viewerRows.every((r, i) => r.user === viewers[i].user && r.platform === viewers[i].platform)) {
        viewerRows.forEach((row, i) => updateViewer(row, viewers[i]));
        return;
      }
      viewerRows = [];
      lbTableWrap.replaceChildren();
      if (viewers.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'an-muted';
        empty.textContent = 'No viewers tracked yet — points accumulate automatically as viewers chat, like, follow, and gift.';
        lbTableWrap.appendChild(empty);
      } else {
        const tbl = document.createElement('table');
        tbl.className = 'an-table';
        tbl.innerHTML = '<thead><tr><th>Viewer</th><th>Rank</th><th>Points</th><th>💎</th><th>Adjust</th></tr></thead>';
        const tb = document.createElement('tbody');
        for (const v of viewers) {
          const tr = document.createElement('tr');
          const tdU = document.createElement('td');
          tdU.textContent = v.user;
          const tdR = document.createElement('td');
          const pill = document.createElement('span');
          pill.className = 'an-rank-pill';
          tdR.appendChild(pill);
          const tdP = document.createElement('td');
          tdP.style.fontFamily = 'var(--font-mono)';
          const tdD = document.createElement('td');
          const row = { user: v.user, platform: v.platform, pill, tdP, tdD };
          updateViewer(row, v);
          viewerRows.push(row);
          const tdA = document.createElement('td');
          const plus = document.createElement('button');
          plus.type = 'button';
          plus.className = 'an-btn sm';
          plus.textContent = '+50';
          plus.addEventListener('click', () => {
            adjustViewerPoints(v.user, 50, v.platform).catch((err) => {
              emitStatus('loyalty: could not adjust points — ' + (err?.message || 'request failed'), 'err');
            });
          });
          const minus = document.createElement('button');
          minus.type = 'button';
          minus.className = 'an-btn sm';
          minus.style.marginLeft = '4px';
          minus.textContent = '-50';
          minus.addEventListener('click', () => {
            adjustViewerPoints(v.user, -50, v.platform).catch((err) => {
              emitStatus('loyalty: could not adjust points — ' + (err?.message || 'request failed'), 'err');
            });
          });
          tdA.append(plus, minus);
          tr.append(tdU, tdR, tdP, tdD, tdA);
          tb.appendChild(tr);
        }
        tbl.appendChild(tb);
        lbTableWrap.appendChild(tbl);
      }
    }

    function updateViewer(row, v) {
      const prev = row.previous;
      if (!prev || prev.rankColor !== v.rankColor) row.pill.style.color = v.rankColor || '#38bdf8';
      if (!prev || prev.rank !== v.rank) row.pill.textContent = v.rank;
      if (!prev || prev.points !== v.points) row.tdP.textContent = v.points.toLocaleString();
      if (!prev || prev.diamonds !== v.diamonds) row.tdD.textContent = v.diamonds.toLocaleString();
      row.previous = v;
    }

    async function loadAll() {
      let fetched = null;
      try {
        fetched = await fetchAnalytics();
      } catch (err) {
        emitStatus('analytics: could not load session history — ' + (err?.message || 'offline'), 'warn');
      }
      if (fetched) {
        analyticsData = fetched;
        renderAnalytics();
      }
      try {
        await refreshLoyalty();
        renderLoyalty();
      } catch (err) {
        emitStatus('loyalty: could not load points — ' + (err?.message || 'offline'), 'warn');
      }
    }

    refreshBtn.addEventListener('click', loadAll);

    const off = busOn('session:updated', ({ kind } = {}) => {
      if (!root.isConnected) { off(); return; }
      if (kind === 'loyalty' || kind === 'status') renderLoyalty();
    });

    loadAll();
  },
});
