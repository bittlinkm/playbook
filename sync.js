#!/usr/bin/env node
'use strict';
// Manual sync of the guideline sources listed in sources.json (next to this file).
// Clones or fast-forwards each source, lists what changed, links the listed skills.
// Never resets, never deletes, never runs code from the sources.
// Exit code: 0 = all fine, 1 = at least one problem (see output).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = __dirname;
const STATE_FILE = path.join(ROOT, '.state.json');
const LINK_PREFIX = 'ext-';
// Files that steer an agent or can execute code, anywhere in the tree.
const CRITICAL_DIR = /(^|\/)(hooks|scripts|templates|skills|\.(agents?|claude|codex|cursor|copilot|gemini|github|vscode|githooks|husky))\//i;
const CRITICAL_FILE = /(^|\/)((agents|claude|gemini|skill|copilot-instructions)(\.[^/]*)?\.md|[^/]*\.(agent|prompt|instructions)\.md|\.mcp\.json|\.gitattributes|\.gitmodules|package\.json|[^/]*\.(js|cjs|mjs|ts|ps1|psm1|sh|bash|py|cmd|bat|exe|dll|vbs))$/i;
const isCritical = (file) => CRITICAL_DIR.test(file) || CRITICAL_FILE.test(file);

const problems = [];
const say = (line) => console.log(line);
const problem = (name, text) => {
  problems.push(name);
  say(`  PROBLEM: ${text}`);
};

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.quotepath=off', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 5 * 60 * 1000,
  }).trim();
}

const succeeds = (cwd, ...args) => {
  try {
    git(cwd, ...args);
    return true;
  } catch {
    return false;
  }
};

const reason = (e) => String(e.stderr || e.message).trim().split('\n').pop();
const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const samePath = (a, b) => path.relative(a, b) === '';

function inside(base, rel) {
  const full = path.resolve(base, rel);
  const back = path.relative(base, full);
  if (!back || back.startsWith('..') || path.isAbsolute(back)) throw new Error(`Pfad nicht erlaubt: ${rel}`);
  return full;
}

// Containment check on real paths, so links inside a source cannot point outside of it.
function realInside(base, rel) {
  const full = inside(base, rel);
  if (!fs.existsSync(full)) return full;
  const realBase = fs.realpathSync.native(base);
  return inside(realBase, path.relative(realBase, fs.realpathSync.native(full)));
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined && e.code === 'ENOENT') return fallback;
    throw new Error(`${path.basename(file)} nicht lesbar: ${e.message}`);
  }
}

function listChanges(dir, from, to) {
  const out = git(dir, 'diff', '--name-status', '--no-renames', from, to);
  for (const line of out.split('\n').filter(Boolean)) {
    const file = line.slice(line.indexOf('\t') + 1);
    say(`${isCritical(file) ? '  ! ' : '    '}${line}`);
  }
}

function listCritical(dir) {
  for (const file of git(dir, 'ls-files').split('\n').filter(isCritical)) say(`  ! A\t${file}`);
}

// Returns true when the working copy matches the remote branch afterwards.
function update(src, dir) {
  if (!fs.existsSync(dir)) {
    git(ROOT, 'clone', '--quiet', '--single-branch', '--branch', src.branch, '--', src.url, dir);
    say('  neu geklont');
    listCritical(dir);
    return true;
  }
  if (!fs.existsSync(path.join(dir, '.git'))) return problem(src.name, `${dir} existiert, ist aber kein Git-Klon`);

  const origin = git(dir, 'config', '--get', 'remote.origin.url');
  if (origin.replace(/\\/g, '/') !== src.url.replace(/\\/g, '/')) {
    return problem(src.name, 'origin des Klons passt nicht zur URL in sources.json');
  }
  if (git(dir, 'status', '--porcelain')) return problem(src.name, 'lokale Änderungen im Klon, nichts aktualisiert');

  const remoteRef = `refs/remotes/origin/${src.branch}`;
  try {
    git(dir, 'fetch', '--quiet', 'origin', `+refs/heads/${src.branch}:${remoteRef}`);
  } catch (e) {
    return problem(src.name, `Branch ${src.branch} nicht abrufbar, alter Stand bleibt (${reason(e)})`);
  }

  if (git(dir, 'branch', '--show-current') !== src.branch) {
    const known = succeeds(dir, 'show-ref', '--verify', '--quiet', `refs/heads/${src.branch}`);
    git(dir, 'switch', '--quiet', ...(known ? [src.branch] : ['--create', src.branch, '--no-track', remoteRef]));
    say(`  Branch gewechselt auf ${src.branch}`);
  }

  const before = git(dir, 'rev-parse', 'HEAD');
  const target = git(dir, 'rev-parse', remoteRef);
  if (before === target) {
    say('  aktuell');
    return true;
  }
  if (!succeeds(dir, 'merge-base', '--is-ancestor', before, target)) {
    return problem(src.name, 'kein Fast-Forward möglich (Verlauf umgeschrieben?), alter Stand bleibt');
  }
  git(dir, 'merge', '--quiet', '--ff-only', remoteRef);
  say(`  aktualisiert ${before.slice(0, 7)} -> ${target.slice(0, 7)}`);
  listChanges(dir, before, target);
  return true;
}

function linkSkill(src, dir, rel, skillsDir) {
  const target = realInside(dir, rel);
  const link = path.join(skillsDir, LINK_PREFIX + path.basename(target));
  if (!fs.existsSync(realInside(target, 'SKILL.md'))) return problem(src.name, `Skill fehlt in der Quelle: ${rel}`);

  const stat = fs.lstatSync(link, { throwIfNoEntry: false });
  if (!stat) {
    fs.symlinkSync(target, link, 'junction');
    return say(`  verknüpft: ${path.basename(link)}`);
  }
  if (!stat.isSymbolicLink() || !samePath(fs.realpathSync.native(link), fs.realpathSync.native(target))) {
    problem(src.name, `${link} existiert bereits und gehört nicht zu dieser Quelle`);
  }
}

function main() {
  const config = readJson(path.join(ROOT, 'sources.json'));
  const state = readJson(STATE_FILE, {});
  const skillsDir = expandHome(config.skillsDir);

  for (const src of config.sources) {
    say(`${src.name} (${src.branch})`);
    try {
      const dir = inside(ROOT, src.dir);
      if (!update(src, dir)) continue;
      state[src.name] = { syncedAt: new Date().toISOString(), commit: git(dir, 'rev-parse', 'HEAD') };
      for (const rel of src.skills || []) linkSkill(src, dir, rel, skillsDir);
    } catch (e) {
      problem(src.name, reason(e));
    }
  }
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

try {
  main();
} catch (e) {
  problem('sync', e.message);
}
say(problems.length ? `Fertig mit ${problems.length} Problem(en).` : 'Fertig. "!" markiert Dateien, die du vor der Nutzung ansehen solltest.');
process.exitCode = problems.length ? 1 : 0;
