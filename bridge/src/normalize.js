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
