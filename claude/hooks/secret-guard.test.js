'use strict';
// Run: node --test hooks/secret-guard.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, 'secret-guard.js');

function decide(tool_name, tool_input) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, cwd: __dirname, tool_input }),
    encoding: 'utf8',
    timeout: 20000,
  });
  if (r.status === 2) {
    assert.match(r.stderr, /Secret/);
    return 'block';
  }
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'silent';
}

const secret = ['.env', 'app/.env', 'C:\\x\\.env', '.env.local', '.env.production', '.env.staging', '.env.production.local', '.ENV', '.dev.vars', '.dev.vars.production', 'cert.pfx', 'cert.p12', 'server.key', 'id_rsa', 'id_ed25519', '.credentials.json'];
const harmless = ['.env.example', '.env.sample', '.env.template', '.env.local.example', '.dev.vars.example', 'environment.ts', 'src/env.ts', '.envrc.md', 'id_rsa.pub', 'key.ts', 'keyboard.key.md', 'README.md', 'public.pem.md', 'src/.env-docs.md'];

for (const file of secret) {
  test(`blocks reading and editing ${file}`, () => {
    assert.equal(decide('Read', { file_path: file }), 'block');
    assert.equal(decide('Edit', { file_path: file }), 'block');
    assert.equal(decide('Grep', { pattern: 'x', path: file }), 'block');
  });
  test(`asks before writing ${file}`, () => assert.equal(decide('Write', { file_path: file }), 'ask'));
}

for (const file of harmless) {
  test(`allows ${file}`, () => {
    for (const tool of ['Read', 'Edit', 'Write']) assert.equal(decide(tool, { file_path: file }), 'silent');
    assert.equal(decide('Bash', { command: `cat ${file}` }), 'silent');
  });
}

const blockedCommands = [
  ['Bash', 'cat .env'],
  ['Bash', 'cat app/.env.local | head'],
  ['Bash', 'cd app && cat ".env"'],
  ['Bash', 'head -5 .dev.vars'],
  ['Bash', 'grep KEY .env'],
  ['Bash', 'rg -n KEY ./.env.production'],
  ['Bash', 'sed -n 1p .env'],
  ['Bash', "awk '{print}' .env"],
  ['Bash', 'base64 server.key'],
  ['Bash', 'source .env'],
  ['Bash', '. .env'],
  ['Bash', 'x=$(cat .env)'],
  ['Bash', 'while read l; do echo $l; done < .env'],
  ['Bash', 'bash -c "cat .env"'],
  ['PowerShell', 'Get-Content .env'],
  ['PowerShell', 'gc -Path C:\\x\\.env'],
  ['PowerShell', 'type .env'],
  ['PowerShell', 'Select-String KEY .env'],
  ['PowerShell', '[IO.File]::ReadAllText(".env")'],
];
for (const [tool, command] of blockedCommands) {
  test(`blocks ${tool}: ${command}`, () => assert.equal(decide(tool, { command }), 'block'));
}

const allowedCommands = [
  'ls -la .env',
  'cp .env.example .env',
  'git check-ignore .env',
  'test -f .env && echo yes',
  'cat .env.example',
  'echo "put it into .env"',
  'grep -rn "\\.env" README.md',
  'git status',
  'npm run dev',
  'cat > notes.md <<\'E\'\ncat .env\nE',
];
for (const command of allowedCommands) {
  test(`allows: ${JSON.stringify(command)}`, () => assert.equal(decide('Bash', { command }), 'silent'));
}

test('ignores broken input', () => {
  for (const input of ['', 'x', '{}', 'null']) {
    const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  assert.equal(decide('Read', {}), 'silent');
});
