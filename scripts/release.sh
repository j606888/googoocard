#!/usr/bin/env bash
# 把 GitHub 上的 main 上線到 Vercel 正式站（googoocard.vercel.app）。
#
# push／merge 進 main 不會自動上線（vercel.json 只留 staging 分支的 git 部署），要上線就跑這支：
#   npm run release                 測試通過、而且有改到網站才上線
#   npm run release -- --migrated   這次有新 migration，已經跑過 npm run db:deploy
#   npm run release -- --force      跳過所有檢查，直接上線
#
# 上線的是 origin/main 的內容（用 git archive 匯出），本機沒 commit 的改動不會跟著上去。
# 上線成功後把 `prod` tag 移到那個 commit，下次就從那裡比對有沒有改到網站。
# mobile/ 不在網站裡：只改 App 不會打包網站，App 要另外用 EAS 更新（見最後的提醒）。
set -euo pipefail

die() { echo "✗ $*" >&2; exit 1; }

force=false
migrated=false
for arg in "$@"; do
  case "$arg" in
    --force) force=true ;;
    --migrated) migrated=true ;;
    *) die "不認得的參數：${arg}" ;;
  esac
done

cd "$(git rev-parse --show-toplevel)"
[[ -f .vercel/project.json ]] || die "找不到 .vercel/project.json（這個資料夾還沒 vercel link）"

git fetch -q origin main
git fetch -q --force origin 'refs/tags/prod:refs/tags/prod' 2>/dev/null || true
sha=$(git rev-parse origin/main)
short=${sha:0:7}

move_tag() {
  git tag -f prod "${sha}" >/dev/null
  git push -q -f origin refs/tags/prod
}

# App 的提醒：網站上線之後再更新 App（新版 App 可能要用到新的 API）
remind_app() {
  local from=$1
  [[ -n "$from" ]] || return 0
  if ! git diff --quiet "${from}" "${sha}" -- mobile; then
    echo
    echo "📱 mobile/ 也有改動，App 要另外更新（在 mobile/ 裡跑）："
    git log --oneline --no-merges "${from}..${sha}" -- mobile | sed 's/^/  /'
    echo "  只改 JS（畫面、文字、邏輯）：npx eas-cli@latest update --channel production --message \"…\""
    echo "  改到原生（新套件、權限、圖示、app.json 外掛）：npx eas-cli@latest build --platform ios --profile production --auto-submit"
  fi
}

# 1. 這個 commit 上線過了嗎？有改到網站嗎？
live=""
if git rev-parse -q --verify refs/tags/prod >/dev/null; then
  live=$(git rev-parse refs/tags/prod)
  if [[ "${live}" == "${sha}" ]] && ! $force; then
    echo "✓ ${short} 已經是正式站的版本，不用再上線。"
    exit 0
  fi
  # 只動到 App、文件、測試、設計稿這類不會進網站的檔案，就不打包
  if git diff --quiet "${live}" "${sha}" -- . \
      ':(exclude)mobile' ':(exclude)*.md' ':(exclude)docs' ':(exclude)design' ':(exclude)tests' \
      ':(exclude).github' ':(exclude).claude' ':(exclude).agents' \
      && ! $force; then
    echo "✓ 從上次上線（${live:0:7}）到現在網站沒有改動，不用打包。"
    remind_app "${live}"
    move_tag
    exit 0
  fi
  echo "這次會上線的 commit："
  git log --oneline --no-merges "${live}..${sha}" -- . ':(exclude)mobile' | sed 's/^/  /'

  # 2. 有新的 migration？正式站的 migration 是手動跑的，要在網站上線前跑
  new_migrations=$(git diff --name-only --diff-filter=A "${live}" "${sha}" -- prisma/migrations | grep -E '/migration\.sql$' || true)
  if [[ -n "$new_migrations" ]] && ! $migrated && ! $force; then
    echo
    echo "✋ 這次有新的 migration，要先套用到正式資料庫："
    echo "$new_migrations" | sed 's/^/  /'
    echo "  1. 有 DROP COLUMN／DROP TABLE 的話，先做 RDS snapshot"
    echo "  2. npm run db:deploy"
    echo "  3. npm run release -- --migrated"
    exit 1
  fi
else
  echo "（還沒有 prod tag，這次上線完會建立）"
fi

# 3. GitHub 上的 CI 過了嗎？還在跑就等它
if ! $force; then
  run=$(gh run list --workflow CI --branch main --commit "${sha}" --limit 1 \
    --json databaseId,status,conclusion -q '.[0] | "\(.databaseId) \(.status) \(.conclusion)"')
  [[ -n "$run" ]] || die "${short} 在 GitHub 上沒有 CI 紀錄（要跳過檢查就用 --force）"
  read -r run_id status conclusion <<<"$run"
  if [[ "$status" != "completed" ]]; then
    echo "… CI 還在跑，等它跑完"
    gh run watch "${run_id}" --exit-status >/dev/null || die "CI 沒過：gh run view ${run_id} --log-failed"
  elif [[ "$conclusion" != "success" ]]; then
    die "CI 沒過（${conclusion}）：gh run view ${run_id} --log-failed"
  fi
  echo "✓ CI 通過"
fi

# 4. 匯出乾淨的 origin/main，交給 Vercel 打包上線
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive "${sha}" | tar -x -C "$tmp"
mkdir -p "$tmp/.vercel"
cp .vercel/project.json "$tmp/.vercel/"

echo "→ 上線 ${short}"
vercel deploy --prod --yes --cwd "$tmp" --meta "gitCommitSha=${sha}" >/dev/null

move_tag
echo "✓ 已上線 ${short}：https://googoocard.vercel.app"
remind_app "${live}"
