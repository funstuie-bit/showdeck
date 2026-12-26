import { parseSessionSummary, makeSessionAggregate } from '../../ui/js/core/analytics-core.js';

// One reader per bridge. Keep only summaries from the latest 30-file window.
// Count viewer rows across files, including repeat viewers on different days.
export function makeAnalyticsReader(readText, maxViewerRows = 50000) {
  let cache = new Map();
  let lastKey;
  let lastResult;

  return async function readAnalytics(entries) {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // The compact final result also covers histories exceeding the viewer budget.
    const key = JSON.stringify([zone, entries]);
    if (key === lastKey) return lastResult;

    const next = new Map();
    const aggregate = makeSessionAggregate();
    let complete = true;
    let remaining = maxViewerRows;

    for (const { name, version } of entries) {
      const previous = cache.get(name);
      let summary = previous?.version === version && previous?.zone === zone
        ? previous.summary : null;
      if (!summary) {
        let text;
        try { text = await readText(name); }
        catch { complete = false; continue; } // Retry unreadable files on the next request.
        summary = parseSessionSummary(name, text);
      }

      if (summary.userTotals.length <= remaining) {
        remaining -= summary.userTotals.length;
        // Detach parsed substrings from the original log's backing storage.
        if (summary !== previous?.summary) summary = structuredClone(summary);
        next.set(name, { version, zone, summary });
      }
      aggregate.add(summary);
    }
    cache = next;
    lastKey = complete ? key : undefined;
    lastResult = structuredClone(aggregate.finish());
    return lastResult;
  };
}
