'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const {
  findRepoRoot,
  listAssumeUnchanged,
  parseLsFiles,
  runGit,
  setAssumeUnchanged,
  toRepoRelativePath
} = require('../src/git-assume');

const gitExecutable = process.env.GIT_EXECUTABLE || 'git';
let repoRoot;

before(async () => {
  repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'git-assume-test-'));
  await runGit(repoRoot, ['init'], gitExecutable);
  fs.writeFileSync(path.join(repoRoot, 'alpha.txt'), 'alpha\n');
  fs.writeFileSync(path.join(repoRoot, '含 空白.txt'), 'unicode\n');
  await runGit(repoRoot, ['add', '--', 'alpha.txt', '含 空白.txt'], gitExecutable);
});

after(() => {
  fs.rmSync(repoRoot, { recursive: true, force: true });
});

test('parseLsFiles identifies lowercase assume-unchanged tags', () => {
  const entries = parseLsFiles(Buffer.from('H normal.txt\0h assumed file.txt\0s special.txt\0'));
  assert.deepEqual(entries, [
    { path: 'normal.txt', assumed: false },
    { path: 'assumed file.txt', assumed: true },
    { path: 'special.txt', assumed: true }
  ]);
});

test('set, list, and unset assume-unchanged in a real Git repository', async () => {
  await setAssumeUnchanged(repoRoot, ['alpha.txt', '含 空白.txt'], true, gitExecutable);
  assert.deepEqual((await listAssumeUnchanged(repoRoot, gitExecutable)).sort(), ['alpha.txt', '含 空白.txt'].sort());

  await setAssumeUnchanged(repoRoot, ['alpha.txt'], false, gitExecutable);
  assert.deepEqual(await listAssumeUnchanged(repoRoot, gitExecutable), ['含 空白.txt']);
});

test('findRepoRoot and toRepoRelativePath resolve nested files', async () => {
  const nested = path.join(repoRoot, 'nested');
  fs.mkdirSync(nested);
  assert.equal(await findRepoRoot(nested, gitExecutable), repoRoot.replaceAll('\\', '/'));
  assert.equal(toRepoRelativePath(repoRoot, path.join(repoRoot, '含 空白.txt')), '含 空白.txt');
  assert.throws(() => toRepoRelativePath(repoRoot, path.dirname(repoRoot)));
});
