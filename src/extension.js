'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const {
  findRepoRoot,
  readIndexEntries,
  setAssumeUnchanged,
  toRepoRelativePath
} = require('./git-assume');

let refreshGeneration = 0;

function gitExecutable() {
  const ownPath = vscode.workspace.getConfiguration('gitAssumeUnchanged').get('gitPath', '').trim();
  if (ownPath) {
    return ownPath;
  }

  const vscodeGitPath = vscode.workspace.getConfiguration('git').get('path');
  return typeof vscodeGitPath === 'string' && vscodeGitPath.trim() ? vscodeGitPath.trim() : 'git';
}

function activeFileUri() {
  const uri = vscode.window.activeTextEditor?.document.uri;
  return uri?.scheme === 'file' ? uri : undefined;
}

function selectedFileUris(resource, selectedResources) {
  const selected = Array.isArray(selectedResources) && selectedResources.length > 0
    ? selectedResources
    : resource
      ? [resource]
      : activeFileUri()
        ? [activeFileUri()]
        : [];

  return [...new Map(
    selected
      .filter((uri) => uri?.scheme === 'file')
      .map((uri) => [uri.fsPath.toLowerCase(), uri])
  ).values()];
}

function startDirectory(uri) {
  try {
    return fs.statSync(uri.fsPath).isDirectory() ? uri.fsPath : path.dirname(uri.fsPath);
  } catch {
    return path.dirname(uri.fsPath);
  }
}

async function repositoryForUri(uri) {
  return findRepoRoot(startDirectory(uri), gitExecutable());
}

async function contextualRepository(resource) {
  const uri = resource?.scheme === 'file' ? resource : activeFileUri();
  if (uri) {
    return repositoryForUri(uri);
  }

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder || folder.uri.scheme !== 'file') {
    throw new Error('請先開啟 Git repository 或其中一個檔案。');
  }

  return findRepoRoot(folder.uri.fsPath, gitExecutable());
}

function readableError(error) {
  if (error?.code === 'ENOENT') {
    return '找不到 Git 執行檔。請設定 gitAssumeUnchanged.gitPath 或 VS Code 的 git.path。';
  }
  return error?.gitMessage || error?.message || String(error);
}

async function updateFiles(assume, resource, selectedResources, refreshStatus) {
  const uris = selectedFileUris(resource, selectedResources);
  if (uris.length === 0) {
    vscode.window.showWarningMessage('請先開啟或選取要處理的檔案。');
    return;
  }

  try {
    const groups = new Map();
    for (const uri of uris) {
      const repoRoot = await repositoryForUri(uri);
      const relativePath = toRepoRelativePath(repoRoot, uri.fsPath);
      const group = groups.get(repoRoot) || [];
      group.push(relativePath);
      groups.set(repoRoot, group);
    }

    for (const [repoRoot, relativePaths] of groups) {
      const trackedPaths = new Set((await readIndexEntries(repoRoot, gitExecutable())).map((entry) => entry.path));
      const untrackedPaths = relativePaths.filter((relativePath) => !trackedPaths.has(relativePath));
      if (untrackedPaths.length > 0) {
        throw new Error(`只能處理受 Git 追蹤的檔案：${untrackedPaths.join(', ')}`);
      }
    }

    for (const [repoRoot, relativePaths] of groups) {
      await setAssumeUnchanged(repoRoot, relativePaths, assume, gitExecutable());
    }

    const action = assume ? '已標記為 assume-unchanged' : '已取消 assume-unchanged';
    vscode.window.showInformationMessage(`${action}：${uris.length} 個檔案`);
  } catch (error) {
    vscode.window.showErrorMessage(`Git assume-unchanged 操作失敗：${readableError(error)}`);
  } finally {
    await refreshStatus();
  }
}

async function showAssumedFiles(resource) {
  try {
    const repoRoot = await contextualRepository(resource);
    const entries = await readIndexEntries(repoRoot, gitExecutable());
    const assumed = entries.filter((entry) => entry.assumed);

    if (assumed.length === 0) {
      vscode.window.showInformationMessage('此 repository 目前沒有 assume-unchanged 檔案。');
      return;
    }

    const picked = await vscode.window.showQuickPick(
      assumed.map((entry) => ({
        label: `$(file) ${entry.path}`,
        description: path.basename(repoRoot),
        relativePath: entry.path
      })),
      {
        title: `Assume Unchanged（${assumed.length}）`,
        placeHolder: '選取檔案即可開啟'
      }
    );

    if (picked) {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(repoRoot, picked.relativePath)));
      await vscode.window.showTextDocument(document);
    }
  } catch (error) {
    vscode.window.showErrorMessage(`無法讀取 assume-unchanged 清單：${readableError(error)}`);
  }
}

function activate(context) {
  const markButton = vscode.window.createStatusBarItem('gitAssumeUnchanged.markButton', vscode.StatusBarAlignment.Left, 99);
  markButton.name = 'Git Assume Unchanged：標記';
  markButton.text = '$(eye-closed) Assume';
  markButton.tooltip = '將目前檔案標記為 assume-unchanged';
  markButton.command = 'gitAssumeUnchanged.mark';

  const unmarkButton = vscode.window.createStatusBarItem('gitAssumeUnchanged.unmarkButton', vscode.StatusBarAlignment.Left, 99);
  unmarkButton.name = 'Git Assume Unchanged：取消標記';
  unmarkButton.text = '$(eye) Unassume';
  unmarkButton.tooltip = '取消目前檔案的 assume-unchanged';
  unmarkButton.command = 'gitAssumeUnchanged.unmark';

  const listButton = vscode.window.createStatusBarItem('gitAssumeUnchanged.listButton', vscode.StatusBarAlignment.Left, 98);
  listButton.name = 'Git Assume Unchanged：清單';
  listButton.command = 'gitAssumeUnchanged.list';

  const hideButtons = () => {
    markButton.hide();
    unmarkButton.hide();
    listButton.hide();
  };

  const refreshStatus = async () => {
    const generation = ++refreshGeneration;
    const uri = activeFileUri();
    try {
      const repoRoot = await contextualRepository(uri);
      const entries = await readIndexEntries(repoRoot, gitExecutable());
      if (generation !== refreshGeneration) {
        return;
      }

      const assumed = entries.filter((entry) => entry.assumed);
      listButton.text = `$(list-unordered) Assume: ${assumed.length}`;
      listButton.tooltip = `查看 ${path.basename(repoRoot)} 中的 assume-unchanged 檔案`;
      listButton.show();

      markButton.hide();
      unmarkButton.hide();
      if (!uri) {
        return;
      }

      const relativePath = toRepoRelativePath(repoRoot, uri.fsPath);
      const current = entries.find((entry) => entry.path === relativePath);
      if (!current) {
        return;
      }

      if (current.assumed) {
        unmarkButton.show();
      } else {
        markButton.show();
      }
    } catch {
      if (generation === refreshGeneration) {
        hideButtons();
      }
    }
  };

  context.subscriptions.push(
    markButton,
    unmarkButton,
    listButton,
    vscode.commands.registerCommand('gitAssumeUnchanged.mark', (resource, selectedResources) =>
      updateFiles(true, resource, selectedResources, refreshStatus)),
    vscode.commands.registerCommand('gitAssumeUnchanged.unmark', (resource, selectedResources) =>
      updateFiles(false, resource, selectedResources, refreshStatus)),
    vscode.commands.registerCommand('gitAssumeUnchanged.list', showAssumedFiles),
    vscode.window.onDidChangeActiveTextEditor(refreshStatus),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshStatus),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('gitAssumeUnchanged.gitPath') || event.affectsConfiguration('git.path')) {
        refreshStatus();
      }
    })
  );

  refreshStatus();
}

function deactivate() {}

module.exports = { activate, deactivate };
