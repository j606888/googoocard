# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev        # Start dev server (Next.js default port, set NEXT_PUBLIC_HOST_URL in .env)
npm run build      # Production build
npm run lint       # ESLint via Next.js
npm test           # Vitest (unit + integration; needs local docker Postgres running)
npm run test:watch # Vitest watch mode
npm run db:migrate # prisma migrate dev — NEVER use `prisma db push` (schema drift) or `migrate reset` (wipes data)
npm run db:deploy  # prisma migrate deploy (production)
npm run db:studio  # Browse database
```

### Local database & ⚠️ production safety

```bash
docker-compose up -d  # Starts Postgres on port 54330 (user/password: postgres/password)
```

Required env vars: `DATABASE_URL`, `JWT_SECRET`. For custom student avatar upload, also set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (see "Student Avatars" in `docs/architecture.md`); the preset avatars still work without them.

For the student reminders (續卡提醒 `src/service/renewalReminder.ts` and 課卡到期提醒 `src/service/cardExpiry.ts`, one cron `/api/cron/renewal-reminders`, daily 10:00 Taipei; `/api/cron/card-expiry` disables lapsed cards at 00:10): `CRON_SECRET` (the routes refuse everything when it's unset). Which classrooms get them is **per-classroom, off by default**: 教室設定 → 學生提醒 (`Classroom.renewalReminderEnabled` / `expiryReminderEnabled`; the old env var `RENEWAL_REMINDER_CLASSROOM_IDS` is no longer read). Keep both off in the local DB — a real `LINE_CHANNEL_ACCESS_TOKEN` plus an enabled classroom means the cron sends real messages to real students. Use `?dryRun=1` to inspect the list without sending (`&classroomIds=3` previews a classroom that hasn't turned it on).

For the 我的課 reminders (上課前 30 分鐘、下課 15 分鐘還沒點名 — `src/service/lessonReminders.ts`; the same cron sends 下課結帳, one digest per period of who still owes / has no card — `src/service/checkout.ts`, scheduled every 5 min by Vercel Schedules in `vercel.json`, only to that lesson's teachers + assistants; see "我的課排程提醒" in `docs/architecture.md`): `CRON_SECRET` — the route refuses everything when it's unset.

For teacher push (see "待處理與老師端 App 推播" in `docs/architecture.md`) — sent for **every** classroom, to whoever turned notifications on (no classroom allowlist): optionally `EXPO_ACCESS_TOKEN`. Web push needs a VAPID pair, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` (`npx web-push generate-vapid-keys`; local and production use **different** pairs — changing production's pair silently orphans every browser subscription).

For Google／Apple sign-in (web + App, `POST /api/auth/oauth`, `src/lib/oauth.ts`): `GOOGLE_CLIENT_IDS` / `APPLE_CLIENT_IDS` (comma-separated accepted ID-token audiences — web + iOS client for Google, `com.googoocard.app` + Services ID `com.googoocard.web` for Apple) and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_APPLE_SERVICE_ID` (the web buttons; a provider whose var is unset shows no button). All are public IDs, not secrets. Google Cloud project `googoocard`; Apple web sign-in only works on `https://googoocard.vercel.app` (its registered return URL is `/login`). Accounts created this way have `password: "!"` (no password). Deleting an account revokes Sign in with Apple (`src/lib/appleAuth.ts`, App Store 5.1.1(v)) when `APPLE_TEAM_ID` / `APPLE_KEY_ID` / `APPLE_PRIVATE_KEY` (the .p8, a **secret**) are set; `User.appleRefreshToken` is a secret too — never return it.

For the LINE simulator (`/dev/line`, `src/lib/lineMock.ts`): `NEXT_PUBLIC_LINE_MOCK=1` swaps in a fake LIFF inside the simulator's phone frame and makes `verifyIdToken` accept `mock.` tokens — no LINE Developers setup, switch personas (new LINE / bound student / simulate-bind an unbound one). Forced off when `VERCEL_ENV=production` regardless of the var; set it only locally or on a preview with its own DB. Still test real LINE once before launch (in-app browser, `liff.state`, the 綁定碼 webhook).

LINE is **student-only** (teachers use the website/App — teacher LINE binding was removed 2026-10-26). LINE bot & rich menu: the webhook is a thin wrapper over `handleLineEvent()` (`src/service/lineBot.ts`) — postback `a=schedule|prices|mycards|more…` answer in the chat (replies only, no push quota). One shared rich menu, defined in `src/lib/lineRichMenu.json`; `npm run richmenu:image` regenerates the PNG, `npm run richmenu:provision` previews and `-- --yes` uploads it to whichever OA `LINE_CHANNEL_ACCESS_TOKEN` points at (⚠️ local `.env` currently holds the real Googoocard OA token — don't pass `--yes` casually). The menu's 課表／課卡方案 are LIFF pages that also work for unbound visitors (`LiffStudentGate guest`). See "LINE（只給學生用）" in `docs/architecture.md`.

**Env layout is fail-safe — local is the default, production is opt-in:**
- `.env` — local only (docker Postgres on `:54330`). Never put production credentials here.
- `.env.production` — production RDS `DATABASE_URL` (gitignored); used **only** by `npm run db:deploy`.
- `npm run db:migrate` runs `scripts/require-local-db.mjs` first, which **hard-refuses** to run `prisma migrate dev` against any non-localhost URL (it can reset data). So even if `DATABASE_URL` is accidentally pointed at production, migrate dev is blocked.
- `npm run db:deploy` runs `scripts/deploy-migrations.mjs`: resolves the prod URL from `.env.production` (or a real env var in CI), prints the masked target host, then runs `prisma migrate deploy`.

**Staging** (`https://googoocard-staging.vercel.app`): Vercel custom environment `staging`, deployed from the `staging` branch (`git push origin <branch>:staging -f` to test a branch). Own Neon DB (`googoocard-staging`, free plan, sin1); `scripts/build.mjs` runs `prisma migrate deploy` on every staging build (`VERCEL_TARGET_ENV=staging`, via `DATABASE_URL_UNPOOLED`) — so pushing a branch whose migrations later get dropped leaves the staging DB ahead of `main`; the next nightly refresh (or a manual run) puts it right. Own LINE: Login channel `2012198330` + LIFF `2012198330-hYVCIAR4` (endpoint `/liff`) and OA `@120qjumg`「Googoocard 測試」(Messaging channel `2012198358`, webhook `/api/line/webhook`), all in the `dingding` provider so LINE userIds match. The LINE Login channel is still *Developing*: only its admins/testers (Roles tab) can open the LIFF. Own JWT/CRON/VAPID secrets; `NEXT_PUBLIC_LINE_MOCK=1`; no Apple sign-in. Plain **Preview** deployments share the staging Neon DB (read-only w.r.t. schema — they never migrate) and have no LINE keys. Preview/staging have no Vercel Authentication (deliberate — it's a test environment).

**Staging data = a nightly copy of production** (`.github/workflows/staging-refresh.yml`, 04:00 Taipei): `scripts/staging-refresh.sh` dumps production through the read-only role `googoocard_readonly` (secret `PROD_READONLY_DATABASE_URL`), wipes and restores the staging Neon DB, then `scripts/staging-sanitize.sql` clears every push token (`PushToken`, `WebPushSubscription`), Apple refresh tokens and every LINE binding except `STAGING_KEEP_LINE_USER_IDS` (丁丁、Sean), and records the time in `_StagingInfo`; finally the `staging` branch's migrations run. Log in with your production password. Anything you change there is gone the next morning — pause with `gh variable set STAGING_REFRESH_PAUSED --body true` (`false` to resume), run once by hand with `gh workflow run staging-refresh.yml`. One-time secrets: `scripts/staging-refresh-setup.sh`. `NEXT_PUBLIC_APP_ENV=staging` (only set on staging, `src/lib/appEnv.ts`) shows the「測試環境」pill on every page, names the tab／home-screen app「Googoocard 測試」, and **disables every outbound push** (App, web push, LINE push — LINE replies still work).

Staging rules: one branch at a time (`git push origin <branch>:staging -f`; say which one is up); when it's merged, put `main` back (`git push origin main:staging -f`); branches with migrations get tested on staging, not on a plain Preview. The nightly refresh rebuilds the DB from production + the current staging branch's migrations, so a dropped branch's migrations no longer strand the DB — they vanish the next morning.

**Local data = production copy on demand**: `bash scripts/local-from-prod.sh` backs up the local DB to `~/googoocard-backups/`, rebuilds the schema from the current branch's migrations, loads production **data only** (`pg_dump --data-only` via a `postgres:16` container, read-only on prod; local is Postgres 10 so a full restore wouldn't work), then runs `scripts/staging-sanitize.sql` with **no** kept LINE bindings (local `.env` has the real OA token) unless `KEEP_LINE_USER_IDS` is set. The user runs it (it reads `.env.production`); log in with production passwords.

Tests are safe by construction: they run against a separate `googoocard_test` database (auto-created/migrated by `tests/global-setup.ts`) and `tests/test-db-url.ts` refuses any non-localhost URL.

## 目前在做：全站優化第 3 階段（2026-12-23 開始；第 1、2 階段程式已全部上線）

計畫書（唯一的一份，要改計畫就改它）：`_notes/site-audit-2026-12/index.html`（不進 git；截圖在同資料夾 `shots/`，有真實學生資料，不要發布到外部）。裡面有 35 項發現（編號 A1–F6）、48 個畫面的地圖、三階段計畫。使用者講編號（「做 1-1」「修 B1」）就開它對照。

第 1 階段整個都要做，照順序一個分支一個 PR；做完一項就把下面打勾，計畫有變就改計畫書：

- [x] 1-1 小修一包（A2 C1 C2 C3 B3 B5 B6 B7 D2 D4 E3 E4 E5 C5，不動資料庫）——PR #29，2026-12-23 本機驗過，還沒 merge
- [x] 1-2 S1 一鍵照上次開課——PR #30，2026-12-23 已 db:deploy＋merge（20ef395），staging 已放回 main；「開這堂」「今天不上課」還沒人實際按過，Bailamore 週日 12/27 第一次會出現
- [x] 1-3 開續卡提醒排程（F1，先 dryRun、只開 Bailamore）——`feat/renewal-reminder-schedule` PR #31 已 merge：排程進 `vercel.json`、加「30 天內有來才推」、dryRun 可帶 `classroomIds`。上線後還要使用者在 Vercel 設 `RENEWAL_REMINDER_CLASSROOM_IDS=3` 才會真的推
- [x] 1-4 S2 點名＋下課結帳（含 B1 B2 B4）——PR #32，已上 production
- [x] 1-5 S3 收款／補卡／收入（B9）——PR #33，已上 production
- [x] 1-6 S4 角色主頁（A1 A3 A4 F3）——PR #33，已上 production
- [x] 1-7 S5 學生「要追的」（F2）——PR #33，已上 production
- [x] 1-8 導覽整併（D1 D3 F4 C4）——PR #33，已上 production

S1–S5 的細節在 `~/.claude/plans/kind-leaping-pizza-of-e37ed232-f0a3-4c65-a0b8-bc7a8f62adee.md`。

第 2 階段（App 跟上，2026-12-23 使用者說做）：

- [x] 2-1 原生畫面對齊＋推播落點（待處理 ↔ 收款／補卡頁、確認收款新版、教室分頁拿掉行事曆、通知設定新類別的圖示、點推播回分頁會重新載入）——`feat/app-phase2`，只改 JS，走 OTA
- [x] 2-2 點名原生化（設計稿 A「原生只勾人」，離線先勾、連上自動送；點名列顏色改成「綠色只留給打勾」，網頁同步）——`feat/app-native-attendance`，只改 JS 可 OTA，但要**先部署網站**（新 API `app-attendance`）再發 OTA；沒在模擬器／實機跑過

第 3 階段（老師＋學生同一個 App，2026-12-23 使用者說開始做）。沿用計畫書的建議：LINE 選單保留、App 內不付款（照舊下課付）；安卓還沒決定，不影響前面幾項。同一個人可以同時是老師和學生、在 App 裡切換（2026-12-23 使用者要求）：

- [x] 3-1 學生用 LINE 登入 App 的伺服器端（`/api/student-app/*`、`src/lib/studentToken.ts`，不動資料庫）——`feat/student-app-login`（e78e117）；上線前要在 LINE Developers 登記 callback、Vercel 設 `LINE_LOGIN_CHANNEL_SECRET`
- [x] 3-2 App 登入頁分流＋學生四分頁＋老師／學生切換（設計稿 1A＋2A https://claude.ai/artifact/CjwQhhRKEaxoRztHzHFZaa ）——同分支，模擬器走過，真 LINE 登入與實機掃 QR 還沒試。加了原生套件（相機、瀏覽器、加密），**不能 OTA，要出 1.2 版**；merge 進 main 之後，1.1 的 App 就收不到從 main 發的 OTA
- [x] 3-3 學生推播（migration `20261223120000_student_push`，上線前先 db:deploy）：上課前 1 小時提醒**只走 App**；續卡提醒有 App 走 App、沒有才走 LINE（省 LINE 推播額度，2026-12-23 使用者決定）——同分支；真的從伺服器推到實機還沒試
- [x] 3-4 沒有 LINE 的學生用 Apple 登入、學生刪除帳號（設計稿 3A＋4A；migration `20261223130000_student_account`，上線前先 db:deploy）——同分支；12-24 使用者用 1.2 (7) 連 staging 實機測過 LINE／Apple 登入與刪除帳號
- [ ] 出 1.2 版送審（3-1～3-4 一起）：正式的 LINE callback 與 `LINE_LOGIN_CHANNEL_SECRET` → db:deploy → merge → `eas build --profile production --auto-submit`（`staging` profile 連測試站，**不能拿去送審**）
- [ ] 3-5 簽到原生化；安卓（待決定）

**過夜批次（2026-12-24，分支 `feat/overnight-batch`，2026-12-24 已放 staging，還沒 merge；3 個 migration）**：台南當日結算單、學生在 LINE 按「我會去」／請假／報整期、上一期續報、課卡使用期限、學生提醒開關、還原教室、堂數收入 CSV，以及盤點剩下的 B8 E1 E2 F5 F6。上線順序：備份 → db:deploy → merge（1/7 前）；規則都寫在 `docs/architecture.md`。

## Architecture

**Googoocard** is a Next.js 15 App Router fullstack app for dance class management — lessons, student attendance, payment cards, and revenue analytics.

> 📖 **Detailed architecture doc: [`docs/architecture.md`](docs/architecture.md)** — full domain model, practice-card qualification rules, attendance flow, validation matrix, testing setup, and deployment cautions. Read it before touching attendance, card purchase, or qualification logic.
>
> 🗺️ **Roadmap & known gaps: [`docs/roadmap.md`](docs/roadmap.md)** — audited security holes, tech debt, and the feature backlog. **Search it for the file you're about to change** before editing an API route or the Prisma schema; several routes have known-unfixed auth/scoping gaps, and it also records deliberate trade-offs so they don't get re-litigated.

### Stack

- **Frontend**: React 19, Redux Toolkit + RTK Query, Tailwind CSS v4, Radix UI
- **Backend**: Next.js API routes, Prisma 6 ORM, PostgreSQL (AWS RDS)
- **Auth**: JWT in httpOnly cookies, 30-day expiry with 2-week auto-refresh

### Key Directories

```
src/
├── app/
│   ├── (auth)/           # login/, signup/, onboarding/ (route group)
│   ├── (main)/           # Teacher app (route group with sidebar/BottomNav layout):
│   │   ├── today/        # 今天 — the landing page after login (next lesson, money to collect, to-dos; admins also get 全教室)
│   │   ├── lessons/      # Lesson management UI
│   │   ├── cards/        # Student card (payment package) UI
│   │   ├── students/     # Student management UI
│   │   ├── income/       # Revenue analytics UI
│   │   ├── (settings)/   # 教室設定: dance-styles/, locations/, teams/, checkin-qr/ — one nav entry + shared tab bar, URLs unchanged
│   │   └── teachers/, calendar/, …
│   ├── liff/             # Student-facing LINE LIFF pages
│   └── api/              # REST API endpoints
├── components/           # Shared UI components
├── features/             # Domain-specific UI modules (mirrors app/ pages)
├── store/
│   ├── slices/           # RTK Query endpoint definitions (one file per resource)
│   ├── api.ts            # RTK Query base + TAG_TYPES
│   └── store.ts          # Redux store
├── service/              # Business logic (classroom.ts, lesson.ts, studentTag.ts)
├── domains/
│   ├── attendance/       # Attendance validation & card deduction logic
│   └── qualification/    # Practice-card qualification rules (pure, shared by server & client)
└── lib/
    ├── auth.ts           # JWT generation/verification + decodeAuthToken()
    ├── prisma.ts         # Prisma singleton
    ├── danceStyles.ts    # DanceStyleSummary + danceStyleSummarySelect + palette keys (DANCE_STYLE_COLORS)
    ├── danceStyleColors.ts # palette key → static Tailwind classes; danceStyleMeta(style)
    └── lessonDraftStorage.ts  # Local storage draft persistence
tests/                    # Vitest integration tests (factories, test-DB setup) — unit tests live next to code (*.test.ts)
mobile/                   # Teacher iOS App (Expo) — own package.json/tsconfig/lint; read mobile/AGENTS.md first
```

### Data Flow

1. **Auth**: Middleware (`src/middleware.ts`) guards all routes except `/`, `/login`, `/liff`, `/signup`, `/invitations`, `/checkin/`, `/api`, `/public-students`, `/privacy`, `/terms` (plus static assets). Token decoded in every API handler via `decodeAuthToken()`, which also re-verifies membership and returns `NO_CLASSROOM` (`-1`, from `src/lib/authz.ts`) when there is none — **never `undefined`**, because Prisma reads `where: { classroomId: undefined }` as "no filter" and would return every classroom's rows. The iOS App sends `Authorization: Bearer` instead of the cookie (App-only JWT whose classroom is `User.currentClassroomId` — see "老師端 iOS App" in `docs/architecture.md`). Route wrappers in `src/lib/apiRoute.ts`: `apiRoute` (needs a live membership; ctx carries `role`), `sessionRoute` (login only — for the classroom-management routes), `publicApiRoute` (no auth).

2. **API**: Each resource has REST endpoints under `src/app/api/`. Handlers call Prisma directly or delegate to `src/service/`.

3. **State**: RTK Query handles all async data — no manual Redux slices for server state. Tag-based invalidation keeps UI in sync after mutations (see `TAG_TYPES` in `store/api.ts`).

4. **Attendance**: Complex card-deduction logic lives in `src/domains/attendance/`. A `StudentCard` is a payment package; `AttendanceRecord` tracks per-session consumption.

### Core Domain Model

- `Classroom` — top-level container; all other entities belong to one. Users track a `currentClassroomId` for multi-classroom context switching. Deletion is a **soft delete** (`deletedAt`) — see "教室生命週期與角色" in `docs/architecture.md`.
- `Membership` — (user, classroom, role) join. `role` (`src/lib/roles.ts`): `"owner"` (creator, one per classroom) and `"admin"` are 管理員 — they invite (with a role), change roles and remove members (`assertAdmin()`); `"teacher"` (老師) and `"assistant"` (小幫手) can do everything else, income and card prices included. Every member, whatever the role, is linked to exactly one `Teacher` (person) row — see `Teacher` below. "My lessons" = lessons the linked `Teacher` teaches **or assists** — the lessons list's 下一堂／上課中 hero prefers them. Only the owner deletes or transfers a classroom; everyone else can leave. `decodeAuthToken()` re-reads this row on **every** request, so removals take effect immediately — don't bypass it.
- `Student` — enrolled in a classroom
- `DanceStyle` — a classroom's own dance style (`name`, `color` = palette key or custom `#rrggbb`, optional `abbreviation` (1–3 chars, else the name's first two), `hasLevels`, `sortOrder`, `archivedAt`), managed on `/dance-styles`. Replaced the old `DanceType` enum (2026-10). Archived, never deleted. Validate any incoming `danceStyleId` with `findDanceStyleInClassroom()` (`src/lib/authz.ts`).
- `StudentDanceQualification` — (studentId, danceStyleId, level) rows: the highest level (1 初階 / 2 中階 / 3 進階, `src/lib/danceLevels.ts`) a student has completed in a dance style. Level ≥ 1 = may buy practice cards; a practice card is usable only in lessons with `Lesson.level` ≤ that level — **only when the style `hasLevels`**; otherwise every level counts as 1. APIs expose both `danceQualifications: number[]` (style ids) and `danceLevels: { [danceStyleId]: level }`.
- `Card` — configurable card type (session limit, price). `isTrial` = 體驗課卡: registered by the teacher on the lesson page's 體驗名單 (`src/service/trialRoster.ts`), never sold at self check-in; default price $0 for 舊生 = anyone who bought a non-trial card (`src/lib/trialPrice.ts`). `isPracticeCard` + `danceStyleId` define a practice (複習) card; `danceStyleId` is required for practice cards, `null` on general cards (and on legacy practice cards, which fall back to the lesson's style).
- `StudentCard` — a student's instance of a Card (tracks `remainingSessions`, `expiredAt`, and an optional `validUntil` = last usable Taipei date, copied from `Card.validDays` at purchase; usability always reads `expiredAt` — see "課卡使用期限"). Create one only via `createStudentCardInTx()` (`src/service/studentCard.ts`). Confirming payment records `paymentMethod` / `paymentReference` and the receiver (`paidByUserId` = who holds the money) — see "收款" in `docs/architecture.md`. `serialNumber` is a per-classroom sequence shown as `#A0001`…`#A9999` → `#B0001` (`src/lib/cardSerial.ts`); issue it only via `nextCardSerial(tx, classroomId)` (`src/service/studentCardSerial.ts`) inside the creating transaction — there is no DB unique constraint. Conversion rules (value-based default sessions, unpaid cards blocked) live in `src/domains/cardConversion`; a card's remaining sessions can also be transferred whole to another student (`origin = TRANSFER`, `transferredToId` on the old card) — see "課卡轉換" / "課卡轉讓" / "卡片編號" in `docs/architecture.md`. Revenue/collection stats count only `origin = PURCHASE`.
- `Lesson` — has `status` (`inProgress` / `finished`), a `kind` (`fixed` / `ongoing`), an optional `endedAt` (ended by hand), a required `danceStyleId` and a `level`. Status is computed by `refreshLesson()` in `src/service/lesson.ts` via `deriveLessonStatus()` (`src/lib/lessonKind.ts`): ended by hand → finished; ongoing → never auto-finishes; fixed → finished once every period is checked. See "課程型態" in `docs/architecture.md`.
- `LessonAssistant` — (lessonId, teacherId): a lesson's 小幫手, for the whole run (not per period), picked from the classroom's `Teacher` rows; never also that lesson's teacher. Written via `assistantIds` on lesson create/update (`resolveAssistantIds()`, `src/service/lessonAssistants.ts`; omitted on PUT = unchanged), returned as `assistants` next to `teachers`. Assisted lessons are listed under「協助」on the teachers pages and are **not** in any teaching stat — see "課程小幫手" in `docs/architecture.md`.
- `LessonPeriod` — a time slot within a Lesson; `attendanceTakenAt` marks when attendance was recorded
- `LessonEnrollment` / `PeriodLeave` — 報名整期: `Lesson.termPrice` + `termSessions` (fixed lessons only; periods may never exceed `termSessions`), one enrollment per (lesson, student) with its own `price` (舊生半價; `sessions` always = the lesson's), registered by teachers, or by the student on the LIFF/App schedule when `Lesson.termSelfEnroll` is on (unpaid, `source = STUDENT`); once anyone enrolled, the lesson's term price/sessions are locked (`TERM_LOCKED`). Covered periods: attendance there gets `AttendanceRecord.enrollmentId` and **never deducts a card** (late registration adopts earlier attendance — refunds the card / drops an unpaid drop-in); every attendance-taken covered period books `price / sessions` revenue **whether or not the student came**, except when that student paid that period by card/drop-in (`termRevenueByPeriod()`, added next to `periodRevenue()` everywhere). Only 請假 is stored (`PeriodLeave`); 曠課 = covered, taken, no record, no leave. No refunds, no 插班, no make-up tracking — see "報名整期" in `docs/architecture.md`.
- `PeriodBooking` — 預計會來: a teacher pre-registers that a student will come to a (not-yet-taken) period, regardless of how they pay. Separate from attendance: shown on the 點名 page as「預計今天會到」but **never pre-checked**; no-shows are only recorded (never 待處理, never `LessonStudent`) — see "預計會來" in `docs/architecture.md`.
- `AttendanceRecord` — links a student + lessonPeriod + (optionally) a StudentCard; card session is decremented on creation, incremented on removal
- `LessonStudent` — join table created/upserted when attendance is first taken for a student in a lesson
- `Location` — a classroom's 分部 (台南／高雄…): `name`, optional `address`, `sortOrder`, `archivedAt`, managed on `/locations` like dance styles. `Lesson.locationId` is optional; embed via `locationSummarySelect` (`src/lib/locations.ts`). Cards are **not** location-bound. `Classroom.lineListed` = schedule/prices public on the LINE bot. `Location.book` = that location's read-only ledger settings (`/income/book/[id]`, admins only — see "分部帳"). See "分部" in `docs/architecture.md`.
- `Teacher` — a **person on the classroom's roster** (團隊名冊): instructor, helper, or a member who doesn't teach. Not a `User`; `userId` links it to that member's account. **Every member has exactly one** (auto-created on joining by `ensurePerson()`, `src/service/team.ts`); people without an account (外師) are rows with `userId = null` and can be invited from their card on `/teachers`. Has a `kind` (`TEACHER` / `ASSISTANT` / `BOTH` / `NONE` = 不上課, hidden from both lesson pickers and the teachers page), a palette-key `color` (`TEACHER_COLORS` = the dance-style keys + teacher-only cool ones) (the avatar is always that colour's pale circle + the name's first character — the selectable icons were removed 2026-11-26; the `icon` column is unused), `locations` (many-to-many 分部, a label only — never restricts scheduling), `note`, `archivedAt`. Archived, deleted only if it never had a lesson. `/teachers` lists only people who teach (`TEACHER`/`BOTH`, shells without an account included) and is where they are created/edited/archived/invited; `/teams` lists accounts only, each optionally linked to a teacher ("連到老師" merges the auto-created record via `mergePersonInto()`); monthly stats on `/teachers/[id]` (attendance-taken periods only) — see "老師頁" and "老師頁＝會教課的人，團隊頁＝有帳號的人" in `docs/architecture.md`.
- `DaySettlement` — 當日結算單: one locked snapshot per (location, date) of who was paid what; unlocked days are computed live, later changes go on the next slip (`src/service/daySettlement.ts`, admins + the location's keeper). See "當日結算單".
- `ScheduleEvent` — 課表事件 (體驗課／練習／Party／停課／活動／公告): shown on the LIFF calendar, the bot's 課表 and the teacher calendar; **never** attendance or cards. Dates are Taipei `@db.Date`, times `"HH:mm"` strings. Read/write only via `src/service/scheduleEvents.ts`; a 停課 never deletes periods itself (it returns `conflicts`). See "課表事件" in `docs/architecture.md`. `SchedulePoster` — one monthly 課表海報 image per classroom (Cloudinary, own `schedule-posters` folder only), shown atop that month on the LIFF calendar. `McpToken` — a member's AI 助手 connection (MCP, `/api/mcp`): bound to one classroom, hashed, revocable; the AI may only change the schedule, always via preview → teacher confirms → apply with an HMAC confirmation token (`src/mcp/schedulePlan.ts`). See "AI 助手（MCP）" in `docs/architecture.md`.
- `Event` — audit log for student milestones (sign-in, card exhausted); `resourceType`/`resourceId` reference the source record
- `PushToken` / `WebPushSubscription` / `NotificationPreference` — teacher push (App via Expo, browsers via Web Push). The "待處理" list itself has no table: it's derived live by `src/service/todos.ts` (unpaid cards, Needs Renewal tag, attendance with no card). `GET /api/todos?scope=mine` narrows it to the caller's lessons (taught + assisted) — the bell switches 我的課／全教室, the 今天 page shows 我的課 to everyone and adds 全教室／追蹤 for admins; push badges stay classroom-wide. See "今天頁" in `docs/architecture.md`.
- `Tag` / `StudentTag` — classroom-scoped free-form student tags. The "Needs Renewal" tag is system-maintained by `refreshNeedsRenewalTag()` (`src/service/studentTag.ts`), refreshed on attendance/purchase/expire/enrollment/lesson end — don't add/remove it manually. Rule (2026-11-26): the student has **no usable card at all** (any unexpired card with sessions left counts, unpaid and trial included) and no enrollment in a lesson still in progress; shown as「已經沒卡」.

### Practice-Card Qualification (複習卡資格)

All qualification decisions go through **`src/domains/qualification/index.ts`** — pure functions shared by server and client (`isQualified`, `canUseCard`, `canBuyCard`, `cardMatchesLesson`). Never hardcode per-dance-type checks anywhere else. Core rule: a practice card's required dance style = `card.danceStyleId ?? lesson.danceStyleId ?? null`. Required level = `lesson.level` when a lesson is in context (using, or buying inside a lesson) **and its style `hasLevels`**, otherwise 1 (`requiredLevelFor`).

Enforcement (full matrix in `docs/architecture.md`):
- Unqualified student buying a practice card → **hard-blocked** (API 403 + UI disabled), in both the student-detail BuyCard and the in-lesson BuyAndUseForm.
- Qualified student buying/using a general card in a lesson that offers a practice card → **soft-blocked** (UI locks general cards, teacher can override).
- Attaching a practice card of another dance type to a lesson → API 400 + filtered out of the lesson card select.
- Manual card consumption (consume route) is intentionally never blocked.

**Dance styles are classroom data, not code**: a classroom adds/renames/archives its styles on `/dance-styles` (new classrooms start with none). Never hardcode a style name or id; everything (qualification toggles, badges, filters, validation) is data-driven. Embed styles in responses via `danceStyleSummarySelect` (`src/lib/danceStyles.ts`), and map colours only through `danceStyleMeta()` (`src/lib/danceStyleColors.ts`) — it returns inline-style tones (`fill`/`onFill`/`tint`/`ink`/`edge`/`chip`, used as `style={meta.fill}`) plus `abbr`, because a custom hex can't be a static Tailwind class. The picker offers `DANCE_STYLE_PRESETS` (no orange/red — they read as 警告／錯誤) plus 自訂.

### Attendance Card Selection Logic

When taking attendance (`src/domains/attendance/attendance.service.ts`), a student's card is auto-selected by priority:
1. If the lesson has a practice card AND the student is qualified for it (via `canUseCard`), practice cards take priority.
2. Otherwise, among the student's usable cards (unqualified practice cards excluded), one is auto-picked only if exactly one exists; if multiple match, no card is auto-assigned (`uncheckedType: "multiple_cards"`).
3. The card with fewest remaining sessions (then earliest expiry) is preferred.

Unresolved attendance cases surface as `uncheckedType` on the `AttendanceRecord` response (`no_card` / `no_practice_card` / `multiple_cards` / `not_checked` / `not_qualified`) and must be manually resolved in the UI (`PendingStudents.tsx`).

### 學生自助簽到與老師定案的整合

學生自助簽到**只走 LINE LIFF**（`/liff/checkin`，以 LINE ID Token 驗身分）：從 LINE 選單進來，或用手機相機掃門口海報 QR（`liff.line.me/{LIFF_ID}/checkin?key=<Classroom.checkinKey>`，`checkinEntryUrl()`）。舊的 `/checkin/[key]` 只 redirect 到 LIFF——不驗身分的名單點名已移除。帶 `key` 時若這個 LINE 在該教室沒有學生，會問「第一次來嗎？」：第一次來 → 自助登記（`POST /api/liff/register`，同名不擋、交給待處理「可能重複」＋合併學員）；上過課 → 從未綁定的名單認領自己並綁 LINE（`/api/liff/claim`，記 `lineSelfClaimedAt`、進待處理讓老師確認）。

`selfCheckIn` 建 `AttendanceRecord` 且 `source = STUDENT`，**不設** `attendanceTakenAt`，留給老師定案；卡在自助簽到當下就扣。LIFF 一律 `requireCard`：學生選自己的卡（`studentCardId`）或當場買這堂課掛的卡（`buyCardId`，未付款、下課付；體驗卡不在這裡賣——老師在課程頁「體驗名單」登記），任何一個時段會沒卡就整筆拒絕（`card_required`）、什麼都不寫。「今天有哪些課」與每堂課的卡況由 `src/service/checkin.ts` 的 `getTodayLessons()` 統一定義。老師後台點名（`CheckPeriod` / `PeriodAttendanceForm`）載入時會以 `GET .../attendance` 帶出該時段已存在的紀錄，**預設勾選**，並對 `source = STUDENT` 者標上「自助簽到」徽章，另標「未付 $X」「新學員」；課程頁體驗名單上已報名的人、老師登記「預計會來」的人、整期學生都**不預設勾選**（排在「預計今天會到」，2026-11-24 使用者決定：會不會來跟點到是兩回事），勾了之後引擎優先扣體驗卡。

`takeAttendance` 與 `updateAttendance` 共用 `reconcileAndFinalize`：送出的 `studentIds` 為準（authoritative）—新學生建紀錄並扣卡、已存在者保留不動（**不重複扣卡**）、被取消勾選者移除紀錄並退還課卡。

### Testing

- Unit tests for qualification rules: `src/domains/qualification/index.test.ts` (no DB).
- Integration tests for API routes & attendance service: `tests/api/*.test.ts` — run against a dedicated `googoocard_test` database on the local docker Postgres, auto-created by `tests/global-setup.ts`; seed data via `tests/factories.ts`; auth mocked with `vi.hoisted` + `vi.mock("@/lib/auth")`.

### Path Alias

`@/*` maps to `src/*` (configured in `tsconfig.json`).

### Design system

Being redesigned (2026-10-29) — the old written spec was removed; colour tokens in `src/app/globals.css` remain until the new palette replaces them. Still reuse the shared components (`Button`, `Field`, `EmptyState`, `Skeleton`, `StatusTag`…) rather than hand-rolling one.

**Kiwi mascot**: `KiwiMascot` (`src/components/KiwiMascot.tsx`, `pose="wave" | "dance" | …`) draws the full-colour kiwi from `public/images/kiwi/` (sources in `design/kiwi/svg/`, open its `index.html` to see all 18 poses). It is an illustration only — the logo stays the one-colour `KiwiLogo`. `EmptyState` takes a `pose` (`page` and `filtered` kinds); pick one that fits what is missing.

### Mobile-First, but not 480px-only

Mobile-first, but the **teacher-facing app goes full-width with a sidebar on desktop** — both the nav shell (sidebar / BottomNav in `app/(main)/layout.tsx`) and the content switch at `lg:`. `max-w-[480px]` now only applies to the student-facing entry points (LIFF, on-site QR check-in) and to `Drawer`.

⚠️ Five mobile/desktop divergence mechanisms coexist (one of them has already cost a bug); which one a screen may use is now a written rule, not a judgment call. **Read [`docs/ui-responsive.md`](docs/ui-responsive.md) before adding a desktop layout to any screen** — it states the rule (one 1024px size class, logic in hooks, `variant` props over parallel trees, four adaptive primitives), and records the deliberate trade-offs so they don't get re-litigated.
