'use strict';
// Run: node --test hooks/format-hook.test.js
// Uses a fake prettier in throwaway projects, nothing is installed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, 'format-hook.js');
const FAKE = `
const fs = require('node:fs');
const path = require('node:path');
fs.appendFileSync(path.join(__dirname, 'calls.json'), JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + '\\n');
const file = process.argv[process.argv.length - 1];
fs.writeFileSync(file, 'formatted\\n');
if (process.env.FAKE_EXIT) process.exit(Number(process.env.FAKE_EXIT));
`;

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

function project(t, { check = 'prettier --check .', prettier = true, bin = './bin/prettier.cjs' } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'format hook ü & x-')); // shell characters on purpose
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'my app');
  write(root, 'package.json', JSON.stringify({ scripts: check === null ? {} : { 'format:check': check } }));
  if (prettier) {
    write(root, 'node_modules/prettier/package.json', JSON.stringify({ name: 'prettier', version: '3.0.0', bin }));
    write(root, 'node_modules/prettier/bin/prettier.cjs', FAKE);
  }
  const file = write(root, 'src/a b.ts', 'raw\n');
  return { base, root, file };
}

function run(event, vars = {}) {
  const r = spawnSync(process.execPath, [HOOK], { input: typeof event === 'string' ? event : JSON.stringify(event), encoding: 'utf8', timeout: 30000, env: { ...process.env, ...vars } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
}
const edited = (p, file = p.file, tool_name = 'Edit', cwd = p.root) => ({ hook_event_name: 'PostToolUse', tool_name, cwd, tool_input: { file_path: file } });
const calls = (p) => {
  const log = path.join(p.root, 'node_modules', 'prettier', 'bin', 'calls.json');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
};

test('formats exactly the edited file, path with spaces and shell characters', (t) => {
  const p = project(t);
  run(edited(p));
  assert.equal(fs.readFileSync(p.file, 'utf8'), 'formatted\n');
  assert.equal(calls(p).length, 1);
  const { args, cwd } = calls(p)[0];
  assert.equal(fs.realpathSync(cwd), fs.realpathSync(p.root));
  assert.equal(args[args.length - 1], p.file);
  assert.ok(args.includes('--write') && args.includes('--ignore-unknown'));
});

test('works for every editing tool and for relative paths', (t) => {
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    const p = project(t);
    run(edited(p, path.join('src', 'a b.ts'), tool));
    assert.equal(fs.readFileSync(p.file, 'utf8'), 'formatted\n');
  }
});

test('accepts prettier with a bin map', (t) => {
  const p = project(t, { bin: { prettier: './bin/prettier.cjs' } });
  run(edited(p));
  assert.equal(calls(p).length, 1);
});

test('finds the project from a nested folder, not from the cwd', (t) => {
  const p = project(t);
  run(edited(p, p.file, 'Edit', os.tmpdir()));
  assert.equal(calls(p).length, 1);
});

const untouched = {
  'without format:check': { check: null },
  'with a format:check that is not prettier': { check: 'dotnet format --verify-no-changes' },
  'without installed prettier': { prettier: false },
};
for (const [name, options] of Object.entries(untouched)) {
  test(`leaves a project ${name} alone`, (t) => {
    const p = project(t, options);
    run(edited(p));
    assert.equal(fs.readFileSync(p.file, 'utf8'), 'raw\n');
    assert.equal(calls(p).length, 0);
  });
}

test('uses the closest package.json only', (t) => {
  const p = project(t);
  write(p.root, 'packages/lib/package.json', '{}');
  const file = write(p.root, 'packages/lib/x.ts', 'raw\n');
  run(edited(p, file));
  assert.equal(calls(p).length, 0);
});

test('ignores files in node_modules, missing files and folders', (t) => {
  const p = project(t);
  run(edited(p, path.join(p.root, 'node_modules', 'prettier', 'package.json')));
  run(edited(p, path.join(p.root, 'src', 'gone.ts')));
  run(edited(p, path.join(p.root, 'src')));
  assert.equal(calls(p).length, 0);
});

test('never uses a prettier from outside the project', (t) => {
  const p = project(t, { prettier: false });
  write(p.base, 'node_modules/prettier/package.json', JSON.stringify({ name: 'prettier', bin: './bin/prettier.cjs' }));
  write(p.base, 'node_modules/prettier/bin/prettier.cjs', FAKE);
  run(edited(p));
  assert.equal(fs.readFileSync(p.file, 'utf8'), 'raw\n');
});

test('stays silent when prettier fails or the setup is broken', (t) => {
  run(edited(project(t)), { FAKE_EXIT: '2' });
  const p = project(t);
  fs.writeFileSync(path.join(p.root, 'package.json'), '{');
  run(edited(p));
  assert.equal(calls(p).length, 0);
});

test('a file name that looks like an option is still a file', (t) => {
  const p = project(t);
  const file = write(p.root, '--write.ts', 'raw\n');
  run(edited(p, file));
  assert.equal(calls(p)[0].args.at(-1), file);
});

test('ignores other events and broken input', (t) => {
  const p = project(t);
  run({ ...edited(p), hook_event_name: 'PreToolUse' });
  run(edited(p, p.file, 'Read'));
  for (const input of ['', 'x', '{}', 'null']) run(input);
  assert.equal(calls(p).length, 0);
});
