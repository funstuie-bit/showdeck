// SHOWDECK — undo/redo history stack.
// Pure module: no DOM, no storage, no side effects.

const LIMIT = 100;

const undoStack = []; // oldest ... newest
const redoStack = []; // states undone, newest first

function deepCopy(state) {
  if (state === undefined) return undefined;
  if (!Array.isArray(state)) return JSON.parse(JSON.stringify(state));

  // Image data URLs are immutable. Keep them out of the JSON round trip so
  // 100 edits share one image while every layer and nested setting is copied.
  const images = [];
  const metadata = state.map((layer, index) => {
    if (layer?.type !== 'image' || typeof layer.src !== 'string') return layer;
    images.push([index, layer.src]);
    return { ...layer, src: null };
  });
  const copy = JSON.parse(JSON.stringify(metadata));
  for (const [index, src] of images) copy[index].src = src;
  return copy;
}

/**
 * Record a new state. Stores a deep copy, caps the stack at LIMIT entries
 * (dropping the oldest) and clears any redo history.
 * @param {*} state
 */
export function push(state) {
  undoStack.push(deepCopy(state));
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack.length = 0;
}

/**
 * Step back one state.
 * @returns {*} a copy of the previous state, or null when there is none.
 */
export function undo() {
  if (undoStack.length < 2) return null;
  redoStack.push(undoStack.pop());
  return deepCopy(undoStack[undoStack.length - 1]);
}

/**
 * Step forward one state (after an undo).
 * @returns {*} a copy of the next state, or null when there is none.
 */
export function redo() {
  if (redoStack.length === 0) return null;
  const next = redoStack.pop();
  undoStack.push(next);
  return deepCopy(next);
}

/**
 * The current (top) state.
 * @returns {*} a copy of the top state, or null when nothing was pushed.
 */
export function getCurrent() {
  if (undoStack.length === 0) return null;
  return deepCopy(undoStack[undoStack.length - 1]);
}
