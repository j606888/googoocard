---
name: release
description: 把 googoocard 目前的功能分支上線到 production——開／更新 PR、有 migration 先 db:deploy、merge main、staging 放回 main、清分支與 worktree、更新記憶。使用者說「上線」「直接上線」「merge 到 main」「部署到 production」時用。
disable-model-invocation: true
argument-hint: "[分支名稱或 PR 編號，省略＝目前分支]"
---

# /release — googoocard 上線流程

使用者打 `/release` 就代表**已經同意上線**：merge PR、跑 `db:deploy` 都不用再問。
但遇到下面「停下來」的情況一定要停，回報原因，不要繞過。

目標：`$ARGUMENTS`（空白＝目前所在分支；數字＝PR 編號）。

## 1. 盤點（先看，不動手）

```bash
git fetch origin --prune
git status --short                      # 有未 commit 的改動？
git log --oneline origin/main..<branch> # 這次會上線的 commit
git diff --stat origin/main...<branch> -- prisma/migrations   # 有沒有新 migration
gh pr list --head <branch> --state open
```

- **未 commit 的改動**：屬於這個功能的就 commit（commit message 照 repo 慣例 `feat(scope): 中文說明`），不確定的停下來問。
- **`origin/main..branch` 裡有你這個 session 沒做、也沒看過的 commit**（例如別的 session 推上來的）→ 停下來列給使用者看。2026-11-24 曾因夾帶別人帶 migration 的 commit，讓 production 短暫缺欄位。
- 分支落後 main → 先 `git merge origin/main` 進分支（不要 rebase 已推的分支），有衝突就解，解不了停下來。

## 2. 檢查

```bash
npm run lint
npx tsc --noEmit
npm test        # 需要本機 docker Postgres；測試 DB 壞了照記憶 project_test_db_per_branch 重建
```

任何一個失敗就停，貼出錯誤。不要為了過關改測試或跳過。

## 3. PR

- 沒有 PR → `gh pr create --base main`，標題中文、內文列出這次做了什麼與 migration（有的話），結尾加系統要求的 attribution。
- 已有 PR → 確認分支已 push，必要時更新 PR 內文。

## 4. Migration（有新 migration 才做）

**順序：先 db:deploy，再 merge。** 而且要從「即將上線的那個 commit」跑。

```bash
git checkout <branch> && git pull   # 確保工作目錄就是要上線的 commit
npm run db:deploy                   # 會印出遮罩後的目標 host，確認是正式 RDS
npm run db:status                   # 應顯示 up to date
```

- migration 必須是**向後相容**的（舊版程式在新 schema 上還能跑）。看到 DROP COLUMN、RENAME、NOT NULL 無預設值這類破壞性改動 → 停下來跟使用者講風險，問要不要拆兩次上線。
- 絕對不要用 `prisma db push`、`migrate reset`、`migrate dev` 對正式 DB。

## 5. Merge

```bash
gh pr merge <PR> --merge --delete-branch
git checkout main && git pull
```

merge **不會**自動部署（`vercel.json` 關掉了 main 的 git 部署），接著自己上線：

```bash
npm run release                 # 等 main 的 CI 過了才部署；網站沒改動會直接說不用打包
npm run release -- --migrated   # 第 4 步跑過 db:deploy 時用這個，不然腳本會停下來要你先跑
```

部署失敗就看輸出回報，不要自己 rollback，也不要用 `--force` 繞過 CI。

`mobile/` 有改動 → 腳本最後會列出來；提醒使用者 App 要另外 `eas update`（JS）或重新送審（原生），不要自己發。

## 6. 收尾

- **staging 放回 main**：如果 `origin/staging` 指向這個分支（或任何已 merge 的分支），`git push origin main:staging -f`。staging 上是別的、還沒 merge 的分支 → 不動，告訴使用者。
- **清理**：已 merge 的本機分支 `git branch -d`；`.claude/worktrees/` 底下屬於這個分支的 worktree `git worktree remove`（有未 commit 改動就不要刪，回報）。
- **記憶**：更新這個功能對應的 project memory（寫「YYYY-MM-DD 已上 production（PR #N，<commit>）」＋是否 db:deploy），MEMORY.md 那一行也一起改。
- **docs**：`docs/roadmap.md` 有這項的話標成完成。
- 這個功能的交接紀錄若已完成，用 `python3 ~/projects/.hq/hq.py done <路徑>` 結案。

## 7. 回報（給使用者）

簡短列出：PR 編號與 merge commit、有沒有跑 db:deploy、production 部署狀態、staging 現在指向哪裡、刪了哪些分支／worktree、還需要使用者做的事（真機實測、App 更新⋯⋯，需要的話照交接規則留紀錄）。
