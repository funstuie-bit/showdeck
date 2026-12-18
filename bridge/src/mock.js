// BACKSTAGE mock event source (Phase 1).
// Emits plausible internal-schema events forever — no TikTok credentials needed.

const COMMENTS = [
  'lets gooo',
  'first time catching one of these, love it',
  '!tts hello from the void',
  'the sound quality on this stream is unreal',
  'can we get a wheel spin?',
  'GG',
  'what mic are you using?',
  'just followed, keep it up',
];

const GIFTS = [
  { gift: 'rose', count: 1, diamonds: 1 },
  { gift: 'doughnut', count: 30, diamonds: 30 },
  { gift: 'lion', count: 1, diamonds: 29999 },
];

function randUser() {
  return `viewer_${2 + Math.floor(Math.random() * 9998)}`;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomEvent() {
  const user = randUser();
  const ts = Date.now();
  const roll = Math.random();
  if (roll < 0.10) {
    // 10% gifts: rose x1 (1 diamond), doughnut x30 (30 diamonds), lion x1 (29999 diamonds)
    const g = pick(GIFTS);
    return { type: 'gift', user, gift: g.gift, diamonds: g.diamonds, count: g.count, ts };
  }
  if (roll < 0.55) {
    // 45% likes, count 1-20
    return { type: 'like', user, count: 1 + Math.floor(Math.random() * 20), ts };
  }
  if (roll < 0.80) {
    // 25% comments
    return { type: 'comment', user, text: pick(COMMENTS), ts };
  }
  if (roll < 0.90) {
    // 10% follows
    return { type: 'follow', user, ts };
  }
  // 10% shares
  return { type: 'share', user, ts };
}

/**
 * startMock(broadcast, log, ratePerSec = 0.5)
 *
 * Emits one system 'mock' event immediately, then synthetic events forever on
 * an interval of 1000 / ratePerSec ms. Every event goes through BOTH
 * broadcast() and log.append(). Returns a stop() function.
 */
export function startMock(broadcast, log, ratePerSec = 0.5) {
  const emit = (event) => {
    broadcast(event);
    log.append(event);
  };

  emit({ type: 'system', text: 'mock', ts: Date.now() });

  const intervalMs = Math.max(1, Math.round(1000 / Math.max(ratePerSec, 0.001)));
  const timer = setInterval(() => {
    emit(randomEvent());
  }, intervalMs);

  return function stopMock() {
    clearInterval(timer);
  };
}
