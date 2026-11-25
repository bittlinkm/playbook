'use strict';
// Run: node --test claude/hooks/command-guard.lock.test.js
// Lifting the test lock is up to the human. Only hook events are sent, no command is ever executed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, 'command-guard.js');

function decide(command, tool) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, cwd: os.tmpdir(), tool_input: { command } }),
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  if (!r.stdout.trim()) return 'silent';
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  return `${out.permissionDecision}: ${out.permissionDecisionReason}`;
}

const asks = {
  Bash: [
    'node ~/.playbook/tools/test-lock.js unlock',
    'node "$HOME/.playbook/tools/test-lock.js" unlock',
    'node tools/test-lock.js unlock',
    'node test-lock.js unlock',
    'node --no-warnings tools/test-lock.js unlock',
    'node.exe C:/Users/x/.playbook/tools/test-lock.js unlock',
    '/usr/bin/node tools/test-lock.js unlock',
    'tools/test-lock.js unlock',
    './tools/test-lock.js unlock',
    'cd ~/.playbook && git branch --show-current && node tools/test-lock.js unlock 2>&1 | head -0; node tools/test-lock.js lock 7 tests/a.test.js',
    'bash -c "node tools/test-lock.js unlock"',
    'echo $(node tools/test-lock.js unlock)',
  ],
  PowerShell: [
    'node $HOME\\.playbook\\tools\\test-lock.js unlock',
    'node "C:\\Users\\x y\\.playbook\\tools\\test-lock.js" unlock',
    "& node 'tools\\test-lock.js' unlock",
    'node tools/test-lock.js status; node tools/test-lock.js unlock',
  ],
};

const silent = {
  Bash: [
    'node tools/test-lock.js status',
    'node tools/test-lock.js verify',
    'node tools/test-lock.js install',
    'node tools/test-lock.js lock 7 tests/a.test.js',
    'node tools/test-lock.js lock unlock tests/a.test.js',
    'node tools/test-lock.js',
    'node tools/other.js unlock',
    'node tools/not-a-test-lock.js unlock',
    'grep -n unlock tools/test-lock.js',
    'cat tools/test-lock.js',
    'echo "node tools/test-lock.js unlock"',
    'git commit -m "docs: describe test-lock.js unlock"',
    'node --test tools/test-lock.test.js unlock',
  ],
  PowerShell: ['node $HOME\\.playbook\\tools\\test-lock.js status', "Write-Output 'node tools/test-lock.js unlock'"],
};

for (const [tool, commands] of Object.entries(asks)) {
  for (const command of commands) {
    test(`${tool} asks: ${command}`, () => {
      assert.match(decide(command, tool), /^ask: .*Testsperre.*Mensch/);
    });
  }
}

for (const [tool, commands] of Object.entries(silent)) {
  for (const command of commands) {
    test(`${tool} stays silent: ${command}`, () => {
      assert.equal(decide(command, tool), 'silent');
    });
  }
}

test('the README names it', () => {
  const row = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8').split('\n').find((l) => l.startsWith('| `command-guard.js`'));
  assert.match(row, /Testsperre/);
});
