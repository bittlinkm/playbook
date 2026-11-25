'use strict';
// Run: node --test hooks/format-hook.trust.test.js
// A cloned repository must not bring the program that the hook runs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, 'format-hook.js');
const FAKE = "require('node:fs').writeFileSync(process.argv[process.argv.length - 1], 'formatted\\n');";
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' });

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

function project(t, bin = './bin/prettier.cjs') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'format trust-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'app');
  write(root, 'package.json', JSON.stringify({ scripts: { 'format:check': 'prettier --check .' } }));
  write(root, 'node_modules/prettier/package.json', JSON.stringify({ name: 'prettier', bin }));
  write(root, 'node_modules/prettier/bin/prettier.cjs', FAKE);
  const file = write(root, 'a.ts', 'raw\n');
  return { base, root, file };
}

function result(p) {
  spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd: p.root, tool_input: { file_path: p.file } }),
    encoding: 'utf8',
    timeout: 30000,
  });
  return fs.readFileSync(p.file, 'utf8').trim();
}

test('runs an installed, untracked prettier in a repository', (t) => {
  const p = project(t);
  git(p.root, 'init', '-q');
  write(p.root, '.gitignore', 'node_modules/\n');
  git(p.root, 'add', '.');
  git(p.root, 'commit', '-q', '-m', 'x');
  assert.equal(result(p), 'formatted');
});

test('never runs a prettier that is part of the repository', (t) => {
  const p = project(t);
  git(p.root, 'init', '-q');
  git(p.root, 'add', '-f', '.');
  assert.equal(result(p), 'raw');
});

test('never runs a single tracked file of prettier', (t) => {
  const p = project(t);
  git(p.root, 'init', '-q');
  git(p.root, 'add', '-f', 'node_modules/prettier/bin/prettier.cjs');
  assert.equal(result(p), 'raw');
});

for (const bin of ['../../evil.cjs', '../other/evil.cjs', '/evil.cjs']) {
  test(`never runs a bin that leaves the package: ${bin}`, (t) => {
    const p = project(t, bin);
    write(p.root, 'evil.cjs', FAKE);
    write(p.root, 'node_modules/other/evil.cjs', FAKE);
    assert.equal(result(p), 'raw');
  });
}

test('follows a linked package as pnpm creates it', (t) => {
  const p = project(t);
  const store = path.join(p.root, 'node_modules', '.pnpm', 'prettier@3', 'node_modules');
  fs.mkdirSync(store, { recursive: true });
  fs.renameSync(path.join(p.root, 'node_modules', 'prettier'), path.join(store, 'prettier'));
  fs.symlinkSync(path.join(store, 'prettier'), path.join(p.root, 'node_modules', 'prettier'), 'junction');
  assert.equal(result(p), 'formatted');
});

test('never follows a link to a tracked folder of the repository', (t) => {
  const p = project(t);
  fs.renameSync(path.join(p.root, 'node_modules', 'prettier'), path.join(p.root, 'vendor-prettier'));
  fs.symlinkSync(path.join(p.root, 'vendor-prettier'), path.join(p.root, 'node_modules', 'prettier'), 'junction');
  git(p.root, 'init', '-q');
  write(p.root, '.gitignore', 'node_modules/\n');
  git(p.root, 'add', '.');
  assert.equal(result(p), 'raw');
});
