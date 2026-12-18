// BACKSTAGE — brand store.
// The ONE module allowed to touch localStorage for brand data; every other
// module imports this API instead.

const KEY = 'backstage.brand';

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

// Merge raw data over the defaults. Missing or invalid fields can never
// break the schema: each known key keeps its default unless the incoming
// value has the right type.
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
    return null; // storage unavailable or corrupt — fall back to defaults
  }
}

function writeStorage(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // storage unavailable — keep the in-memory state anyway
  }
}

/**
 * Load the brand from localStorage, merged over defaults.
 * @returns {object} the loaded brand (a deep copy)
 */
export function load() {
  state = normalize(readStorage());
  return get();
}

/**
 * Persist a brand. Partial data merges over the defaults, same as load().
 * @param {object} data brand fields to save
 * @returns {object} the resulting brand (a deep copy)
 */
export function save(data) {
  state = normalize(data);
  writeStorage(state);
  return get();
}

/**
 * The current brand object (a deep copy — mutate it, then save() it).
 * @returns {object}
 */
export function get() {
  if (!state) load();
  return deepClone(state);
}

/**
 * Download the current brand as backstage-brand.json.
 */
export function exportFile() {
  const data = get();
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'backstage-brand.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Import a brand from a JSON File.
 * @param {File} file a JSON file containing at least a `name`
 * @returns {Promise<object>} resolves with the saved brand; rejects with an
 *   Error if the file is unreadable, not valid JSON, or has no name.
 */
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
      resolve(save(parsed));
    };
    reader.readAsText(file);
  });
}
