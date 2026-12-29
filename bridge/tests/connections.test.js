// Regression tests for PR #22 (audit/connections):
//   - bridge38: in-flight YouTube poll after disconnect must not emit chat or report connected
//   - bridge37 & live30: fresh mock viewers survive initial /api/connect response

import test from 'node:test';
import assert from 'node:assert/strict';
import { connectYoutube } from '../src/youtube.js';

test('bridge38: YouTube disconnect during in-flight poll emits no late chat or connected status', async () => {
  const emitted = [];
  const statuses = [];
  let releaseSecondPoll;
  let pollCalls = 0;

  const watchHtml =
    '<html><script>' +
    '"INNERTUBE_API_KEY":"TESTKEY","INNERTUBE_CLIENT_VERSION":"2.2025","liveChatRenderer":{"continuations":[{"reloadContinuationData":{"continuation":"CONTINUATION_TOKEN_000001"}}]}' +
    '</script></html>';

  const fetchImpl = async (url) => {
    if (String(url).includes('youtube.com/@')) {
      return { ok: true, status: 200, text: async () => watchHtml };
    }
    pollCalls += 1;
    if (pollCalls === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          continuationContents: {
            liveChatContinuation: {
              continuations: [{ timedContinuationData: { continuation: 'CONT2', timeoutMs: 20 } }],
              actions: [],
            },
          },
        }),
      };
    }
    // Second poll pauses until after disconnect()
    await new Promise((r) => { releaseSecondPoll = r; });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        continuationContents: {
          liveChatContinuation: {
            continuations: [{ timedContinuationData: { continuation: 'CONT3', timeoutMs: 20 } }],
            actions: [{
              addChatItemAction: {
                item: {
                  liveChatTextMessageRenderer: {
                    authorName: { simpleText: 'LateUser' },
                    message: { runs: [{ text: 'should not arrive' }] },
                  },
                },
              },
            }],
          },
        },
      }),
    };
  };

  const conn = await connectYoutube('@testchan', {
    fetchImpl,
    emit: (ev) => emitted.push(ev),
    status: (st) => statuses.push(st),
  });

  try {
    // Wait until poll 2 is in flight (poll 1 runs at 300ms, poll 2 after min timeoutMs ~1500ms)
    const deadline = Date.now() + 4000;
    while (!releaseSecondPoll && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(releaseSecondPoll, 'second poll started');

    conn.disconnect();
    releaseSecondPoll();
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(emitted.length, 0, 'no late chat events emitted after disconnect');
    assert.equal(statuses[statuses.length - 1], 'disconnected');
  } finally {
    conn.disconnect();
  }
});
