import { parseSessionSummary, makeSessionAggregate } from '../../ui/js/core/analytics-core.js';

// One reader per bridge. Keep only summaries from the latest 30-file window.
// Count viewer rows across files, including repeat viewers on different days.
export function makeAnalyticsReader(readText, { maxViewerRows = 50000, isCurrent } = {}) {
  let cache = new Map();
  let lastKey;
  let lastResult;
  let generation = 0;
  const pending = new Map();

  return async function readAnalytics(entries) {
    // On small histories the first timezone lookup alone costs more than a fresh scan.
    const reuse = entries.reduce((sum, entry) => sum + entry.size, 0) >= 512 * 1024;
    const zone = reuse ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
    const key = JSON.stringify([zone, entries]);
    if (key === lastKey) return lastResult;
    if (!pending.has(key)) {
      const work = collect(entries, zone, key, ++generation).finally(() => pending.delete(key));
      pending.set(key, work);
    }
    return pending.get(key);
  };

  async function collect(entries, zone, key, id) {
    const next = new Map();
    const aggregate = makeSessionAggregate();
    let complete = true;
    let remaining = maxViewerRows;

    for (const { name, version, size } of entries) {
      const previous = cache.get(name);
      let summary = previous?.version === version && previous?.zone === zone
        ? previous.summary : null;
      let stable = true;
      if (!summary) {
        let text;
        try {
          text = await readText(name);
          // Do not cache an active log under its pre-append identity.
          if (zone && isCurrent) stable = await isCurrent(name, version);
          if (!stable) complete = false;
        } catch { complete = false; continue; }
        summary = parseSessionSummary(name, text);
      }

      // At ~128 bytes per viewer row, copying can cost as much as parsing a sparse log.
      // Keep the compact final dashboard even when individual files are too sparse.
      const rows = summary.userTotals.length;
      if (zone && stable && rows <= remaining && rows * 128 <= size) {
        remaining -= rows;
        // Detach parsed substrings from the original log's backing storage.
        if (summary !== previous?.summary) summary = structuredClone(summary);
        next.set(name, { version, zone, summary });
      }
      aggregate.add(summary);
    }
    const result = aggregate.finish();
    // Concurrent requests for older file versions may finish out of order.
    if (id === generation) {
      cache = next;
      lastKey = zone && complete ? key : undefined;
      lastResult = lastKey ? structuredClone(result) : undefined;
    }
    return result;
  }
}
