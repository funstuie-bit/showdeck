// SHOWDECK — Pure 1-click Settings Backup & Restore serializer/validator.
// Packages Brand Kit, Goals, Games, Moderation, Highlights, Spin Wheel,
// Subathon Timer, TTS, Rules, Loyalty config, and UI preferences into one JSON file.

export const BACKUP_FORMAT = 'showdeck-backup';
export const BACKUP_SCHEMA_VERSION = 1;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/**
 * Build a versioned, portable SHOWDECK settings backup object.
 */
export function buildBackupPayload({
  appVersion = '0.10.0',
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
        remainingSec: Number(timer.remainingSec) || 1800,
        label: String(timer.label || 'SUBATHON TIMER'),
        secPerFollow: Number(timer.secPerFollow) || 30,
        secPerSub: Number(timer.secPerSub) || 300,
        secPerDiamond: Number(timer.secPerDiamond) || 1,
      }
    : null;

  const cleanRules = Array.isArray(rules)
    ? rules
        .filter((r) => r && typeof r === 'object' && r.when && Array.isArray(r.then))
        .map((r) => ({
          id: typeof r.id === 'string' ? r.id : '',
          enabled: r.enabled !== false,
          when: clone(r.when),
          then: clone(r.then),
          cooldown: Number.isFinite(Number(r.cooldown)) ? Number(r.cooldown) : 10,
        }))
    : [];

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: String(appVersion || '0.10.0'),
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
  if (parsed.format && parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: `Unsupported backup format: "${parsed.format}".` };
  }

  const settings = parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)
    ? parsed.settings
    : null;
  const rules = Array.isArray(parsed.rules)
    ? parsed.rules.filter((r) => r && typeof r === 'object' && r.when && typeof r.when === 'object' && Array.isArray(r.then))
    : null;
  const loyaltyConfig = parsed.loyaltyConfig && typeof parsed.loyaltyConfig === 'object' && !Array.isArray(parsed.loyaltyConfig)
    ? parsed.loyaltyConfig
    : null;
  const ui = parsed.ui && typeof parsed.ui === 'object' && !Array.isArray(parsed.ui)
    ? parsed.ui
    : {};

  if (!settings && !rules && !loyaltyConfig) {
    return { ok: false, error: 'This JSON file does not contain SHOWDECK settings or rules.' };
  }

  const statePatch = {};
  if (settings) {
    for (const key of ['brand', 'goals', 'games', 'moderation', 'highlights', 'wheel', 'timer', 'tts']) {
      if (settings[key] && typeof settings[key] === 'object') {
        statePatch[key] = clone(settings[key]);
      }
    }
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
