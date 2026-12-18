// BACKSTAGE — tiny event bus. Keeps tools decoupled from each other.

const listeners = new Map(); // topic -> Set<fn>

/**
 * Subscribe to a topic.
 * @param {string} topic
 * @param {(payload: any) => void} fn
 * @returns {() => void} unsubscribe function
 */
export function on(topic, fn) {
  if (typeof fn !== 'function') return () => {};
  if (!listeners.has(topic)) listeners.set(topic, new Set());
  listeners.get(topic).add(fn);
  return () => off(topic, fn);
}

/**
 * Call every handler for a topic. One failing handler never breaks the
 * others, and a handler may unsubscribe (off) while the emit is running.
 * @param {string} topic
 * @param {*} payload
 */
export function emit(topic, payload) {
  const set = listeners.get(topic);
  if (!set) return;
  for (const fn of [...set]) {
    try {
      fn(payload);
    } catch (err) {
      console.error('bus handler failed for "' + topic + '":', err);
    }
  }
}

/**
 * Remove a handler from a topic.
 * @param {string} topic
 * @param {(payload: any) => void} fn
 */
export function off(topic, fn) {
  const set = listeners.get(topic);
  if (!set) return;
  set.delete(fn);
  if (set.size === 0) listeners.delete(topic);
}
