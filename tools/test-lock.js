#!/usr/bin/env node
'use strict';
// Locks approved test files during a story (gate 3 until the end of the story).
//   test-lock.js lock <story> <files...>   lock committed, unchanged test files
//   test-lock.js status                    show the lock, exit 1 on deviations
//   test-lock.js unlock                    remove the lock (decision of the human)
//   test-lock.js verify                    check what would be committed (pre-commit)
//   test-lock.js install                   install verify as pre-commit hook of this repository
// The lock lives in the git directory of the worktree, so it is never committed.
// It catches mistakes, not intent: anyone with shell access can remove it.
// Exit codes: 0 = fine, 1 = refused or deviations, 2 = broken lock file.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const USAGE = 'Aufruf: test-lock.js lock <story> <dateien...> | status | unlock | verify | install';
const LABEL = { ok: 'ok', changed: 'verändert', deleted: 'gelöscht' };

class Refused extends Error {}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const line = (cwd, ...args) => git(cwd, ...args).replace(/\r?\n$/, '');
const tryLine = (cwd, ...args) => {
  try {
    return line(cwd, ...args);
  } catch {
    return null;
  }
};

const printable = (text) => String(text).replace(/[\x00-\x1f\x7f-\x9f‎‏‪-‮⁦-⁩]/g, '?');

function locate(dir) {
  const root = tryLine(dir, 'rev-parse', '--show-toplevel');
  if (!root) return null;
  return {
    root: path.resolve(root),
    lockFile: path.resolve(dir, line(dir, 'rev-parse', '--git-path', 'test-lock.json')),
    branch: tryLine(dir, 'symbolic-ref', '--quiet', '--short', 'HEAD'),
  };
}

// Path relative to the repository root with forward slashes, or null when it is outside.
function relative(root, file) {
  const rel = path.relative(root, file);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

// Returns null without lock file and { broken: true } for anything that is not a valid lock.
function readLock({ root, lockFile }) {
  let text;
  try {
    text = fs.readFileSync(lockFile, 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? null : { broken: true };
  }
  try {
    const lock = JSON.parse(text);
    const entries = Object.entries(lock.files);
    const valid =
      typeof lock.story === 'string' &&
      typeof lock.branch === 'string' &&
      !Array.isArray(lock.files) &&
      entries.length > 0 &&
      entries.every(([rel, hash]) => relative(root, path.resolve(root, rel)) === rel && /^[0-9a-f]{40,64}$/.test(hash));
    return valid ? lock : { broken: true };
  } catch {
    return { broken: true };
  }
}

// Hashes of regular files with the filters of their path. One git call, names git would misread one by one.
function hashes(root, rels) {
  const odd = (rel) => rel.startsWith('"') || /[\r\n]/.test(rel);
  const plain = rels.filter((rel) => !odd(rel));
  const result = new Map(rels.filter(odd).map((rel) => [rel, tryLine(root, 'hash-object', `--path=${rel}`, '--', path.join(root, rel))]));
  if (!plain.length) return result;
  const out = execFileSync('git', ['hash-object', '--stdin-paths'], { cwd: root, encoding: 'utf8', input: `${plain.join('\n')}\n`, stdio: ['pipe', 'pipe', 'pipe'] });
  out.trim().split(/\r?\n/).forEach((hash, i) => result.set(plain[i], hash));
  return result;
}

function fileStates(root, files) {
  const kinds = new Map(Object.keys(files).map((rel) => [rel, fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false })]));
  const actual = hashes(root, [...kinds].filter(([, stat]) => stat && stat.isFile()).map(([rel]) => rel));
  return [...kinds].map(([rel, stat]) => ({ path: rel, status: !stat ? 'deleted' : actual.get(rel) === files[rel] ? 'ok' : 'changed' }));
}

// State of the lock for the worktree that contains dir: none, inactive, active or broken.
function checkLock(dir) {
  const repo = locate(dir);
  if (!repo) return { state: 'none' };
  const lock = readLock(repo);
  if (!lock) return { state: 'none', root: repo.root };
  if (lock.broken) return { state: 'broken', root: repo.root };
  const { story, branch } = lock;
  if (repo.branch !== branch) return { state: 'inactive', root: repo.root, story, branch };
  const files = fileStates(repo.root, lock.files);
  return { state: 'active', root: repo.root, story, branch, files };
}

function lockedHash(repo, dir, arg) {
  const full = path.resolve(dir, arg);
  // Compare real folders, so links and short names do not hide a path inside the repository.
  const folder = path.dirname(full);
  const real = fs.existsSync(folder) ? path.join(fs.realpathSync.native(folder), path.basename(full)) : full;
  const rel = relative(fs.realpathSync.native(repo.root), real);
  if (!rel) throw new Refused(`Liegt außerhalb des Repos: ${arg}`);
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat) throw new Refused(`Datei fehlt: ${arg}`);
  if (!stat.isFile()) throw new Refused(`Keine Datei: ${arg}`);
  const hash = tryLine(repo.root, 'rev-parse', '--verify', '--quiet', `HEAD:${rel}`);
  if (!hash) throw new Refused(`Noch nicht committet: ${arg}`);
  if (fileStates(repo.root, { [rel]: hash })[0].status !== 'ok') throw new Refused(`Seit dem letzten Commit verändert: ${arg}`);
  return [rel, hash];
}

function lockCommand(dir, [story, ...args]) {
  const repo = locate(dir);
  if (!repo) throw new Refused('Kein Git-Repo.');
  const current = readLock(repo);
  if (current && current.broken) return brokenLock();
  if (current) throw new Refused(`Es gibt schon eine Sperre für „${current.story}“ (Branch ${current.branch}).`);
  if (!story || !story.trim()) throw new Refused(`Story fehlt. ${USAGE}`);
  if (!args.length) throw new Refused(`Keine Datei angegeben. ${USAGE}`);
  if (!repo.branch) throw new Refused('Kein Branch ausgecheckt.');
  const files = Object.fromEntries(args.map((arg) => lockedHash(repo, dir, arg)));
  const lock = { story: story.trim(), branch: repo.branch, lockedAt: new Date().toISOString(), files };
  // 'wx' fails when another process created a lock in the meantime.
  fs.writeFileSync(repo.lockFile, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' });
  say(`Gesperrt für „${lock.story}“ auf Branch ${lock.branch}: ${Object.keys(files).length} Datei(en).`);
  return 0;
}

function statusCommand(dir) {
  const lock = checkLock(dir);
  if (!lock.root) throw new Refused('Kein Git-Repo.');
  if (lock.state === 'none') say('Keine Sperre.');
  if (lock.state === 'none') return 0;
  if (lock.state === 'broken') return brokenLock();
  if (lock.state === 'inactive') {
    say(`Sperre für „${lock.story}“ gilt hier nicht, sie gehört zu Branch ${lock.branch}.`);
    return 0;
  }
  say(`Sperre für „${lock.story}“ auf Branch ${lock.branch}:`);
  for (const file of lock.files) say(`  ${LABEL[file.status].padEnd(9)} ${file.path}`);
  return lock.files.every((file) => file.status === 'ok') ? 0 : 1;
}

function unlockCommand(dir) {
  const repo = locate(dir);
  if (!repo) throw new Refused('Kein Git-Repo.');
  const lock = readLock(repo);
  if (!lock) {
    say('Keine Sperre.');
    return 0;
  }
  fs.rmSync(repo.lockFile);
  say(lock.broken ? 'Defekte Sperrdatei entfernt.' : `Sperre für „${lock.story}“ aufgehoben.`);
  return 0;
}

// Compares the index, so partial commits and commit -a are checked against what they would commit.
function verifyCommand(dir) {
  const repo = locate(dir);
  if (!repo) throw new Refused('Kein Git-Repo.');
  const lock = readLock(repo);
  if (!lock || (!lock.broken && lock.branch !== repo.branch)) return 0;
  if (lock.broken) return brokenLock();
  const bad = [];
  for (const [rel, hash] of Object.entries(lock.files)) {
    const entries = git(repo.root, '--literal-pathspecs', 'ls-files', '-s', '-z', '--', rel).split('\0').filter(Boolean);
    const exact = entries.filter((entry) => entry.slice(entry.indexOf('\t') + 1) === rel);
    if (!exact.length) bad.push(['deleted', rel]);
    else if (exact.length > 1 || exact[0].split(' ')[1] !== hash) bad.push(['changed', rel]);
  }
  if (!bad.length) return 0;
  say(`Commit abgelehnt: gesperrte Tests der Story „${lock.story}“ weichen ab.`);
  for (const [status, rel] of bad) say(`  ${LABEL[status].padEnd(9)} ${rel}`);
  say('Produktivcode anpassen statt Test. Wirkt der Test falsch: den Menschen fragen.');
  return 1;
}

const HOOK_MARK = '# test-lock pre-commit';
const HOOK = `#!/bin/sh
${HOOK_MARK}
tool="$HOME/.playbook/tools/test-lock.js"
if [ -f "$tool" ]; then
  exec node "$tool" verify
fi
if [ -f "$(git rev-parse --git-path test-lock.json)" ]; then
  echo "Commit abgelehnt: Testsperre aktiv, aber das Playbook fehlt ($tool)."
  exit 1
fi
`;

function installCommand(dir) {
  const repo = locate(dir);
  if (!repo) throw new Refused('Kein Git-Repo.');
  if (tryLine(dir, 'config', '--get', 'core.hooksPath')) {
    throw new Refused('core.hooksPath ist gesetzt. Bitte „test-lock.js verify“ dort in den pre-commit aufnehmen.');
  }
  const file = path.resolve(dir, line(dir, 'rev-parse', '--git-path', 'hooks/pre-commit'));
  if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(HOOK_MARK)) {
    throw new Refused(`Es gibt schon einen pre-commit-Hook. Bitte „test-lock.js verify“ dort aufnehmen: ${file}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, HOOK, { mode: 0o755 });
  say(`pre-commit-Hook installiert: ${file}`);
  return 0;
}

function brokenLock() {
  say('Die Sperrdatei ist defekt. Der Mensch muss entscheiden: prüfen oder mit unlock entfernen.');
  return 2;
}

const say = (text) => console.log(printable(text));

function main([command, ...args]) {
  const dir = process.cwd();
  const commands = {
    lock: () => lockCommand(dir, args),
    status: () => statusCommand(dir),
    unlock: () => unlockCommand(dir),
    verify: () => verifyCommand(dir),
    install: () => installCommand(dir),
  };
  if (!Object.hasOwn(commands, command || '')) throw new Refused(USAGE);
  return commands[command]();
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    say(e instanceof Refused ? e.message : `Fehler: ${e.message.split('\n')[0]}`);
    process.exitCode = 1;
  }
}

module.exports = { checkLock };
