// Pure event normalizers: TikTok payload shapes in, internal schema out.
// No npm imports here, node-testable without tiktok-live-connector installed.
// Field names verified against tiktok-live-connector 2.6.0 (tiktok-live-proto v3):
// WebcastChatMessage (content/comment), WebcastLikeMessage (count/likeCount),
// WebcastGiftMessage (giftDetails/gift/extendedGiftInfo + repeatCount),
// WebcastLinkMicBattle (action OPEN=4 FINISH=5, anchorsInfo wrappers),
// WebcastLinkMicArmies (armies map keyed by anchorId with hostscore).

const user = (e) => e.user?.displayId ?? e.user?.uniqueId ?? 'unknown';

export function normChat(e) {
  return { type: 'comment', user: user(e), text: e.content ?? e.comment ?? '', ts: Date.now() };
}

export function normLike(e) {
  // v3 carries per-message increment in `count` (never fall back to cumulative `total` / `totalLikeCount`).
  const raw = e.count ?? e.likeCount ?? 1;
  const count = Math.max(1, Math.floor(Number(raw) || 1));
  return { type: 'like', user: user(e), count, ts: Date.now() };
}

export function normGift(e) {
  const det = e.giftDetails ?? e.extendedGiftInfo ?? {};
  const nativeGift = e.gift && typeof e.gift === 'object' ? e.gift : {};
  const count = e.repeatCount ?? e.comboCount ?? 1;
  const giftName =
    det.giftName ?? det.name ??
    nativeGift.name ?? nativeGift.giftName ??
    e.giftName ??
    (e.giftId != null ? 'gift_' + e.giftId : 'gift');
  const unitDiamonds = det.diamondCount ?? nativeGift.diamondCount ?? e.diamondCount ?? 0;
  return {
    type: 'gift',
    user: user(e),
    gift: giftName,
    diamonds: (Number(unitDiamonds) || 0) * count,
    count,
    ts: Date.now(),
  };
}

const simple = (type) => (e) => ({ type, user: user(e), ts: Date.now() });
export const normFollow    = simple('follow');
export const normShare     = simple('share');
export const normSubscribe = simple('subscribe');

export function normRoomUser(e) {
  const raw = e?.viewerCount ?? e?.viewer_count ?? e?.total ?? 0;
  const count = Math.max(0, Math.floor(Number(raw) || 0));
  return { type: 'viewers', count, ts: Date.now() };
}

export function normEnvelope(e) {
  const info = e?.envelopeInfo ?? e?.displayData ?? e ?? {};
  const coins = Math.max(0, Math.floor(Number(info.coins ?? info.diamondCount ?? e?.coins ?? 0) || 0));
  const people = Math.max(0, Math.floor(Number(info.peopleCount ?? info.unpackAt ?? e?.peopleCount ?? 0) || 0));
  const sender = info.sendUserName ?? e?.user?.displayId ?? e?.user?.uniqueId ?? 'someone';
  return { type: 'envelope', user: String(sender), coins, people, ts: Date.now() };
}

function extractCompetitors(e) {
  const out = [];

  // Shape 1 (v3 WebcastLinkMicBattle): anchorsInfo = [{ key, value: { user: { userId, nickName/nickname, displayId } } }]
  if (Array.isArray(e?.anchorsInfo) && e.anchorsInfo.length > 0) {
    const scoreMap = new Map();
    if (Array.isArray(e?.armies)) {
      for (const w of e.armies) {
        const k = String(w?.key ?? w?.value?.anchorIdStr ?? '');
        const sc = Number(w?.value?.hostscore ?? w?.value?.hostScore ?? w?.value?.points ?? 0) || 0;
        if (k) scoreMap.set(k, sc);
      }
    }
    if (e?.battleResult && typeof e.battleResult === 'object') {
      for (const [k, r] of Object.entries(e.battleResult)) {
        const sc = Number(r?.score ?? r?.points ?? 0) || 0;
        if (k && sc > 0) scoreMap.set(String(k), sc);
      }
    }
    for (const wrapper of e.anchorsInfo) {
      const info = wrapper?.value ?? wrapper;
      const u = info?.user ?? info;
      const id = String(wrapper?.key ?? u?.userId ?? u?.id ?? out.length);
      const name = String(u?.nickName ?? u?.nickname ?? u?.displayId ?? u?.uniqueId ?? `Host ${out.length + 1}`);
      const score = Math.max(0, Math.floor(scoreMap.get(id) ?? Number(info?.score ?? info?.points ?? 0) ?? 0));
      out.push({ id, name, score });
    }
  }

  // Shape 2 (legacy/simplified): battleUsers / anchors / anchorInfo array
  const users = e?.battleUsers ?? e?.anchors ?? e?.anchorInfo;
  if (out.length === 0 && Array.isArray(users)) {
    for (const entry of users) {
      const u = entry?.battleGroup?.user ?? entry?.user ?? entry;
      const id = String(u?.userId ?? entry?.hostUserId ?? entry?.id ?? out.length);
      const name = String(u?.nickname ?? u?.nickName ?? u?.displayId ?? u?.uniqueId ?? entry?.name ?? `Host ${out.length + 1}`);
      const score = Math.max(0, Math.floor(Number(entry?.points ?? entry?.score ?? 0) || 0));
      out.push({ id, name, score });
    }
  }

  // Shape 3 (v3 WebcastLinkMicArmies or legacy battleItems):
  // v3 armies is a map { [anchorId]: { hostscore, anchorIdStr, userArmies: [...] } }
  // or array of wrappers [{ key, value: BattleUserArmies }]
  const items = e?.battleItems ?? e?.armies;
  if (out.length === 0 && items) {
    if (Array.isArray(items)) {
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem.value && typeof rawItem.value === 'object' ? rawItem.value : rawItem;
        const id = String(rawItem.key ?? item.anchorIdStr ?? item.hostUserId ?? item.userId ?? item.id ?? out.length);
        const groups = Array.isArray(item.battleGroups) ? item.battleGroups : [];
        const groupPts = groups.reduce((acc, g) => acc + (Number(g?.points) || 0), 0);
        const score = Math.max(
          0,
          Math.floor(Number(item.hostscore ?? item.hostScore ?? item.points ?? item.score ?? groupPts) || 0)
        );
        const firstUser = groups[0]?.users?.[0];
        const name = String(item.nickname ?? item.nickName ?? item.name ?? firstUser?.nickname ?? '');
        out.push({ id, name, score });
      }
    } else if (typeof items === 'object') {
      for (const [key, item] of Object.entries(items)) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.anchorIdStr || item.hostUserId || item.userId || key || out.length);
        const groups = Array.isArray(item.battleGroups) ? item.battleGroups : [];
        const groupPts = groups.reduce((acc, g) => acc + (Number(g?.points) || 0), 0);
        const score = Math.max(
          0,
          Math.floor(Number(item.hostscore ?? item.hostScore ?? item.points ?? item.score ?? groupPts) || 0)
        );
        const firstUser = groups[0]?.users?.[0];
        const name = String(item.nickname ?? item.nickName ?? item.name ?? firstUser?.nickname ?? '');
        out.push({ id, name, score });
      }
    }
  }

  return out.slice(0, 4);
}

// tiktok-live-proto v3 LinkMicBattleBattleAction:
//   OPEN = 4, FINISH = 5, CUT_SHORT = 6, CANCEL = 3, REJECT = 2, LEAVE_LINKMIC = 11
const BATTLE_END_ACTIONS = new Set([2, 3, 5, 6, 11]);

export function normBattle(e, status = 'update') {
  const competitors = extractCompetitors(e);
  const hasAction = e && e.action !== undefined && e.action !== null;
  const action = hasAction ? Number(e.action) : NaN;

  let active;
  let resolvedStatus = status;
  if (status === 'end' || BATTLE_END_ACTIONS.has(action)) {
    active = false;
    resolvedStatus = 'end';
  } else if (action === 4) {
    active = true;
    resolvedStatus = 'start';
  } else {
    active = true;
  }

  return {
    type: 'battle',
    status: resolvedStatus,
    active,
    competitors,
    ts: Date.now(),
  };
}
