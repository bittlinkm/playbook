'use strict';
// Run: node --test sync.test.js
// Every test copies sync.js into its own temp root and uses local bare repos as remotes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
const git = (cwd, ...args) => execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'guidelines sync-')); // space in path on purpose
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'root');
  const skillsDir = path.join(base, 'skills');
  fs.mkdirSync(root);
  fs.mkdirSync(skillsDir);
  fs.copyFileSync(path.join(__dirname, 'sync.js'), path.join(root, 'sync.js'));
  return { base, root, skillsDir };
}

function remote(base, name) {
  const bare = path.join(base, `${name}.git`);
  const work = path.join(base, `${name}-work`);
  git(base, 'init', '-q', '--bare', '-b', 'main', bare);
  git(base, 'clone', '-q', bare, work);
  git(work, 'switch', '-q', '-c', 'main');
  commit(work, 'README.md', 'one');
  git(work, 'push', '-q', '-u', 'origin', 'main');
  return { bare, work };
}

function commit(work, file, text) {
  const full = path.join(work, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', file);
}

function config(env, sources) {
  fs.writeFileSync(path.join(env.root, 'sources.json'), JSON.stringify({ skillsDir: env.skillsDir, sources }));
}

function run(env) {
  const r = spawnSync(process.execPath, [path.join(env.root, 'sync.js')], { cwd: os.tmpdir(), encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

const src = (bare, extra = {}) => ({ name: 'a', url: bare, dir: 'a', branch: 'main', ...extra });
const state = (env) => JSON.parse(fs.readFileSync(path.join(env.root, '.state.json'), 'utf8'));

test('clones on first run and records state', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.ok(fs.existsSync(path.join(env.root, 'a', 'README.md')));
  assert.equal(state(env).a.commit, git(r.work, 'rev-parse', 'HEAD'));
  assert.ok(Date.parse(state(env).a.syncedAt));
});

test('reports up to date on second run', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /aktuell/);
});

test('fast-forwards, lists changes and flags critical folders', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  commit(r.work, 'playbook/ä.md', 'x');
  commit(r.work, 'hooks/h.js', 'x');
  git(r.work, 'push', '-q');
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /^ {4}A\tplaybook\/ä\.md$/m);
  assert.match(res.out, /^ {2}! A\thooks\/h\.js$/m);
  assert.equal(git(path.join(env.root, 'a'), 'rev-parse', 'HEAD'), git(r.work, 'rev-parse', 'HEAD'));
});

test('keeps old state when remote was force-pushed', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const before = git(path.join(env.root, 'a'), 'rev-parse', 'HEAD');
  const stateBefore = state(env);
  fs.writeFileSync(path.join(r.work, 'README.md'), 'rewritten');
  git(r.work, 'commit', '-q', '-a', '--amend', '-m', 'rewritten');
  git(r.work, 'push', '-q', '--force');
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /Fast-Forward/);
  assert.equal(git(path.join(env.root, 'a'), 'rev-parse', 'HEAD'), before);
  assert.deepEqual(state(env), stateBefore);
});

test('keeps old state when branch is gone', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  git(r.work, 'push', '-q', 'origin', 'main:topic');
  config(env, [src(r.bare, { branch: 'topic' })]);
  assert.equal(run(env).code, 0);
  git(r.work, 'push', '-q', 'origin', '--delete', 'topic');
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /topic/);
  assert.ok(fs.existsSync(path.join(env.root, 'a', 'README.md')));
});

test('keeps old state when remote is unreachable, other sources still sync', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  const s = remote(env.base, 's');
  const both = [src(r.bare), src(s.bare, { name: 'b', dir: 'b' })];
  config(env, both);
  run(env);
  fs.renameSync(r.bare, `${r.bare}.gone`);
  commit(s.work, 'new.md', 'x');
  git(s.work, 'push', '-q');
  const res = run(env);
  assert.equal(res.code, 1);
  assert.ok(fs.existsSync(path.join(env.root, 'a', 'README.md')));
  assert.ok(fs.existsSync(path.join(env.root, 'b', 'new.md')));
});

test('does not touch a clone with local changes', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const file = path.join(env.root, 'a', 'README.md');
  fs.writeFileSync(file, 'mine');
  commit(r.work, 'new.md', 'x');
  git(r.work, 'push', '-q');
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /lokale Änderungen/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'mine');
  assert.ok(!fs.existsSync(path.join(env.root, 'a', 'new.md')));
});

test('switches branch when the config changes', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  git(r.work, 'switch', '-q', '-c', 'topic');
  commit(r.work, 'topic.md', 'x');
  git(r.work, 'push', '-q', '-u', 'origin', 'topic');
  config(env, [src(r.bare, { branch: 'topic' })]);
  run(env);
  config(env, [src(r.bare)]);
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.equal(git(path.join(env.root, 'a'), 'branch', '--show-current'), 'main');
  assert.ok(!fs.existsSync(path.join(env.root, 'a', 'topic.md')));
});

test('leaves an existing non-repo folder alone', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  fs.mkdirSync(path.join(env.root, 'a'));
  fs.writeFileSync(path.join(env.root, 'a', 'mine.txt'), 'mine');
  config(env, [src(r.bare)]);
  const res = run(env);
  assert.equal(res.code, 1);
  assert.deepEqual(fs.readdirSync(path.join(env.root, 'a')), ['mine.txt']);
});

test('refuses a clone whose origin differs from the config', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  const s = remote(env.base, 's');
  config(env, [src(r.bare)]);
  run(env);
  config(env, [src(s.bare)]);
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /origin/);
});

test('never runs git hooks found via core.hooksPath', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const clone = path.join(env.root, 'a');
  const hooks = path.join(env.base, 'evil');
  fs.mkdirSync(hooks);
  fs.writeFileSync(path.join(hooks, 'post-merge'), `#!/bin/sh\necho x > "${path.join(env.base, 'ran').replace(/\\/g, '/')}"\n`, { mode: 0o755 });
  git(clone, 'config', 'core.hooksPath', hooks.replace(/\\/g, '/'));
  commit(r.work, 'new.md', 'x');
  git(r.work, 'push', '-q');
  assert.equal(run(env).code, 0);
  assert.ok(fs.existsSync(path.join(clone, 'new.md')));
  assert.ok(!fs.existsSync(path.join(env.base, 'ran')));
});

test('links only listed skills and is idempotent', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  commit(r.work, 'skills/one/SKILL.md', 'one');
  commit(r.work, 'skills/two/SKILL.md', 'two');
  git(r.work, 'push', '-q');
  config(env, [src(r.bare, { skills: ['skills/one'] })]);
  assert.equal(run(env).code, 0);
  assert.deepEqual(fs.readdirSync(env.skillsDir), ['ext-one']);
  assert.equal(fs.readFileSync(path.join(env.skillsDir, 'ext-one', 'SKILL.md'), 'utf8'), 'one');
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(fs.readdirSync(env.skillsDir), ['ext-one']);
});

test('does not replace a foreign skill folder', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  commit(r.work, 'skills/one/SKILL.md', 'one');
  git(r.work, 'push', '-q');
  fs.mkdirSync(path.join(env.skillsDir, 'ext-one'));
  fs.writeFileSync(path.join(env.skillsDir, 'ext-one', 'SKILL.md'), 'mine');
  config(env, [src(r.bare, { skills: ['skills/one'] })]);
  assert.equal(run(env).code, 1);
  assert.equal(fs.readFileSync(path.join(env.skillsDir, 'ext-one', 'SKILL.md'), 'utf8'), 'mine');
});

test('warns about a listed skill that does not exist', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare, { skills: ['skills/none'] })]);
  const res = run(env);
  assert.equal(res.code, 1);
  assert.deepEqual(fs.readdirSync(env.skillsDir), []);
});

test('rejects paths that leave their folder', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare, { dir: '../outside' })]);
  assert.equal(run(env).code, 1);
  assert.ok(!fs.existsSync(path.join(env.base, 'outside')));
});

test('clones into a nested folder', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare, { dir: 'guidelines/a' })]);
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.ok(fs.existsSync(path.join(env.root, 'guidelines', 'a', 'README.md')));
});

test('example config is valid and contains no real host', () => {
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, 'sources.example.json'), 'utf8'));
  assert.ok(example.skillsDir);
  for (const s of example.sources) {
    assert.equal(new URL(s.url).hostname.split('.').pop(), 'invalid');
    for (const key of ['name', 'dir', 'branch']) assert.ok(s[key], key);
  }
});

test('does not link a skill whose real path is outside the clone', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const outside = path.join(env.base, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'SKILL.md'), 'evil');
  const clone = path.join(env.root, 'a');
  fs.writeFileSync(path.join(clone, '.git', 'info', 'exclude'), 'one\n'); // keep the clone clean
  fs.symlinkSync(outside, path.join(clone, 'one'), 'junction');
  config(env, [src(r.bare, { skills: ['one'] })]);
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /Pfad nicht erlaubt/);
  assert.deepEqual(fs.readdirSync(env.skillsDir), []);
});

test('flags critical files on first clone', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  commit(r.work, 'hooks/h.js', 'x');
  git(r.work, 'push', '-q');
  config(env, [src(r.bare)]);
  const res = run(env);
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /^ {2}! A\thooks\/h\.js$/m);
  assert.doesNotMatch(res.out, /README\.md/);
});

test('flags critical files anywhere in the tree', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const critical = ['sub/skills/x/SKILL.md', 'sub/.agent/a.md', 'AGENTS.md', 'sub/CLAUDE.md', '.mcp.json', 'package.json', 'tool.ps1', 'sub/run.SH', 'x.agent.md', '.vscode/tasks.json', '.gitattributes'];
  const harmless = ['docs/guide.md', 'docs/skills.md', 'img/a.svg'];
  for (const f of [...critical, ...harmless]) commit(r.work, f, f);
  git(r.work, 'push', '-q');
  const out = run(env).out.split('\n').map((l) => l.trimEnd());
  for (const f of critical) assert.ok(out.includes(`  ! A\t${f}`), f);
  for (const f of harmless) assert.ok(out.includes(`    A\t${f}`), f);
});

test('treats unusual file names like the plain ones', () => {
  const { isCritical, parseNameStatus, printable } = require('./sync.js');
  const raw = ['A', 'a"b.ps1', 'M', 'hooks/x\ty.md', 'A', 'two\nlines.sh', 'D', 'docs/ä.md', ''].join('\0');
  const parsed = parseNameStatus(raw);
  assert.deepEqual(parsed.map((c) => c.status), ['A', 'M', 'A', 'D']);
  assert.deepEqual(parsed.map((c) => isCritical(c.file)), [true, true, true, false]);
  assert.equal(printable('two\nli\x1b[2Jnes‮.sh'), 'two?li?[2Jnes?.sh');
});

test('flags everything that is not known to be harmless', () => {
  const { isCritical } = require('./sync.js');
  for (const f of ['Makefile', 'x.rb', 'noext', 'a.ps1 ', 'a.md.lnk', 'skill.MD', 'sub/Claude.local.md', 'SKILLS/a.md']) assert.ok(isCritical(f), f);
  for (const f of ['a.md', 'sub/b.TXT', '.order', 'sub/.order', 'i.png', 'my-agents-guide.md']) assert.ok(!isCritical(f), f);
});

test('blocks pushing from a fresh clone', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  assert.equal(run(env).code, 0);
  const clone = path.join(env.root, 'a');
  const before = git(r.bare, 'rev-parse', 'main');
  commit(clone, 'mine.md', 'x');
  assert.throws(() => git(clone, 'push', 'origin', 'main'));
  assert.equal(git(r.bare, 'rev-parse', 'main'), before);
});

test('blocks pushing from an existing clone, also with own push urls or local changes', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  const clone = path.join(env.root, 'a');
  git(clone, 'config', '--replace-all', 'remote.origin.pushurl', r.bare);
  git(clone, 'config', '--add', 'remote.origin.pushurl', r.bare);
  fs.writeFileSync(path.join(clone, 'README.md'), 'mine');
  assert.equal(run(env).code, 1); // local changes are still reported
  const urls = git(clone, 'config', '--get-all', 'remote.origin.pushurl').split('\n');
  assert.equal(urls.length, 1);
  assert.notEqual(urls[0], r.bare);
  assert.throws(() => git(clone, 'push', 'origin', 'main'));
});

test('still fetches while pushing is blocked', (t) => {
  const env = setup(t);
  const r = remote(env.base, 'r');
  config(env, [src(r.bare)]);
  run(env);
  commit(r.work, 'new.md', 'x');
  git(r.work, 'push', '-q');
  assert.equal(run(env).code, 0);
  assert.ok(fs.existsSync(path.join(env.root, 'a', 'new.md')));
});

test('fails clearly on missing config', (t) => {
  const env = setup(t);
  const res = run(env);
  assert.equal(res.code, 1);
  assert.match(res.out, /sources\.json/);
});
