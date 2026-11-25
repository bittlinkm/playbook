'use strict';
// Run: node --test hooks/command-guard.test.js
// Only hook events are sent, none of the commands is ever executed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, 'command-guard.js');
const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'command guard-'));
process.on('exit', () => fs.rmSync(base, { recursive: true, force: true }));
function repo(name, branch) {
  const root = path.join(base, name);
  fs.mkdirSync(root);
  execFileSync('git', ['init', '-q', '-b', branch], { cwd: root });
  execFileSync('git', [...ID, 'commit', '-q', '--allow-empty', '-m', 'x'], { cwd: root });
  return root;
}
const onFeature = repo('on feature', 'feature/x');
const onMain = repo('on-main', 'main');
const onDev = repo('on-dev', 'dev');

function decide(command, { tool = 'Bash', cwd = onFeature } = {}) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, cwd, tool_input: { command } }),
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  if (!r.stdout.trim()) return 'silent';
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.ok(out.permissionDecisionReason);
  return out.permissionDecision;
}

const asks = [
  // force push
  'git push --force',
  'git push -f origin feature/x',
  'git push origin feature/x --force',
  'git push --force-with-lease origin feature/x',
  'git push --force-with-lease=feature/x origin feature/x',
  'git push -uf origin feature/x',
  'git push origin +feature/x',
  'git push --mirror',
  'git -C /tmp/x push --force',
  'git -c http.x=y --no-pager push -f',
  'GIT_SSH_COMMAND=x git push -f',
  'git fetch && git push --force',
  'git status; git push -f',
  'true || git push -f',
  'git fetch\ngit push -f',
  '"git" "push" "--force"',
  'git.exe push --force',
  'bash -c "git push --force"',
  "sh -c 'git fetch && git push -f'",
  'x=$(git push --force)',
  '(git push --force)',
  '{ git push -f; }',
  'git push \\\n  --force',
  // deleting remote branches
  'git push origin --delete feature/y',
  'git push origin -d feature/y',
  'git push origin :feature/y',
  // main and dev
  'git push origin main',
  'git push origin dev',
  'git push -u origin master',
  'git push origin HEAD:main',
  'git push origin feature/x:refs/heads/dev',
  'git push origin refs/heads/main',
  'git push origin origin/main:refs/heads/dev',
  'git push origin main dev',
  'git push --all',
  // merge
  'gh pr merge 5 --merge',
  'gh -R a/b pr merge 5',
  'gh pr merge',
  'cd x && gh pr merge 5',
  'gh api -X PUT repos/a/b/pulls/5/merge',
  'gh api --method PUT repos/a/b/pulls/5/merge -f merge_method=merge',
  // deploy
  'wrangler deploy',
  'npx wrangler deploy --name x',
  'npx -y wrangler@4 deploy',
  'pnpm exec wrangler deploy',
  'pnpm dlx wrangler publish',
  'wrangler versions deploy',
  'npm run deploy',
  'pnpm run deploy',
  'pnpm deploy',
  'yarn deploy',
  'npm run deploy:prod',
];
for (const command of asks) {
  test(`asks: ${JSON.stringify(command)}`, () => assert.equal(decide(command), 'ask'));
}

const silent = [
  'git status',
  'git push',
  'git push origin feature/x',
  'git push -u origin feature/main-menu',
  'git push origin HEAD',
  'git push --follow-tags origin feature/x',
  'git push origin feature/x:feature/x',
  'git push --dry-run',
  'git pull --force',
  'git fetch -f origin main',
  'git checkout main',
  'git merge origin/main',
  'git commit -m "git push --force"',
  'echo "git push --force"',
  "printf '%s' 'gh pr merge 5'",
  'grep -rn "wrangler deploy" .',
  'gh pr view 5',
  'gh pr create --title "merge main" --base main',
  'gh pr list --state merged',
  'gh api repos/a/b/pulls/5',
  'npm run build',
  'npm run dev',
  'npm test',
  'npm ci',
  'npx wrangler dev',
  'wrangler --help',
  'ls deploy',
  'cat > notes.md <<\'E\'\ngit push --force\ngh pr merge 5\nE',
  'git commit -m "$(cat <<\'E\'\nfix: x\n\ngit push origin main\nE\n)"',
  '# git push --force',
  '',
];
for (const command of silent) {
  test(`silent: ${JSON.stringify(command)}`, () => assert.equal(decide(command), 'silent'));
}

test('asks for a plain push on main and dev', () => {
  for (const cwd of [onMain, onDev]) {
    for (const command of ['git push', 'git push origin', 'git push origin HEAD', 'git push -u origin HEAD']) assert.equal(decide(command, { cwd }), 'ask', command);
  }
});

test('follows -C and cd to the repository', () => {
  assert.equal(decide(`git -C "${onMain}" push`), 'ask');
  assert.equal(decide(`cd "${onMain}" && git push`), 'ask');
  assert.equal(decide(`cd "${onFeature}" && git push`, { cwd: onMain }), 'silent');
});

test('asks when the branch of a plain push is unknown', () => {
  assert.equal(decide('cd "$SOMEWHERE" && git push'), 'ask');
  assert.equal(decide('git push', { cwd: path.join(base, 'missing') }), 'ask');
});

test('works for PowerShell', () => {
  for (const command of ['git push --force', 'git fetch; git push origin main', 'if ($?) { gh pr merge 5 }', '& git push -f', 'powershell -Command "git push -f"']) {
    assert.equal(decide(command, { tool: 'PowerShell' }), 'ask', command);
  }
  assert.equal(decide("@'\ngit push --force\n'@ | Out-File x.txt", { tool: 'PowerShell' }), 'silent');
  assert.equal(decide('Write-Output "git push --force"', { tool: 'PowerShell' }), 'silent');
});

test('ignores other tools and broken input', () => {
  assert.equal(decide('git push --force', { tool: 'Read' }), 'silent');
  for (const input of ['', 'x', '{}', 'null', '[]', '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":5}}']) {
    const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('stays fast for long commands', () => {
  const start = Date.now();
  assert.equal(decide(`echo ${'a "b" $(c) ; '.repeat(5000)}`), 'silent');
  assert.ok(Date.now() - start < 3000);
});
