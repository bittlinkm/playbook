'use strict';
// PostToolUse hook: formats the edited file with the prettier of its project.
// Only in projects whose "format:check" script uses prettier, so files of other projects stay untouched.
// Failures are ignored, the check of the project itself is what counts.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Closest folder with a package.json.
function projectOf(file) {
  let dir = path.dirname(file);
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return dir;
}

// A cloned repository must not bring the program: prettier has to be installed, not committed.
function isTracked(folder) {
  try {
    return execFileSync('git', ['ls-files', '--', '.'], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
  } catch {
    return false; // not a repository
  }
}

function prettierOf(root) {
  const link = path.join(root, 'node_modules', 'prettier');
  if (!fs.existsSync(link)) return null;
  const folder = fs.realpathSync.native(link);
  const pkg = readJson(path.join(folder, 'package.json'));
  const bin = pkg && (typeof pkg.bin === 'string' ? pkg.bin : pkg.bin && pkg.bin.prettier);
  if (!bin || !fs.existsSync(path.join(folder, bin))) return null;
  const file = fs.realpathSync.native(path.join(folder, bin));
  return file.startsWith(folder + path.sep) && !isTracked(folder) ? file : null;
}

function format(file) {
  if (file.split(path.sep).includes('node_modules')) return;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return;
  const root = projectOf(file);
  const scripts = root && (readJson(path.join(root, 'package.json')) || {}).scripts;
  if (!scripts || !/\bprettier\b/.test(String(scripts['format:check'] || ''))) return;
  const bin = prettierOf(root);
  if (!bin || !fs.existsSync(bin)) return;
  // No shell, so spaces and special characters in the path are no problem.
  execFileSync(process.execPath, [bin, '--write', '--ignore-unknown', '--log-level', 'silent', file], { cwd: root, stdio: 'ignore', timeout: 20000 });
}

let text = '';
process.stdin.on('data', (chunk) => {
  text += chunk;
});
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(text);
    const target = event.tool_input && event.tool_input.file_path;
    if (event.hook_event_name !== 'PostToolUse' || !['Edit', 'Write', 'MultiEdit'].includes(event.tool_name) || typeof target !== 'string') return;
    format(path.resolve(event.cwd || process.cwd(), target));
  } catch {
    // Errors of the hook or of prettier must not get in the way of the work.
  }
});
