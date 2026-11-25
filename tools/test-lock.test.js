'use strict';
// Run: node --test tools/test-lock.test.js
// Every test uses its own throwaway repository and runs the command as a process.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const TOOL = path.join(__dirname, 'test-lock.js');
const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
const git = (cwd, ...args) => execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

// Repo on branch feature/x with two committed test files.
function repo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'test lock ü-')); // space and umlaut on purpose
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  write(root, 'src/a.test.ts', 'one\n');
  write(root, 'src/b.test.ts', 'two\n');
  write(root, 'other.txt', 'x\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'init');
  git(root, 'switch', '-q', '-c', 'feature/x');
  return root;
}

function run(cwd, ...args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd, encoding: 'utf8', timeout: 20000 });
  return { code: r.status, out: r.stdout + r.stderr };
}

const lockFile = (root) => path.resolve(root, git(root, 'rev-parse', '--git-path', 'test-lock.json'));
const readLock = (root) => JSON.parse(fs.readFileSync(lockFile(root), 'utf8'));
const locked = (root) => fs.existsSync(lockFile(root));

// AC1
test('AC1: locks committed tests with story, branch, paths and hashes', (t) => {
  const root = repo(t);
  const r = run(root, 'lock', 'story-1', 'src/a.test.ts', 'src/b.test.ts');
  assert.equal(r.code, 0, r.out);
  const lock = readLock(root);
  assert.equal(lock.story, 'story-1');
  assert.equal(lock.branch, 'feature/x');
  assert.deepEqual(lock.files, {
    'src/a.test.ts': git(root, 'rev-parse', 'HEAD:src/a.test.ts'),
    'src/b.test.ts': git(root, 'rev-parse', 'HEAD:src/b.test.ts'),
  });
  assert.ok(Date.parse(lock.lockedAt) <= Date.now());
  assert.match(r.out, /story-1/);
});

test('AC1: the lock never shows up in git status', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  assert.equal(git(root, 'status', '--porcelain'), '');
});

test('AC1: the same file given twice is locked once', (t) => {
  const root = repo(t);
  assert.equal(run(root, 'lock', 's', 'src/a.test.ts', './src/../src/a.test.ts').code, 0);
  assert.deepEqual(Object.keys(readLock(root).files), ['src/a.test.ts']);
});

test('AC1: paths with spaces and umlauts', (t) => {
  const root = repo(t);
  write(root, 'tests/größe test.spec.ts', 'x\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'more');
  assert.equal(run(root, 'lock', 's', 'tests/größe test.spec.ts').code, 0);
  assert.deepEqual(Object.keys(readLock(root).files), ['tests/größe test.spec.ts']);
  assert.equal(run(root, 'status').code, 0);
});

// AC2
test('AC2: works from a subfolder', (t) => {
  const root = repo(t);
  assert.equal(run(path.join(root, 'src'), 'lock', 's', 'a.test.ts').code, 0);
  assert.deepEqual(Object.keys(readLock(root).files), ['src/a.test.ts']);
});

test('AC2: works with an absolute path', (t) => {
  const root = repo(t);
  assert.equal(run(path.join(root, 'src'), 'lock', 's', path.join(root, 'src', 'b.test.ts')).code, 0);
  assert.deepEqual(Object.keys(readLock(root).files), ['src/b.test.ts']);
});

// AC3
const refused = {
  'a missing file': { args: ['src/none.test.ts'], reason: /none\.test\.ts/ },
  'an uncommitted file': { before: (root) => write(root, 'src/new.test.ts', 'x'), args: ['src/new.test.ts'], reason: /nicht committet/ },
  'a staged but uncommitted file': {
    before: (root) => {
      write(root, 'src/new.test.ts', 'x');
      git(root, 'add', '.');
    },
    args: ['src/new.test.ts'],
    reason: /nicht committet/,
  },
  'a modified file': { before: (root) => write(root, 'src/a.test.ts', 'changed\n'), args: ['src/a.test.ts'], reason: /verändert/ },
  'a modified and staged file': {
    before: (root) => {
      write(root, 'src/a.test.ts', 'changed\n');
      git(root, 'add', '.');
    },
    args: ['src/a.test.ts'],
    reason: /verändert/,
  },
  'a deleted file': { before: (root) => fs.rmSync(path.join(root, 'src', 'a.test.ts')), args: ['src/a.test.ts'], reason: /a\.test\.ts/ },
  'a folder': { args: ['src'], reason: /Datei/ },
  'a file outside the repository': { args: ['../outside.test.ts'], before: (root) => write(path.dirname(root), 'outside.test.ts', 'x'), reason: /außerhalb/ },
  'a detached checkout': { before: (root) => git(root, 'switch', '-q', '--detach'), args: ['src/a.test.ts'], reason: /Branch/ },
  'one bad file among good ones': { args: ['src/a.test.ts', 'src/none.test.ts'], reason: /none\.test\.ts/ },
  'no files': { args: [], reason: /Datei/ },
};
for (const [name, { before, args, reason }] of Object.entries(refused)) {
  test(`AC3: refuses ${name} and locks nothing`, (t) => {
    const root = repo(t);
    if (before) before(root);
    const r = run(root, 'lock', 's', ...args);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, reason);
    assert.equal(locked(root), false);
  });
}

test('AC3: refuses a lock without story', (t) => {
  const root = repo(t);
  assert.equal(run(root, 'lock').code, 1);
  assert.equal(run(root, 'lock', ' ', 'src/a.test.ts').code, 1);
  assert.equal(locked(root), false);
});

// AC4
test('AC4: refuses a second lock and keeps the first', (t) => {
  const root = repo(t);
  run(root, 'lock', 'first', 'src/a.test.ts');
  const r = run(root, 'lock', 'second', 'src/b.test.ts');
  assert.equal(r.code, 1);
  assert.match(r.out, /first/);
  assert.equal(readLock(root).story, 'first');
  assert.deepEqual(Object.keys(readLock(root).files), ['src/a.test.ts']);
});

test('AC4: refuses a second lock from another branch too', (t) => {
  const root = repo(t);
  run(root, 'lock', 'first', 'src/a.test.ts');
  git(root, 'switch', '-q', 'main');
  assert.equal(run(root, 'lock', 'second', 'src/b.test.ts').code, 1);
  assert.equal(readLock(root).story, 'first');
});

// AC5
test('AC5: status lists unchanged files', (t) => {
  const root = repo(t);
  run(root, 'lock', 'story-1', 'src/a.test.ts', 'src/b.test.ts');
  const r = run(root, 'status');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /story-1/);
  assert.match(r.out, /feature\/x/);
  assert.match(r.out, /ok\s+src\/a\.test\.ts/);
  assert.match(r.out, /ok\s+src\/b\.test\.ts/);
});

test('AC5: status reports a changed file', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts', 'src/b.test.ts');
  write(root, 'src/a.test.ts', 'weaker\n');
  const r = run(root, 'status');
  assert.equal(r.code, 1);
  assert.match(r.out, /verändert\s+src\/a\.test\.ts/);
  assert.match(r.out, /ok\s+src\/b\.test\.ts/);
});

test('AC5: status reports a change that was already committed', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  write(root, 'src/a.test.ts', 'weaker\n');
  git(root, 'commit', '-q', '-a', '-m', 'sneaky');
  const r = run(root, 'status');
  assert.equal(r.code, 1);
  assert.match(r.out, /verändert\s+src\/a\.test\.ts/);
});

test('AC5: status reports deleted and moved files', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts', 'src/b.test.ts');
  fs.rmSync(path.join(root, 'src', 'a.test.ts'));
  git(root, 'mv', 'src/b.test.ts', 'src/c.test.ts');
  const r = run(root, 'status');
  assert.equal(r.code, 1);
  assert.match(r.out, /gelöscht\s+src\/a\.test\.ts/);
  assert.match(r.out, /gelöscht\s+src\/b\.test\.ts/);
});

test('AC5: a folder in place of a locked file counts as changed or deleted', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  fs.rmSync(path.join(root, 'src', 'a.test.ts'));
  fs.mkdirSync(path.join(root, 'src', 'a.test.ts'));
  assert.equal(run(root, 'status').code, 1);
});

test('AC5: new files do not matter', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  write(root, 'src/extra.test.ts', 'x');
  write(root, 'other.txt', 'y\n');
  assert.equal(run(root, 'status').code, 0);
});

test('AC5: line endings alone are no change', (t) => {
  const root = repo(t);
  git(root, 'config', 'core.autocrlf', 'true');
  run(root, 'lock', 's', 'src/a.test.ts');
  write(root, 'src/a.test.ts', 'one\r\n');
  assert.equal(run(root, 'status').code, 0);
});

test('AC5: status works from a subfolder', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  write(root, 'src/a.test.ts', 'weaker\n');
  assert.equal(run(path.join(root, 'src'), 'status').code, 1);
});

// AC6
test('AC6: status without lock', (t) => {
  const r = run(repo(t), 'status');
  assert.equal(r.code, 0);
  assert.match(r.out, /Keine Sperre/);
});

// AC7
test('AC7: the lock does not apply on another branch', (t) => {
  const root = repo(t);
  run(root, 'lock', 's', 'src/a.test.ts');
  git(root, 'switch', '-q', 'main');
  write(root, 'src/a.test.ts', 'other work\n');
  const r = run(root, 'status');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /gilt hier nicht/);
  assert.match(r.out, /feature\/x/);
});

// AC8
test('AC8: unlock removes the lock and names the story', (t) => {
  const root = repo(t);
  run(root, 'lock', 'story-1', 'src/a.test.ts');
  const r = run(root, 'unlock');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /story-1/);
  assert.equal(locked(root), false);
});

test('AC8: unlock without lock', (t) => {
  const r = run(repo(t), 'unlock');
  assert.equal(r.code, 0);
  assert.match(r.out, /Keine Sperre/);
});

test('AC8: a new lock is possible after unlock', (t) => {
  const root = repo(t);
  run(root, 'lock', 'first', 'src/a.test.ts');
  run(root, 'unlock');
  assert.equal(run(root, 'lock', 'second', 'src/b.test.ts').code, 0);
  assert.equal(readLock(root).story, 'second');
});

// AC9
test('AC9: worktrees do not share locks', (t) => {
  const root = repo(t);
  const other = path.join(path.dirname(root), 'other');
  git(root, 'worktree', 'add', '-q', other, '-b', 'feature/y');
  run(root, 'lock', 's', 'src/a.test.ts');
  assert.match(run(other, 'status').out, /Keine Sperre/);
  assert.equal(run(other, 'lock', 'y', 'src/b.test.ts').code, 0);
  assert.equal(run(other, 'unlock').code, 0);
  assert.equal(readLock(root).story, 's');
});

// AC10
const broken = { 'broken JSON': '{', 'an empty file': '', 'null': 'null', 'no files': '{"story":"s","branch":"feature/x"}', 'wrong types': '{"story":1,"branch":"feature/x","files":[]}' };
for (const [name, text] of Object.entries(broken)) {
  test(`AC10: reports a lock file with ${name} and keeps it`, (t) => {
    const root = repo(t);
    fs.writeFileSync(lockFile(root), text);
    const status = run(root, 'status');
    assert.equal(status.code, 2, status.out);
    assert.match(status.out, /defekt/);
    assert.equal(run(root, 'lock', 's', 'src/a.test.ts').code, 2);
    assert.equal(fs.readFileSync(lockFile(root), 'utf8'), text);
  });
}

test('AC10: unlock clears a broken lock file', (t) => {
  const root = repo(t);
  fs.writeFileSync(lockFile(root), '{');
  assert.equal(run(root, 'unlock').code, 0);
  assert.equal(locked(root), false);
});

// Edge cases
test('fails clearly outside a repository', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no repo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const cmd of [['status'], ['unlock'], ['lock', 's', 'a.test.ts']]) {
    const r = run(dir, ...cmd);
    assert.equal(r.code, 1);
    assert.match(r.out, /Git-Repo/);
    assert.doesNotMatch(r.out, /at .*\.js:\d+/);
  }
});

test('explains its usage for unknown commands', (t) => {
  const root = repo(t);
  for (const args of [[], ['delete']]) {
    const r = run(root, ...args);
    assert.equal(r.code, 1);
    assert.match(r.out, /lock .*status .*unlock/s);
  }
});

test('refuses to read paths outside the repository from a manipulated lock', (t) => {
  const root = repo(t);
  fs.writeFileSync(lockFile(root), JSON.stringify({ story: 's', branch: 'feature/x', lockedAt: '2026-01-01T00:00:00Z', files: { '../outside.txt': 'a'.repeat(40) } }));
  const r = run(root, 'status');
  assert.equal(r.code, 2);
  assert.match(r.out, /defekt/);
});

test('prints no control characters', (t) => {
  const root = repo(t);
  assert.equal(run(root, 'lock', 'evil\u001b[2J‮story', 'src/a.test.ts').code, 0);
  for (const r of [run(root, 'status'), run(root, 'unlock')]) {
    assert.match(r.out, /evil/);
    assert.doesNotMatch(r.out, /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/);
  }
});

// Module interface for the hooks
test('checkLock describes the state for the hooks', (t) => {
  const { checkLock } = require('./test-lock.js');
  const root = repo(t);
  assert.equal(checkLock(root).state, 'none');
  run(root, 'lock', 's', 'src/a.test.ts', 'src/b.test.ts');
  write(root, 'src/a.test.ts', 'weaker\n');
  fs.rmSync(path.join(root, 'src', 'b.test.ts'));
  const active = checkLock(path.join(root, 'src'));
  assert.equal(active.state, 'active');
  assert.equal(active.story, 's');
  assert.deepEqual(active.files, [
    { path: 'src/a.test.ts', status: 'changed' },
    { path: 'src/b.test.ts', status: 'deleted' },
  ]);
  git(root, 'stash', '-q');
  git(root, 'switch', '-q', 'main');
  assert.equal(checkLock(root).state, 'inactive');
  fs.writeFileSync(lockFile(root), '{');
  assert.equal(checkLock(root).state, 'broken');
});

test('checkLock outside a repository reports no lock', (t) => {
  const { checkLock } = require('./test-lock.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no repo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(checkLock(dir).state, 'none');
});
