// SHOWDECK — brand store.
// Persists to localStorage AND syncs with the local bridge (/state) so OBS
// browser sources always see your real brand colors, name, tagline & logo.

const KEY = 'showdeck.brand';
export const MAX_LOGO_CHARS = 400_000;

const DEFAULTS = {
  name: '',
  tagline: '',
  accent: '#e63946',
  textColor: '#ffffff',
  logo: null, // dataURL string or null
  handles: {
    kick: '',
    twitch: '',
    youtube: '',
    tiktok: '',
    facebook: '',
    instagram: '',
  },
};

let state = null;

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalize(raw) {
  const brand = deepClone(DEFAULTS);
  if (!raw || typeof raw !== 'object') return brand;
  for (const key of Object.keys(DEFAULTS)) {
    const incoming = raw[key];
    if (key === 'handles') {
      const handles = incoming && typeof incoming === 'object' ? incoming : {};
      for (const handle of Object.keys(DEFAULTS.handles)) {
        brand.handles[handle] =
          typeof handles[handle] === 'string' ? handles[handle] : '';
      }
    } else if (key === 'logo') {
      brand.logo = typeof incoming === 'string' ? incoming : null;
    } else if (typeof incoming === 'string') {
      brand[key] = incoming;
    }
  }
  return brand;
}

function readStorage() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    // storage unavailable — keep the in-memory state anyway
    return false;
  }
}

function syncToBridge(data) {
  if (typeof fetch !== 'function' || typeof location === 'undefined') return Promise.resolve(null);
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return Promise.resolve(null);
  return fetch('/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ brand: data }),
  }).then((r) => Boolean(r && r.ok)).catch(() => false);
}

export function load() {
  state = normalize(readStorage());
  return get();
}

export function saveWithStatus(data, { sync = true } = {}) {
  state = normalize(data);
  const stored = writeStorage(state);
  const syncPromise = sync ? syncToBridge(state) : Promise.resolve(null);
  return { brand: get(), stored, syncPromise };
}

export function save(data, { sync = true } = {}) {
  return saveWithStatus(data, { sync }).brand;
}

/** Apply brand state pushed from the bridge (no echo POST). */
export function applyRemote(data) {
  if (!data || typeof data !== 'object') return get();
  return save(data, { sync: false });
}

export function get() {
  if (!state) load();
  return deepClone(state);
}

export function exportFile() {
  const data = get();
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'showdeck-brand.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('could not read file'));
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch {
        reject(new Error('brand file is not valid JSON'));
        return;
      }
      if (
        !parsed || typeof parsed !== 'object' ||
        typeof parsed.name !== 'string' || !parsed.name.trim()
      ) {
        reject(new Error('brand file must include a name'));
        return;
      }
      if (typeof parsed.logo === 'string' && parsed.logo.length > MAX_LOGO_CHARS) {
        reject(new Error('logo exceeds 400,000-character limit'));
        return;
      }
      resolve(save(parsed));
    };
    reader.readAsText(file);
  });
}
