# Git Assume Unchanged Buttons

在 VS Code 內直接執行以下三個 Git 操作：

- 將目前檔案或 Explorer 多選檔案設為 `assume-unchanged`
- 取消目前檔案或 Explorer 多選檔案的 `assume-unchanged`
- 查看目前 repository 中所有已標記檔案，選取後直接開啟

## 使用方式

1. 安裝 VSIX 後重新載入 VS Code。
2. 開啟 Git repository 中的檔案。
3. 使用左下狀態列：
   - `Assume`：標記目前檔案。
   - `Unassume`：取消目前檔案的標記；僅在目前檔案已標記時顯示。
   - `Assume: N`：查看標記清單。
4. 也可在 Explorer 選取一或多個檔案後按右鍵，或從命令選擇區執行 `Git: ...` 指令。

若 VS Code 找不到 Git，請設定 `gitAssumeUnchanged.gitPath`；留空時會依序採用 VS Code 的 `git.path` 及系統 `PATH` 中的 `git`。

## Git 行為提醒

`assume-unchanged` 是 Git index 的本機旗標，不會被 commit 或分享給其他人。它原本用於減少慢速檔案系統的檔案檢查；若上游需要修改同一檔案，merge/checkout 可能要求你先取消旗標。不要把它當成 `.gitignore` 的替代品。

本擴充套件實際執行：

```text
git update-index --assume-unchanged -- <file...>
git update-index --no-assume-unchanged -- <file...>
git ls-files -v -z --full-name
```

清單依 Git 的定義，將 `git ls-files -v` 中標籤為小寫的項目判定為 `assume-unchanged`。
