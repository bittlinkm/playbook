'use strict';
// Run: node --test hooks/secret-guard.more.test.js
// Found while reviewing the hook after its first tests were approved.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function exit(tool_name, command) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'secret-guard.js')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, cwd: __dirname, tool_input: { command } }),
    encoding: 'utf8',
  });
  return r.status;
}

test('allows .NET file reads of harmless files', () => {
  assert.equal(exit('PowerShell', '[IO.File]::ReadAllText("README.md")'), 0);
});

test('blocks globs that cover secret files', () => {
  for (const command of ['cat .env*', 'grep KEY .env.*', 'cat .dev.vars*', 'cat *.key']) assert.equal(exit('Bash', command), 2, command);
  for (const command of ['cat *.md', 'cat .env*.example', 'grep KEY src/*']) assert.equal(exit('Bash', command), 0, command);
});

test('a search pattern is not a file', () => {
  for (const command of ['grep .env README.md', 'rg .env docs', 'sed .env README.md']) assert.equal(exit('Bash', command), 0, command);
  for (const command of ['grep -e KEY .env', 'grep x README.md .env']) assert.equal(exit('Bash', command), 2, command);
});
