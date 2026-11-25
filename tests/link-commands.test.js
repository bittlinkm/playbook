'use strict';
// Run: node --test tests/link-commands.test.js
// Runs the documented link commands of claude/README.md in a throwaway home directory.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const README = fs.readFileSync(path.join(__dirname, '..', 'claude', 'README.md'), 'utf8').replace(/\r\n/g, '\n');
const windows = process.platform === 'win32';

// The command of a section for this platform.
function command(section) {
  const text = README.split(`## ${section}\n`)[1].split('\n## ')[0];
  return text.match(windows ? /```powershell\n([\s\S]*?)\n```/ : /```bash\n([\s\S]*?)\n```/)[1];
}

function run(home, script) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, HOMEDRIVE: path.parse(home).root.slice(0, 2), HOMEPATH: home.slice(2) };
  // Windows PowerShell fills $HOME from HOMEDRIVE and HOMEPATH
  const r = windows
    ? spawnSync('powershell', ['-NoProfile', '-Command', `if ($HOME -ne '${home}') { exit 9 }; ${script}`], { env, cwd: home, encoding: 'utf8' })
    : spawnSync('bash', ['-c', script], { env, cwd: home, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
}

const CASES = {
  Skills: { source: ['.playbook', 'skills', 'one'], link: ['.claude', 'skills', 'ext-one'], file: 'SKILL.md' },
  Agents: { source: ['.playbook', 'claude', 'agents'], link: ['.claude', 'agents', 'ext-playbook'], file: 'one.md' },
};

for (const [section, { source, link, file }] of Object.entries(CASES)) {
  test(`${section}: the documented command links, also when run twice`, (t) => {
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'link commands-'))); // space in path on purpose
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const from = path.join(home, ...source);
    fs.mkdirSync(from, { recursive: true });
    fs.writeFileSync(path.join(from, file), 'x');
    fs.mkdirSync(path.join(home, '.claude', link[1]), { recursive: true });
    for (let i = 0; i < 2; i += 1) run(home, command(section));
    assert.ok(fs.lstatSync(path.join(home, ...link)).isSymbolicLink(), 'a link, not a copy');
    assert.equal(fs.realpathSync.native(path.join(home, ...link)), from);
    assert.deepEqual(fs.readdirSync(from), [file]);
    const created = fs.readdirSync(home).filter((name) => name !== 'AppData'); // PowerShell creates its own AppData
    assert.deepEqual(created.sort(), ['.claude', '.playbook']);
  });
}
