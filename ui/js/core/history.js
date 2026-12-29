// SHOWDECK — undo/redo history stack.
// Pure in-memory module: no DOM, no storage.

const LIMIT = 100;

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
 * Create an isolated undo/redo stack (one per editor instance so switching
 * editors never leaks another editor's layers into Undo).
 */
export function createHistory(limit = LIMIT) {
  const undoStack = []; // oldest ... newest
  const redoStack = []; // states undone, newest first

  return {
    push(state) {
      undoStack.push(deepCopy(state));
      if (undoStack.length > limit) undoStack.shift();
      redoStack.length = 0;
    },
    undo() {
      if (undoStack.length < 2) return null;
      redoStack.push(undoStack.pop());
      return deepCopy(undoStack[undoStack.length - 1]);
    },
    redo() {
      if (redoStack.length === 0) return null;
      const next = redoStack.pop();
      undoStack.push(next);
      return deepCopy(next);
    },
    getCurrent() {
      if (undoStack.length === 0) return null;
      return deepCopy(undoStack[undoStack.length - 1]);
    },
    clear() {
      undoStack.length = 0;
      redoStack.length = 0;
    },
  };
}

const defaultHistory = createHistory(LIMIT);

/**
 * Record a new state. Stores a deep copy, caps the stack at LIMIT entries
 * (dropping the oldest) and clears any redo history.
 * @param {*} state
 */
export function push(state) { return defaultHistory.push(state); }

/**
 * Step back one state.
 * @returns {*} a copy of the previous state, or null when there is none.
 */
export function undo() { return defaultHistory.undo(); }

/**
 * Step forward one state (after an undo).
 * @returns {*} a copy of the next state, or null when there is none.
 */
export function redo() { return defaultHistory.redo(); }

/**
 * The current (top) state.
 * @returns {*} a copy of the top state, or null when nothing was pushed.
 */
export function getCurrent() { return defaultHistory.getCurrent(); }
