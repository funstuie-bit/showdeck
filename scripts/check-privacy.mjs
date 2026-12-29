#!/usr/bin/env node
// SHOWDECK — Portable privacy & release-hygiene guard.
//
// Usage:
//   node scripts/check-privacy.mjs              # scan all git-tracked files
//   node scripts/check-privacy.mjs --staged     # scan staged files + commit author identity
//   node scripts/check-privacy.mjs --dir <path> # scan an unpacked build/release directory
//
// Checks structural patterns only (no personal terms stored in repo).

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BLOCKED_FILENAMES = new Set([
  'claude.md',
  'agents.md',
  'showdeck.conf',
]);

const BLOCKED_PATH_PATTERNS = [
  { re: /(^|\/)\.claude(\/|$)/i, reason: 'local agent directory (.claude/)' },
  { re: /\.local\.md$/i, reason: 'local-only markdown note (*.local.md)' },
  { re: /(^|\/)showdeck-(state|loyalty)\.json$/i, reason: 'local runtime state file' },
];

const SYNTHETIC_USERS = new Set([
  'alice', 'bob', 'alex', 'user', 'yourname', 'username', 'runner', 'ci', 'builder', 'demo',
]);

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.html', '.css', '.sh',
  '.ps1', '.bat', '.yml', '.yaml', '.rb', '.iss', '.m', '.plist', '.xml', '.svg',
]);

const SKIP_TEXT_FILES = new Set([
  'bridge/bun.lock',
  'bridge/package-lock.json',
  'scripts/check-privacy.mjs',
  'bridge/tests/privacy-guard.test.js',
]);

const PRIVATE_TEXT_RULES = [
  {
    name: 'private-lan-ip',
    re: /\b(?:192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g,
    reason: 'private RFC 1918 LAN IP address',
  },
  {
    name: 'private-10-ip-url',
    re: /https?:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d+)?\b/gi,
    reason: 'private 10.x.x.x network URL',
  },
  {
    name: 'private-vault-ref',
    re: /(?:obsidian-vault|~\/obsidian|handover\s*-\s*[A-Za-z0-9_]+)/gi,
    reason: 'private vault or handover path reference',
  },
  {
    name: 'private-mirror-ref',
    re: /\b(?:git\s+push\s+gitea|gitea\s*\(lan|http:\/\/[a-z0-9.-]+\.local(?::\d+)?)\b/gi,
    reason: 'private LAN mirror or .local host reference',
  },
];

const HOME_PATH_RE = /(?:\/Users\/([A-Za-z0-9._-]+)\/|\/home\/([A-Za-z0-9._-]+)\/|C:\\Users\\([A-Za-z0-9._-]+)\\)/g;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const ALLOWED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'users.noreply.github.com',
  'noreply.github.com',
  'tmi.twitch.tv',
  'evil.test',
  'localhost.test',
]);

const PNG_META_CHUNKS = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf']);

export function checkBlockedPath(relPath) {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const base = basename(norm).toLowerCase();
  if (BLOCKED_FILENAMES.has(base)) {
    return `blocked private/agent file: ${norm}`;
  }
  for (const { re, reason } of BLOCKED_PATH_PATTERNS) {
    if (re.test(norm)) {
      return `blocked path (${reason}): ${norm}`;
    }
  }
  return null;
}

export function scanTextContent(relPath, text) {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (SKIP_TEXT_FILES.has(norm)) return [];
  const findings = [];

  for (const rule of PRIVATE_TEXT_RULES) {
    rule.re.lastIndex = 0;
    if (rule.re.test(text)) {
      findings.push(`${norm}: contains ${rule.reason} (${rule.name})`);
    }
  }

  HOME_PATH_RE.lastIndex = 0;
  let m;
  while ((m = HOME_PATH_RE.exec(text)) !== null) {
    const user = (m[1] || m[2] || m[3] || '').toLowerCase();
    if (!SYNTHETIC_USERS.has(user)) {
      findings.push(`${norm}: contains local user home path`);
      break;
    }
  }

  EMAIL_RE.lastIndex = 0;
  while ((m = EMAIL_RE.exec(text)) !== null) {
    const domain = (m[1] || '').toLowerCase();
    if (!ALLOWED_EMAIL_DOMAINS.has(domain) && !domain.endsWith('.tmi.twitch.tv')) {
      findings.push(`${norm}: contains non-placeholder email domain (@${domain})`);
      break;
    }
  }

  return findings;
}

export function scanPngChunks(relPath, buf) {
  if (!buf || buf.length < 24) return [];
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return [];
  const found = [];
  let pos = 8;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    if (PNG_META_CHUNKS.has(type)) found.push(type);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return found.length
    ? [`${relPath}: PNG contains ancillary metadata chunks (${[...new Set(found)].join(', ')})`]
    : [];
}

export function checkAuthorIdent(ident) {
  const m = /<([^>]+)>/.exec(String(ident || ''));
  const email = (m ? m[1] : '').trim().toLowerCase();
  if (!email) return 'commit author/committer email is not configured';
  if (!email.endsWith('@users.noreply.github.com')) {
    return 'commit email must use a GitHub noreply address (@users.noreply.github.com)';
  }
  return null;
}

function isTextFile(relPath) {
  const base = basename(relPath);
  if (base === 'LICENSE' || base === 'Dockerfile' || base === 'pre-commit') return true;
  const idx = base.lastIndexOf('.');
  if (idx < 0) return false;
  return TEXT_EXTENSIONS.has(base.slice(idx).toLowerCase());
}

function walkDir(rootDir, curDir = rootDir, out = []) {
  for (const ent of readdirSync(curDir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const full = join(curDir, ent.name);
    if (ent.isDirectory()) walkDir(rootDir, full, out);
    else if (ent.isFile()) out.push(relative(rootDir, full));
  }
  return out;
}

function listGitFiles(stagedOnly) {
  const args = stagedOnly
    ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR']
    : ['ls-files'];
  const out = execFileSync('git', args, { encoding: 'utf8' });
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

export function scanFiles(rootDir, relPaths) {
  const findings = [];
  for (const rel of relPaths) {
    const blocked = checkBlockedPath(rel);
    if (blocked) findings.push(blocked);

    const full = join(rootDir, rel);
    if (!existsSync(full)) continue;
    const st = statSync(full);
    if (!st.isFile()) continue;

    if (rel.toLowerCase().endsWith('.png')) {
      findings.push(...scanPngChunks(rel, readFileSync(full)));
    } else if (isTextFile(rel) && st.size <= 2 * 1024 * 1024) {
      findings.push(...scanTextContent(rel, readFileSync(full, 'utf8')));
    }
  }
  return findings;
}

function main() {
  const argv = process.argv.slice(2);
  const stagedOnly = argv.includes('--staged');
  const dirIdx = argv.indexOf('--dir');
  const targetDir = dirIdx >= 0 ? argv[dirIdx + 1] : null;

  const findings = [];
  if (targetDir) {
    const abs = resolve(targetDir);
    const files = walkDir(abs);
    findings.push(...scanFiles(abs, files));
  } else {
    const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const files = listGitFiles(stagedOnly);
    findings.push(...scanFiles(repoRoot, files));

    if (stagedOnly) {
      for (const which of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
        try {
          const ident = execFileSync('git', ['var', which], { encoding: 'utf8' }).trim();
          const err = checkAuthorIdent(ident);
          if (err) findings.push(`${which}: ${err}`);
        } catch {
          findings.push(`${which}: unable to determine git identity`);
        }
      }
    }
  }

  if (findings.length > 0) {
    console.error('[privacy-guard] FAILED:');
    for (const f of findings) console.error('  - ' + f);
    process.exit(1);
  }
  console.log(`[privacy-guard] OK (${targetDir ? targetDir : stagedOnly ? 'staged' : 'tracked'})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
