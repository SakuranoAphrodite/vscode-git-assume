'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');

function runGit(cwd, args, gitExecutable = process.env.GIT_EXECUTABLE || 'git') {
  return new Promise((resolve, reject) => {
    execFile(
      gitExecutable,
      args,
      { cwd, encoding: 'buffer', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout);
          return;
        }

        const detail = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(stderr || '').trim();
        error.gitMessage = detail;
        reject(error);
      }
    );
  });
}

function parseLsFiles(output) {
  const text = Buffer.isBuffer(output) ? output.toString('utf8') : String(output || '');
  const records = text.includes('\0') ? text.split('\0') : text.split(/\r?\n/);

  return records.flatMap((record) => {
    if (!record || record.length < 3 || record[1] !== ' ') {
      return [];
    }

    const tag = record[0];
    return [{
      path: record.slice(2),
      assumed: /[a-z]/.test(tag)
    }];
  });
}

async function findRepoRoot(startDirectory, gitExecutable) {
  const output = await runGit(startDirectory, ['rev-parse', '--show-toplevel'], gitExecutable);
  return output.toString('utf8').trim();
}

async function readIndexEntries(repoRoot, gitExecutable) {
  const output = await runGit(repoRoot, ['ls-files', '-v', '-z', '--full-name'], gitExecutable);
  return parseLsFiles(output);
}

async function listAssumeUnchanged(repoRoot, gitExecutable) {
  const entries = await readIndexEntries(repoRoot, gitExecutable);
  return entries.filter((entry) => entry.assumed).map((entry) => entry.path);
}

function toRepoRelativePath(repoRoot, absolutePath) {
  const relativePath = path.relative(repoRoot, absolutePath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
    throw new Error(`檔案不在 Git repository 內：${absolutePath}`);
  }

  return relativePath.split(path.sep).join('/');
}

async function setAssumeUnchanged(repoRoot, relativePaths, assume, gitExecutable) {
  const uniquePaths = [...new Set(relativePaths)];
  if (uniquePaths.length === 0) {
    return;
  }

  const flag = assume ? '--assume-unchanged' : '--no-assume-unchanged';
  await runGit(repoRoot, ['update-index', flag, '--', ...uniquePaths], gitExecutable);
}

module.exports = {
  findRepoRoot,
  listAssumeUnchanged,
  parseLsFiles,
  readIndexEntries,
  runGit,
  setAssumeUnchanged,
  toRepoRelativePath
};
