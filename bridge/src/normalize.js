// Pure event normalizers: TikTok payload shapes in, internal schema out.
// No npm imports here, node-testable without tiktok-live-connector installed.
// Field names verified against 2.6.0 docs (ttlc.docs.isaackogan.com):
// event.content, event.user?.displayId, giftDetails, repeatCount. Defensive
// fallbacks are deliberate: payload shape varies by room/region and older
// flattened shapes exist in the wild.
const now = () => Date.now();
const user = e => e.user?.displayId ?? e.user?.uniqueId ?? 'unknown';

export function normChat(e) {
  return { type: 'comment', user: user(e), text: e.content ?? e.comment ?? '', ts: now() };
}

export function normLike(e) {
  return { type: 'like', user: user(e), count: e.likeCount ?? e.totalLikeCount ?? 1, ts: now() };
}

export function normGift(e) {
  const det = e.giftDetails ?? e.extendedGiftInfo ?? {};
  const count = e.repeatCount ?? e.comboCount ?? 1;
  return {
    type: 'gift',
    user: user(e),
    gift: det.giftName ?? det.name ?? e.giftName ?? (e.giftId != null ? 'gift_' + e.giftId : 'gift'),
    diamonds: (det.diamondCount ?? e.diamondCount ?? 0) * count,
    count,
    ts: now(),
  };
}

const simple = type => e => ({ type, user: user(e), ts: now() });
export const normFollow    = simple('follow');
export const normShare    = simple('share');
export const normSubscribe = simple('subscribe');

export function normRoomUser(e) {
  const raw = e?.viewerCount ?? e?.viewer_count ?? e?.total ?? 0;
  const count = Math.max(0, Math.floor(Number(raw) || 0));
  return { type: 'viewers', count, ts: now() };
}

export function normEnvelope(e) {
  const info = e?.envelopeInfo ?? e?.displayData ?? e ?? {};
  const coins = Math.max(0, Math.floor(Number(info.coins ?? info.diamondCount ?? e?.coins ?? 0) || 0));
  const people = Math.max(0, Math.floor(Number(info.peopleCount ?? info.unpackAt ?? e?.peopleCount ?? 0) || 0));
  const sender = info.sendUserName ?? e?.user?.displayId ?? e?.user?.uniqueId ?? 'someone';
  return { type: 'envelope', user: String(sender), coins, people, ts: now() };
}

function extractCompetitors(e) {
  const out = [];
  // Shape 1: battleUsers / anchors array (LINK_MIC_BATTLE)
  const users = e?.battleUsers ?? e?.anchors ?? e?.anchorInfo;
  if (Array.isArray(users)) {
    for (const entry of users) {
      const u = entry?.battleGroup?.user ?? entry?.user ?? entry;
      const id = String(u?.userId ?? entry?.hostUserId ?? entry?.id ?? out.length);
      const name = String(u?.nickname ?? u?.displayId ?? u?.uniqueId ?? entry?.name ?? `Host ${out.length + 1}`);
      const score = Math.max(0, Math.floor(Number(entry?.points ?? entry?.score ?? 0) || 0));
      out.push({ id, name, score });
    }
  }
  // Shape 2: battleItems array or map (LINK_MIC_ARMIES)
  const items = e?.battleItems ?? e?.armies;
  if (out.length === 0 && items) {
    const list = Array.isArray(items) ? items : Object.values(items);
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.hostUserId ?? item.userId ?? item.id ?? out.length);
      const groups = Array.isArray(item.battleGroups) ? item.battleGroups : [];
      const groupPts = groups.reduce((acc, g) => acc + (Number(g?.points) || 0), 0);
      const score = Math.max(0, Math.floor(Number(item.points ?? item.score ?? groupPts) || 0));
      const firstUser = groups[0]?.users?.[0];
      const name = String(item.nickname ?? item.name ?? firstUser?.nickname ?? '');
      out.push({ id, name, score });
    }
  }
  return out.slice(0, 4);
}

export function normBattle(e, status = 'update') {
  const competitors = extractCompetitors(e);
  const action = Number(e?.action);
  const active = status === 'end' ? false : (action === 4 ? false : true);
  return {
    type: 'battle',
    status: active ? status : 'end',
    active,
    competitors,
    ts: now(),
  };
}
