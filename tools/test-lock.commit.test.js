'use strict';
// Run: node --test tools/test-lock.commit.test.js
// Commit guard of the test lock, for every agent that uses git. Uses real commits in throwaway repositories.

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

function setup(t, { core = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lock commit ü-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, 'home');
  const root = path.join(base, 'repo');
  fs.mkdirSync(home);
  fs.mkdirSync(root);
  if (core) {
    fs.mkdirSync(path.join(home, '.playbook', 'tools'), { recursive: true });
    fs.copyFileSync(TOOL, path.join(home, '.playbook', 'tools', 'test-lock.js'));
  }
  git(root, 'init', '-q', '-b', 'main');
  write(root, 'a.test.ts', 'one\n');
  write(root, 'ü b.test.ts', 'two\n');
  write(root, 'app.ts', 'x\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'init');
  git(root, 'switch', '-q', '-c', 'feature/x');
  return { home, root };
}

function run(env, ...args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: env.root, encoding: 'utf8', timeout: 20000 });
  return { code: r.status, out: r.stdout + r.stderr };
}

function commit(env, ...args) {
  const r = spawnSync('git', [...ID, 'commit', '-q', '-m', 'm', ...args], {
    cwd: env.root,
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, HOME: env.home, USERPROFILE: env.home },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

function locked(t, options) {
  const env = setup(t, options);
  assert.equal(run(env, 'lock', 'story-1', 'a.test.ts', 'ü b.test.ts').code, 0);
  return env;
}

function guarded(t, options) {
  const env = locked(t, options);
  const r = run(env, 'install');
  assert.equal(r.code, 0, r.out);
  return env;
}

const hookFile = (root) => path.resolve(root, git(root, 'rev-parse', '--git-path', 'hooks/pre-commit'));

// verify
test('verify accepts a commit without locked files', (t) => {
  const env = locked(t);
  write(env.root, 'app.ts', 'y\n');
  git(env.root, 'add', '.');
  assert.equal(run(env, 'verify').code, 0);
});

test('verify ignores unstaged changes of locked files', (t) => {
  const env = locked(t);
  write(env.root, 'a.test.ts', 'weaker\n');
  assert.equal(run(env, 'verify').code, 0);
});

test('verify names a staged change, deletion and rename', (t) => {
  const env = locked(t);
  write(env.root, 'a.test.ts', 'weaker\n');
  git(env.root, 'mv', 'ü b.test.ts', 'c.test.ts');
  git(env.root, 'add', '-A');
  const r = run(env, 'verify');
  assert.equal(r.code, 1);
  assert.match(r.out, /verändert\s+a\.test\.ts/);
  assert.match(r.out, /gelöscht\s+ü b\.test\.ts/);
  assert.match(r.out, /story-1/);
});

test('verify without lock, on another branch and with a broken lock', (t) => {
  assert.equal(run(setup(t), 'verify').code, 0);
  const env = locked(t);
  const file = path.resolve(env.root, git(env.root, 'rev-parse', '--git-path', 'test-lock.json'));
  write(env.root, 'a.test.ts', 'weaker\n');
  git(env.root, 'add', '.');
  git(env.root, 'stash', '-q');
  git(env.root, 'switch', '-q', 'main');
  git(env.root, 'stash', 'pop', '-q', '--index');
  assert.equal(run(env, 'verify').code, 0);
  fs.writeFileSync(file, '{');
  assert.equal(run(env, 'verify').code, 2);
});

// install and real commits
test('a commit with a weakened locked test is rejected', (t) => {
  const env = guarded(t);
  const before = git(env.root, 'rev-parse', 'HEAD');
  write(env.root, 'a.test.ts', 'weaker\n');
  const r = commit(env, '-a');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /a\.test\.ts/);
  assert.equal(git(env.root, 'rev-parse', 'HEAD'), before);
});

test('partial commits are checked against what they would commit', (t) => {
  const env = guarded(t);
  write(env.root, 'a.test.ts', 'weaker\n');
  write(env.root, 'app.ts', 'y\n');
  assert.equal(commit(env, 'app.ts').code, 0);
  assert.notEqual(commit(env, 'a.test.ts').code, 0);
});

test('deleting a locked test is rejected', (t) => {
  const env = guarded(t);
  git(env.root, 'rm', '-q', 'a.test.ts');
  assert.notEqual(commit(env).code, 0);
});

test('production code and new tests can be committed', (t) => {
  const env = guarded(t);
  write(env.root, 'app.ts', 'y\n');
  write(env.root, 'new.test.ts', 'n\n');
  git(env.root, 'add', '.');
  const r = commit(env);
  assert.equal(r.code, 0, r.out);
});

test('everything can be committed after unlock', (t) => {
  const env = guarded(t);
  run(env, 'unlock');
  write(env.root, 'a.test.ts', 'changed\n');
  assert.equal(commit(env, '-a').code, 0);
});

test('worktrees only check their own lock', (t) => {
  const env = guarded(t);
  const other = path.join(path.dirname(env.root), 'other');
  git(env.root, 'worktree', 'add', '-q', other, '-b', 'feature/y');
  write(other, 'a.test.ts', 'changed\n');
  assert.equal(commit({ ...env, root: other }, '-a').code, 0);
});

test('--no-verify gets around it, as documented', (t) => {
  const env = guarded(t);
  write(env.root, 'a.test.ts', 'weaker\n');
  assert.equal(commit(env, '-a', '--no-verify').code, 0);
});

test('without the playbook the hook blocks only while a lock exists', (t) => {
  const env = guarded(t, { core: false });
  write(env.root, 'app.ts', 'y\n');
  const r = commit(env, '-a');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /Playbook/);
  run(env, 'unlock');
  assert.equal(commit(env, '-a').code, 0);
});

// install
test('install is repeatable and can be called from a subfolder', (t) => {
  const env = locked(t);
  fs.mkdirSync(path.join(env.root, 'sub'));
  const r = spawnSync(process.execPath, [TOOL, 'install'], { cwd: path.join(env.root, 'sub'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const first = fs.readFileSync(hookFile(env.root), 'utf8');
  assert.equal(run(env, 'install').code, 0);
  assert.equal(fs.readFileSync(hookFile(env.root), 'utf8'), first);
  assert.equal(git(env.root, 'status', '--porcelain'), '');
});

test('install never replaces a foreign hook', (t) => {
  const env = locked(t);
  fs.mkdirSync(path.dirname(hookFile(env.root)), { recursive: true });
  fs.writeFileSync(hookFile(env.root), '#!/bin/sh\nexit 0\n');
  const r = run(env, 'install');
  assert.equal(r.code, 1);
  assert.match(r.out, /verify/);
  assert.equal(fs.readFileSync(hookFile(env.root), 'utf8'), '#!/bin/sh\nexit 0\n');
});

test('install does not write into a configured hooks path', (t) => {
  const env = locked(t);
  git(env.root, 'config', 'core.hooksPath', '.husky');
  const r = run(env, 'install');
  assert.equal(r.code, 1);
  assert.match(r.out, /core\.hooksPath/);
  assert.equal(fs.existsSync(path.join(env.root, '.husky')), false);
});

test('verify and install fail clearly outside a repository', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no repo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const cmd of ['verify', 'install']) {
    const r = run({ root: dir }, cmd);
    assert.equal(r.code, 1);
    assert.match(r.out, /Git-Repo/);
  }
});
