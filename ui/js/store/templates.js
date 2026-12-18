// BACKSTAGE — named-template store (scene layouts, Phase 4, task 4.1).
//
// The ONE module allowed to touch localStorage for saved scene templates;
// tools import this API instead of reading storage themselves. Storage is a
// plain { name: [layer, ...] } map under 'backstage.templates'.
//
// Defensive style like brand.js: storage reads never throw (a corrupt or
// missing store behaves like nothing is saved), every layer that passes
// through is validated against the layers.js schema — junk entries are
// dropped, missing ids are assigned — and callers always receive clones.

import { LAYER_TYPES, cloneLayers } from '../core/layers.js';

const KEY = 'backstage.templates';

// -- internal helpers --------------------------------------------------------

// Template names are lowercase alphanumerics and dashes. Anything else
// (spaces, punctuation, case) collapses into single dashes.
function sanitizeName(raw, fallback = 'template') {
  const name = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-') // anything not alnum/dash becomes a dash
    .replace(/-{2,}/g, '-') // collapse dash runs
    .replace(/^-+|-+$/g, ''); // trim leading/trailing dashes
  return name || fallback;
}

function validLayer(x) {
  return (
    x && typeof x === 'object' && !Array.isArray(x) &&
    LAYER_TYPES.includes(x.type)
  );
}

// Validate + repair a raw layer array: drop invalid entries, assign ids to
// any layer missing one, return a fresh clone. Returns null only when the
// input is not an array at all.
function sanitizeLayers(raw) {
  if (!Array.isArray(raw)) return null;
  const clean = raw.filter(validLayer).map((x) => ({
    ...x,
    id: typeof x.id === 'string' && x.id
      ? x.id
      : 'tpl-' + Math.random().toString(36).slice(2, 9),
  }));
  return cloneLayers(clean);
}

function readStore() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {}; // storage unavailable or corrupt — behave like nothing is saved
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // storage unavailable — the caller's in-memory layers keep working
  }
}

function downloadJSON(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// -- public API --------------------------------------------------------------

/**
 * All saved template names, sorted.
 * @returns {string[]}
 */
export function list() {
  return Object.keys(readStore()).sort();
}

/**
 * Persist layers under a name. The name is sanitized (lowercase alnum +
 * dashes), the layers are validated/repaired and stored as a clone.
 * @param {string} name template name (sanitized before use)
 * @param {object[]} layers layer array in the layers.js schema
 * @returns {string} the sanitized name the template was saved under
 * @throws if layers is not an array
 */
export function save(name, layers) {
  const clean = sanitizeLayers(layers);
  if (!clean) throw new Error('template layers must be an array');
  const key = sanitizeName(name);
  const store = readStore();
  store[key] = clean;
  writeStore(store);
  return key;
}

/**
 * Fetch a saved template.
 * @param {string} name template name (sanitized before lookup)
 * @returns {object[]|null} a fresh clone of the layer array, or null when
 *   no template is saved under that name.
 */
export function load(name) {
  const store = readStore();
  const key = sanitizeName(name);
  if (!Object.prototype.hasOwnProperty.call(store, key)) return null;
  const clean = sanitizeLayers(store[key]);
  return clean === null ? null : clean;
}

/**
 * Delete a saved template.
 * @param {string} name template name (sanitized before lookup)
 * @returns {boolean} true when a template existed and was removed
 */
export function remove(name) {
  const store = readStore();
  const key = sanitizeName(name);
  if (!Object.prototype.hasOwnProperty.call(store, key)) return false;
  delete store[key];
  writeStore(store);
  return true;
}

/**
 * Download one saved template as backstage-template-NAME.json.
 * @param {string} name template name (sanitized before lookup)
 * @returns {boolean} true when the template existed and was downloaded
 */
export function exportFile(name) {
  const store = readStore();
  const key = sanitizeName(name);
  if (!Object.prototype.hasOwnProperty.call(store, key)) return false;
  downloadJSON({ name: key, layers: store[key] }, 'backstage-template-' + key + '.json');
  return true;
}

/**
 * Import a template from a JSON File. Accepts either the exported shape
 * {name, layers} or a raw layer array; the name is sanitized to lowercase
 * alnum + dashes (falling back to the file name), missing layer ids are
 * assigned, and the result is saved into the store.
 * @param {File} file a JSON file
 * @returns {Promise<string>} resolves with the sanitized name the template
 *   was saved under; rejects with an Error when the file is unreadable,
 *   not valid JSON, has the wrong shape, or holds no valid layers.
 */
export function importFile(file) {
  return Promise.resolve()
    .then(() => {
      if (!file || typeof file.text !== 'function') {
        throw new Error('no file to import');
      }
      return file.text();
    })
    .then((txt) => {
      let parsed;
      try {
        parsed = JSON.parse(txt);
      } catch {
        throw new Error('template file is not valid JSON');
      }
      let raw;
      let name = null;
      if (Array.isArray(parsed)) {
        raw = parsed;
      } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.layers)) {
        raw = parsed.layers;
        if (typeof parsed.name === 'string' && parsed.name.trim()) name = parsed.name;
      } else {
        throw new Error('template file must be {name, layers} or a layer array');
      }
      const clean = sanitizeLayers(raw);
      if (clean === null || (clean.length === 0 && raw.length > 0)) {
        throw new Error('template file has no valid layers');
      }
      if (!name && typeof file.name === 'string' && file.name) {
        name = file.name.replace(/\.json$/i, '');
      }
      return save(name || 'template', clean);
    });
}
