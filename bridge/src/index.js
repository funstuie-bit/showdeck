#!/usr/bin/env bun
// BACKSTAGE bridge CLI (Phase 1: tasks 1.1 + 1.3 + --mock).
//
//   bun src/index.js [--handle <name>] [--key <eulerstream-api-key>] [--port <n>]
//                    [--obs <host:port>] [--obs-pass <pw>] [--mock] [--mock-rate <rate>]
//
// SECURITY: the bridge listens on 127.0.0.1 ONLY. That is deliberately not
// configurable — if LOOPBACK_HOST ever stops being loopback, this file prints
// 'refusing non-loopback bind' and exits 1 before anything is served.
//
// --handle connects to a real TikTok LIVE room via tiktok.js
// (tiktok-live-connector 2.6.0, EulerStream signing). --key or the
// EULERSTREAM_API_KEY env var supplies the signing key; without a key the
// free tier is attempted. --obs host:port --obs-pass <pw> connect an
// obs-websocket v5 client (obs.js); UI rule actions with {do:'obs', scene}
// then switch OBS scenes. --obs fails loudly at boot when OBS is not
// reachable — there is no reconnect by design.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { LOOPBACK_HOST, start } from './server.js';
import { makeLog } from './log.js';
import { startMock } from './mock.js';

const DEFAULT_PORT = 7777;
const DEFAULT_MOCK_RATE = 0.5; // events per second
export const APP_VERSION = '0.2.0';

/** Open the default browser at url. Fire-and-forget: a failure here is a
 *  papercut (the URL is in the log line above it), never a boot failure.
 *  Newbie path: run one command, the app appears. --no-open / NO_BROWSER=1
 *  disables it; anything driving the bridge headlessly passes one. */
function openBrowser(url) {
  const mac = process.platform === 'darwin';
  const win = process.platform === 'win32';
  // Windows: `cmd /c start "" <url>` — the empty title arg keeps start from
  // swallowing a URL that ever contains an &.
  const argv = mac ? ['open', url] : win ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url];
  try {
    const child = spawn(argv[0], argv.slice(1), { detached: true, stdio: 'ignore' });
    child.unref();
    console.log(`[ui] opening ${url} in your browser (--no-open disables this)`);
  } catch (e) {
    console.warn(`[ui] could not open a browser (${e && e.message ? e.message : e})`);
  }
}

function parseArgs(argv) {
  const args = {}; // only flags actually given; defaults merge in later
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    switch (flag) {
      case '--handle':    args.handle = argv[++i]; break;
      case '--key':       args.key = argv[++i]; break; // EulerStream signing key
      case '--port':      args.port = Number(argv[++i]); break;
      case '--obs':       args.obs = argv[++i]; break;     // used in phase 3 (obs.js)
      case '--obs-pass':  args.obsPass = argv[++i]; break; // used in phase 3 (obs.js)
      case '--mock':      args.mock = true; break;
      case '--mock-rate': args.mockRate = Number(argv[++i]); break;
      case '--no-open':   args.noOpen = true; break;
      case '--version':   console.log(`BACKSTAGE bridge ${APP_VERSION}`); process.exit(0); break;
      case '--help':
        console.log('usage: bridge [--mock] [--mock-rate n] [--handle h] [--key k] [--port n] [--obs host:port] [--obs-pass pw] [--no-open]');
        console.log('settings may also live in backstage.conf next to the bridge (handle, key, mock, port, mock-rate, no-open);');
        console.log('command-line flags always win over the file.');
        process.exit(0);
        break;
      default:            console.warn(`unknown arg: ${flag}`); break;
    }
  }
  return args;
}

function fail(msg) {
  console.error(String(msg));
  process.exit(1);
}

/** Read backstage.conf from dir (the folder the bridge runs in). Plain
 *  key=value lines, # comments. Unknown keys warn and skip; a malformed
 *  value is ignored so one typo never bricks a launch. The EulerStream key
 *  can live here, which makes the file personal: never share or commit it. */
function readConf(dir) {
  const file = join(dir, 'backstage.conf');
  if (!existsSync(file)) return {};
  const out = {};
  try {
    const text = readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) {
        console.warn(`[conf] skipping malformed line: "${trimmed.slice(0, 40)}"`);
        continue;
      }
      const key = trimmed.slice(0, eq).trim().toLowerCase();
      const val = trimmed.slice(eq + 1).trim();
      switch (key) {
        case 'handle': out.handle = val || undefined; break;
        case 'key': out.key = val || undefined; break;
        case 'mock': out.mock = /^(true|1|yes)$/i.test(val); break;
        case 'no-open': out.noOpen = /^(true|1|yes)$/i.test(val); break;
        case 'port': { const p = Number(val); if (Number.isInteger(p)) out.port = p; break; }
        case 'mock-rate': { const r = Number(val); if (Number.isFinite(r) && r > 0) out.mockRate = r; break; }
        default: console.warn(`[conf] unknown key "${key}" — skipped`); break;
      }
    }
    out.loaded = file;
  } catch (e) {
    console.warn(`[conf] could not read ${file}: ${e && e.message ? e.message : e}`);
  }
  return out;
}

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  const conf = readConf(process.cwd());

  // Precedence: command-line flags > backstage.conf > built-in defaults.
  const args = {
    port: cli.port ?? conf.port ?? DEFAULT_PORT,
    mockRate: cli.mockRate ?? conf.mockRate ?? DEFAULT_MOCK_RATE,
    handle: cli.handle ?? conf.handle,
    key: cli.key ?? conf.key,
    obs: cli.obs,
    obsPass: cli.obsPass,
    mock: cli.mock ?? conf.mock ?? false,
    noOpen: cli.noOpen ?? conf.noOpen ?? false,
  };
  if (conf.loaded) {
    console.log(
      `[conf] loaded ${conf.loaded} (handle: ${args.handle ? '@' + args.handle : 'unset'}, ` +
      `mock: ${args.mock ? 'on' : 'off'}, key: ${args.key ? 'set' : 'unset'})`
    );
  }

  if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) {
    fail(`invalid --port: ${args.port}`);
  }
  if (!Number.isFinite(args.mockRate) || args.mockRate <= 0) {
    fail(`invalid --mock-rate: ${args.mockRate}`);
  }

  // HARD loopback gate — never bind 0.0.0.0 or anything else. server.start()
  // asserts again on its side; this is our tripwire.
  if (LOOPBACK_HOST !== '127.0.0.1') {
    fail(`refusing non-loopback bind: ${LOOPBACK_HOST}`);
  }

  const here = dirname(fileURLToPath(import.meta.url));
  // In a `bun build --compile` executable, import.meta.url points inside the
  // read-only $bunfs bundle, so filesystem paths must come from the working
  // directory instead: the exe is documented to run from the app folder.
  const compiled = here.includes('$bunfs');
  const repoRoot = compiled ? process.cwd() : resolve(here, '..', '..');
  const uiDir = join(repoRoot, 'ui');
  // Session log: <repoRoot>/sessions/YYYY-MM-DD-<handle|mock>.jsonl
  const log = makeLog(repoRoot, args.handle);

  // Phase 3: --obs host:port wires an obs-websocket v5 client, imported
  // LAZILY only when the flag is given. No reconnect by design — a failed
  // handshake exits before the UI server even opens.
  let obsClient = null;
  if (args.obs) {
    const colonAt = args.obs.lastIndexOf(':');
    const obsHost = colonAt === -1 ? '127.0.0.1' : args.obs.slice(0, colonAt) || '127.0.0.1';
    const obsPort = Number(colonAt === -1 ? args.obs : args.obs.slice(colonAt + 1));
    if (!Number.isInteger(obsPort) || obsPort < 1 || obsPort > 65535) {
      fail(`invalid --obs address: ${args.obs} (expected host:port)`);
    }
    try {
      if (!args.obsPass) {
        console.warn('[obs] no --obs-pass given: trying an empty password (OBS default). If OBS requires auth this will fail loudly.');
      }
      const { connectObs } = await import('./obs.js');
      obsClient = await connectObs({ host: obsHost, port: obsPort, password: args.obsPass || '' });
      console.log(`[obs] connected: ${obsHost}:${obsPort} (obs-websocket v5)`);
    } catch (err) {
      fail(
        `could not connect to OBS at ${obsHost}:${obsPort}: ` +
          `${err && err.message ? err.message : err}`
      );
    }
  }

  // Late clients miss the boot-time 'mock' system event; tell each new
  // connection what source it is listening to so the UI badge can show it.
  let sourceLabel = null;

  const { broadcast, close } = await start({
    uiDir,
    port: args.port,
    host: LOOPBACK_HOST,
    onClient(ws) {
      console.log('[ui] events client connected');
      if (sourceLabel) {
        ws.send(JSON.stringify({ type: 'system', text: sourceLabel, ts: Date.now() }));
      }
    },
    onAction(action) {
      // Phase 3: {do:'obs', scene} switches the OBS program scene when
      // --obs wired a client up; every other action is still surfaced on
      // stdout (keys.js is cut from this build — see the plan cut list).
      if (action && action.do === 'obs') {
        if (!obsClient) {
          console.log('[action] obs is not configured — pass --obs host:port');
          return;
        }
        const scene = typeof action.scene === 'string' ? action.scene : '';
        if (!scene) {
          console.log(`[action] obs action without a scene name: ${JSON.stringify(action)}`);
          return;
        }
        obsClient
          .setScene(scene)
          .then(() => console.log(`[obs] scene set: "${scene}"`))
          .catch((err) =>
            console.error(
              `[obs] setScene("${scene}") failed: ${err && err.message ? err.message : err}`
            )
          );
        return;
      }
      console.log(`[action] ${JSON.stringify(action)}`);
    },
    onShutdown() {
      console.log('\n[bridge] shutdown requested from the UI — stopping');
      close();
      log.close();
      process.exit(0);
    },
  });

  const url = `http://${LOOPBACK_HOST}:${args.port}`;
  const eventsUrl = `ws://${LOOPBACK_HOST}:${args.port}/events`;

  if (args.mock) {
    // startMock emits the system 'mock' event itself, then events forever.
    sourceLabel = 'mock';
    startMock(broadcast, log, args.mockRate);
    console.log(`BACKSTAGE mock bridge on ${url} — events at ${eventsUrl} (${args.mockRate} events/sec)`);
    console.log(`logging to ${log.file}`);
  } else if (args.handle) {
    // Real TikTok LIVE connection. Everything TikTok-specific stays in
    // tiktok.js + normalize.js; this loop only knows the internal schema.
    const signApiKey = args.key || process.env.EULERSTREAM_API_KEY || undefined;
    const emit = (event) => {
      broadcast(event);
      log.append(event);
    };
    console.log(`connecting to @${args.handle} (TikTok LIVE via EulerStream)...`);
    try {
      const { connect } = await import('./tiktok.js');
      const state = await connect(args.handle, {
        emit,
        status: (s) => emit({ type: 'system', text: s, ts: Date.now() }),
        signApiKey,
      });
      console.log(`connected to @${args.handle} (room ${state?.roomId ?? '?'})`);
      console.log(`BACKSTAGE bridge on ${url} — events at ${eventsUrl}`);
      console.log(`logging to ${log.file}`);
    } catch (err) {
      close();
      fail(
        `could not connect to @${args.handle}: ` +
        `${err && err.message ? err.message : err}\n` +
        'hints: the handle must be LIVE right now. TikTok\'s own HTML/API room ' +
        'lookups are tried first (free, but TikTok blocks some IPs); the EulerStream ' +
        'room-id fallback needs a paid plan. A free EulerStream API key ' +
        '(eulerstream.dev) via --key or EULERSTREAM_API_KEY covers event signing. ' +
        'Developing without a stream? run with --mock instead.'
      );
    }
  } else {
    console.log(`BACKSTAGE bridge on ${url} — no event source: pass --handle <name> or --mock`);
    console.log(`logging to ${log.file}`);
  }

  // Reaching here means the server is serving in one of the three modes
  // (mock / live-connected / no source). A failed live connect already
  // exited above, so no browser opens for a dead boot.
  if (!args.noOpen && process.env.NO_BROWSER !== '1') {
    openBrowser(url);
  }

  process.on('SIGINT', () => {
    console.log('\n[bridge] shutting down');
    close();
    log.close();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    close();
    log.close();
    process.exit(0);
  });
}

main().catch((err) => {
  fail(`bridge failed: ${err && err.stack ? err.stack : err}`);
});
