// SHOWDECK mock event source (Phase 1).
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
  { gift: 'galaxy', count: 1, diamonds: 1000 },
  { gift: 'lion', count: 1, diamonds: 29999 },
];

function randUser() {
  return `viewer_${2 + Math.floor(Math.random() * 9998)}`;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

const PLATFORMS = ['tiktok', 'tiktok', 'twitch', 'kick', 'youtube'];

function makeMockGenerator() {
  let viewers = 128 + Math.floor(Math.random() * 60);
  let battleTicks = 0;
  let scoreA = 0;
  let scoreB = 0;

  return function randomEvent() {
    const user = randUser();
    const platform = pick(PLATFORMS);
    const ts = Date.now();
    const roll = Math.random();

    if (battleTicks > 0 && roll < 0.25) {
      battleTicks -= 1;
      scoreA += 50 + Math.floor(Math.random() * 350);
      scoreB += 50 + Math.floor(Math.random() * 350);
      const active = battleTicks > 0;
      return {
        type: 'battle',
        platform: 'tiktok',
        status: active ? 'update' : 'end',
        active,
        competitors: [
          { id: 'host', name: 'You (Host)', score: scoreA },
          { id: 'rival', name: '@rival_live', score: scoreB },
        ],
        ts,
      };
    }

    if (roll < 0.08) {
      viewers = Math.max(12, viewers + Math.floor(Math.random() * 19) - 8);
      return { type: 'viewers', platform: 'tiktok', count: viewers, ts };
    }
    if (roll < 0.10) {
      return { type: 'envelope', platform: 'tiktok', user, coins: 20 + Math.floor(Math.random() * 80), people: 10, ts };
    }
    if (roll < 0.12 && battleTicks === 0) {
      battleTicks = 5;
      scoreA = 120;
      scoreB = 95;
      return {
        type: 'battle',
        platform: 'tiktok',
        status: 'start',
        active: true,
        competitors: [
          { id: 'host', name: 'You (Host)', score: scoreA },
          { id: 'rival', name: '@rival_live', score: scoreB },
        ],
        ts,
      };
    }
    if (roll < 0.22) {
      const g = pick(GIFTS);
      return { type: 'gift', platform, user, gift: g.gift, diamonds: g.diamonds, count: g.count, ts };
    }
    if (roll < 0.58) {
      return { type: 'like', platform, user, count: 1 + Math.floor(Math.random() * 20), ts };
    }
    if (roll < 0.84) {
      return { type: 'comment', platform, user, text: pick(COMMENTS), ts };
    }
    if (roll < 0.92) {
      return { type: 'follow', platform, user, ts };
    }
    return { type: 'share', platform, user, ts };
  };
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

  const nextEvent = makeMockGenerator();
  emit({ type: 'system', text: 'mock', ts: Date.now() });
  emit({ type: 'viewers', platform: 'tiktok', count: 142, ts: Date.now() });

  const intervalMs = Math.max(1, Math.round(1000 / Math.max(ratePerSec, 0.001)));
  const timer = setInterval(() => {
    emit(nextEvent());
  }, intervalMs);

  return function stopMock() {
    clearInterval(timer);
  };
}
