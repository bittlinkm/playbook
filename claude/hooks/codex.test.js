'use strict';
// Run: node --test claude/hooks/codex.test.js
// The guards in Codex: started with --codex. Codex knows no "ask", only "deny", edits files with
// apply_patch and on Windows runs PowerShell commands under the tool name Bash.
// Only hook events are sent, no command is ever executed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const COMMANDS = path.join(__dirname, 'command-guard.js');
const SECRETS = path.join(__dirname, 'secret-guard.js');
const windows = process.platform === 'win32';

function run(hook, tool_name, tool_input, args = ['--codex']) {
  const r = spawnSync(process.execPath, [hook, ...args], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, cwd: os.tmpdir(), tool_input, session_id: 's', turn_id: 't', model: 'm', permission_mode: 'default', tool_use_id: 'u' }),
    encoding: 'utf8',
    timeout: 20000,
  });
  if (r.status === 2) return { decision: 'block', reason: r.stderr };
  assert.equal(r.status, 0, r.stderr);
  if (!r.stdout.trim()) return { decision: 'silent' };
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  return { decision: out.permissionDecision, reason: out.permissionDecisionReason };
}

// command-guard

for (const command of ['git push origin dev', 'git push --force', 'gh pr merge 3', 'npx wrangler deploy', 'node tools/test-lock.js unlock']) {
  test(`command-guard --codex denies instead of asking: ${command}`, () => {
    const { decision, reason } = run(COMMANDS, 'Bash', { command });
    assert.equal(decision, 'deny');
    assert.match(reason, /Mensch/);
    assert.match(reason, /selbst/);
  });
}

test('command-guard --codex stays silent for harmless commands', () => {
  for (const command of ['git status', 'git push origin feature/x', 'npm test']) assert.equal(run(COMMANDS, 'Bash', { command }).decision, 'silent', command);
});

test('command-guard without --codex still asks', () => {
  assert.equal(run(COMMANDS, 'Bash', { command: 'gh pr merge 3' }, []).decision, 'ask');
});

test('command-guard --codex reads PowerShell syntax under the name Bash on Windows', { skip: !windows && 'Windows only' }, () => {
  assert.equal(run(COMMANDS, 'Bash', { command: 'Set-Location C:\\repo; git push origin main' }).decision, 'deny');
  assert.equal(run(COMMANDS, 'Bash', { command: 'git commit -m "a`nb"; git push origin dev' }).decision, 'deny');
});

// secret-guard

const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');

const blocked = {
  'update .env': patch('*** Update File: .env', '@@', '-A=1', '+A=2'),
  'add .dev.vars in a folder with spaces': patch('*** Add File: my app/.dev.vars', '+TOKEN=x'),
  'delete a key': patch('*** Delete File: C:\\certs\\server.key'),
  'move a file onto .env': patch('*** Update File: notes.txt', '*** Move to: .env.production', '@@', ' x'),
  'second file is secret': patch('*** Update File: src/a.ts', '@@', '-a', '+b', '*** Update File: config/.env.local', '@@', '-x', '+y'),
  'Windows line endings': patch('*** Update File: .env', '@@', '-A=1', '+A=2').replace(/\n/g, '\r\n'),
};
for (const [name, command] of Object.entries(blocked)) {
  test(`secret-guard --codex blocks apply_patch: ${name}`, () => {
    const { decision, reason } = run(SECRETS, 'apply_patch', { command });
    assert.equal(decision, 'block');
    assert.match(reason, /Secret/);
  });
}

const allowed = {
  'source file': patch('*** Update File: src/env.ts', '@@', '-a', '+b'),
  'example file': patch('*** Add File: .env.example', '+TOKEN='),
  'secret name only inside the content': patch('*** Update File: README.md', '@@', '+Never commit .env or server.key', '+*** Update File: .env'),
};
for (const [name, command] of Object.entries(allowed)) {
  test(`secret-guard --codex allows apply_patch: ${name}`, () => {
    assert.equal(run(SECRETS, 'apply_patch', { command }).decision, 'silent');
  });
}

test('secret-guard --codex still blocks reading secrets in shell commands', () => {
  assert.equal(run(SECRETS, 'Bash', { command: 'cat .env' }).decision, 'block');
  assert.equal(run(SECRETS, 'Bash', { command: 'git status' }).decision, 'silent');
});

test('secret-guard --codex reads Windows paths under the name Bash on Windows', { skip: !windows && 'Windows only' }, () => {
  assert.equal(run(SECRETS, 'Bash', { command: 'Get-Content C:\\app\\.env' }).decision, 'block');
});

// hooks.json for Codex

const config = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'codex', 'hooks.json'), 'utf8'));
const handlers = () => (config().hooks.PreToolUse || []).flatMap((group) => group.hooks.map((hook) => ({ matcher: group.matcher, ...hook })));

test('codex/hooks.json starts both guards with --codex and fails closed', () => {
  for (const [script, tools] of [['command-guard.js', ['Bash']], ['secret-guard.js', ['Bash', 'apply_patch']]]) {
    const hook = handlers().find((h) => h.command.includes(script));
    assert.ok(hook, script);
    assert.match(hook.command, new RegExp(`^node "\\$HOME/\\.playbook/claude/hooks/${script.replace('.', '\\.')}" --codex$`));
    for (const tool of tools) assert.ok(new RegExp(`^(${hook.matcher})$`).test(tool), `${script} ${tool}`);
    assert.equal(hook.type, 'command');
    assert.equal(hook.onFailure, 'block', `${script}: without Node or with a broken hook nothing may pass`);
    assert.ok(hook.timeout > 0);
  }
});

test('the Codex README explains the hooks and their limits', () => {
  const text = fs.readFileSync(path.join(ROOT, 'codex', 'README.md'), 'utf8').replace(/\s+/g, ' ');
  for (const rule of ['## Hooks', '~/.codex/hooks.json', 'deny', 'apply_patch', 'onFailure', 'pre-commit']) assert.ok(text.includes(rule), rule);
  assert.doesNotMatch(text, /Hooks aus `claude\/` laufen in Codex noch nicht/);
});
