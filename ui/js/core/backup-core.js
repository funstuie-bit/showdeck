// SHOWDECK — Pure 1-click Settings Backup & Restore serializer/validator.
// Packages Brand Kit, Goals, Games, Moderation, Highlights, Spin Wheel,
// Subathon Timer, TTS, Rules, Loyalty config, and UI preferences into one JSON file.

export const BACKUP_FORMAT = 'showdeck-backup';
export const BACKUP_SCHEMA_VERSION = 1;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function nonNegNum(v, fallback) {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function isValidRuleRow(r) {
  return Boolean(
    r &&
    typeof r === 'object' &&
    !Array.isArray(r) &&
    r.when &&
    typeof r.when === 'object' &&
    !Array.isArray(r.when) &&
    typeof r.when.type === 'string' &&
    r.when.type.trim() !== '' &&
    Array.isArray(r.then) &&
    r.then.every((a) => a && typeof a === 'object' && !Array.isArray(a) && typeof a.do === 'string' && a.do.trim() !== '')
  );
}

/**
 * Build a versioned, portable SHOWDECK settings backup object.
 */
export function buildBackupPayload({
  appVersion = '0.12.0',
  brand = null,
  goals = null,
  games = null,
  moderation = null,
  highlights = null,
  wheel = null,
  timer = null,
  tts = null,
  rules = [],
  loyaltyConfig = null,
  theme = 'slate',
  monitorPrefs = null,
} = {}) {
  const cleanWheel = wheel && Array.isArray(wheel.slices)
    ? { slices: clone(wheel.slices) }
    : null;

  const cleanTimer = timer && typeof timer === 'object'
    ? {
        remainingSec: Math.floor(nonNegNum(timer.remainingSec, 1800)),
        label: String(timer.label || 'SUBATHON TIMER'),
        secPerFollow: nonNegNum(timer.secPerFollow, 30),
        secPerSub: nonNegNum(timer.secPerSub, 300),
        secPerDiamond: nonNegNum(timer.secPerDiamond, 1),
      }
    : null;

  const cleanRules = Array.isArray(rules)
    ? rules
        .filter(isValidRuleRow)
        .map((r) => ({
          id: typeof r.id === 'string' ? r.id : '',
          enabled: r.enabled !== false,
          when: clone(r.when),
          then: clone(r.then),
          cooldown: nonNegNum(r.cooldown, 10),
        }))
    : [];

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: String(appVersion || '0.12.0'),
    exportedAt: new Date().toISOString(),
    settings: {
      ...(brand && typeof brand === 'object' ? { brand: clone(brand) } : {}),
      ...(goals && typeof goals === 'object' ? { goals: clone(goals) } : {}),
      ...(games && typeof games === 'object' ? { games: clone(games) } : {}),
      ...(moderation && typeof moderation === 'object' ? { moderation: clone(moderation) } : {}),
      ...(highlights && typeof highlights === 'object' ? { highlights: clone(highlights) } : {}),
      ...(cleanWheel ? { wheel: cleanWheel } : {}),
      ...(cleanTimer ? { timer: cleanTimer } : {}),
      ...(tts && typeof tts === 'object' ? { tts: clone(tts) } : {}),
    },
    rules: cleanRules,
    ...(loyaltyConfig && typeof loyaltyConfig === 'object' ? { loyaltyConfig: clone(loyaltyConfig) } : {}),
    ui: {
      theme: theme === 'light' ? 'light' : 'slate',
      ...(monitorPrefs && typeof monitorPrefs === 'object' ? { monitorPrefs: clone(monitorPrefs) } : {}),
    },
  };
}

/**
 * Parse and validate a SHOWDECK backup JSON string.
 * Returns { ok: true, backup, summary } or { ok: false, error }.
 */
export function parseBackupPayload(rawText) {
  let parsed;
  try {
    parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup file has an invalid structure.' };
  }
  if (parsed.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: parsed.format
        ? `Unsupported backup format: "${parsed.format}".`
        : 'Missing SHOWDECK backup format header.',
    };
  }
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup schema version: ${parsed.schemaVersion}.` };
  }

  let settings = null;
  if ('settings' in parsed && parsed.settings !== undefined) {
    if (!parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) {
      return { ok: false, error: 'Backup settings section must be an object.' };
    }
    settings = parsed.settings;
  }

  let rules = null;
  if ('rules' in parsed && parsed.rules !== undefined) {
    if (!Array.isArray(parsed.rules)) {
      return { ok: false, error: 'Backup rules must be an array.' };
    }
    for (let i = 0; i < parsed.rules.length; i++) {
      if (!isValidRuleRow(parsed.rules[i])) {
        return { ok: false, error: `Backup contains an invalid rule at index ${i}.` };
      }
    }
    rules = clone(parsed.rules);
  }

  let loyaltyConfig = null;
  if ('loyaltyConfig' in parsed && parsed.loyaltyConfig !== undefined && parsed.loyaltyConfig !== null) {
    if (typeof parsed.loyaltyConfig !== 'object' || Array.isArray(parsed.loyaltyConfig)) {
      return { ok: false, error: 'Backup loyaltyConfig must be an object.' };
    }
    loyaltyConfig = parsed.loyaltyConfig;
  }

  const ui = parsed.ui && typeof parsed.ui === 'object' && !Array.isArray(parsed.ui)
    ? parsed.ui
    : {};

  if (!settings && !rules && !loyaltyConfig) {
    return { ok: false, error: 'This backup file does not contain SHOWDECK settings or rules.' };
  }

  const statePatch = {};
  if (settings) {
    for (const key of ['brand', 'goals', 'games', 'moderation', 'highlights', 'wheel', 'timer', 'tts']) {
      if (settings[key] && typeof settings[key] === 'object' && !Array.isArray(settings[key])) {
        statePatch[key] = clone(settings[key]);
      }
    }
    // Preserve single-goal compatibility mirror for bridge state & legacy consumers (core26).
    if (statePatch.goals && Number(statePatch.goals.diamonds) > 0) {
      statePatch.goal = { target: Math.floor(Number(statePatch.goals.diamonds)) };
    }
  }

  const summary = {
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : null,
    hasBrand: Boolean(statePatch.brand),
    hasGoals: Boolean(statePatch.goals),
    hasModeration: Boolean(statePatch.moderation),
    hasHighlights: Boolean(statePatch.highlights),
    hasWheel: Boolean(statePatch.wheel),
    hasTimer: Boolean(statePatch.timer),
    hasTts: Boolean(statePatch.tts),
    hasLoyalty: Boolean(loyaltyConfig),
    rulesCount: rules ? rules.length : 0,
    theme: ui.theme === 'light' ? 'light' : (ui.theme === 'slate' ? 'slate' : null),
  };

  return {
    ok: true,
    backup: {
      statePatch,
      rules,
      loyaltyConfig,
      ui: {
        theme: summary.theme,
        monitorPrefs: ui.monitorPrefs && typeof ui.monitorPrefs === 'object' ? clone(ui.monitorPrefs) : null,
      },
    },
    summary,
  };
}
