# Googoocard 系統架構

> 最後更新：2026-08-28（教室生命週期：離開／封存／移除成員）

Next.js 15 App Router 全端應用，管理舞蹈教室的課程、學生、點名與課卡收入。
Mobile-first，但**老師後台在桌面是滿版 + 側邊欄**，版型模式切在 `lg:`；`max-w-[480px]` 只剩學生端（LIFF、現場 QR）與 Drawer。版型該用哪種機制、以及待收斂的分岔，見 [`ui-responsive.md`](ui-responsive.md)。

## 技術棧

| 層 | 技術 |
|---|---|
| 前端 | React 19、Redux Toolkit + RTK Query、Tailwind CSS v4、Radix UI |
| 後端 | Next.js API Routes、Prisma 6、PostgreSQL（production 在 AWS RDS） |
| 認證 | JWT 存 httpOnly cookie，30 天效期、剩兩週自動續期（`src/lib/auth.ts`） |
| 測試 | Vitest（單元 + 整合，見[測試](#測試)） |

## 核心資料模型

```
Classroom（頂層容器，所有實體都屬於一間教室）
├── Student ──┬── StudentCard（學生持有的課卡實例：remainingSessions / expiredAt /
│             │                note / origin / convertedToId / transferredToId → 見「課卡轉換」「課卡轉讓」）
│             ├── StudentDanceQualification（學生 × 舞種 + 已完成階級 level，可買/用複習卡）
│             ├── StudentTag ── Tag（自由標籤；"Needs Renewal" 為系統自動維護）
│             └── Event（學生事件日誌：簽到、買卡、課卡用完）
├── DanceStyle（教室自訂舞種：name / color 色盤 key / hasLevels 分階 / sortOrder / archivedAt）
├── Card（課卡種類：價格/堂數；isPracticeCard + danceStyleId 定義複習卡）
├── Teacher（教室內的老師實體，不是 User：name / color 色盤 key / note / kind 老師・助教・都是 / archivedAt）
└── Lesson（danceStyleId + level 初/中/進階 + kind fixed/ongoing + status inProgress/finished）
    ├── LessonCard（此課程接受哪些課卡）
    ├── LessonTeacher
    ├── LessonPeriod（單堂時段；attendanceTakenAt 標記已點名）
    │   └── AttendanceRecord（學生 × 時段 ×（可選）StudentCard；建立扣堂、移除退堂）
    └── LessonStudent（首次點名時 upsert 的修課關係）
```

要點：

- `Lesson.status` 由 `refreshLesson()`（`src/service/lesson.ts`）在每次點名操作後重算。
- 舞種是**教室資料**（`DanceStyle`），不是 enum——見下節「舞種（DanceStyle）」。
- `Lesson.danceStyleId`、`StudentDanceQualification.danceStyleId` 必填。
- `Card.danceStyleId`：複習卡（`isPracticeCard=true`）必填；一般卡為 `null`（或當分類標籤用，不影響可用性）。
  重構前建立的複習卡可能是 `null`（legacy），系統各處 fallback 到課程的舞種。

## 舞種（DanceStyle）

2026-10 起取代寫死的 `enum DanceType`（expand → contract 兩段 migration：`20261009120000_dance_styles` 建表回填、`20261010090000_dance_styles_contract` 移除 enum）。

- 每間教室在 **`/dance-styles`** 管理自己的舞種：新增、改名（同教室不可重名，`@@unique([classroomId, name])` → 409）、色盤選色、「分階」開關、上下排序、封存／還原。**新教室清單是空的**，開課／建立複習卡時會引導過去。
- **只封存不刪除**（沒有 DELETE API）：封存的舞種不出現在選單，但舊課、舊卡、學生資格照常顯示。
- API：`GET/POST /api/dance-styles`、`PATCH /api/dance-styles/[id]`（含 `archived: boolean`）、`PUT /api/dance-styles/order`（`ids` 必須剛好是該教室全部舞種，含封存，一次重寫所有 `sortOrder`）。寫入其他資源時用 `findDanceStyleInClassroom()`／`requireDanceStyleInClassroom()`（`src/lib/authz.ts`，後者直接丟 400）驗證，別教室或不存在 → 400 `DANCE_STYLE_NOT_FOUND`；缺 → 400 `DANCE_STYLE_REQUIRED`。
- 回應裡的舞種一律是 `DanceStyleSummary = { id, name, color, hasLevels }`，用 `danceStyleSummarySelect`（`src/lib/danceStyles.ts`）select，不要 `danceStyle: true`。
- 顏色：`color` 存色盤 key（`DANCE_STYLE_COLORS`），對應的 Tailwind class 寫死在 `src/lib/danceStyleColors.ts`（`danceStyleMeta(style)`），因為 Tailwind 只認得靜態 class。
- 前端：老師端用 `useDanceStyles()`（`styles` = 未封存、`byId` = 全部）；LIFF、QR 看板、公開學生頁讀 API 回應裡附帶的 `danceStyle`（它們沒有老師 session）。

## 老師頁（2026-10，2026-11 列表瘦身）

`/teachers` 是總覽（`GET /api/teachers/overview`，不帶月份）、`/teachers/[id]` 是詳情（`GET /api/teachers/[id]?month=`），
彙總都在 `src/service/teachers.ts`，純計算在 `src/lib/teacherStats.ts`（有單元測試）。`GET /api/teachers` 維持輕量清單給開課的老師選單用。

- **列表是條列式**（2026-11-11，`TeacherRow`；2026-12 加分部分區與分到多少，見下）：一列一位老師——老師（分部）、下一堂、進行中幾門、帳號；按一下就地展開看教的／協助的進行中課程（各自「週四 20:30」，取第一堂 `firstStart`），再「看細節」。手機只留名字＋下一堂。
- **細節頁分五個分頁**（`?tab=`，預設薪資）：薪資（見下）、課程（進行中／已結束／協助）、時段（某個月的時段與點名狀態）、數字（月統計＋近 6 個月＋常來的學生）、資料（名字、頭像、身分、分部、帳號、備註，編輯／封存／刪除在這裡）。頂端只留頭像、名字、一行摘要。
- **薪資**（2026-12，使用者每週二下課要算該付老師／助教多少）：`GET /api/teachers/[id]/pay?month=`（`src/service/teacherPay.ts`）。錢**只從課程的分潤規則來**（`Lesson.revenueSplit` 裡 `teacherId` 是這個人的那幾步，`teacherShare()`，`src/lib/teacherPay.ts`），只算已點名的堂；每堂收入走 `periodIncomes()`（`src/service/lessonStats.ts`，跟這一期頁同一支、先取整再分），所以跟課程頁「每一堂分到多少」同一個數。畫面是一天一張單（每堂：幾人到、這堂收入、「總收入 × 1/3（33%）」、分到多少），「截圖用」開白底全螢幕給對帳。他教／協助、這個月上過卻沒算到他的課（沒設分潤，或規則裡沒有他）列在最下面，**不猜數字**。
- **列表依分部分區＋這個月分到**（2026-12，1A）：教室有兩個以上分部時，依分部分區（`groupByRegion()`，`teacherLessons.ts`）——老師「資料」設的分部優先，沒設就用他進行中教／協助的課的分部，兩個以上另成「台南＋高雄」一區，都沒有放最後「還沒設分部」。每列右邊是這個月分到的錢（`monthPay`，`monthlyPayByTeacher()`）；分潤沒有他的寫「還沒設分潤」。**小幫手（`kind = ASSISTANT`）也列在老師頁**（要看該付他們多少），只有 `NONE` 不列。
- **總覽只回答三件事**：這位老師教哪些進行中的課（`activeLessons`）、上課中／下一堂（`nextPeriod`，`ongoing` = 現在正在上）、屬於哪些分部。排序：下一堂越近越前面。統計卡、月份切換、每卡三個數字、近 6 個月長條圖都刻意拿掉了（2026-11-10）——每月數字只留在詳情頁。
- **分部**（`Teacher.locations`，多對多 `_LocationToTeacher`）是**純標示**：不限制排課、不影響金流，也不從課程推導。寫入用 `locationIds`（整份取代），以 `requireLocationsInClassroom()` 驗證（400 `LOCATION_NOT_FOUND`）。
- **頭像只選顏色**（2026-11-26）：`TeacherAvatar` 一律是代表色的淡底圓形＋名字第一個字（`danceStyleTones(color).chip`）。自選圖示已移除：`Teacher.icon` 欄位還留在資料庫但不再讀寫（API 收到 `icon` 會直接丟掉），`teacherIcons.tsx`／`TEACHER_ICONS` 已刪。表單色票只給 `TEACHER_COLOR_PRESETS`（9 色，沒有橘／紅和幾乎撞色的那幾個）；舊鍵仍然有效，已經是橘／紅的老師維持原色。列表每一列直接列出教的課與協助的課（各最多 3 堂），不再就地展開。
- **只算已點名的時段**（`attendanceTakenAt` 有值）——跟收入頁同一條規則。學生自助簽到在老師定案前不算；時段結束了還沒點名的算「待點名」。月份以台北時間切。
- 一堂課有兩位老師時，**兩位都各算一堂**。
- 老師「教的舞種」**從老師教過的課推導**，不存資料表——不用維護，也不會跟實際排課不一致。
- 代表色用 `TEACHER_COLORS` = 舞種的 10 個色盤 key ＋ 8 個只給老師的冷色（`EXTRA_PALETTE_COLORS`，`src/lib/danceStyles.ts`）；舞種仍只能選原本 10 個。新老師預設取第一個沒被在職老師用掉的顏色（`firstFreeTeacherColor`，只從原本 10 個挑）。
- **刪除只限沒教過課的老師**（409 `TEACHER_HAS_LESSONS`），其他一律封存。封存的老師不出現在開課選單，但已經掛著這位老師的課照常顯示。
- 開課 / 改課的 `teacherIds` 會驗證都是本教室的老師（400 `TEACHER_NOT_FOUND`），封存的也算數。
- 數字會被別處的點名改變，而點名的 mutation 不會 invalidate `Teacher` tag，所以兩頁的 query 都用 `refetchOnMountOrArgChange`。
- **「協助」另外列**：這個人當課程小幫手的課（`assistedLessons`，見下一節）在列表展開處與詳情頁「課程」分頁的「協助」列出（列表只列進行中的），**不進** `activeLessons`／`lessons`／`lessonCount`／`nextPeriod`／每月數字。協助過課的人一樣不能刪（409 `TEACHER_HAS_LESSONS`）。

## 課程小幫手（`LessonAssistant`，2026-11）

一門課除了教課的老師（`LessonTeacher`），還可以掛幾位**小幫手**——整門課一份，不分時段。

- **資料**：`LessonAssistant(lessonId, teacherId)`，`Lesson.assistants`／`Teacher.assistedLessons`。小幫手也是教室的 `Teacher`（任何 `kind` 都能選，選單把 `ASSISTANT`／`BOTH` 排前面——`assistantsFirst()`，`src/lib/teachers.ts`）；同一個人可以教 A 課、協助 B 課。`LessonTeacher` 與所有既有的 `teachers` 查詢都沒動，所以教課統計不受影響。
- **寫入**：`POST /api/lessons`、`PUT /api/lessons/[id]` 收選填的 `assistantIds: number[]`，由 `resolveAssistantIds()`（`src/service/lessonAssistants.ts`）驗證：都要是本教室的老師（400 `ASSISTANT_NOT_FOUND`，封存的也算）、不能同時在 `teacherIds` 裡（400 `ASSISTANT_IS_TEACHER`）。PUT 有送就整份取代；**沒送 = 不動**（舊 client 不會把小幫手洗掉），只把這次變成老師的人從小幫手拿掉。
- **讀取**：課程清單、課程詳情、`GET /api/lessons/agenda`、`GET /api/me/lessons` 的課程都多一個 `assistants: TeacherSummary[]`（跟 `teachers` 同形狀，`teacherSummarySelect`）。
- **「我的課」＝我教的＋我協助的**：`getLessonAgenda()` 的 `myUpcoming` 與 `getMyUpcomingPeriods()` 都用 `OR: [teachers, assistants]` 比對 `myTeacherId`。
- **畫面**：課程設定「細節」分頁與新增課程表單的「小幫手」多選（`newLesson/AssistantSelect.tsx`，已選成老師的人不列出；把人選成老師會自動從小幫手拿掉）；課程頁標題列寫「Sean · 小幫手 丁丁」（`lessonPeopleLabel()`）。「複製開新期」的 `LessonCloneSource.assistantIds` 會帶進新課。
- `GET /api/lessons/agenda` 同時改成回**往後 7 天內開始的每一個時段**（原本只取 10 堂），每堂課多帶 `location`。

## 複習卡資格系統

**目的**：複習卡較便宜，只有完成某舞種初階的學生可購買/使用；
同時避免符合資格的學生在複習課誤用較貴的一般卡。

### 階級（2026-10 起）

有些舞種分初階／中階／進階班（例：Hustle），複習卡只有一種，但只能複習「自己已完成的階級以內」：

- `StudentDanceQualification.level` = 該舞種**已完成**的最高階級（1 初階、2 中階、3 進階）。
- `Lesson.level` = 這堂課教的階級，建課/編輯時手動選，預設 1。
- **用**複習卡：`學生 level ≥ 課程 level`。已完成中階（正在上進階）→ 可複習初階、中階；已完成初階 → 只能複習初階。
- **買**複習卡：學生頁 / LIFF（無課程）只要 level ≥ 1；課程內買卡（帶 `lessonId`）視為買來複習這堂，需達課程 level。
- 階級定義集中在 `src/lib/danceLevels.ts`（全舞種共用 3 階）。
- **只有 `DanceStyle.hasLevels` 開啟的舞種才分階**：關閉時課程與資格的 `level` 一律視為 1（資料保留，`requiredLevelFor()` 決定），UI 也不顯示階級選擇、星章與角標。
- 編輯學生：每個舞種一列分段按鈕——分階舞種 `未完成｜初階｜中階｜進階`，不分階 `未完成｜已完成`（選「已完成」不會把既有高階級降回 1）。學生列表徽章在分階且 level ≥ 2 時右上角掛數字。
- API：學生回應同時有 `danceQualifications: number[]`（舞種 id，徽章/篩選用）與 `danceLevels: { [danceStyleId]: level }`（資格判斷用）；`PATCH /api/students/[id]` 收 `danceLevels`，舊的 `danceQualifications` 陣列仍接受：新增的舞種為初階，已存在的舞種**保留原階級**（避免舊分頁把中階學生降回初階）。

### 單一真相：`src/domains/qualification/index.ts`

純函式模組（不 import prisma），**前後端共用**，所有資格判斷都必須走這裡：

| 函式 | 用途 |
|---|---|
| `isQualified(levels, danceStyleId, requiredLevel = 1)` | 學生該舞種已完成階級是否 ≥ requiredLevel |
| `toDanceLevels(rows)` | prisma 資格列 → `DanceLevels` map（server 共用） |
| `requiredDanceStyleFor(card, lesson?)` | 複習卡所需舞種 = `card.danceStyleId ?? lesson.danceStyleId ?? null` |
| `requiredLevelFor(lesson)` | `lesson.danceStyle.hasLevels ? lesson.level : 1` |
| `canUseCard(card, levels, lesson)` | 點名/扣堂情境（一定有課程上下文，需達課程階級） |
| `canBuyCard(card, levels, lesson?)` | 購買情境；失敗回 `NOT_QUALIFIED` 或 `UNKNOWN_DANCE_TYPE` |
| `cardMatchesLesson(card, lessonDanceStyleId)` | 複習卡能否掛到課程（null = legacy 通用，可掛任何課程） |

`lesson` 參數是 `QualifyingLesson = { danceStyleId, level, danceStyle: { hasLevels } }`。

### 新增舞種

不需要改程式：教室在 `/dance-styles` 新增即可。資格授予、買卡驗證、點名優先、UI 徽章與篩選全部由資料驅動。

### 驗證矩陣

| 情境 | 行為 | 位置 |
|---|---|---|
| 不符資格買複習卡 | **硬擋**：API 403 `STUDENT_NOT_QUALIFIED` + UI disable | `api/students/[id]/student-cards` POST、`BuyCard.tsx`、`BuyAndUseForm.tsx` |
| legacy 複習卡（無舞種）在學生頁購買 | 擋：API 422 `CARD_MISSING_DANCE_TYPE`（無課程上下文無法驗證）；課程內買卡帶 `lessonId` 則用課程舞種驗證 | 同上 |
| 符合資格者在複習課買/用一般卡 | **軟擋**：UI 預設鎖定一般卡，老師可點「手動切換覆蓋」放行 | `BuyAndUseForm.tsx`、`ChooseCardForm.tsx` |
| 課程掛上舞種不符的複習卡 | 擋：API 400 `PRACTICE_CARD_DANCE_TYPE_MISMATCH`（含卡名）+ UI 選單過濾 | `api/lessons` POST/PUT、`CardSelect.tsx` |
| 建/改複習卡未填舞種 | 擋：API 400 `PRACTICE_CARD_REQUIRES_DANCE_TYPE` + UI 必填驗證 | `api/cards` POST/PATCH、`cards/CardForm/useCardForm.ts` |
| 階級不足用複習卡（例：已完成初階，上中階課） | 點名不自動扣複習卡（`not_qualified`，UI 顯示「未具備中階複習資格」）；課程內買複習卡同樣硬擋 | `attendance.service.ts`、attendance route、`BuyAndUseForm.tsx`、`BuyCardDrawer.tsx` |
| 手動消耗任意卡（consume） | **不擋**——老師永遠可手動消耗，確保 legacy/特殊情況可處理 | consume route |

## 點名流程

入口：`src/app/api/lessons/[id]/periods/[periodId]/attendance/route.ts`
邏輯：`src/domains/attendance/attendance.service.ts`

`Teacher.kind`（`TEACHER` 只教課／`ASSISTANT` 只當助教／`BOTH` 都是，`src/lib/teachers.ts` 的 `canTeach`）：只當助教的，開課的老師選單不列出。新增的老師預設只教課；加這欄的 migration 把原有的老師都設成「都是」。（點名頁「今天的助教」2026-11-01 隨水庫一起移除。）

### 自動選卡（POST/PUT 點名時，`selectStudentCard`）

1. **複習卡優先**：課程掛有複習卡、且學生具該卡所需舞種資格 → 強制從學生的可用複習卡中選（多張時自動挑推薦的那張）。在這之前還有一條：手上有這堂課體驗卡的人優先扣體驗卡（見「體驗課」）
2. 否則過濾出學生「可用」的卡（`canUseCard`，不符資格的複習卡被排除）——**恰好一張**才自動選，多張不選（留待人工）
3. 推薦排序：剩餘堂數最少 → 到期日最早 → id 最小（引擎的 `sortRecommended`；GET 分類用 route 裡同規則的 `getRecommendedStudentCard`）
4. 選中的卡 `remainingSessions -1`；移除點名時 `+1` 退回

### 點名頁與完成頁的畫面（2026-11 重設計）

- **點名頁每列第二行「進階6堂 · 扣完剩 3 堂」來自伺服器**：`GET /api/lessons/[id]/periods/[periodId]/card-preview`
  （`src/service/attendancePreview.ts`，唯讀）直接用引擎的 `fetchStudentsWithValidCards` ＋ `cardOptionsFor`，
  回 `auto`（會扣這張、扣完剩幾堂）／`choose`（多張待選，畫面寫「點完再選」不寫數字）／`covered`
  （這個時段已經扣過，例如自助簽到）／`none`。**前端不要自己算**——扣哪張卡是送出當下伺服器決定的，
  另寫一份遲早跟引擎分岔，顯示錯的剩餘堂數比不顯示更糟。`tests/api/attendance-card-preview.test.ts`
  的核心斷言就是「預覽說扣哪張，`takeAttendance` 就真的扣到那張」。名冊與已有紀錄的人一律會算，
  名冊外這次勾的人由前端帶 `?studentIds=`。
- **送出前只能買卡，不能選卡**：勾了卻沒卡的列換成珊瑚橘、第二行寫「沒卡 · 可以先點名再補」、多一顆「買卡」（`BuyCardDrawer`，買完引擎自然挑到那張）。
  送出前選卡要改 `takeAttendance` 的契約（現在只收 `studentIds`），等於動 reconcile，刻意不做；多張卡的照舊在完成頁
  `PendingStudents` 選。`reconcileAndFinalize`、`CheckPeriod` 的送出前重抓合併這一輪一行都沒改。
- **手機頁首** `AttendanceHeader`：課名、日期、「5 / 8 人到了」＋進度條（`attendanceProgress()`，分母是名冊 ∪ 已勾，
  勾名冊外的人不會變成 9 / 8）。「這不是今天的課」警示抽成 `NotTodayWarning`，新頁首下面照樣出現。桌面外殼不變。
- **完成頁**（`CheckPeriodSuccess`）：手機是綠色頁首＋奇異鳥，剛送出且沒人缺席寫「全員到齊！」
  （`summaryHeadline()`），並寫「比上一堂多 N 人」（`headcountDeltaLabel()`——上一堂不一定是上週，所以不寫上週）。
  這堂把卡扣到 0 的人列在「下課前可以提醒續卡」（`renewalCandidates()`，只在最近點名的那一堂出現，
  因為剩餘堂數是卡現在的數字），當場可買卡。頁尾多「下一堂 HH:mm 點名」（今天還有課時）與「回今天」。
  待處理格與 `PendingStudents` 照舊——兩個推播的落點就是這一頁。

### 點名＋下課結帳（2026-12，每日營運改版 S2）

上面那一節的畫面有一部分被這次改掉，以這一節為準。

- **點名頁**（`PeriodAttendanceForm`）：最上面多一區「學生自己簽到的 N · 已幫你勾好」；每列第二行改成
  「進階6堂 · 剩 4 → 3」（`sessionsLine()`，`src/hooks/attendanceFlow.ts`；數字照舊來自 `card-preview`，前端不自己算）。
  - **多張卡不再留到完成頁**：預設就是引擎推薦的第一張（剩最少→最早到期），列上寫「用 #A0414 · 剩 4 → 3」＋「換一張」，
    送出時一律帶 `cardChoices`（`cardChoicesPayload()`，`src/hooks/attendanceRows.ts`）。
  - **勾了沒卡的人當場決定**：列下展開「賣他一張卡／單堂 $X（每個方案一顆）／先記著」（`PayPicker`）。
    選單堂的在點名寫入**之後**逐人記一筆未付的 `DropInCharge`（`useChargeDropIns`；失敗只 toast，人已經點到了，
    在結帳頁「還沒決定怎麼付」補選）。「先記著」＝照舊留一筆沒綁卡的出席。
  - 底部兩行「已勾 N 人」＋「下課要收 $X · N 人沒卡」（`dueAtCheckout()`），按鈕「完成，去結帳」。
- **下課結帳頁**＝原本的點名完成頁（`CheckPeriodSuccess`，網址不變，推播 `CHECKOUT` 的落點不變），由上到下：
  1. **要收的錢**（`CheckoutDues`，`duesOf()`）：這堂來的人裡未付的課卡／單堂／整期，一人一列，
     「收現金／收轉帳」直接呼叫各自的 confirm-payment（收款人 = 按的人）；「下次再收」只是把那列收起來，錢仍是未付。
     只列**這一堂**的出席連到的欠款，他別堂課欠的不在這裡。電腦版 `PeriodRecordSheet` 也有這一區。
  2. **還沒決定怎麼付**（`PendingStudents`，選了「先記著」的人）。
  3. **該續卡了**（`RenewalNudge`，`renewalCandidates()`）：這堂扣完剩 0 或 1 堂，當場「賣卡」。只在最近點名的那一堂出現。
  4. 常來這次沒來 → 來上課的人（`PeriodRecordList` 的 `parts`）→ 這天現場收的錢（`DayCollections`）。
  沒有東西要結、也不是剛送出時，標題是日期（回頭看單堂紀錄）。
- **小幫手簡版**（`AssistantDone`，role `assistant`）：「點名完成 · N 人到了」＋每人「自己簽到／你勾的」＋
  「剩下的交給 X 老師：N 個人要付錢、N 個人沒卡」。**只是畫面比較簡單，權限沒有變**——`?full=1`（「看結帳」）就是完整頁。
- **補一個人**（`AddLatecomerDrawer`，`latecomerPayOptions()`）：點完名才發現漏了人。選人（先列常來這次沒來的）→
  「這堂怎麼付」→ 走 `updateAttendance`（既有名單＋這一位，名單為準所以其他人原封不動；`leaveStudentIds` 省略＝請假不動）。
  引擎會自動扣卡的人（恰好一張能用）**不給單堂**——補進去那一刻卡就扣了，單堂 API 會回 `ALREADY_RESOLVED`。
- **補點名一堂接一堂**（`attendanceQueue.ts`）：今天頁「N 堂還沒點名」兩堂以上時帶 `?queue=<lessonId>:<periodId>,…`，
  點名頁 → 結帳頁 → 下一堂一路帶著；頁首寫「補點名 2 / 4」，結帳頁底部「結帳完成 · 補下一堂（3 / 4）」。
  狀態只在網址裡，沒有存任何東西。

### 未解決案例分類（GET，`findUncheckedType`）

點名後 `studentCardId` 為 null 的紀錄會被分類成 `uncheckedType`，由
`PendingStudents.tsx` 顯示並提供人工處理（選卡使用 / 買卡並使用）：

| uncheckedType | 意義 |
|---|---|
| `no_card` | 沒有任何符合課程的課卡 |
| `no_practice_card` | 符合資格但沒有複習卡（防止誤扣一般卡） |
| `multiple_cards` | 多張可用卡，回 `recommendedStudentCardId`；若因複習卡優先，`reason: "PRACTICE_PRIORITY"` |
| `not_checked` | 恰好一張可用卡，等確認 |
| `not_qualified` | 唯一的卡是複習卡但不符資格（含舞種不符的 legacy 掛卡） |

### 老師會被帶到哪一個時段（點名 CTA）

`summarizeLessonPeriods()`（`src/service/lesson.ts`）回的 `dueForAttendancePeriodId`
就是課程卡片上「點名」按鈕要開的時段：**當天的未點名時段優先**，沒有才 fallback 到
最早的未點名。歷史上它單純取最早的未點名，於是任何一個沒點到的舊時段（停課、忘記點）
都會把後續每次點名靜靜帶到錯的日期，而且會一路累積——production 已因此錯位兩週
（見 `docs/roadmap.md` P2-2）。backlog 不會被藏起來：`dueForAttendanceCount` 照舊顯示
「N 堂待點名」，`dueForAttendanceIsBacklog` 讓 `TimeSlotCard` 把日期標出來，
`PeriodInfo.tsx` 則在點名頁對「不是今天的時段」整塊轉成警示色。

時段本身可以改期：`PATCH /api/lessons/[id]/periods/[periodId]`（UI 在時段列表的
「修改時間」）。**出席紀錄是跟著時段走的**——`AttendanceRecord` 以 id 指向
`LessonPeriod`，所以改期不動紀錄也不動課卡，已點名的時段一樣能改。停課改期因此不必
刪掉時段重建（那會連同出席一起丟掉）。

## 今天頁（`/today`，2026-11 重設計第一階段）

登入後的落地頁（`HOME_PATH`，`src/features/nav/navConfig.ts`；首頁 redirect、onboarding、切換教室、離開教室都帶到這裡），導覽第一格「今天」。目的是一打開就回答「我是誰、我在哪、現在要做什麼」，而不是先看到整份課程目錄。

- **畫面**：`src/features/today/TodayScreen.tsx`，唯一的 hook 是 `useToday.ts`，純推導在 `today.ts`（有單元測試）。手機與桌面同一棵樹（`docs/ui-responsive.md` L1）：手機是綠色頁首（教室切換＋鈴鐺）壓著主角卡，桌面把同一份內容排成兩欄，教室切換與鈴鐺在側欄所以頁首那一排 `lg:hidden`。
- **頁首**：問候語（依瀏覽器時刻）＋名字、角色（`roleLabel`）、「今天教 N 堂」（`GET /api/me/lessons`，上完的也算；沒連老師資料的成員不顯示）、下一堂課的分部（資料裡沒有「這個人屬於哪個分部」，所以用主角那堂的；沒課就不顯示）。日期與問候語**掛上之後才算**——伺服器在 UTC，SSR 算出來會跟台北差一天。
- **主角卡**（`buildToday()`）：有自己的課（教的＋協助的）就只看自己的，沒有才看全教室。上課中還沒點名的 → 不然下一堂。**只有今天的課才給「開始點名」**，別天的只帶去課程頁（點錯日期在 production 出過兩次，見「老師會被帶到哪一個時段」）。資料同課程列表的 `GET /api/lessons/agenda`，這支為此多回 `selfCheckInCount`、`lesson.groupId`、`lesson.termNumber`（第幾期，伺服器照 `termNumbers()` 同一套排法算——今天頁不該為了期數去撈全教室的課）。
- **這堂的準備**（2026-11-26，`prepParts()`）：主角卡右邊那行寫「整期 6 · 預計會來 3 · 體驗 2 · 已自助簽到 4」，只列有數字的，全是 0 才退回「名單 N 位學生」。`GET /api/lessons/agenda` 的時段為此多回 `bookingCount`（`PeriodBooking`）、`enrolledCount`（`LessonEnrollment`）、`trialCount`（體驗名單上已登記還沒上的，同 `getTrialRoster()` 的 registered）。
- **誰看到什麼**（2026-12-23，每日營運改版 S4，設計稿 Role1–3；取代 2026-11-26「照今天要做的事疊區塊」那一版）：照身分排，`todayRole()`——負責人／管理員＝`admin`、小幫手＝`assistant`、其餘＝`teacher`。**權限沒有變**（小幫手別頁照樣看得到金額），只是今天頁不放。待處理只抓一個範圍：管理員 `scope=all`，其他人 `scope=mine`。

  | 區塊 | 管理員 | 老師 | 小幫手 | 內容 |
  |---|---|---|---|---|
  | 主角卡 | ✓ | ✓ | ✓ | 今天的課：「點名（N 人已簽到）」；別天的課：「登記會來的人」（`PeriodBookingDrawer`，登記這一堂的預計會來）＋「看這門課」。老師／管理員多一段「$X · N 人下課要付」（`periodDue()`：那堂的未付單堂、在那堂扣過的未付卡、那門課的未付整期） |
  | 錢收齊了嗎／要收的錢 | ✓ | ✓ | — | `moneyRows()`：收款頁的兩組（`unpaidGroups()`）各濃縮成一列「今天下課要收」「之前欠的 · N 人 · 最久 N 天」，整列去 `/payments`。**今天頁不再就地開確認收款抽屜** |
  | 今天的課（全教室） | ✓ | — | — | `view.allToday` 每一堂與點名狀態 |
  | 還要處理 | 全教室 | 我的課 | 只有補點名 | 「N 堂還沒點名」→ 補點名 queue；「N 筆上了課沒扣卡」→ `/payments/bind-cards`；「已經沒卡」原地展開；體驗後沒買卡／可能重複／LINE 認領仍開鈴鐺。未付款那一列不在這裡（錢用上一區講） |
  | 這個月 | 收到 $X → `/payments?tab=confirmed`（`GET /api/payments/confirmed`） | 我的薪資 $X → `/teachers/[id]?tab=pay`（`GET /api/income/month` ＋ `payRows()` 挑自己那列，只算點過名的；這個月還沒有就不顯示） | — | |
  | 常用 | ✓ | ✓ | — | 新增學生（`/students?new=1`，`NewStudent` 看到就直接開表單）、收款、開新課、月曆（`/lessons?view=month`） |

  舊的「下課要收的錢」逐筆清單（`collectToday()`、`collectFirst`）、「全教室」「追蹤」兩區都拿掉了。頁尾一行說明：老師「只列你教的課…」、小幫手「點完名就沒事了…」。桌面兩欄：左邊要動手的（錢、還要處理），右邊看的（今天的課、這個月、常用）。
- **管理員自己接下來沒課**：`buildToday(…, wholeClassroom = true)` 把主角改成全教室的下一堂（以前自己只剩沒點名的舊課時會寫「7 天內沒有要上的課」，其實隔天教室有課）。
- **一週課表條**（設計稿 Ops1，`weekStrip()`）：今天（照目前範圍）沒課時，主角卡上方一條週日到週六每天幾堂，`GET /api/lessons/week`；管理員看全教室，其他人只算自己的課。整條連到課程列表。
- **剛簽到**（設計稿 Ops2，`recentCheckIns()`）：主角那堂上課中、還沒點名時，列最近用 LINE 自己簽到的 3 位（怎麼付、未付多少、幾點）。出席 `GET …/attendance` 為此多回 `checkedInAt`（＝`AttendanceRecord.createdAt`）。小幫手不顯示「未付 $X」。
- **平常有課、今天還沒開**（2026-12-20，`UsualLessonCard.tsx`，`GET /api/lessons/usual-today`）：主角卡上方一張淡黃卡，每堂「開這堂」→ Drawer（時間、分部、老師小幫手、收的卡都照上次；「只開今天這堂／之後每週X都開」）→「開課，開始點名」開完直接到點名頁。兩堂以上多「N 堂都開」（只開今天、不跳頁）；「今天不上課」先確認，再建停課 `ScheduleEvent`（同舞種＋分部併一筆，標題寫課名——學生在 LINE 課表會看到）。管理員看全教室，其他人只看自己教的、當小幫手的課。有這張卡時，空的「接下來沒有排課」主角卡不顯示。規則見下面「一鍵照上次開課」。
- **待處理的每一列**（`todoRows()`）：一種一列、帶 `tab`（要處理／提醒）；除了上表另有去處的，點下去 `openTodoBell({ scope, tab })`（`src/features/TodoBell.tsx`）發一個 window 事件，畫面上看得到的那顆鈴鐺打開並停在同一個範圍（側欄與手機頁首各掛一顆，用 `offsetParent` 分辨）。App 裡鈴鐺是隱藏的，沒人接就 `postMessage('app:todos')` 交給原生待處理頁（原生頁是全教室）。
- **「最近上過」已移除**（2026-11-26，使用者：從來不看）：`GET /api/lessons/recent`、`src/service/recentPeriods.ts` 一起刪掉；點名紀錄從課程頁進。
- **導向守門**：以前寫在 `Navbar` 裡的「沒登入 → `/login`、沒教室 → `/onboarding`」抽成 `src/hooks/useClassroomGuard.ts`，今天頁不掛 `Navbar` 也一樣有。
- **其他教室今天**（2026-12-24，`OtherClassroomsLine`，`GET /api/me/other-classrooms`）：問候語下面一行「其他教室今天：Hustle 19:30 Zouk」，點了切過去。自己管理的教室看全部的課，其他只看自己教的／協助的；沒有就不顯示。App 裡只寫不能點（切換在原生頁）。
- **品牌層**：`globals.css` 多一組 `accent-*`（奇異鳥的珊瑚橘）＝「現在／今天／要注意」；`accent-500` 只當底色，文字用 900/950 配 50/100。課的色塊是 `src/components/DanceStyleTile.tsx`（舞種色＋`seriesInitials()` 的兩個字母）。
- **奇異鳥插圖**（`KiwiMascot`，全彩、18 個姿勢）：姿勢跟著狀態走，不是裝飾——今天頁頁首今天有課 `wave`／沒課 `sit`（站在珊瑚橘圓底上）、沒排課的卡 `sleep`；這一期頁醒目的那張卡今天 `dance`／忘記點 `surprised`／還沒到 `stand`；點名完成頁全員到齊 `jump`／有人缺席 `happy`／回頭看紀錄 `proud`。單色的 `KiwiLogo` 只留給 logo。

## 課程型態與「進行中 / 已結束」（2026-10）

`Lesson.status` 只由 `deriveLessonStatus()`（`src/lib/lessonKind.ts`）決定，`refreshLesson()`
在每次點名、增刪改時段、改設定、結束/重開後重寫它：

| 條件 | status |
|---|---|
| `endedAt` 有值（老師手動結束） | `finished`，不論型態 |
| `kind = "ongoing"`（持續開課） | 永遠 `inProgress` |
| `kind = "fixed"`（固定期數，預設） | 全部時段點完 → `finished`，否則 `inProgress`（原本的行為） |

為什麼：有的教室一期先排好 5 堂（點完就該結束），有的教室一門課每週一直往下加
（沒有結束日）。後者在舊規則下每點完一堂就掉進「已結束」，老師得去那裡找課再開時段。

- **結束 / 重開**：`POST` / `DELETE /api/lessons/[id]/end`（課程設定頁、「＋下一堂」對話框）。
  替手動結束的課**排新時段會自動重開**（`POST .../periods` 會清掉 `endedAt`）。
- **刪除課程**（2026-12-03，`src/service/lessonDeletion.ts`）：只給開錯的課用。課程設定的「刪除課程」一直顯示，
  按下去先問 `GET /api/lessons/[id]/deletion`：沒有出席、沒點過名、沒有整期報名就能刪，還沒上的時段與預計會來
  一起刪（確認框寫明幾堂、幾人）；否則列出要先處理什麼。`DELETE /api/lessons/[id]` 用同一套條件
  （409 `LESSON_IN_USE`）、整筆一個 transaction。刪單一時段遇到有出席紀錄 → 409 `PERIOD_HAS_ATTENDANCE`
  （學生自助簽到過、還沒點名的那堂：先點名再重置）。
- **一次排多堂**：`POST /api/lessons/[id]/periods` 接受 `{ startTime, endTime }` 或
  `{ periods: [...] }`（最多 12 筆）。
- **列表**（`features/lessons/`，2026-11 改版）：兩區。「接下來」（`AgendaList` + `useLessonAgenda` 的
  `agendaRows()`）＝還沒點名 → 上課中 → 未來 7 天的時段，一堂一列，補勾遲到是上課中那一列的按鈕。
  「所有課程」（`SeriesList` + `lessonSeries.ts`）依**課種**排：一個 `LessonGroup` 就是一個課種，
  底下每門課是一期，「第幾期」照開始日算、不存；沒歸課種的進行中課各自成列，已結束的集中到「未分類」。
  最上面的「我的課／全部」＋分部同時篩兩區，記在 localStorage（`useLessonScope`，key 帶 classroomId）。
  「開課中」沒篩分部時依分部分區（`sectionByLocation`），兩個分部都在開的課種兩區都列。
  **2026-11 重設計**：手機不再有「接下來」（搬到今天頁，桌面那張表留著，`useSizeClass` 只掛一棵）；
  課種一列在手機是一張卡（`DanceStyleTile` 色塊、今天有課的標籤、第幾期＋進度條 `ProgressSegments`）。
  **只有一期在開的課種，整列直接連到那一期**（`direct`），不用先展開再選期；其他期與課種動作
  （課種頁／開新一期／改名／刪除，手機多一個「排下一堂」）收在列尾的展開鈕。
- **這一期頁**（`/lessons/[id]` 的手機外殼，2026-11 重設計）：`TermHeader`（回課程、**期切換**——同課種各期的
  選單，看舊的期從這裡、三格統計、⋯ 裡是課程設定／開新一期／課種頁）＋「時段｜學生」兩個分頁；課程設定不再是分頁。
  時段是**由舊到新的時間軸**（`buildTimeline()`，`LessonDetail/termPage.ts`）：已點名的列出人數與這堂收入，
  醒目的那張卡是**今天還沒點名的那一堂**，沒有才是第一個還沒點名的（同 `dueForAttendancePeriodId` 的規則；今天的課是綠框＋奇異鳥），
  其他已經到了卻沒點名的列有「補點名」；課一長就以那張卡為中心收合（往前 3 堂、往後 4 堂）。
  底下「其他期」橫向一排（`PastTerms`）。兩個外殼共用 `useTermPage()`：三格統計（`termOverview()`）、
  每堂收入、同課種各期。收入來自 `GET /api/lessons/[id]/period-stats`（`src/service/lessonStats.ts`，
  只算已點名的時段、走 `periodRevenue()`；整期收入先加總再取整）。桌面外殼只多了頁首下那一排統計，
  時段欄月份分組：一律新到舊，最新的在最上面（2026-12-23 起固定期數也是；11-26 曾改成固定期數由舊到新，已撤回）。「分潤」分頁有規則時預設唯讀、按「編輯」才能改；「每一堂分到多少」的日期點了開那堂的點名紀錄（手機是一堂一張直式小卡，連到點名結果頁）。手機點名結果頁的「收入明細（截圖用）」（`PeriodShareSummary`）把這堂每個人怎麼付、算多少、怎麼分排成一個畫面，給夥伴對帳。**停課沒有紀錄**（就是改期或刪掉時段），畫面上不顯示。
- **課種頁**（`/lessons/groups/[id]`，`GroupDetail`）：共幾期、各分部各幾期、開課中／已停；每一期點開看
  上過課的學生（`GET /api/lesson-groups/[id]/students`，`LessonStudent`）。
- **翻新精靈**（`/lessons/organize`，`OrganizeWizard` + `seriesSuggest.ts`）：把改版前的課整理成課種，
  四步：課種歸類 → 每期分部 → 每期小幫手 → 確認，送 `POST /api/lesson-groups/organize` 一個 transaction 寫完。
  改版前的 `LessonGroup` 是時段班（「週日課程」）——名稱對不上底下任何一門課的課名就當舊群組（`isSeriesGroup`），
  拆開重排，搬空的舊群組刪掉；「週日班」不另外存，星期幾從第一堂算。課名正規化拿掉編號（`1. `）、括號、
  第 N 期、月份；括號裡的分部代號（`[KH]` → 高雄）當預設分部，沒有就用排序第一個分部。
  有舊課沒整理時課程頁會出提示（`unorganizedLessonCount`）。可以重跑：已是課種的群組原樣帶入。
- 新增課程時選型態；上次選的型態依教室記在 localStorage 當預設。
- **新增課程是步驟式**（`newLesson/index.tsx`，2026-11-11）：① 基本設定（課種、舞種／階級、型態、扣幾格，以及付費方式：課卡、單堂付費、報名整期——2026-11-24 搬到一起）② 細節（分部、老師、小幫手）③ 排課（按「新增時段」才打開時段表單，加入後收起，下次預設最後一堂的下一週）④ 預覽（每區一張卡＋「修改」，缺的標出來），預覽才建立。上方步驟列隨時能跳；「下一步」只擋這一步的錯（`ERROR_STEP`），建立時有錯就跳到第一個有錯的步驟。**課種必選**（`SeriesPicker`：現有課種或「＋ 新課種」當場建，同名就用現有的）；課名預設＝課種名稱，「這一期另取名稱」才另填。選現有課種時舞種／階級帶入它最新一期的。外觀是 Apple 設定頁風格的分組清單（`newLesson/grouped.tsx`、`groupedFields.tsx`：淺灰底白色群組、整列打勾、分段控制；2026-11-11 使用者挑的），只用在新增課程；課程設定抽屜仍用一般表單元件，分「基本設定／細節／課程狀態」。

## 報名整期（`LessonEnrollment`，2026-11）

課卡、單堂之外的第三種付費方式：**錢綁在這一期，不綁在出席**。邏輯在 `src/service/termEnrollment.ts`，純規則在 `src/lib/termEnrollment.ts`（前後端共用）。

- **開課時講好**：`Lesson.termPrice` ＋ `termSessions`（兩個一起有或一起 null，null = 不開放；`resolveTermInput()`）。每堂價 = price / sessions，例 $1,600 / 5 堂 = $320。只有 `kind = "fixed"` 的課能開（`TERM_REQUIRES_FIXED`）。開課步驟①「基本設定」（跟課卡、單堂放一起）、課程設定抽屜都有（`TermPriceField`）。
- **時段數不能超過堂數**（使用者決定，先禁止）：開課、`POST .../periods`、改設定都擋（`TERM_SESSIONS_EXCEEDED`）。停課就刪掉那堂、另外補排一堂——**不重新平均**，每堂價永遠一樣。**已有人報名就鎖住**整期價與堂數（含關掉整期，`TERM_LOCKED`；課程設定抽屜顯示「已有 N 人報名」不給改）——報名的堂數永遠 = 課程的，改了會回頭改每堂價。
- **一筆報名** = `LessonEnrollment(lessonId, studentId)`（unique）：`price` 預設抄課程的，可以個別改（舊生半價）；**`sessions` 一律 = 課程的堂數**（報了就是整期，不能個別改——2026-11-24 使用者決定；欄位留著給以後的插班）。改價（`PATCH`）在學生動態記一筆「整期改價 $A → $B」（已收款的加註「實收不變」，畫面也提醒）——改價會回頭改已點名那幾堂的收入。收款欄位同課卡（`isPaid`／`paymentMethod`／`paymentReference`／`paidByUserId`），沒付進待處理「整期未付」（`todos.unpaidEnrollments`，算進紅色數字），確認收款 `POST /api/lesson-enrollments/[id]/confirm-payment`（`ConfirmPaymentDrawer` 帶 `enrollmentId`）。
- **老師登記**（第一版只有這條路；學生自己報見最後的「第二版」。這一期頁「學生」分頁的整期名單，`TermRoster`）：`GET/POST /api/lessons/[id]/enrollments`、`PATCH/DELETE /api/lesson-enrollments/[id]`。**沒有插班**：第一堂上過才登記也一樣收整期、每一堂都照算（畫面黃字提醒；過去那幾堂的收入會在登記當下變多，使用者接受）。**晚登記會接手之前的出席**（`adoptEarlierAttendanceInTx()`，同一個 transaction）：涵蓋範圍內、報名前就有的出席改掛這筆報名——扣了卡的**退卡**（退 `sessionsUsed` 格、清掉過時的「課卡使用完畢」）、沒收款的單堂費**刪掉**、什麼都沒付的直接掛上；**已收款的單堂不動**（錢收了；要折抵就老師手動改價）。登記後 `refreshNeedsRenewalTag()`。取消報名只給「登記錯了」用——已有出席掛在這筆報名上就 409（`ENROLLMENT_IN_USE`）；中途不來就讓他一直是曠課，**不退費**。
- **涵蓋哪幾堂**：這門課照時間排的前 `sessions` 個時段（`enrollmentsCoveringPeriod()`）。點名引擎（`processStudentAttendance`）、自助簽到（`selfCheckIn`，結果 `status: "enrolled"`）、點名頁預覽（`CardPreview.kind = "enrolled"`）都先看這個：涵蓋的那堂一律掛 `AttendanceRecord.enrollmentId`、**不扣卡**（手上有課卡也一樣，整期優先），`requireCard` 也不擋。`UNRESOLVED_ATTENDANCE` 多了 `enrollmentId: null`，所以整期的出席不算「點名沒課卡」。整期的出席**不能改付單堂**（`chargeDropIn` → `ALREADY_RESOLVED`）；**手動綁卡（consume）照樣能綁**（永不阻擋），綁了就清掉 `enrollmentId`，這堂改成用卡付。
- **收入**：每個點過名的時段，涵蓋它的每筆報名各認列 price / sessions，**不管有沒有來**（`termShareForPeriod()` / `termRevenueByPeriod()`）。**例外：這位學生這堂已經用課卡或單堂付了**（老師手動 consume 綁卡、或報名前已收款的單堂）→ 那堂算課卡／單堂，整期讓出那一份（不移到別堂），所以不會重複算；`GET .../periods/[periodId]/term` 的 `enrolled[].paidOtherwise` 標出這些人，點名完成頁照同一條規則。加在 `periodRevenue()` 之外——收入頁（每日、每日列表、月營收依舞種）、這一期統計（`period-stats` 多回 `termRevenue`／`termEnrolledCount`）、點名完成頁全部一致；完成頁另外列「整期 N 人 × $X」「課卡」「單堂」三行。`GET .../attendance` 對整期紀錄回 `enrollment` 與每堂價當 `income`（前端算完成頁收入時不用它，改用 term 資訊算全員，因為沒來的人也算）。
- **請假／曠課**（只給整期學生）：只存請假（`PeriodLeave(enrollmentId, lessonPeriodId)`）；**曠課不存**＝報了整期、那堂點完名、沒出席也沒請假。點名送出多帶 `leaveStudentIds`（`takeAttendanceSchema`），`syncPeriodLeavesInTx()` 在同一個 transaction 重寫這堂的請假（有來的一律清掉；省略 = 只清有來的）。重設時段會清掉請假。點名頁整期學生獨立一區，標「預計今天會到」與「整期已付／整期未付 $X」，**不預設勾選**（2026-11-24 使用者決定：會不會來跟點到是兩回事，預設勾好容易誤送）；沒勾的出現「請假／曠課」（預設曠課，事先請假的帶入請假）；頁首提醒「上一堂誰請假」（`GET .../periods/[periodId]/term` 的 `previousLeaves`）。**沒有補課機制**——老師請他們提早來補進度就好。
- **名冊**：`/api/lessons/[id]/students` 對報整期的人回 `cardStatus.term = true`、`level: "ok"`（不會被列成「沒有可用的卡」），名冊標「整期」。
- 合併學員：同一門課兩邊都報了就留 target 的，source 那筆的出席改掛 target 的報名。
- LIFF 簽到：`/api/liff/today` 的時段多 `termIndex`、課多 `term`（進度），整期涵蓋的課不用選卡，顯示「已報名整期 · 今天第 n / N 堂」。
- **第二版（2026-12-24）**：
  - **續報**：同課種的新一期，整期名單上方「上一期的 N 人續報」（`RenewDrawer`，`GET/POST .../enrollments/renew`），可以取消勾選幾個人；一律先記成未付款。
  - **學生自己報**：課程要另外勾「開放學生在 LINE 報名」（`Lesson.termSelfEnroll`，預設關）。第一堂開始之前，LIFF／App 課表上有「報名整期 $X / N 堂」（`selfEnroll()`，`POST /api/liff/enroll`），上一期報過的沿用他的個別價（舊生半價，同續報），其他人照定價；記成未付款、`source = STUDENT`。
  - **請假**：報了整期的人在課表上按「請假」（`PeriodLeave.source = STUDENT`），點名頁帶進來。
  - **還沒開課的未付整期不算待處理**：`getTodos()` 放在 `upcomingEnrollments`，只在收款頁「還沒開課」列出來；第一堂那天才進 `unpaidEnrollments` 和紅色數字（`countTodos()` 同一條規則）。
- 測試：`tests/api/term-enrollment.test.ts`、`tests/api/student-self-service.test.ts`、`src/lib/termEnrollment.test.ts`。

## 預計會來（`PeriodBooking`，2026-11-24）

老師事先登記「這位學生這幾堂會來」——先上一堂再決定要不要整期、整期裡某天確定請假所以只登記會來的堂、用課卡、單堂、甚至還沒付錢都可以。邏輯在 `src/service/periodBooking.ts`。

- **跟付費無關、跟點名分開**（使用者決定）：「登記會來」是預期，「點名點到」是事實，兩個都留著。點名頁把預約的人放最上面一區「預計今天會到」，**不預設勾選**（預設勾好容易誤送）；名字旁標「預計今天會到」，下面寫預約備註與會扣哪張卡（`previewPeriodCards` 會把預約的人算進去）。
- **入口**：課程頁「學生」分頁的「預計會來」（`BookingRoster`：每人一排格子＝預計會來／有來／預約沒來／沒預約但來了），按「登記」選既有學生或打名字建新學生（同名不擋）、勾還沒點名的堂（預設下一堂）、備註；點一列改堂數或「取消他還沒上的預約」（`POST /api/lessons/[id]/bookings`，還沒點名的堂改成剛好 `periodIds`）。點名頁「＋ 預計會來」只登記那一堂（`POST .../periods/[periodId]/bookings`）。
- **只能登記還沒點名的堂**（`PERIOD_NOT_OPEN`）。
- **學生自己按「我會去」**（2026-12-24，`src/service/studentPlan.ts`，`POST /api/liff/plan`）：LIFF／App 的課表上，還沒開始、沒點名的堂可以按「我會去」或取消，寫同一張表、`source = STUDENT`，點名列寫「說會來」。只是讓老師知道：不扣卡、不影響收入、不推播老師。
- **預約沒來**：只記錄——點名完成頁列「預約沒來」（算進缺席數）、課程頁格子標紅。**不進待處理、不進正式名單**（`LessonStudent` 照舊在第一次點到時才建）、不記學生動態。不顯示預計人數（使用者決定不用）。
- **整期學生不用預約**：報了整期就是每堂預計會到（請假的除外），在點名頁的整期區。
- **LIFF**：`getTodayLessons()` 的時段多 `booked`，預約了的課排最前面、標「你預約了今天這堂」；付費照舊（預約不是付了錢），沒預約的人照樣能簽到。「這是你嗎」（`todayClaimSuggestions`）也列今天預約、還沒綁 LINE 的人（`kind: "booked"`）——老師先建的新同學第一次掃 QR 就能認領自己。
- 時段刪除 → 預約跟著刪（FK cascade）；改時間 → 預約跟著時段走。合併學員 → 搬到保留的那位，同一堂兩邊都有留一筆（`moveBookingsInTx`）。
- 測試：`tests/api/period-booking.test.ts`。

## 一次扣多格（外師課，2026-10）

`Lesson.sessionsPerAttendance`（1–3，預設 1，`src/lib/lessonKind.ts`）＝學生來上一次扣幾堂課卡；開課／課程設定都能改。建出席紀錄時把它抄到 `AttendanceRecord.sessionsUsed`，之後一律看這個快照：扣卡、退卡（取消勾選、重設點名、合併學員）、手動綁卡（consume）、收入（`periodRevenue`）。改課程設定不會改寫已點名的紀錄。

- **剩不夠扣的卡不能用**，不拆到兩張卡：`fetchStudentsWithValidCards(…, sessionsNeeded)` 只撈剩餘 ≥ N 的卡，所以點名引擎、名單卡況、LIFF 都自然排除；只剩不夠扣的卡 → `no_card`，老師「買卡並使用」或學生當場買卡。LIFF 不賣堂數 < N 的卡。
- **幾張卡加起來才夠扣 → 先合併**（2026-11-30）：點名頁 `no_card` 且 `sessionsUsed > 1` 時，這堂課能用的卡（已收款、非體驗、非複習卡）加起來 ≥ N 就多一顆「合併 N 張卡後使用」（`MergeAndUseButton`）：先合併成一張新卡再扣。仍然不拆扣到兩張卡上。見「課卡合併」。
- 體驗卡、複習卡不另外處理（目前不會遇到扣多格）。

## 單堂付費（2026-10）

「單堂」不再做成一張 1 堂的課卡，而是課程的價格：`Lesson.dropInPrice`（null = 不開放）。一筆出席可以改付單堂——`DropInCharge`（attendanceRecordId unique，`amount` = 實收，預設抄課程單堂價，收款欄位同 StudentCard：`isPaid`／`paidAt`／`paymentMethod`／`paymentReference`／`paidByUserId`），不扣課卡。邏輯在 `src/service/dropIn.ts`。

- **算已解決**：有 DropInCharge 的出席不算「出席沒綁課卡」——一律用 `UNRESOLVED_ATTENDANCE`（`studentCardId: null` 且沒有 dropInCharge）查待處理／未扣卡名單。
- **待處理**：沒付的單堂進「要處理」（`todos.unpaidDropIns`，紅色數字也算）；確認收款 `POST /api/drop-in-charges/[id]/confirm-payment`。
- **營收**：單堂金額照上課日認列（`periodRevenue`），付了沒都算，同課卡。
- **老師端**：點名結果頁沒綁卡的人多一個「單堂 $X」（`POST .../attendance/[studentId]/drop-in`，現金／轉帳／下課再付）。開了單堂的課可以不收任何課卡。
- **特價**：金額可以改（記單堂時帶 `amount`，確認收款時也可以——學生在 LINE 自己選單堂記的是牌價）；省略 = 牌價，$0 = 免收。改過價的動態寫「$500（原價 $900）」。這是給「今天特價」用的，不用再為了特價開一張怪卡。
- **單堂方案（2026-11-10）**：一堂課可以有最多 4 個有名字的單堂價（「原價 $500／複習價 $250」「單人 $200／雙人合報 $150」），存在 `Lesson.dropInOptions`（JSON `[{ name, price, note? }]`，null = 只有一個沒名字的價錢），`dropInPrice` 永遠 = 第一個方案的價錢。讀一律用 `lessonDropInOptions()`、寫用 `resolveDropInInput()`（`src/lib/dropInOptions.ts`）。**學生在 LIFF 自己選、刻意不做資格鎖**（第一次來的人沒有階級資料，鎖了反而選不了）——每筆都要老師確認收款，那一步就是把關：點名結果頁把非預設方案標成外框標籤，收款時可以換方案（`optionName`）或直接改金額。`DropInCharge.optionName` 是名稱快照，之後改課程方案不動舊帳。雙人合報不綁同伴、不做奇數提醒。
- **學生端 LIFF**：沒卡時「這堂怎麼付？」多一個「單堂付費」選項（`dropIn: true`），記成未付、下課付，`requireCard` 視為已付款方式。
- 取消勾選、重設時段刪掉出席紀錄時，DropInCharge 跟著刪（DB cascade）。
- 舊的「單堂」1 堂卡不自動轉換，歷史紀錄照舊；不想再賣就把那張卡下架。
- 尚未做：教室預設單堂價。

## 學生自助簽到（LIFF 單一入口、點名一定綁卡）

2026-10 起自助簽到**只走 LINE LIFF**，每一筆都知道是誰本人。兩種進來的方式、同一個頁面 `/liff/checkin`：

| 進來的方式 | 網址 | 差別 |
|---|---|---|
| LINE 選單「上課簽到」 | `liff.line.me/{LIFF_ID}/checkin` | 沒綁 LINE →「掃門口的 QR 就能簽到」頁（`UnboundCheckin`）：LIFF 裡直接開 LINE 掃描器（`liff.scanCodeV2`，LIFF 設定要開「Scan QR」）掃到海報就帶 `?key=` 重開這頁；另列今天的課、綁定連結說明 |
| 門口海報 QR（手機相機掃） | `liff.line.me/{LIFF_ID}/checkin?key=<Classroom.checkinKey>` | 限定該教室；這個 LINE 在該教室沒有學生 →「第一次來嗎？」 |

舊的 `/checkin/[key]`（從名單點自己、不驗身分）已退役：頁面只會 redirect 到上面的 LIFF 網址（已印出的海報照常可用），兩支公開 API 已刪除。工作人員的備案是老師端點名頁本來就能現場加人。

### 身分（`LiffStudentGate acceptCheckinKey`）

- 帶 `?key=` 時 gate 在 `liff.init()` 之後才讀網址（LIFF 會先把 `liff.state` 還原成真網址），呼叫 `/api/liff/me?key=`：只看該教室的學生。
- 該教室沒有學生 → 403 `not_bound`，附 `classroomName`、`lineName`、`linePicture`（`verifyIdToken` 從 LINE verify 回應取 `name` / `picture`，要 LIFF 有 `profile` scope）→ `FirstTimeGate`：
  - **「老師已經幫你登記了嗎？」（2026-11-24）**：老師常在第一堂課前就先建好學生（整期名單、體驗名單），所以先列**今天的課**已報名、還沒綁 LINE 的在籍學生（`GET /api/liff/claim?key=&suggest=1` → `todayClaimSuggestions()`，`src/service/claimSuggestions.ts`）：整期 = 有 `LessonEnrollment`；體驗 = 手上有這堂課收的體驗卡且還沒用掉。依課分組，跟 LINE 顯示名稱最像的一位（`bestNameMatch()`，`src/lib/nameMatch.ts`：至少連續 2 字相同、並列就不猜）拉到最上面標「最像你的」。點一下 → `ClaimConfirm` →「是我，綁定並簽到」（同下方的認領，一樣進待處理）。**刻意取捨**：掃海報的人看得到今天的報名名單（使用者同意）；整份名冊仍然要打字搜尋。今天沒人可推薦時才顯示下面的「第一次來嗎？」。
  - 「是，第一次來」→ 填暱稱（預填 LINE 名稱）→ `POST /api/liff/register { key, name }` → `registerLineStudent()`（`src/service/student.ts`）。先 `SELECT … FOR UPDATE` 鎖教室列，所以重複送出／並發只會建一位、學號不會跳號；頭像用 LINE 頭像（`next.config.ts` 已允許 `profile.line-scdn.net`），寫 Event「自助登記」、`LineAccount` 切到 STUDENT。
  - **同名不擋**（跟老師端建立學生不同），交給待處理「可能重複」＋合併學員。
  - 「我來上過課」→ 從名單認領自己（`/api/liff/claim`、`claimStudentLine()`，2026-11-08 起）：要打字搜尋才列人，只列**未綁 LINE、在籍**的學生，選了就直接綁定並進簽到。可能被冒用，所以記 `Student.lineSelfClaimedAt`，列在老師「待處理 › 提醒 › LINE 自助認領」，老師按「沒問題」（`DELETE /api/students/[id]/line-claim`）或「解除」（解除綁定，一併清掉；認錯人已扣的那堂要到點名取消勾選才退卡）。點名名單上標「自助認領」。不另外推播。

### 引擎（`selfCheckIn()`，`src/domains/attendance/attendance.service.ts`）

每個時段各開一個 transaction、`source = STUDENT`、**不設 `attendanceTakenAt`**（定案權留給老師）、`@@unique([lessonPeriodId, studentId])` 保證冪等。卡怎麼付：

- `card: { studentCardId }` —— 必須在 `cardOptionsFor(student, lesson).usable` 內（否則 `card_not_usable` 400）。
- `card: { buyCardId }` —— 卡必須掛在這堂課（`lesson.cards`，否則 `card_not_offered` 400）且 `canBuyCard(card, levels, lesson)`（否則 `not_qualified` 403）。只有真的會用到時才建卡：`createStudentCardInTx()`（`src/service/studentCard.ts`，老師開卡、LIFF 購卡共用）、`purchaseSource STUDENT`、照牌價、未付款（體驗卡不在這裡賣，見下方「體驗課」）。
- 沒指定 → 引擎自己挑（`cardOptionsFor().autoPick`：practice 優先時挑推薦的那張；否則只有唯一一張才自動挑）。
- `card: { later: true }` ——「還不確定，下課問老師」（2026-11-24）：不扣卡（手上有卡也不扣）、不收單堂，寫一筆沒綁卡的出席（結果 `no_card`），交給老師在點名完成頁／待處理「出席沒綁課卡」決定買卡、單堂或整期；算進推播「下課結帳」的沒有課卡。
- **`requireCard`（LIFF 一律開）**：寫入前先用 `planPeriodCards()` 在卡片副本上模擬每個時段扣哪張（選定的卡用完就換引擎自動挑），任何一個時段會沒卡 → `card_required` 400，**什麼都不寫**（也不買卡）。只有學生明確選了 `later` 才會產生自助的「沒綁卡」出席。
- **備註 `note`**（選填，最多 200 字，`STUDENT_NOTE_MAX`）：存到這次寫入的每一筆 `AttendanceRecord.studentNote`。LIFF 只在「怎麼付」那一步問（跟著那幾堂送）；老師端點名列（`StudentOption` / 整期區）與點名完成頁的未綁卡列都顯示「學生留言」。

`/api/liff/today` 帶學生時，每堂課多回 `cardStatus = { usable, autoPickId, buyable }`（`src/service/checkin.ts` 的 `lessonCardStatus()`，跟引擎同一套規則），而且**每天**都回「我的課」：`myTerms`（還沒上完的整期，含每堂狀態）＋ `myCards`（能用或未付的卡）。簽到頁（2026-11-24 改版，設計稿 artifact「LIFF 簽到流程改版」）上方先列「我的課」（`MyLessons`），下面「今天要上哪幾堂？」每個時段一列整列可勾，第三行直接寫會怎麼扣：「扣 X 1 堂，剩 n 堂」／「整期第 n / N 堂，不扣課卡」／「沒有能用的課卡，勾選後選怎麼付」。沒卡的課在下一步「怎麼付？」選買卡、單堂或「下課問老師」，可留備註。視覺規則：白底分組清單＋細分隔線、不包框；多選用圓角方形勾、單選用圓圈，選中整列淡綠底；奇異鳥只放在標題旁（揮手／拿卡）與完成頁（跳舞）。`POST /api/liff/checkin` 回 `{ results, purchased, amountDue, unpaidCards }`，完成畫面寫「下課請找小幫手付款 $X」並提醒舊的未付卡。**不另外推播給學生**（當場買卡時老師端照常收到「待確認收款」`UNPAID_CARD` 推播）。

**加好友提示**：掃門口 QR 進來的人不一定加了官方帳號（LIFF 的 Add friend option 只在第一次授權時問、可以拒絕；建議設 Aggressive）。沒加好友就收不到續卡提醒、聊天室叫不出選單，所以用 `liff.getFriendship()` 再查一次，沒加就顯示「加好友」（`AddFriendPrompt`，三處：門口登記／認領完成後的「登記完成／綁定完成」畫面（`FirstTimeGate`，按「繼續簽到」才進選課——很多人綁完就離開）、今天沒課（`NoClassToday`）、簽到完成頁；連 `line.me/R/ti/p/<NEXT_PUBLIC_LINE_OA_ID>`）。LIFF 沒連到官方帳號（getFriendship 丟錯）或沒設 OA ID 時不顯示。另外不管是不是好友，每個 LIFF 頁首右上角都有「LINE 聊天室」（`line.me/R/oaMessage/<OA ID>/`，`src/lib/lineOa.ts`），簽到完成頁底部的「關閉」換成「傳簽到紀錄到聊天室」——開官方帳號聊天室並預填「我簽到了 ✅」（`CHECKIN_RECEIPT_TEXT`），學生按傳送後 bot 回一張今天的簽到卡（見下方「簽到卡」），用一個有理由的動作把掃 QR 進來、沒加好友的人帶進聊天室；沒設 OA ID 時才退回「關閉」。

### LINE 模擬器（`/dev/line`，測試環境限定）

不用手機、不用 LINE Developers 就能用不同 LINE 身分走 LIFF。`NEXT_PUBLIC_LINE_MOCK=1` 開啟；`VERCEL_ENV=production` 時一律關閉（`isLineMockEnabled()`，有單元測試）。
- 前端：所有 LIFF SDK 呼叫都經過 `src/lib/liffClient.ts` 的 `loadLiff()` / `getLiffId()`。模擬器的「手機」是 iframe，身分 JSON 放在 iframe 的 `name`（換頁也跟著走、每支手機各自一份），`loadLiff()` 看到就換成假 LIFF：永遠已登入、`getIDToken()` 回 `mock.<base64url>`、`closeWindow()` 通知模擬器顯示「已關閉」。
- 後端：`verifyIdToken` 看到 `mock.` 前綴就只在模擬模式解開，不打 LINE API；關閉時一律無效。其餘 LIFF API 完全不知道自己被模擬。
- `GET /api/dev/line-sim`（模擬模式外 404）：教室簽到 key、以 LINE 帳號分組的已綁學生（舊生／可用卡／未付）、未綁學生；`POST` 「模擬綁定」給未綁學生一個 `Umock…` LINE（代替綁定碼 webhook）。**會回 lineUserId**——這是它只能在模擬模式存在的原因。
- `POST /api/dev/line-sim/today-lesson`：「建一堂今天的測試課」——這個整點起兩個時段（跨過台北午夜的那段不建），掛一般卡＋體驗課卡，沒有就建測試卡（沒有舞種就建「測試舞種」）。
- 「已加好友」開關決定假 LIFF 的 `getFriendship()`，用來看簽到完成後的加好友提示。
- **聊天室**：手機旁另一支是跟官方帳號的對話，下方是真的 Rich Menu 圖（`RICH_MENU` 的區塊疊在圖上）。訊息／postback 送 `POST /api/dev/line-sim/bot`，交給真正的 `handleLineEvent()`、回覆收下來直接回傳，不打 LINE API；`FlexPreview.tsx` 只畫我們會用到的 Flex 子集。Bot 卡片上的 LIFF 按鈕等於在旁邊那支手機開頁。也可以直接打字測關鍵字或貼綁定碼。
- 模擬不到：LINE 內建瀏覽器、`liff.state` 轉址、LINE 對 Flex 的實際排版。上線前仍要用真 LINE 走一次。

### 體驗課（`Card.isTrial`）——老師登記，不在自助簽到賣

體驗課是一般的課程，`lesson.cards` 掛一張 `isTrial` 的卡。報名多半來自 Google 表單或現場、**上課前就收費**，所以 2026-10-25 起體驗一律由**老師在課程頁的「體驗名單」登記**（`src/service/trialRoster.ts`、`GET/POST /api/lessons/[id]/trials`），學生端不賣：

- **一筆報名 = 一張這堂課收的體驗卡的 `StudentCard`**，沒有另外的表。還沒用掉（剩餘 > 0）= 已報名；用在這堂課的時段 = 已上課（只列最近 30 筆）。
- 登記可以選既有學生或直接打名字（`createStudent`，同名不擋，交給「可能重複」）。收費預設 `defaultTrialPrice()`（`src/lib/trialPrice.ts`，前後端共用）：舊生 $0、新同學照牌價，可當場改；收了錢就一起記 `paymentMethod`／末五碼，收款人是登記的人；沒收就是一般的待確認收款。同一張體驗卡還沒用掉時不能重複登記（`ALREADY_REGISTERED`）。
- **點名**：已報名的人排在點名頁最上面「預計今天會到」、標「體驗報名」，**不預設勾選**（2026-11-24 使用者決定，跟整期、預約一致；之前是預設勾好）；引擎 `cardOptionsFor()` 對手上有這堂課體驗卡的人**優先扣體驗卡**（舊生同時有一般卡也不會變成「多張卡待選」）。
- `isReturningStudent()`（`src/service/trial.ts`）：這間教室買過任何**非體驗**卡 = 舊生。
- 自助簽到：`buyable` 不含體驗卡、`buyCardId` 指體驗卡回 `card_not_offered`；但已登記的體驗卡學生自己簽到時照樣能用。體驗卡也**不會**出現在 `/liff/buy` 和 `/api/liff/cards`。

### 金鑰與 QR 看板

- `Classroom.checkinKey`（`nanoid(10)`）：只說明「哪間教室」，不證明是誰——身分永遠來自 LINE ID Token。老師第一次開 `/checkin-qr` 時 lazy 產生，外流時「重新產生」（`POST /api/checkin-key`）。
- `checkinEntryUrl()`（`src/service/checkin.ts`）：有 `NEXT_PUBLIC_LIFF_ID` 就是 LIFF 網址，否則退回 `/checkin/<key>`。
- **iPad 門口顯示**（`/checkin-display/<key>`，`src/features/checkinDisplay/`）：同一個 QR 全螢幕顯示，給放在門口的 iPad 用。**不用登入**——key 本來就印在海報上，這頁不多洩漏任何東西，iPad 也就不必一直登入老師帳號。資料來自公開的 `GET /api/checkin-display/[key]`（`getCheckinDisplay()`，只回 `classroomName`＋`url`）；頁面每 5 分鐘、回到前景、恢復連線時重查，**只有 404 才換成「已失效」**（網路斷掉就繼續顯示舊 QR）。Wake Lock 讓螢幕不暗；「加入主畫面」用每個 key 自己的 manifest（`/checkin-display/<key>/manifest.webmanifest`，start_url／scope 都是這頁），否則根 manifest 的 `start_url: "/"` 會把圖示開到老師後台。版面用 `portrait:`／`landscape:` 加 vmin 尺寸，不走 1024px 斷點（不是老師端畫面）。後台入口：`/checkin-qr` 的「iPad 門口顯示」卡（`IpadDisplayCard`；`GET /api/checkin-key` 多回 `displayUrl`）。
- 「今天有哪些課」：`getTodayLessons()`（台北時區，walk-in 制：當天所有課程都可簽，不限已報名的）。
- **今天沒課**時不是空狀態（`NoClassToday`）：`getTodayLessons()` 改回 `nextLesson`（先找他上過的課〔`LessonStudent`，同 LIFF 課表的「我的課」〕的下一個時段，沒有才退回教室的下一堂；帶 `mine` 與這堂的 `cardStatus`，畫面寫「會用 X，目前剩 n 堂」，剩 1 堂多一塊「上完這堂就用完了 → 課卡方案」）、`upcoming`（教室接下來 2 個時段，不含 nextLesson）、`myCards`（同 bot「我的課卡」：能用或未付的卡＋上次使用日）、`monthAttendance`（`monthAttendanceCount()`，台北這個月）。手動結束的課（`endedAt`）不算。今天有課時這些都不查。

## 分部（Location，2026-10）

同一間教室的不同上課地點（台南、高雄…）。照舞種的做法：教室自己在 `/locations` 管理（名稱、地址、排序、封存不刪），`GET/POST /api/locations`、`PATCH /api/locations/[id]`、`PUT /api/locations/order`。
- `Lesson.locationId` 選填（`ON DELETE SET NULL`），開課／編輯課程用 `LocationSelect`（chip，教室沒有分部就不顯示；記住上次選的，`getLastLessonLocation`）。課程寫入要驗分部屬於本教室（`LOCATION_NOT_FOUND` 400）。
- 嵌在課程回應裡只用 `locationSummarySelect`（id、name）。課程列表、詳情、行事曆、LIFF 簽到都顯示 `LocationBadge`；課程列表有 ≥2 個分部有課時多一排分部篩選（`availableLocationIds`）。
- `POST /api/locations/assign { locationId, lessonIds }`：把勾選的課一次標上分部——舊資料的批次整理，只改本教室、**還沒設定分部**的課。UI 是勾選清單（`AssignLocationDrawer`），「依星期」「依老師」只是快速勾選：同一天兩個分部都有課（週二台南、高雄各一班）所以不能只看星期。
- **課卡不分部限定**：點名、選卡、購卡規則完全沒變。
- `Classroom.lineListed`（分部頁上的開關，`PATCH /api/locations/settings`）＝在 LINE 官方帳號公開課表與價目表，見下一節。

### 收入頁（2026-12-22 改版）

四個分頁：課程／課卡／付老師各一本大月曆（點一天滑出抽屜 `DaySheet`），總表是每週表（先分分部、各有小計，裡面再依課程／分潤／星期）。分部直接按（所有／台南／高雄…），記在 `localStorage`，四個分頁都跟著篩。

- 資料一個月一包：`GET /api/income/month/[month]`（`src/service/incomeMonth.ts`）——每一堂的收入、分潤（`computeSplit`）、每個學生多少錢，加上這個月賣的課卡。畫面的加總在 `src/features/income/incomeInsights.ts`，切分頁、切分部不再打 API。
- 每堂收入 = 每個學生的金額加總，等於 `periodRevenue` + `termRevenueByPeriod`（整期沒來的人也列一列、照算）。還沒點名的堂只列名稱、不算錢。
- **顏色只代表分部**（`useLocationTones`：照分部排序，藍、梅紫、天藍、紫、深藍、灰紫——避開綠（完成）和橘／黃（警告）），不代表舞種。實心＝錢在管錢的人手上，空心＝還沒到（代收、還沒收款、還沒點名）。滑過去只畫外框、不換底色。
- **哪個分部的錢歸誰**看分部帳的 `Location.book.ownerUserId`：上這個分部的課、錢卻不是他收的 → 學生標黃（「Sean 收」）；還沒付款一律標。沒開帳的分部不標。轉換／轉讓的卡往回找原卡的收款人（`src/lib/cardOrigin.ts`）。
- **課卡歸哪個分部**：帳主收的算他的分部（不管在哪裡用）；其他人收的是代收（`onBehalf`），歸這張卡第一次上課的分部，還沒用過就看學生最近上課的分部，都沒有 → 「分部待確認」。
- **代收轉交**（`src/service/cardHandover.ts`，`POST／DELETE /api/student-cards/handover`）：`StudentCard.paidByUserId` 永遠是跟學生收錢的人；交給管錢的人之後另記 `handedToUserId`／`handedAt`，並寫一筆學生動態。管理員可以替每個帳主記，帳主自己（不管角色）只能記自己收到；可以改回來。判斷「錢現在在誰手上」一律先過 `asHeldNow()`（`src/lib/cardHolder.ts`）；分部帳把它算成交過來那天的收入。單堂和整期的代收 2026-12-24 補上，見「當日結算單」。
- 付老師 = 分潤裡有 `teacherId` 的步驟，跟老師頁薪資同一套規則；沒設分潤的課不算、不猜，但會列出來連到課程頁。分部各付各的，同一位老師教兩個分部會分兩筆。
- 舊的 `income/daily-summary*`、`session-monthly`、`card-monthly` 收入頁已不用，見 roadmap P3-4。

## LINE（只給學生用，2026-10）

**LINE 只服務學生，老師一律用網站／App。** 老師綁定 LINE（網站產生綁定碼、老師 Flex 選單、LIFF 免密碼登入）已在 2026-10-26 移除；`User.lineUserId` 欄位還在但不再被讀，`LineAccount.menuMode` 同樣留著沒用（之後清 schema 時一起拿掉）。`/liff` 根頁只負責 LIFF 的 `liff.state` 轉址，直接打開就去「上課簽到」。

webhook（`src/app/api/line/webhook/route.ts`）只驗簽章，每個事件交給 `handleLineEvent(event, reply)`（`src/service/lineBot.ts`）。**全部是 reply、不是 push，不占官方帳號的訊息額度。**
- **Rich Menu**：一張、所有人共用、設成官方帳號預設選單。區塊定義 `src/lib/lineRichMenu.json`（左邊一大格「上課簽到」＋右邊 2×2：我的課卡／課表／課卡方案／更多），`liff:<path>` 開 LIFF、`postback:<action>` 送 `a=<action>` 給 bot。圖由 `npm run richmenu:image`（`scripts/generate-richmenu.mjs`，sharp＋lucide＋PingFang TC）產生到 `public/images/richmenu/main.png`；`npm run richmenu:provision` 預覽、加 `-- --yes` 才真的上傳並設成預設（用 env 的 `LINE_CHANNEL_ACCESS_TOKEN` 決定哪個官方帳號，重跑會刪掉同名舊選單）。內容依「這個 LINE 是誰」決定，所以不用逐人 link、沒有資料表。
- **LIFF 頁**（都有 `LiffHeader`：深綠頁首＋「教室 · 學生」膠囊；綁了多位學生（通常一間教室一位）時膠囊帶 ▾，點開底部面板切換）：
  - `/liff/checkin` 上課簽到（見上一節）。
  - `/liff/schedule` 課表：月曆，格子直接寫字（舞種名／體驗／Party／停課），點日期在下面看當天（2026-12-12；同時做過的「清單」看法 2026-12-13 使用者決定拿掉，月曆就夠用）。課和課表事件混在一起照時間排，全天的在最上面（`src/features/liff/scheduleRows.ts`，純函式）。顏色只代表舞種，停課是灰字。依舞種／分部篩選；綁定學生多「我的課」（`LessonStudent`，事件不分我的、照樣列）。**篩選記在手機的 localStorage**（`schedulePrefs.ts`，每間教室各記一份）。`GET /api/liff/schedule?month=`（多回 `events`／`poster`）。
  - `/liff/plans` 課卡方案＝價目表＋購買：綁定學生可買（`POST /api/liff/student-cards`）；有資格的複習卡組標「已解鎖」，**沒資格的整組上鎖**——移到最後、標「未解鎖」、最上面寫怎麼解鎖（資格是老師在學生資料開的）、每列是鎖頭而不是停用的購買鈕、最下面連到課表；沒綁定的人只看價格＋「第一次來？掃門口 QR」。體驗課只列價格。`GET /api/liff/prices`。`/liff/buy`（舊連結、續卡提醒）渲染同一頁。
  - `/liff/cards` 我的課卡。
  - 課表與課卡方案**沒綁定也能看**：`LiffStudentGate` 的 `guest` 渲染訪客版，教室由 `resolveLiffClassroom()`（`src/service/liffClassroom.ts`）決定——帶 `studentId`（驗擁有權）→ 他的教室；帶 `classroomId` → 必須是公開教室，並記成 `browseClassroomId`；都沒帶 → 同 bot 的 `resolveLineClassroom()`，多間公開回 409 讓頁面列出來選。
- **看哪間教室**（官方帳號將來會給多間教室共用）——`resolveLineClassroom()`：綁定學生的教室 → 之前選過的公開教室（`LineAccount.browseClassroomId`）→ 唯一一間 `lineListed` 的教室；多間公開就 quick reply 讓他選（`a=pick`），零間回「目前還沒有公開的課表」。
- `a=schedule`（打字「課表」）：教室有 ≥2 個分部先問哪一個（含「全部」），再回未來 7 天（台北）的 carousel，一天一張、超過 8 堂顯示「還有 N 堂」；手動結束的課不列；選了有地址的分部附「地圖」按鈕。Rich Menu 的「課表」改開 LIFF 月曆。
- `a=prices`（打字「價目表」「課卡方案」）：`expiredAt = null` 的卡，分「課卡（各分部通用）」「<舞種> 複習卡」「體驗課」三組；綁定的學生多一個購買按鈕（開 `/liff/plans`）。
- `a=mycards`：目前學生（`currentStudent()`，LIFF 選的那位）還能用或未付的卡＋未付合計；未綁定回綁定說明。
- `a=more`（`buildMoreMenuFlex()`）：Rich Menu 大家共用，所以「更多」依身分不同——**綁定學生**：頁首「名字 · 教室」、上課紀錄（開 `/liff/cards?tab=attend`，附「這個月上了 n 堂」）、教室地點、切換教室（綁多位學生時）、灰字「也在別間教室上課？」（綁定說明）；**未綁定**：先說綁定才能簽到看課卡，再分「第一次來上課」（開 `/liff/checkin` 掃門口 QR）和「已經在上課了」（綁定說明），加教室地點、多間公開時的切換教室。教室沒有分部就不列教室地點。
- `a=locations`（打字「教室地點」「地點」「地址」）：教室的分部（未封存，照 `sortOrder`），有地址的整列點了開 Google Maps；沒有分部回「請直接問老師」。教室同 `resolveLineClassroom()`。
- **簽到卡**：文字「我簽到了」／「簽到」／「簽到紀錄」／「今天簽到」（去掉空白和 ✅ 比對）→ 這個 LINE 綁定的每個學生今天（台北日）的簽到紀錄，一人一張卡（多人時 carousel，今天沒來的不列）：時間、課名、怎麼付的（課卡剩幾堂／單堂金額／報名整期／還沒選課卡）、未付總額。今天沒紀錄 → 告訴他去哪簽到；沒綁定 → 綁定說明。reply，不佔額度（`replyCheckinReceipt`，`checkinReceiptFlex`）。2026-12-01 加入。
- **加好友（follow）**：已綁定的人（多半是門口登記後從簽到完成頁加好友）叫名字歡迎＋教室名；沒綁定的人告訴他可以看課表／價目、到教室掃門口 QR 登記。掃門口 QR **不會**自動加好友——LIFF 的 Add friend option（Aggressive）只問一次，所以簽到完成頁再用 `getFriendship()` 檢查、沒加就顯示 `AddFriendPrompt`。
- 打字其他文字：綁定學生回學生 Flex 選單、未綁定回說明＋quick reply；綁定碼永遠優先。
- **綁定／解除綁定都走 `src/service/lineBinding.ts`，各寫一筆 Event**（`resourceType = "student"`，畫在學生頁「動態」）：`bindStudentLine()`（綁定碼 webhook、LINE 模擬器的「模擬綁定」）寫「綁定 LINE · LINE 名稱「…」」，同教室換綁時舊學生另寫「解除 LINE 綁定」；`unbindStudentLine()` 是老師端「解除綁定」（`DELETE /api/students/[id]/line-binding`，入口在頁首 ⋯ 和「學生資料」的 LINE 列），給綁錯人用——清 `lineUserId`／`lineDisplayName`／`lineBindKey`／`lineInviteSentAt`，下次複製的是新連結、未綁定名單顯示未邀請；LINE 那邊不用清，`currentStudent()`／`resolveOwnedStudent()` 都比對 `lineUserId`，那個帳號自然就看不到這位學生。門口自助登記另寫「自助登記」、合併沿用「合併學員」，不重複寫綁定。
- **LINE 名稱與大頭照**（`Student.lineDisplayName`，老師端「學生資料」顯示、合併確認畫面也列出）：webhook 綁定時用 Messaging API 的 get-profile 抓（`fetchLineProfile()`，`src/lib/lineProfile.ts`；只對加了好友的人有回應，抓不到就照樣綁、沒有名稱），自助登記用 ID token 的 `name`；之後每次學生開 LIFF，`GET /api/liff/me` 用 ID token 的 name/picture 呼叫 `syncLineProfile()` 更新（舊綁定也是這樣補上）。大頭照規則：LINE 的照片只會換掉**預設頭像**（`/images/avatars/`）或舊的 LINE 照片，**老師上傳的照片永遠不動**；預設頭像只在第一次拿到 LINE 資料時換（之後老師改回預設就尊重）；解除／換綁時若頭像是 LINE 照片（`profile.line-scdn.net`）就換回預設的 Not Sure。
- Flex builder 是純函式（`src/lib/lineFlex.ts`，有單元測試），配色跟網站一致改成品牌綠（`src/lib/line.ts` 的 `BRAND`）。

## 課表事件（`ScheduleEvent`，2026-12）

課表上「不是課程」的東西：體驗課、練習、Party、停課、外部活動（ZOUK ATOMS 之類）、公告。**不點名、不扣卡、不記收入**——練習和 Party 另外收費、體驗課不在系統裡點名（教室決定的，2026-12-12），所以它們不是 `Lesson`，只為了讓學生知道有這件事。會點名扣卡的才是課程。

- **欄位**：`kind`（`src/lib/scheduleEvents.ts` 的 `SCHEDULE_EVENT_KINDS`：`trial | practice | party | closed | event | notice`）、`title`（null = 類型名稱；沒標題的停課顯示「Zouk 停課」）、`startDate`／`endDate`（台北日、`@db.Date`、含頭尾，單日事件兩個一樣，最多 62 天）、`startTime`／`endTime`（台北 `"HH:mm"`，null = 全天）、`danceStyleId`／`locationId`（null = 全部舞種／分部——篩選時不限的事件在每個篩選下都顯示，`eventMatchesFilter`）、`note`、`url`（只收 http/https）。
- **停課永遠是全天**（伺服器丟掉時間）。停課**自己不刪任何東西**：新增／修改後回 `conflicts`＝那幾天還排著的同舞種（分部）課程時段（`closedConflicts()`，手動結束的課不算），老師端抽屜列出來讓老師一個個刪（走既有的刪時段 API，有出席紀錄的刪不掉、請他到課程頁處理）。這樣學生月曆上不會同時有「停課」和那堂課。
- **讀寫只走 `src/service/scheduleEvents.ts`**（舞種／分部要是這間教室的、日期區間檢查都在 `normalize()`），路由、LIFF、LINE bot、之後的 MCP 共用。老師端 API：`GET /api/schedule-events?from=&to=`、`POST`、`PATCH /[id]`（省略＝不變、null＝清掉；只改單日事件的開始日，結束日跟著移）、`DELETE /[id]`——每個成員都能改，不分角色。
- **顯示**：老師月曆（課程頁的「月曆」看法，`/lessons?view=month`；`/calendar` 只轉址）月曆格在舞種點後面畫類型小圖示、當日清單事件在課程上面，點了編輯，頁首「＋ 課表事件」新增；LIFF 課表不用圖示、直接寫字（見上面 `/liff/schedule`）；LINE「課表」carousel 把事件和時段依時間排在一起（全天的在最上、停課最先），只有事件的日子也有一張卡、超過 8 列寫「還有 N 項」。圖示與顏色在 `src/features/scheduleEvents/eventKindMeta.tsx`（停課用 danger 色）。

### 每月課表海報（`SchedulePoster`，2026-12）

老師自己做好的那張月課表圖。一間教室一個月一張（`@@unique([classroomId, month])`，`month` = 台北 `"YYYY-MM"`），再傳一次就換掉。之後真的需要分舞種／分部再加欄位。

- **上傳**：跟頭像同一套 Cloudinary 簽章直傳（`src/lib/cloudinaryUpload.ts`），`POST /api/upload-signature` 帶 `{ kind: "poster" }` → 資料夾 `schedule-posters`、`c_limit,h_2000,w_2000,q_auto`（不裁切，長邊最多 2000px）；不帶 body 照舊是頭像。拿到網址後 `PUT /api/schedule-posters/[month]`（`{ imageUrl, width, height }`）；`GET`、`DELETE` 同路徑，刪除只刪資料列、Cloudinary 上的圖留著。
- **只收自己的圖**：`imageUrl` 必須是 `https://res.cloudinary.com/<CLOUDINARY_CLOUD_NAME>/image/upload/…/schedule-posters/…`（`isOwnPosterUrl()`，`src/service/schedulePosters.ts`）——學生在 LINE 裡點開的圖不能是任意外部網址。沒設 Cloudinary 環境變數時海報功能整個不能用（上傳 500、PUT 400），課表事件照常。
- **顯示**：老師行事曆頁首下方一條（沒有＝虛線「上傳 N 月課表海報」，有＝縮圖＋更換／刪除）；LIFF 月曆在篩選列下、月曆上面一張裁上半部的橫幅（「N 月課表海報・點開看大圖」），點了全螢幕（`PosterViewer`，黑底可捲、兩指放大靠瀏覽器原生）。`GET /api/liff/schedule` 多回 `poster`。LINE 聊天室的「課表」不放圖（一天一張卡的 carousel 已經夠長）。

### AI 助手（MCP，2026-12）

讓不懂技術的老師把課表海報丟給 Claude，由 AI 幫忙輸入課表事件和上課時段。`/ai-assistant`（教室設定的一個分頁）產生「連結」，貼到 Claude 的自訂連接器。

- **憑證**：`McpToken`（userId + classroomId + `tokenHash`，只存 sha256；`gct_` 開頭、只在產生時顯示一次，列表只顯示前綴）。綁在**一個教室**、以**產生的人**的身分寫入；每次呼叫都重查 membership（`authenticateMcpToken()`，`src/service/mcpTokens.ts`），被移出教室就失效；可撤銷（`revokedAt`）；刪帳號一起刪。任何角色都能產生（老師／小幫手本來就能改課表）。
- **端點**：`POST /api/mcp`（`Authorization: Bearer`）與 `POST /api/mcp/[token]`（token 在網址裡——Claude 自訂連接器只吃網址；代價是網址會出現在記錄裡，所以可撤銷、介面明講別亂貼）。Streamable HTTP 的無狀態 JSON-RPC（`src/mcp/server.ts`），`GET` 回 405，每 IP 每分鐘 120 次。
- **工具**（`src/mcp/tools.ts`）：`get_classroom`（舞種、分部、進行中的課）、`list_schedule`（某月的時段、事件、海報）、`preview_schedule_changes`、`apply_schedule_changes`。伺服器 instructions 寫死流程：先看現況 → 預覽 → 把摘要和警告原文給老師看 → 老師明確說好才寫入。
- **一定先預覽**（`src/mcp/schedulePlan.ts`）：一批最多 100 個操作（`add_event`／`update_event`／`delete_event`／`add_period`／`delete_period`）。預覽回摘要、警告（重複事件、停課日還有沒刪的時段、重複時段、會重開已結束的課）、錯誤（有點名紀錄的時段不能刪、超過整期堂數…）和一個 HMAC 確認碼（`JWT_SECRET`，綁教室＋使用者＋操作內容，30 分鐘）。`apply` 先驗確認碼（內容被改、別間教室、過期 → `isError`、什麼都不寫），再重新預覽一次（期間資料變了而無效 → 不寫），然後依序執行；動到的課跑 `refreshLesson()`，新增時段會重開手動結束的課。
- AI 只能動課表（事件＋時段），碰不到學生、課卡、點名、金額。

## 買卡流程（StudentCard 建立）

兩個入口，同一個 API（`POST /api/students/[id]/student-cards`）：

1. **學生詳細頁** `BuyCard.tsx` — 無課程上下文，複習卡用 `card.danceStyleId` 驗證
2. **點名頁「買卡並使用」** `BuyAndUseForm.tsx` — 帶 `lessonId`，legacy 卡 fallback 用課程舞種；買完立即 consume

買卡會建立 `Event`（購買課卡）並刷新 Needs Renewal tag。四個寫入點（老師開卡、LIFF「購買課卡」、自助點名時當場選卡、課程頁體驗名單登記）都走 `createStudentCardInTx()`（`src/service/studentCard.ts`）。

### 分部帳（2026-12-21）

`/income/book/[locationId]`（收入頁上方的「台南帳」、分部編輯抽屜進去）：某個分部的錢歸一個人管時，那個人手上的帳。像試算表、只能看，底下四個分頁（總覽／收支／上課／課卡），上面切月份與班別（班別＝課種 `LessonGroup` 名字，沒有就課名）。**只給管理員**（`assertAdmin`）。

- 設定存在 `Location.book`（Json，null = 沒開帳；形狀在 `src/lib/locationBook.ts`）：`ownerUserId` 錢在誰手上、`startDate` 從哪天起算、`lessonStarts` 個別課晚一點才算進來。只有 `PUT /api/locations/[id]/book` 會寫；`GET /api/locations` 只回 `hasBook`。
- 收入 = 這個人起算後收的錢（`paidByUserId`＋`paidAt`）：這個分部的單堂、整期，加上**他收的所有課卡**（課卡不綁分部，所以他若也收別的分部的卡，會一起算進來）。轉換／轉讓的卡沒有金流不算；算「誰收的錢」時往回找原卡。
- 支出 = 已點名的堂照分潤分出去的（有 `teacherId` 的步驟是教師費，其他是場地費）。**還沒有「付了沒」的紀錄，一律當上課那天就付**；沒設分潤的標「未設定」，不猜。
- 別人收的卡在這裡用掉：那堂展開會標「用到別人收的卡」，不算收入；近 90 天在這個分部用過的才列進課卡分頁。
- 計算在 `src/service/locationBook.ts`（撈資料）＋ `src/lib/locationBook.ts`（加總，畫面共用）。廣告、雜支這類系統外的收支還沒有地方記。

### 當日結算單（2026-12-24）

`/income/settlement/[locationId]`（收入頁上方「台南結算單」、今天頁與點名結帳頁的提醒進來）：開了分部帳的分部，每個上課日一張——這天要付給哪位老師多少、剩下留在帳主這邊的是什麼。
看得到、能鎖的是**管理員和帳主**。純函式 `src/lib/daySettlement.ts`（有測試）、撈資料 `src/service/daySettlement.ts`、畫面 `src/features/settlement/`。

- **規則（使用者定案）**：薪水全付、**不抵扣**代收；代收的錢整筆交給帳主，另一區按「收到了」；還沒付的錢照算收入、只給黃字提醒；帳主自己的教師費算支出、但不用付給別人。
- **還沒鎖的即時算、不存**。按「付完了，鎖住」＝錢付了，存 `DaySettlement.snapshot`（`(locationId, date)` unique）。送出時帶畫面上的總額和每人金額，跟伺服器現在算的不同就不鎖、請畫面重抓。之後換帳主或把起算日改晚，付過的那天仍照鎖住時的帳主和時段算。
- **鎖住之後又變動**（補點名、改分潤）：舊單不動，差額列在下一張還沒鎖的單（`owedDiffs()`；已經補過的會扣掉，不會補兩次）。要解鎖得先解後面那張補過差額的單。
- **不催**：從沒鎖過的分部不提醒；第一次鎖單之後，有點過名、還沒鎖的上課日才出現在今天頁。點名照樣能改，不擋。
- **單堂、整期的代收轉交**：`DropInCharge`／`LessonEnrollment` 也有 `handedToUserId`／`handedAt`（同課卡，走 `POST／DELETE /api/student-cards/handover`）。收款時的「誰收的」是 `src/components/ReceiverField.tsx`，每張收款表單共用。
- **學生明細**：每堂帶 `students`（誰、怎麼付、算多少、付了沒），加起來就是這堂收入；「每堂怎麼算」展開和「截圖用」都列（`SlipStudents`），也存進快照。
- 每堂損益就是單子上的「每堂怎麼算」：收入來自單堂／課卡／整期各多少、場地費、老師、水庫，沒有另外做頁面。
- 測試：`tests/api/day-settlement.test.ts`。

## 收款（確認付款）

`POST /api/students/[id]/student-cards/[studentCardId]/confirm-payment`，body **全部選填**（不帶 body 的舊版 App 照常可確認）：

- `paymentMethod`：`CASH` / `TRANSFER`；`paymentReference`：轉帳末五碼。
- `receiverUserId`：**收款人＝錢現在在誰手上**，寫進 `paidByUserId`，預設是確認的人，必須是本教室成員（否則 400 `RECEIVER_NOT_MEMBER`）。這三個欄位是水庫（`~/projects/water-tank`）對帳要的資料。
- UI：`src/features/students/ConfirmPaymentDrawer.tsx`（卡片詳情、收入頁未付款、點名完成頁的「今日收款」共用）。
- 未付款**照算營收**（`periodRevenue` 本來就不看 `isPaid`），未付只是應收。

**下課對帳**：`GET /api/student-cards/collections?date=YYYY-MM-DD`（台北）回當天 `paidAt` 的卡依「收款人 × 方式」加總，以及當天有出席、還有未付卡的學生；顯示在點名完成頁（`CheckPeriodSuccess/DayCollections.tsx`）。點名名單（`StudentOption`）另標「未付 $X」「新學員」（`GET /api/students` 的 `unpaidAmount` / `isNewStudent`）。

- **下課對帳的「收到的錢」**（`GET /api/student-cards/collections?date=`）＝當天確認付款的課卡 **＋當天收的單堂費**
  （`DropInCharge.paidAt`），併成「收款人 × 方式」一列一筆，另回 `collectedTotal`／`collectedCount`。
  2026-11 以前只算課卡，收單堂現金的人跟畫面對不起來。這個數字是**整間教室那一天**的實收，不是這堂課的；
  跟旁邊的「這堂收入」（出席的人各扣一堂的價值）是兩回事，完成頁有一行說明。

### 收款頁、補卡頁（2026-12，每日營運改版 S3）

未付的錢原本散在鈴鐺、點名列、收入頁抽屜三處（盤點 B9），收成兩頁（`src/features/payments/`）：

- **`/payments` 收款**（設計稿 Ops9）：分頁「還沒付／已確認」，`?tab=confirmed` 直接開後者。
  - 還沒付：課卡＋單堂＋整期排在一起，資料就是全教室的 `getTodos()`（`unpaidCards / unpaidDropIns / unpaidEnrollments`），不另寫查詢。
    `unpaidGroups()`（`payments.ts`，純函式有測試）分成「今天下課要收」（今天買的／今天被扣過的未付卡、今天那堂的單堂、今天報的整期）
    和「之前欠的」（標欠幾天，超過 7 天標紅）。
  - 已確認：`GET /api/payments/confirmed?month=YYYY-MM`（`src/service/payments.ts`）列那個月（依 `paidAt`，台北時間）確認收款的每一筆＋
    「錢在誰手上」（依收款人加總，現金／轉帳各幾筆）。$0 的、轉換／轉讓來的卡不列（同下課對帳）。
  - 導覽列把 `/payments` 算在「收入」底下（`isNavActive()`，`navConfig.ts`）；收入頁的「N 筆還沒收」四個分頁都顯示、連到這裡
    （原本的未付抽屜 `UnpaidTab` 已移除）。
- **確認收款抽屜**（Ops10，`ConfirmPaymentDrawer`）：課卡、單堂、整期共用一張——大金額、現金／轉帳（轉帳才有末五碼）、錢在誰手上
  （成員 ≤3 人是一排按鈕，再多用下拉；只有一個人就不問）。**金額只有單堂、整期能改**：單堂帶 `amount` 給既有的 confirm-payment，
  整期先 `PATCH /api/lesson-enrollments/[id]` 改價再確認（價錢記在報名上）。課卡的價錢是買的時候定的，不在這裡改。
  設計稿上的 LINE Pay 不做（2026-12-20 定案）。今天頁、鈴鐺的單堂未付也改成就地開這張，不用再跳去點名結果頁。
- **`/payments/bind-cards` 補卡**（Ops7）：列 `unboundAttendance`。每筆用出席 API 已經算好的 `recommendedStudentCardId`
  （照資格與優先順序挑的，剩的堂數要夠扣）當建議 →「扣 進階6堂 · 剩 6 → 5」一鍵（走既有的 consume）；有好幾張再多一個「選擇一張使用」。
  沒有能用的卡就是點名結果頁那一套 `PendingRecordAction`（買卡並使用／單堂），課程有開放單堂時多一個「這堂不收」
  （= 單堂 $0、已付，先跳確認）。**建議卡沒有另寫 server 查詢**——跟點名結果頁用同一份判斷，才不會兩邊不一致。
- 沒做（刻意）：收入頁上半照 Ops6 重排。收入頁 2026-12-22 才改成「三本日曆」，「錢在誰手上」課卡分頁已經有；這次只換未付的入口。

## 合併學員

同一個人兩筆資料（多半是門口自助登記的新同學 ↔ 沒綁 LINE 的舊生）：學生詳情 ⋯「合併到另一位學員」，或待處理「可能重複」（帶 `?mergeInto=<id>` 直接開）。

- `GET /api/students/[id]/merge-preview?targetId=` / `POST /api/students/[id]/merge { targetId, keepLineFrom? }`，`src/service/studentMerge.ts`，單一 transaction（先鎖兩列）。
- `[id]` 是**被併掉**的（source），`targetId` 是保留的。課卡、出席、Event、續卡提醒紀錄直接搬；`LessonStudent`、`StudentTag` 去重後搬；舞種資格同舞種取較高 level。
- 同一時段兩邊都有出席（`@@unique([lessonPeriodId, studentId])`）：保留有綁卡的那筆（都有就保留 target 的），刪掉的那筆若有扣堂就退回它的卡。
- LINE：target 沒綁就移過去；兩邊綁了不同 LINE 必須帶 `keepLineFrom`（否則 400 `LINE_CONFLICT`）。`LineAccount.selectedStudentId` 跟著改指 target。
- source 封存（`archivedAt`）並記 `mergedIntoId`（純 Int、無 FK），不硬刪。

## 未綁定 LINE 的學員（上課前先綁好）

`/students/line-invites`（入口：學生名單底部「未綁定 LINE N 位」）：在籍、`lineUserId IS NULL` 的學生，依最近出席排序。`GET /api/students/line-invites` 每列附好可以貼到 LINE 的邀請文字（內含綁定 deep link，`src/service/lineInvite.ts`；**先在 GET 拿到文字，點擊時同步寫剪貼簿**——iOS Safari 擋 await 之後的寫入），複製後 `POST /api/students/[id]/line-invite` 記 `Student.lineInviteSentAt` 顯示「已邀請」。系統無法主動傳訊息給還沒加官方帳號的人，所以由老師傳。

## 課卡頁（價目表，2026-10）

`/cards` 是一張**依舞種分組的價目表**（`features/cards/CardList`）：組順序照教室的舞種排序、不限舞種排最後；組內一般 → 複習 → 體驗、再依堂數（`groupByDanceStyle`，`cardInsights.ts`）。分頁「開放購買／已下架」取代舊的「停用」摺疊區。

- **詳情點了才出現**：桌面是右側抽屜（`components/SideSheet.tsx`，背景調暗不模糊、有上一個／下一個），選取鏡射到 `?card=<id>`；手機是整頁 `/cards/[id]`。桌面打開 `/cards/[id]` 會導回 `/cards?card=<id>`——桌面只有一種呈現。
- **編輯／複製在同一個抽屜裡換成表單**，不疊第二層彈窗；手機用底部 `Drawer`。兩個外殼共用 `CardForm/useCardForm.ts`。
- **「這張卡給誰買」是三選一**（一般／複習／體驗），存回 `isPracticeCard` / `isTrial` 兩個布林（`cardKind` / `kindFlags`）；舊資料兩個都開時以複習卡為準。
- **改價只影響之後的購買**：表單上直接寫明；詳情列出 `issuedPrices`（`GET /api/cards/[id]`，依 `basePrice` 分組、只算 `origin = PURCHASE`，不含轉換／轉讓卡），看得到手上的卡照哪個價算。
- 「每堂省 $X」與表單的單堂價比較**只在同舞種的一般方案之間**——不限舞種那組常混著私人課，比了會誤導。

## 課卡轉換（StudentCard 轉換 / 淘汰舊卡種）

`POST /api/students/[id]/student-cards/[studentCardId]/convert`
（body：`targetCardId`、可選 `sessions`、可選 `note`）

用途：淘汰舊卡種時把學生手上還沒用完的卡換成新卡種。
例：Level 1 卡等堂升級成 Level 2 卡；複習卡剩 3 堂（含以內）折抵成 1 堂 Level 2 卡。

行為：

- 新卡 `origin = CONVERSION`、`isPaid = true`（無金流，避免落入未付款催收清單）
- 新卡 `finalPrice` = **舊卡剩餘價值** = `舊卡單堂價 × 舊卡剩餘堂數`
- 新卡 `totalSessions` = `sessions`，未指定時預設 = **剩餘價值 ÷ 新卡牌價單堂價（`card.price / card.sessions`），四捨五入、至少 1 堂**。
  換算是純函式 `src/domains/cardConversion`（`residualValueOf` / `suggestConversion`），轉換表單的即時預覽與 API 預設值共用同一份
- 老師可以手動改堂數。**超過換算值只提醒、不擋**（UI 紅字「以牌價計多 $X」）——補償／加碼是正當情境（2026-10-02 定案）。
  4.29 給 5 堂這種取整誤差不算加贈：門檻是換算值的無條件進位
- **未付款的卡不能轉換**（API 400 `CARD_UNPAID`、選單項目停用並寫「請先確認付款」）：
  新卡一律 `isPaid = true`，放行的話那筆欠款會憑空消失
- 舊卡設 `expiredAt`、`convertedToId` 指向新卡，`note` **附加**轉換說明（不覆蓋既有備註）；
  自動備註與 Event 都帶卡片編號（「已轉換為 #A0873「Level 2」4 堂…」、「由 #A0412「Level 1」剩餘 5 堂轉換而來。」）
- `remainingSessions` 刻意不歸零，與一般停用一致
- 轉成複習卡時照樣走 `canBuyCard` 資格檢查，不能靠轉換繞過
- 寫 `Event`（課卡轉換）並刷新 Needs Renewal tag

**營收語意（改動這裡前務必看懂）**：

- **課卡月營收**（`income/card-monthly`，依購買日認列全額）必須 `where: { origin: "PURCHASE" }`，
  否則同一筆錢會在原始購買月與轉換月各算一次。
- **每日營收**（`periodRevenue` = `finalPrice / totalSessions`）照常攤提。因為新卡帶走的是
  剩餘價值，全期間總營收守恆；複習卡 3 堂折 1 堂時，那 1 堂會認列原本 3 堂的金額，這是刻意的。
- 學生 overview 的 `cardCount` / `totalSpend` / `totalSaved` 同樣只算 `origin = PURCHASE`。

轉換鏈的 FK（`convertedToId`）放在**舊卡**上指向新卡，所以支援多張舊卡合併成一張新卡。

**轉換鏈的顯示**：學生詳情（含公開頁／LIFF，`buildStudentDetailPayload`）的每張卡多帶
`convertedTo` / `convertedFrom`（`conversionLinksInclude`，`src/service/studentDetail.ts`，白名單欄位）。
新卡顯示「來自 #A0412 …」、舊卡標「已轉換」並顯示「已轉換為 #A0873 …」，剩餘堂數改稱「轉出堂數」。
後台點那一列會捲到另一端的卡並短暫高亮（被卡種篩選藏起來就先切回「全部」）；公開頁／LIFF 只顯示不跳轉。

## 課卡合併（幾張卡的剩餘堂數併成一張，2026-11-30）

`POST /api/students/[id]/student-cards/merge`（body：`studentCardIds`（≥ 2）、`targetCardId`、可選 `note`）；寫入在 `performMerge`（`src/service/studentCardConversion.ts`），可否合併與結果計算是純函式 `canMergeCard` / `mergeResultOf`（`src/domains/cardConversion`）。

用途：外師課一次扣 2 格，學生手上兩張卡各剩 1 堂。就是**多對一的課卡轉換**：

- 新卡 `origin = CONVERSION`、`totalSessions` = 舊卡剩餘堂數加總（不換算、不能改）、`finalPrice` = 各舊卡剩餘價值加總、`isPaid = true`；每日營收照常攤提，總額守恆。
- 新卡的卡種只能是**其中一張舊卡的卡種**（API 400 `TARGET_NOT_IN_SOURCES`）；併成複習卡照樣檢查資格。
- 舊卡必須有效、有剩、已收款、不是體驗卡；搶先以 `updateMany where expiredAt = null …` 標結束，數量不對就整筆 rollback（409）。
- 舊卡 `convertedToId` 指向新卡、備註附加「已合併到 #A0113…」；新卡備註「由 #A0066「…」剩 1 堂、#A0107「…」剩 1 堂合併而來。」；Event「課卡合併」。
- 顯示：`convertedFrom` 有兩張以上就寫「合併」而不是「轉換」。
- 入口：學生課卡詳情的「合併」（`MergeCard.tsx`，有其他可合併的卡才出現）；點名頁的「合併 N 張卡後使用」（見「一次扣多格」）。

## 課卡轉讓（剩餘堂數給另一位學生）

`POST /api/students/[id]/student-cards/[studentCardId]/transfer`（body：`toStudentId`、可選 `note`）；
寫入在 `performTransfer`（`src/service/studentCardTransfer.ts`）。2026-10-26 定案：**剩下的堂數整批轉，不能只轉一部分**。

- 對方拿到**同卡種**的新卡：`origin = TRANSFER`、`totalSessions = remainingSessions = 舊卡剩餘堂數`、
  `finalPrice = basePrice = 舊卡剩餘價值`（`residualValueOf`，單堂價不變，每日營收照常攤提、總額守恆）、
  `isPaid = true` 但 **`paidByUserId = null`**（錢在原卡收過了，沒有人手上多了錢）
- 舊卡設 `expiredAt` 與 `transferredToId`（一對一、`@unique`，放在舊卡上指向新卡）；`remainingSessions` 不歸零＝轉讓了幾堂。
  搶先以 `updateMany where expiredAt = null` 標結束，同一張卡同時轉兩次只有一個會成功
- 原因（`note`）寫進新卡備註、附加到舊卡備註；兩位學生各寫一筆 `Event`（課卡轉讓），兩位都刷新 Needs Renewal tag
- 擋：未付款（`CARD_UNPAID`，同轉換）、體驗課卡（`CARD_TRIAL`）、已結束、轉給自己（`SAME_STUDENT`）、
  別的教室（404）、已封存的學生（`STUDENT_ARCHIVED`）；複習卡要對方 `canBuyCard` 通過（403 `STUDENT_NOT_QUALIFIED`）
- 營收：所有「真的有金流」的統計都只算 `origin = PURCHASE`（課卡月營收、卡種營收、學生 overview），
  下課對帳（`student-cards/collections`）也是——轉換／轉讓的卡 `isPaid + paidAt` 都有值，不篩會被當成當天收的錢
- 轉換鏈或轉讓鏈上的卡（任一端）**不能刪除**，只能停用；刪了另一端會斷、轉入的堂數也會消失
- 顯示：老師端帶 `transferredTo` / `transferredFrom`（`transferLinksInclude`，含對方學生 id、名字）；
  公開頁／LIFF 用 `publicTransferLinksInclude`，**不帶對方名字**，只顯示編號

課卡的預覽（票根：每堂一顆圓點，可用綠、已上灰、轉讓出去綠色虛線圈）與詳情（票根＋「紀錄」時間線）的設計稿：
https://claude.ai/artifact/CXhjEmTYUz9MDHurt4zNdH

## 卡片編號（StudentCard.serialNumber）

每張 StudentCard 有一個**教室內流水號** `serialNumber`（從 1 開始），顯示成一個字母加四位數：
`#A0001`…`#A9999` → `#B0001`…（每個字母都從 0001 起、沒有 0000，一個字母 9999 張）。
格式化／解析是純函式 `src/lib/cardSerial.ts`（`formatCardSerial` / `parseCardSerial`），UI 用 `<CardSerial>`。

- **發號**：`nextCardSerial(tx, classroomId)`（`src/service/studentCardSerial.ts`）遞增 `Classroom.nextCardSerial`，
  必須在建卡的同一個 transaction 裡呼叫。所有建卡入口都走它：`createStudentCardInTx()`（後台買卡、LIFF 自助買卡、自助點名當場買卡、體驗名單）、`performConversion`、`performTransfer`。
  跟學生編號（`Classroom.nextStudentNumber`）同一個模式。
- **沒有 DB unique**：StudentCard 沒有 `classroomId`，加不了 `(classroomId, serialNumber)` 的唯一約束；
  唯一性由計數器那一列的 row lock 保證（同教室的並發建卡會排隊）。這是刻意的取捨——
  為了一個約束把 `classroomId` 反正規化到 StudentCard 不划算。**別在 transaction 外發號，也別用 `max + 1`。**
- **舊資料**：migration `20261002090000_add_student_card_serial` 依每間教室的 `createdAt, id` 順序補號，
  並把計數器推到 `max + 1`。`npm run db:deploy` 套用即補齊 production。
- **顯示位置**：學生詳情的卡片（後台、公開頁、LIFF）、轉換表單、點名選卡（`ChooseCardForm`）、卡種詳情的持卡人列表。
- **搜尋**：`GET /api/students?query=` 若 query 長得像卡號（`A0412`、`#a0412`）會多比對持有該卡的學生（含已結束的卡）。

## 課卡備註（StudentCard.note）

`PATCH /api/students/[id]/student-cards/[studentCardId]`（body：`note`，上限 500 字，
空字串或 `null` 皆清除）。任何狀態的卡都能編輯，包含已停用的卡。
轉換流程會自動寫入這個欄位，手動編輯會覆蓋系統文字 — 這是刻意的，老師有最終決定權。
購買時也能直接帶 `note`（`buyStudentCardSchema`，同樣上限 500 字，空白視為沒填）。

## 學生封存（Student.archivedAt）

學生**沒有刪除**，只有封存：`PATCH /api/students/[id]` body `{ archived: true | false }`。
封存不動任何課卡、出席、收入資料，隨時可還原。

- 老師端名單 `GET /api/students` 預設只列在籍；`?archived=1` 只列封存的。詳情頁照常可開。
- 學生端一律當作不存在：LIFF（`resolveOwnedStudent`、`/api/liff/me`、自助登記會當作這個 LINE 在該教室沒有學生）、
  LINE webhook 的「目前學生」、續卡提醒 cron。
- 不擋：已在課程名單裡的點名、收入與歷史報表。

## 學生詳情的出席統計

`overview.attendedCount` = 出席過的**時段數**；`thisMonthCount` / `lastMonthCount` 依
`lessonPeriod.startTime` 以台北時區分月（`attendanceCounts`，`src/service/studentDetail.ts`）。
舊的 `attendLessonCount`（其實是報名門數）已移除。老師端與公開頁／LIFF 共用
`buildAttendanceViews` 組 `attendancesByLesson` / `attendancesByDate`，後者每筆帶舞種、
扣的卡（`studentCard`）、`source` 與 `pending`（自助簽到、老師尚未定案）。
`attendancesByLesson` 每門課帶 `danceStyle` / `level` / `status`，每個時段帶 `periodNumber`
（第 N 堂）、`studentCard`、`pending`；前端「依課程」把所有課畫在同一條週軸上
（`AttendSection/lessonTimeline.ts`：缺席＝老師點過名但沒來，同週有缺就算缺，最多 36 週）。

## Tag 系統

- `Tag` / `StudentTag`：教室層級的自由標籤，學生編輯頁可增刪。
- **"Needs Renewal"** 由系統自動維護（`src/service/studentTag.ts` 的
  `refreshNeedsRenewalTag`）：學生**手上沒有任何能用的卡**（買過多堂卡、現在全用完，也不在整期報名期間）→ 自動加 tag，買新卡/退堂 → 自動移除。
  觸發點：點名（含取消勾選退堂）、買卡、課卡轉換／轉讓、停用課卡、合併學員、整期報名／取消報名、課程結束或重開（`refreshLesson()` 狀態改變時 `refreshNeedsRenewalForLesson()`）。**不要手動增刪這個 tag 的邏輯**，改
  `findExhaustedRenewableCard` 即可（見下一節）。

## 續卡提醒推播（每日 cron）

判定的**唯一出處**是 `src/service/studentTag.ts` 的 **`findExhaustedRenewableCard(studentId)`**：
**手上沒有任何能用的卡**才算（2026-11-26 改；以前是「同卡種最新那張剩 0」，A 卡用完但還有 B 卡的人也被列進來）：
還有任何一張沒過期、有剩餘堂數的卡（未付款、體驗卡都算）→ null；正在整期報名期間（那門課 `status = inProgress`）→ null；
否則回傳最近買的那張用完的多堂卡（`totalSessions > 1`、非體驗卡）——只有體驗卡或只付過單堂的人沒有這種卡，所以不算「續」。
舊規則留下的 tag 由 migration `20261126000000_prune_needs_renewal_tags` 清一次。
`refreshNeedsRenewalTag()`（"Needs Renewal" tag）、續卡推播與老師端「需續約」App 推播都建立在它之上。
**要改續卡規則就改這個函式，不要在別處另寫一套。**

| 環節 | 位置 |
|---|---|
| 排程宣告 | `vercel.json` 的 `schedules.renewal-reminders`：每天台北 10:00（2026-12-23 接上） |
| 進入點 | `GET /api/cron/renewal-reminders`（**GET**，path 型排程只發 GET） |
| 名單與推播 | `src/service/renewalReminder.ts` |
| 訊息 | `src/lib/line.ts` 的 `buildRenewalReminderFlex()` + `pushMessage()` |

**驗證**：`/api` 在 middleware 是公開的，route 自己比對
`Authorization: Bearer <CRON_SECRET>`（timing-safe；Vercel 設了 `CRON_SECRET` 會自動帶）。
**`CRON_SECRET` 未設定就一律拒絕。**

**教室開關**（2026-12-24 起在「教室設定 → 學生提醒」，只有管理員能改；`src/service/classroomReminders.ts`）：`Classroom.renewalReminderEnabled`，
**預設關**。舊的環境變數 `RENEWAL_REMINDER_CLASSROOM_IDS` 已經不讀了。設定頁會列出「現在開會發給誰」，跟排程用同一份判定。

**30 天內有來上課才推**（`RENEWAL_REMINDER_ACTIVE_DAYS`，2026-12-23）：最後一次上課（已開始的時段）
超過 30 天、或從沒上過課的人不推——卡用完就沒再來的人（幾個月前離開的）突然收到「你的課卡用完囉」很怪。
這只管「推不推」，**不改** `findExhaustedRenewableCard()` 與 "Needs Renewal" tag；那些人仍在老師端的「已經沒卡」裡。

**冷卻**（`Classroom.reminderCooldownDays`，預設 14 天），紀錄在 `RenewalReminder` 表。
**刻意不放進 `Event`**——`GET /api/students/[id]/events` 會把所有 event 畫在學生頁
時間軸上，推播紀錄放進去會污染 UI。

**兩層判定**：`Needs Renewal` tag 當預篩（縮小範圍），再逐人呼叫
`findExhaustedRenewableCard()` 複驗 —— 複驗擋掉 tag 漂移，也拿到卡名與 `studentCardId`。
封存教室（`Classroom.deletedAt`）要自己擋，cron 沒有 `apiRoute` 的 membership 檢查。

**推失敗不寫紀錄**：`pushMessage()` 回傳 `boolean`（不 throw，外呼失敗照慣例吞掉），
失敗就不落 `RenewalReminder`，否則 token 壞掉會靜靜地把冷卻期燒掉。

**管道**（2026-12-23）：候選人的 LINE 有 `StudentPushToken` 就走 App 推播（`channel: "app"`），沒有、或 App 送不到才走 LINE，不會兩邊都收。教室開關和冷卻兩種管道都一樣適用；結果的 `viaApp` 是走 App 的則數。

**`?dryRun=1`** 只回名單、不推播也不寫紀錄：`candidates`（會推的，含 `lastAttendedAt`）＋
`inactive`（卡用完、綁了 LINE，但太久沒來所以不推的）。開一間教室或改判定邏輯前先用它確認名單。
**`?dryRun=1&classroomIds=3,8`** 可以看還沒開的教室「開了會推給誰」；`classroomIds` 只在 dryRun 有效，
實跑永遠只看教室開關。

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" \
  "https://googoocard.vercel.app/api/cron/renewal-reminders?dryRun=1&classroomIds=3"
```

測試一律 `vi.mock("@/lib/line")` 攔 `pushMessage`，**絕不可打到真實 LINE API**。

### 開一間教室

「教室設定 → 學生提醒」看名單 → 打開開關。隔天 10:00 第一次推，名單上的人各一則，之後照冷卻天數不重複；要停就關掉，不用重新部署。
從封存還原的教室兩個開關都會關掉。staging 不會推（`NEXT_PUBLIC_APP_ENV=staging` 關掉所有外推）。
LINE 官方帳號的免費推播則數有上限，名單大的教室開之前先算一下。

## 課卡使用期限（2026-12-24）

方案可以設「幾天內用完」（`Card.validDays`，null = 不限期，**預設**）。買的那天算出最後能用的那天，抄到 `StudentCard.validUntil`（台北日期、**含當天**）；之後改方案不影響已經賣出的卡。日期換算都在 `src/lib/cardValidity.ts`。

- **隔天才補點名**：卡雖然已經停用，只要那堂課在期限內（`usableOn()`），點名引擎、點名頁預覽照樣扣得到。
- **能不能用一律只看 `expiredAt`**（補點名除外）：`GET /api/cron/card-expiry`（每天台北 00:10，`vercel.json`）把過了 `validUntil` 的卡停用（`expireOverdueCards()`，`src/service/cardExpiry.ts`）並刷新 Needs Renewal tag（半夜跑的，不推播老師）。畫面靠 `lapsed()` 分辨「過期」和「老師手動停用」。
- **老師改期限**：課卡詳情「使用期限 → 修改」（`ValidityDrawer`，`PUT .../student-cards/[studentCardId]/validity`）：改日期、延長 30 天、改成不限期；已經過期的卡改到今天之後就恢復可用。
- 轉讓、轉換出來的新卡沿用原卡的期限；推薦用哪張卡時，剩最少的優先，再來是期限最近的。
- **到期前提醒**：`Classroom.expiryReminderEnabled`（預設關）＋ `expiryReminderDays`，跟續卡提醒同一支每天 10:00 的排程。一位學生一則、每張卡只提醒一次（`StudentCard.expiryRemindedAt`），本來期限就比提醒天數短的卡不發，有 App 走 App、沒有才走 LINE。
- 測試：`tests/api/card-validity.test.ts`。

## 待處理與老師端 App 推播（2026-10）

「待處理」是老師需要動手處理的事，**是狀態不是訊息紀錄**：每一類直接從現有資料查，處理完就自動消失，
沒有通知表。唯一定義在 `src/service/todos.ts`（`getTodos()` / `countTodos()`），網頁鈴鐺
（`src/features/TodoBell.tsx`）、App（`mobile/`，S3 起）的待處理分頁、推播的 App 圖示數字都讀它。

| 類別（`TodoType`） | 怎麼算 | 處理完 | 推播觸發點 |
|---|---|---|---|
| `UNPAID_CARD` 待確認收款 | `StudentCard.isPaid = false`（封存學生照列，欠款還是欠款），**拖越久排越前**，附已用堂數 | 確認付款 | 下課結帳（每堂一則）；學生不是在上課時買的卡，買的當下推 |
| `NEEDS_RENEWAL` 需續約 | 「Needs Renewal」tag（＝已經沒卡），排除封存學生；**只列 7 天內有來上課的**（`RENEWAL_ACTIVE_DAYS`，2026-11-26 從 30 天改短：使用者只想提醒「上週有來、現在真的沒卡」的人），更久沒來的只回 `inactiveRenewalCount`。查詢時再擋一次「手上有能用的卡／在整期期間」，tag 慢一拍也不會列錯。畫面上叫「已經沒卡」。每列附 `lastAttendedAt`、`lineBound`、`lastRemindedAt`（這次用完後的 LINE 續卡提醒） | 買新卡 → tag 移除 | `refreshNeedsRenewalTag()` 裡 tag **這次才加上**（`createMany skipDuplicates` 的 count = 1） |
| `UNBOUND_ATTENDANCE` 出席沒綁課卡 | `AttendanceRecord.studentCardId = null` | 綁上課卡 | 下課結帳（每堂一則） |
| 體驗後還沒買卡（**不是** `TodoType`、不推播） | 14 天內（`TRIAL_FOLLOW_UP_DAYS`）用體驗卡上過課、沒有任何非體驗卡的在籍學生，`trialFollowUps` | 買正式卡，或過了 14 天 | 無 |
| 可能重複（**不是** `TodoType`、不推播） | 同教室、在籍、名字相同（trim、不分大小寫）的學生組，`findPossibleDuplicates()` | 合併學員或改名 | 無 |

**兩層：要處理 vs. 提醒**（2026-10-26）。待確認收款＋出席沒綁課卡是「已經發生、要現在補」的 → `urgentCount`；
需續約、體驗後沒買卡、可能重複是「值得知道」的 → `reminderCount`。**紅色數字只算 `urgentCount`**：
鈴鐺、App 圖示、推播 badge（`countTodos()`）、Badging API 都是；`total` 留著等於 `urgentCount`（舊版 App 拿它設圖示）。
只剩提醒時鈴鐺顯示灰點、不顯示數字；底部「學生」分頁與側欄不再掛需續約人數（同一畫面兩個數字會打架，改看學生列表的篩選 chip）。

**範圍：我的課 vs. 全教室**（2026-11-26）。`GET /api/todos?scope=mine` → `getTodos(classroomId, now, { teacherId })` 只留「我的課」＝這位成員連著的 `Teacher` 教的＋當小幫手的課（`myLessonWhere()`）：
單堂未付、整期未付、出席沒綁卡、體驗後沒買卡看那堂課是不是我的；需續約看 7 天內有沒有來過我的課；**課卡未付沒記在哪堂課買的，用「這張卡在我的課被扣過」判斷**——在學生頁買了還沒用的未付卡只有全教室看得到（使用者同意的取捨）；可能重複、LINE 自助認領是整間教室的事，我的課不列。
鈴鐺右上可切「我的課／全教室」，管理員預設全教室、老師與小幫手預設我的課，數字跟著目前的範圍；今天頁的列點下去用 `openTodoBell({ scope, tab })` 停在同一個範圍。
**推播 badge、`countTodos()`、App 的原生待處理頁不分範圍，一律全教室**（省略 `scope`）。

鈴鐺分「要處理／提醒」兩頁。未付的（課卡、單堂、整期）**就地**開 `ConfirmPaymentDrawer` 確認收款
（掛在 Popover 外面——Popover 一被點到外面就關，掛在裡面會連對話框一起卸載）；「補卡」連到補卡頁
`/payments/bind-cards`（2026-12 起，原本的 `BindAttendanceCardDialog` 已移除）。上面兩格摘要點下去是補卡頁、收款頁。

老師自己在後台建未付款卡、點名時沒卡，當下**不推**（人就在現場），但會出現在待處理，那堂下課時還沒處理也會算進下課結帳。

**推播**：`src/service/push.ts` 的 `notifyClassroom(classroomId, push, context)` → 教室所有 membership，
每個人依自己這一類的**範圍**決定收不收（2026-12-10，`src/lib/notificationTypes.ts`）：

- 範圍 = `NotificationPreference.scope`：`OFF` 關／`MINE` 我的課／`ALL` 全教室；**沒存過 = 建議的預設**
  （`recommended`，2026-12-15 改）。原則是**要動手的才響，只是讓你知道的不響**：上課前提醒、該點名了、排課通知、
  昨天還沒點名（管理員）開；下課結帳不分身分都是我的課；已經沒卡、新同學關。
- **下課結帳**（`CHECKOUT`，2026-12-15）＝原本的待確認收款＋出席沒有課卡：時段一結束，把這堂來的人裡單堂／課卡／整期
  未付的、沒有課卡的合併成一則（`src/service/checkout.ts`，跟 `lesson-reminders` 同一個排程，
  `LessonPeriod.checkoutReminderSentAt` 防重複，沒人要結帳不推但照樣標記）。標記之後才自助簽到又要收錢的，`selfCheckIn()` 當下推。
  **這堂課（或這位學生 30 天內的課）找不到有帳號的老師／小幫手時，選「我的課」的管理員也收**（外師的課）。
  舊列舉值 `UNPAID_CARD`、`UNBOUND_ATTENDANCE` 不再發，只留給舊版 App 的請求對應（`activeType()`）。
- 「我的課」看 `context`：`lessonId` → 我教或當小幫手的這堂課；只有 `studentId` → 這位學生 30 天內
  （`MINE_STUDENT_DAYS`）上過我的課（LIFF 買卡、需續約）；都沒有 → 整間教室的事，只有全教室的人收。
- 只發給特定人的（上課前提醒、該點名了、排課通知、昨天還沒點名）走 `notifyMembers(classroomId, userIds, push)`，
  只看關或開。
- 新同學（`NEW_STUDENT`）：`selfCheckIn()` 寫入前這位學生一筆出席都沒有 → 寫入後推。
- 排課通知（`LESSON_ASSIGNED`）：新增／編輯課程（`POST /api/lessons`、`PUT /api/lessons/[id]`）新排進來的老師／小幫手，
  `src/service/lessonAssignment.ts`；自己排自己、翻新精靈整理舊課不推。
- 昨天還沒點名（`ATTENDANCE_OVERDUE`）：只給管理員，每天 09:00（台北）`/api/cron/attendance-overdue`，
  `src/service/attendanceOverdue.ts`，每間教室彙整一則，`LessonPeriod.overdueReminderSentAt` 防重複。
- `GET /api/notification-preferences` 無參數 = 舊版 App 的 `{ [type]: boolean }`；`?v=2` = `{ items: [...] }`，
  只列這個身分看得到的，**分組、文字、推播範例、建議值都在裡面**，網頁與 App 照這份畫。`PUT` 收 `{ type, scope }`
  或舊的 `{ type, enabled }`；`DELETE` = 恢復建議設定（刪掉自己在這間教室存過的偏好）。
- **設定頁**（2026-12-15 改版，設計稿 https://claude.ai/artifact/95Lze39nKYdcDZnbJjq3d1）：網頁 `/account/notifications`
  （`src/features/notifications/`，`?type=` 記選到哪一種；入口在帳號頁、帳號選單、手機「更多」），App 是
  `mobile/src/app/notifications.tsx`＋`notification-detail.tsx`（入口在「教室」分頁）。列表只放名稱和開關，
  說明與範例都在細節裡；這個裝置還沒開通知時最上面放範例和開啟按鈕。

兩個管道同時發、各自吞錯：
- **App**：他們的 `PushToken` → `src/lib/expoPush.ts` → Expo Push Service（iOS 轉 APNs，日後 Android 轉 FCM）。
- **網頁**：他們的 `WebPushSubscription` → `src/lib/webPush.ts`（`web-push` 套件，標準 VAPID，瀏覽器自己的推播服務送達，
  不用第三方帳號）。404/410 的訂閱刪掉。沒設 `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` 就不發。
  - 瀏覽器端：`/account/notifications` 的「這個裝置」開關（`src/hooks/useWebPush.ts`）註冊 `public/sw.js`、訂閱、`POST /api/web-push-subscriptions`；
    登出時 `disableWebPushOnLogout()` 退訂。**iPhone 要先加到主畫面（iOS 16.4+）才收得到**，瀏覽器分頁會顯示提示。
  - 點通知 → `/notification?classroomId=&next=`（`src/app/notification/page.tsx`）先切教室再整頁跳過去。
  - 主畫面圖示數字：推播時 sw.js 設、`TodoBell` 載入時也設（Badging API）。
- **永遠不 throw**，一律在交易 commit 之後呼叫——推播失敗不能讓學生買卡／簽到失敗。
- **所有教室都發**（原本的教室白名單 `PUSH_CLASSROOM_IDS` 在 2026-10 拿掉了）：收不收由老師自己決定——
  要裝 App 或在 `/account/notifications` 開啟這個裝置的通知，再依類別關。封存教室自己擋。
  本機會發給本機資料庫裡的訂閱（就是開發者自己的瀏覽器）；測試一律 mock 兩個管道。
- Expo 回 `DeviceNotRegistered` 的 token 直接刪掉。
- `EXPO_ACCESS_TOKEN` 只有在 Expo 後台開了 Enhanced push security 才需要。
- 測試一律 `vi.mock("@/lib/expoPush")`（`tests/api/todos-push.test.ts`）。

**API**：`GET /api/todos`（apiRoute）、`POST/DELETE /api/push-tokens`（sessionRoute；token 掛在人身上，
同一支手機換帳號登入會改掛）、`GET/PUT /api/notification-preferences`（apiRoute，目前教室；沒存過 = 建議的預設）。

### 我的課排程提醒（2026-12-10）

不是待處理、是時間到了的提醒，`src/service/lessonReminders.ts`，`/api/cron/lesson-reminders`（GET + `CRON_SECRET`）由
`vercel.json` 的 Vercel Schedules 每 5 分鐘打一次（path 型排程；Preview／staging 預設不啟用，staging 本來也不發推播）。

| 類別（`NotificationType`） | 什麼時候 | 內容 | 點開 |
|---|---|---|---|
| `LESSON_START` 上課前提醒 | 時段 `startTime` 在現在之後 30 分鐘內 | 「快上課了：課名」／時間 · 分部 · 預計 N 人（預計會來＋整期，扣請假） | 點名頁 |
| `ATTENDANCE_DUE` 該點名了 | `endTime` 過了 15 分鐘、`attendanceTakenAt` 還是空的（下課超過 3 小時就不補發） | 「還沒點名：課名」／時間 已經下課，N 人自助簽到了 | 點名頁 |

- 同一個排程也發「下課結帳」（見上面「推播」）。
- **只發給這堂課的老師＋小幫手**（`LessonTeacher`／`LessonAssistant` → `Teacher.userId`，還是教室成員的），用 `notifyMembers()`；管理員不另外收。
- 每個時段各只發一次：`LessonPeriod.startReminderSentAt`／`attendanceReminderSentAt` 先用 `updateMany(where: null)` 搶到才發，排程重送或重疊不會重複推。
- 手動結束（`endedAt`）的課、封存教室不發。
- 偏好：只有開／關（見上面「推播」的範圍），網頁 `/account/notifications` 與 App 的通知頁各有開關。
- production 要設 `CRON_SECRET`（沒設路由一律 401，排程等於沒跑）。

### 一鍵照上次開課（2026-12-20）

`src/service/usualLessons.ts`。起因：Bailamore 週日 14:00／15:00 平常有課，12/20 沒排時段，學生在 LINE 簽到看不到，沒人發現。

- **規則**（`findUsualUnopened()`）：只看**持續開課**（`kind = ongoing`）、沒手動結束的課——固定期數的日期是事先排好的，少一天多半是故意的。最近 8 週裡同星期幾＋同開始時間（台北）至少 2 堂、最近一堂在 4 週內；今天那門課沒有任何時段、同課種（`groupId`）的別門課今天也沒有（換期了），也沒有蓋到它的停課（`closedCoversPeriod()`）。（原本想「4 週內 ≥2 堂」，但 Bailamore 實際資料是 11/15、11/29 各一堂、中間就沒開——正是要抓的情況，所以拉長成 8 週。）
- **開課**（`POST /api/lessons/[id]/quick-open`，`{ fromPeriodId, weeks: 1 | 4 }`）：照上次那堂的台北時分與長度開；`weeks: 4` 開今天加之後 3 週同一天。那天這門課已經有時段就跳過（重按不會開兩堂）；之後幾週碰到停課也跳過，今天的照開。回傳今天那堂的 `periodId`。建時段跟課程頁共用 `addLessonPeriods()`（`src/service/lesson.ts`：整期堂數檢查、重開手動結束的課、`refreshLesson`）。老師／小幫手／收的卡是 Lesson 層級，本來就跟上次一樣。
- **推播 `USUAL_LESSON_UNOPENED`**（同一支 `lesson-reminders` 排程）：開課前 60 分鐘落在這一輪的 5 分鐘窗內（`startTime ∈ (now+55m, now+60m]`）就發給那門課的老師＋小幫手（有帳號的），點開到 `/today`。**不記發過沒**：窗口只命中一次；有人開了或停課就不會被找到。老師都沒帳號的課不會有人收到。偏好只有開／關，預設開。

### 老師端 iOS App（`mobile/`）

Expo（SDK 57、Expo Router、EAS），架構照 `../dance-note/mobile`，開發規則見 `mobile/AGENTS.md`。
分頁：**今天**／課程／學生／收入（WebView 開網站；今天＝網站的 `/today`，2026-11 起取代原本第一格的待處理）、
**教室**（原生，檔名 `more.tsx`：標題是目前教室名稱，有多間時按了跳 ActionSheet 才切換；課卡／老師、待處理、通知、教室設定——行事曆 2026-12 併進課程分頁的月曆，這裡沒有入口了）＋**帳號**（`account.tsx`，教室頁右上頭像進來：條款、登出，刪除帳號放最底下——2026-12-10 使用者要求，避免誤觸切換教室和刪除帳號太顯眼）。
**待處理**（原生，`GET /api/todos`）是推進來的頁面 `app/todos.tsx`：今天頁的待處理那一列在 App 裡
`postMessage('app:todos?scope=…&tab=…')`（網頁的鈴鐺在 App 裡是藏的；1.0 的 App 只認得剛好等於 `app:todos` 的訊息，
網頁用 `isLegacyTodosApp()` 分辨），`WebScreen` 接到就帶著範圍與分頁 `router.push('/todos')`；「教室」分頁也有入口。
圖示上的數字在每次回到今天分頁時更新（`refreshBadge()`，全教室的數字）。網頁的 `/today` 對到 App 的第一個分頁（`tabRouteOf()`）。
登入畫面也是原生的：email／密碼，加上 Sign in with Apple 與 Google（ID token 交給 `POST /api/auth/oauth`）。

**原生畫面長得跟網頁一樣**（2026-12-09 對齊）：網頁改了這幾處，App 要跟著改——
- 待處理 ↔ 鈴鐺 `src/features/TodoBell.tsx`：要處理／提醒兩頁、我的課／全教室（管理員預設全教室）、同樣的區段與文案；
  就地操作有確認收款（課卡、整期、單堂，`mobile/src/components/ConfirmPaymentSheet.tsx` ↔ `ConfirmPaymentDrawer`）、LINE 自助認領的「沒問題／解除」。
  確認收款那張表跟網頁同一版（大金額、單堂／整期可「改金額」、成員 ≤3 人一排按鈕選錢在誰手上、只有一個人就不問）。
  「補卡」沒有原生表單，開網頁的補卡頁（`/payments/bind-cards`）；上面兩格點下去是補卡頁、收款頁（`/payments`），「久未上課」開學生名單的已經沒卡（2026-12-23 對齊第 1 階段的收款／補卡頁）。
- 底部導覽 ↔ `BottomNav.tsx`（白色膠囊、選中深綠實心、收入上的未付款數字）；教室 ↔ `MoreSheet.tsx`（App 改成清單列＋教室設定，不再是三格磚）；
  登入 ↔ `AuthScaffold` 手機版；顏色 `mobile/src/theme.ts` ↔ `globals.css`。圖示用 `lucide-react-native`（跟網頁同一套），
  英數字是 Poppins（`mobile/src/components/Text.tsx`，原生畫面的 `Text`／`TextInput` 一律從這裡 import）。
- 從「教室」分頁開的網頁（課卡、老師、教室設定）網頁上沒有返回鍵，`/web` 帶 `title` 時顯示原生標題列。
- 分頁裡的網頁走到別的分頁的首頁（今天頁的「看課程」）→ App 切到那個分頁，原分頁回到自己的首頁。
- 再點一次目前的分頁：在分頁首頁就捲回最上面，不然回到分頁首頁。
- **原生點名**（`mobile/src/app/check.tsx`，2026-12-23，設計稿 A「原生只勾人」 https://claude.ai/artifact/7mbudYBu3WB15ofmabGb1W ）：App 裡的點名頁是原生的，只記「誰有來」。
  - 資料一包：`GET /api/lessons/:id/periods/:periodId/app-attendance`（`src/service/appAttendance.ts`）——名單分四組（已經簽到／預計今天會到／這門課的學生／教室其他學生）、每列一個標籤一行字（伺服器用 `previewPeriodCards` 算好，App 不判斷卡況）、`recordStudentIds`、`mode`。`mode: "web"` = App 不接（已點過名、有人報整期），原生頁直接換成網頁的點名頁。
  - 離線：那一包存在手機（`mobile/src/lib/attendance.ts`，`Paths.document/attendance/`），回到今天分頁時先把今天前後還沒點名的幾堂抓好（`prefetchToday`）。送不出去就排進待送（`queue.json`），App 打開、回到前景、每 20 秒重送（`_layout.tsx` 的 `useFlushAttendance`）；只送「目前教室」的，點名頁開著的那一堂由畫面自己重試（背景不搶，免得把老師正在改的蓋掉）。連得上但伺服器不收的試 5 次後放棄並提醒重新點名，不卡住後面的。送出後刪掉那堂的暫存名單；`mode: "web"` 的不暫存。登出時刪名單、**留待送**（token 失效被登出時離線記下的不能不見；裡面只有 id 和課名）。已知限制：別間教室的待送要切回那間教室才會送，畫面上沒有地方看。
  - 送出跟網頁 `CheckPeriod` 同一個做法：先重抓現有紀錄，把勾的當下還不知道的人（之後才自助簽到的）一起留著再 POST；多張卡、引擎不決定的人帶 `cardChoices` = 剩最少的那張（`defaultCardId`），伺服器回 `card_not_usable` 就不指定重送一次。**不做**：當場選單堂／先記著、換卡、賣卡、新增學生、預計會來、整期請假——這些在下課結帳頁（點名結果頁）或右上角「網頁版」。
  - 入口：網頁裡連去 `…/check` 的連結被注入的 click 攔截（`app:check…`），`router.push` 過去的由 `app:state` 接手（開原生頁、網頁 `history.back()`）；推播的 `…/check` 直接開原生頁。`/web?raw=1`（`window.__gcWebCheck`）= 指定看網頁版，不攔。送出後 `/web` 開點名結果頁，今天／課程分頁重新載入。
  - 顏色（網頁點名列 `StudentOption` 同一套）：綠色只留給打勾；勾了不整列變綠、沒卡不整列變色、沒勾的人名字和頭像變淡。
- 點推播：`data.path` 是分頁首頁（常態課沒排、昨天好幾堂沒點名 → `/today`）就收掉疊著的頁面、切到那個分頁並請它重新進站（`reloadTab()` → `WebScreen` 的 `onTabReload`），今天頁的一鍵開課卡才會是最新的；其他路徑（點名頁、下課結帳＝點名結果頁、學生頁）照舊用 `/web` 推一頁。

**登入**：App 不用 cookie，用 bearer token。
- `POST /api/login` 帶 `X-Googoocard-Client: app` → body 回 `token`（`generateAppToken`，JWT 有 `app: true`、**沒有 classroomId**），不設 cookie。
- `readAuthSession()` 先讀 `Authorization: Bearer`，只接受 `app: true` 的 JWT（網頁 cookie 的 JWT 拿來當 bearer → 401）。
- App token 的「目前教室」= `User.currentClassroomId`，每個請求在 `decodeAuthToken()` 讀一次（順便擋已刪除帳號）。
  所以在 WebView 裡切換教室（會寫這個欄位），App 的原生畫面也跟著切；membership 照樣每次重驗。
- `POST /api/app/token`：只收 bearer，換一張新 token（App 每次啟動換，一個月內打開過就不會被登出）。
  只收 bearer 是故意的：網頁上的程式拿著 cookie 不能換到 App token。

**學生登入（App 1.2，2026-12-23）**：學生沒有 `User`，身分就是 LINE userId（用 Apple 登入的是 `apple:<sub>`，見下），所以走另一套 token（`src/lib/studentToken.ts`，`gcs.` 開頭、30 天），跟老師的互不通用。
- App 產生 verifier → 開 `GET /api/student-app/line/start?challenge=`（SHA-256，base64url）→ LINE 登入 → `/line/callback` 轉回 `googoocard://line-login?grant=…`（或 `error=canceled|expired|failed`）→ `POST /api/student-app/session { grant, verifier }` 換 token；`POST /api/student-app/token` 換新的。
- `verifyIdToken()`（`src/lib/line.ts`）認得這種 token，所以 `/api/liff/*` 全部直接能用；能看哪個學生照樣每次比對 `Student.lineUserId`。token 裡的 LINE 名字是登入當時的，`fromApp` 時不同步回學生資料。
- WebView 開 `/liff/*` 前注入 `window.__gcStudentToken`，`src/lib/liffClient.ts` 就不載 LIFF SDK。
- **同一個人是老師也是學生**：`User.lineUserId` = 老師帳號連結的 LINE（`src/service/studentApp.ts`，一個 LINE 只能連一個帳號）。`/api/student-app/link`（只收老師的 bearer）：GET 連過就給學生 token、POST `{ studentToken }` 連結、DELETE 解除；`session` 對連過的 LINE 會多回 `teacherToken`，所以**連結後 LINE 等於這個老師帳號的登入方式之一**。App 端兩個 token 都留著，`mode` 決定顯示哪組分頁（`mobile/src/lib/session.ts`）；一邊失效就留在另一邊。切換清單在「教室」分頁標題與學生的帳號頁（`mobile/src/lib/identities.ts`）。點老師的推播時若在學生身分會先切回老師。
- 學生分頁＝`mobile/src/app/student/`（簽到／課卡／課表／方案），各是一個 `StudentWebScreen`。網頁 → App：`app:student-account`（右上頭像 `AppAccountButton`）、`app:student-changed`（簽到、買卡、換教室 → 其他分頁重載）、`app:scan`（原生掃 QR，結果由 `window.__gcScanResult` 回來）、`app:back`（「關閉」→ 回簽到）。
- **學生推播**：token 存 `StudentPushToken`（掛在 LINE userId 上，`POST/DELETE /api/student-app/push-tokens`，只收學生 token）；發送一律走 `src/service/studentPush.ts` 的 `pushToStudentApps()`（回傳真的送到的 LINE userId，不 throw，staging 不發）。同一支手機有兩種身分時 `PushToken` 也有一筆，兩邊的通知都收；登出、解除連結時各自刪掉。通知的 data 帶 `audience: "student"`、`studentId`、`path`（四個分頁之一），App 點開會先切成那位學生（`mobile/src/app/_layout.tsx`）。
  - **上課提醒**（`src/service/studentReminders.ts`，跟老師提醒同一個 `lesson-reminders` 排程）：開始前 60 分鐘內，`LessonPeriod.studentReminderSentAt` 防重複。推給預計會來＋整期（扣請假）＋最近 2 堂點過名的來過的人；已簽到、封存的不推。一個 LINE 綁好幾位學生只收一則。**只走 App，沒裝的人不發**——LINE 主動推播有每月額度。
  - **續卡提醒**：有 App 走 App，沒裝或送不到才走 LINE，見「續卡提醒推播」。
- **Apple 登入**（給沒有 LINE 的學生，也是 App Store 4.8 的要求）：`POST /api/student-app/apple { idToken, name?, code? }` 換到同一種學生 token。身分存在同一個 `Student.lineUserId`，值是 `apple:<sub>`（`src/lib/studentIdentity.ts`），所以擁有權檢查不用分兩套；要打 LINE 的地方用 `isAppleIdentity()` 擋（`pushMessage` 直接回 false，續卡名單跳過沒開 App 通知的）。只向 Apple 要名字、不要 Email。名單 API 的 `lineBound` 意思是「有登入」，Apple 另帶 `appleLogin`。一位學生只有一種登入。refresh token 存 `StudentAppleAccount`（**秘密**，不回傳）。
- **學生刪除帳號**（App Store 5.1.1(v)）：`DELETE /api/student-app/account` → `deleteStudentAccount()`（`src/service/lineBinding.ts`）清掉這個身分的所有綁定、LINE 名稱與大頭照、推播 token、`LineAccount`、老師帳號的連結，Apple 的再撤銷授權（同一個 Apple 也是老師的登入方式時不撤）。**名字、課卡、出席、收入留在教室**（刻意：老師要對帳），設 `Student.accountDeletedAt`，名單顯示「帳號已刪除」、不再列入 LINE 邀請。本人掃門口 QR →「我來上過課」就能接回，重新綁定時清空這個欄位。
- 環境變數 `LINE_LOGIN_CHANNEL_SECRET`（跟 `LINE_LOGIN_CHANNEL_ID` 同一個 channel；沒設 → start 回 503），LINE Developers 要登記 callback `<網站>/api/student-app/line/callback`。

**WebView 的登入**：WebView 的第一個請求是 `POST /api/app/web-session?next=/path`（帶 bearer），
伺服器發一張綁目前教室的網頁 cookie、303 到 `next`（只接受站內路徑）。不用原生同步 cookie。
App 換教室時重新走一次（`epoch` 當 WebView 的 key）。

**網頁在 App 裡**：WebView 的 user agent 尾巴是 `GoogoocardApp/1.1`（`src/lib/inApp.ts`），並在載入前注入一段 CSS：
`data-in-app="hide"` 的元素（底部導覽、鈴鐺、切換教室——App 裡都是原生的）藏起來，
`data-in-app="no-bottom-pad"` 拿掉底部留白，`data-in-app="flush-bottom"` 把墊在網頁底部導覽上方的按鈕列貼回底部。「加到主畫面」引導在 App 裡當作已安裝，不出現。
WKWebView 做不到的按鈕也用 `hide` 藏掉：簽到 QR 的「列印看板」（`window.print`）與「開啟獨立顯示」（`_blank`）。
收入的「匯出 CSV」多標一個 `data-in-app-ok`：1.0 照樣藏，1.1 起不藏，按了由網頁 `postToApp('app:share-file{name,mime,content}')` 交給 App 開分享面板。

**網頁 → App 的訊息**（`postToApp()`，`src/lib/inApp.ts`；App 在 `WebScreen` 的 `onMessage` 接，不認得的一律忽略，所以新增訊息不會弄壞舊版）：
`app:back`、`app:todos?…`、`app:share-file…`、`app:classroom-changed`（在網頁裡建立／加入／退出／刪除教室後由 RTK 的 `onQueryStarted` 發出，
App 關掉推進來的那一頁並 bump `epoch`）、`app:state{path,dialog}`（App 注入的腳本自己回報，不是網頁程式發的：
只有列表／詳情這類「看資料」的頁面、而且沒開著對話框時才能下拉重新整理，`canPullToRefresh()`）。

**邀請連結開 App**（universal link，1.1 起）：`/.well-known/apple-app-site-association`（`src/app/.well-known/…/route.ts`）只列 `/invitations?token=…`；
App 的 `+native-intent.tsx` 把它記在 `pendingLink`，登入後由 `_layout.tsx` 用網頁打開邀請頁。要關掉就讓那支 route 回 404。
`app.json` 有相機／相簿的用途說明（學生大頭照的 `<input type="file">`）。
網頁遇到 401 會導到 `/login`：App 先用 `/api/app/token` 確認 token，真的失效才登出；還有效（被移出教室、教室封存）就關掉那一頁或讓分頁重新進站。

**App 內不能出現價格、方案、升級**（App Store 3.1.3(f)）——WebView 顯示的是整個網站，網站上要賣東西時記得用 `isInApp` 藏起來。

## 教室生命週期與角色

`Membership.role` 有四個值（`src/lib/roles.ts`），畫面上是三種角色（2026-10-26，設計稿：https://claude.ai/artifact/29gpTsPi7krWteueANXhiG）：

| role | 畫面 | 可做 | 不可做 |
|---|---|---|---|
| `owner` | 管理員（皇冠） | 建立教室的人，恰好一位（`Classroom.ownerId`）。管理員能做的全部＋封存教室、把教室交給別人 | 退出教室（要先轉出去）、被移除、被改角色 |
| `admin` | 管理員 | 邀請（指定角色）、改別人的角色、改連人員資料、移除成員（建立者除外） | 封存／轉移教室、改自己的角色 |
| `teacher` | 老師 | 日常功能全部 | 邀請、改角色、移除成員 |
| `assistant` | 小幫手 | 日常功能全部（跟老師一樣，收入頁、課卡價格也看得到改得到——刻意的決定） | 同老師 |

（每種角色都連著一筆人員資料，見下面「團隊＝名冊」。）

**只有「管人」這件事分權限**：邀請連結的建立／刪除（`/api/invite-tokens`）、`PATCH`／`DELETE /api/memberships/[id]` 走 `assertAdmin(role)`（`src/lib/authz.ts`，403 `NOT_CLASSROOM_ADMIN`）；其他所有 route 對三種角色一視同仁。

（2026-10-26～11-01 曾有「權限同捆包＋個人加減」與可開關的功能模組——水庫、技能樹——2026-11-01 整套移除，回到純角色；見 `docs/roadmap.md`。）

**老師頁＝會教課的人，團隊頁＝有帳號的人（2026-11）**：一個人＝一筆人員資料（`Teacher`：名字、代表色、`kind` 身分、分部）；
有帳號的另外連一筆 `Membership`（`role`＝權限）。`Teacher.userId` nullable、`@@unique([classroomId, userId])`。
- **`/teachers`**：只列 `kind` 是 `TEACHER`／`BOTH` 的人（`getTeachersOverview()` 用 `notIn: [ASSISTANT, NONE]`），沒帳號也行（空殼）。
  「新增老師」、編輯、封存、刪除都在這裡；「帳號」欄顯示連到的帳號，沒帳號的展開後管理員可以按「邀請加入」（帶 `teacherId` 的單次連結，加入後自動連過去）。
- **`/teams`**（`features/teams/TeamList`，`MemberRow`）：只列成員（帳號）＋邀請連結。「老師身分」一欄：連到老師 X／不教課／還沒連。
  老師頁上有**同名、沒帳號**的老師（`suggestedTeacher()`，`teacherLink.ts`）或角色是老師卻沒連的，顯示提醒——**不自動連**（名字會撞），管理員按「連到老師」（`LinkTeacherDrawer`）。
- **每個成員背後都有一筆人員資料**：加入（`redeemInvite()`）、建立教室時由 `ensurePerson()`（`src/service/team.ts`）自動建，
  名字取帳號名字，身分照角色（`kindForRole()`：小幫手 → `ASSISTANT`、老師 → `TEACHER`、管理員 → `NONE`）。純小幫手不出現在老師頁，但課程小幫手選單靠這筆選得到他。
  migration `20261111140100_person_for_every_member` 補建既有成員的。`PATCH /api/memberships/[id]` 不能送 `teacherId: null`（400 `PERSON_REQUIRED`）。
- **`kind`**：`TEACHER`／`ASSISTANT`／`BOTH`／`NONE`（不上課）。排課的老師選單 `canTeach()`＝TEACHER／BOTH；小幫手選單 `assistantsFirst()` 拿掉 `NONE`、小幫手排前面。
  連到老師對話框的「新增一位老師」＝把他自己那筆改成 `TEACHER`（當過小幫手的 → `BOTH`）；「他不教課」＝改成 `ASSISTANT`。
- **連到老師（改連）**：`linkTeacher()` 把帳號移到目標那筆。舊的那筆不是老師（加入時自動建的小幫手／不上課那筆）→ `mergePersonInto()`
  把它協助／教過的課改掛到目標、邀請改指過去、然後**刪掉**；舊的那筆是老師 → 只解除，沒上過課就封存。一筆只能連一個人（409 `TEACHER_ALREADY_LINKED`）。
- **離開／被移除**：人員資料留著（舊課還掛著它），只解除帳號；沒上過課的封存。連著帳號的人員資料不能封存、不能刪（409 `PERSON_HAS_ACCOUNT`）。
- 「我的課」＝掛著我這筆人員資料的課——**教的＋協助的**，**不做釘選**：課程列表頂端的大卡（`GET /api/lessons/agenda` 回 `myTeacherId`，`pickHero()`，`src/features/lessons/lessonSchedule.ts`）。

**邀請連結帶角色**：`InviteToken.role`＋`teacherId`。老師的連結一定指定一筆老師資料、只能用一次（`maxUses` 強制 1）。
兩條加入路徑（`POST /api/invite-tokens/[token]/join`，以及註冊／登入帶 `token` 的 `joinClassroom()`）都走 `redeemInvite()`；
若那筆老師資料在等待期間被連給別人，照樣以老師加入、只是不連，管理員之後再連。公開的 `GET /api/invite-tokens/[token]` 只回教室名稱與角色。

owner 不能「退出」——教室會變成沒有 owner，而 `Classroom.ownerId` 仍指向一個非成員。
要走就先**轉移擁有權**（`POST /api/memberships/[id]/transfer-ownership`，`/teams` 成員卡 ⋯ 選單的「把教室交給他」，只有 owner 能做）：
目標成員變 owner、原 owner 變 `admin`、`Classroom.ownerId` 跟著換，三筆寫入同一個交易，教室永遠恰好一位 owner。
之後原 owner 就能像其他成員一樣退出。不想交給別人就封存教室。

**還原封存的教室**（2026-12-24）：建立的人在「帳號」頁（沒有其他教室時在 `/onboarding`）看得到「刪除過的教室」，按「還原」就回來（`GET /api/classrooms/archived`、`POST /api/classrooms/[id]/restore`，只有 owner）；學生提醒的兩個開關會關掉。

### 刪除帳號（`DELETE /api/me`，`/account` 頁）

App Store Guideline 5.1.1(v) 要求 App 內能刪帳號。規則：
- 還擁有**未封存**的教室 → 409 `OWNS_CLASSROOMS`（附教室清單），要先轉出去或封存。
- `User` **匿名化而不是刪除**：`StudentCard.purchasedBy` / `paidBy`、封存教室的 `ownerId` 都還指著它，那是營收歷史。
  清掉名稱、email（改成 `deleted-{id}@deleted.invalid`，原 email 可以重新註冊）、密碼、LINE／Google／Apple 綁定（有 Apple refresh token 就順便撤銷 Sign in with Apple）、`currentClassroomId`，
  刪掉所有 membership、push token、web push 訂閱、通知偏好，設 `deletedAt`。
- **`User.deletedAt` 讓舊 JWT 失效**：JWT 30 天且無法撤銷，刪除後其他裝置上的 token 還在。
  刪掉的人沒有 membership，請求一定落在 `decodeAuthToken()` 的「沒有教室」分支，那裡多查一次
  `deletedAt`（`isDeletedUser`），是的話連 `userId` 都不回——`sessionRoute` 也就 401。有教室的一般請求不多花查詢。
- UI 要輸入「我確認要刪除」才能送出（照 dance-note 的做法）。

**刪除教室 = 軟刪除（封存）**，`Classroom.deletedAt`。整個 domain 沒有任何
`onDelete: Cascade`，真刪要依序拆掉約 16 張表，還會連營收與出席歷史一起銷毀。
`DELETE /api/classrooms/[id]` 因此只做三件事：

1. 設 `deletedAt`
2. 把 `checkinKey` 設 null——牆上那張 QR 看板當場失效
3. 清空所有指向它的 `User.currentClassroomId`

`Membership` **刻意保留**，這樣救回教室時整個團隊會一起回來。
救回目前只能手動 `UPDATE "Classroom" SET "deletedAt" = NULL WHERE id = ...`
（`checkinKey` 會在下次有人開 `/checkin-qr` 時重新產生）。

UI 在 `/teams` 頁底部的「危險操作」（`src/features/teams/TeamList/DangerZone.tsx`），
依角色顯示「退出教室」或「刪除教室」；刪除要求輸入教室名稱才能送出。

### 為什麼每個請求都要重查 membership

JWT 帶著 `classroomId`、活 30 天、而且無法撤銷。只信 JWT 的話，「退出」「移除成員」
「封存教室」三件事都會延遲最多一個月才生效。所以 **`decodeAuthToken()` 每次都會重讀
`Membership`**（`@@unique([userId, classroomId])` 的索引查詢），並 join
`classroom.deletedAt IS NULL`。這三個動作因此在下一個請求就生效。

查不到 membership 時回的是 `NO_CLASSROOM`（`= -1`，定義在 `src/lib/authz.ts`），
**不是 `undefined`**。這點很重要：多數 handler 仍然直接寫 `where: { classroomId }`，
而 Prisma 把 `undefined` 解讀成「這個條件不存在」——也就是**放大**成全資料庫查詢而不是收斂成空集合。
`-1` 永遠對不到任何列（Postgres identity 從 1 開始），所以那些 handler 會 fail closed。

## API 慣例

- 所有 handler 用 `decodeAuthToken()` 取 `{ userId, classroomId, role }`（JWT cookie，或 App 的 `Authorization: Bearer`）。
- 三個 route wrapper（`src/lib/apiRoute.ts`）：

  | Wrapper | 要求 | 用在哪 |
  |---|---|---|
  | `apiRoute` | 登入 **且** 是 `classroomId` 的現任成員，否則 401；handler 拿得到 `role` | 一般 classroom-scoped 路由 |
  | `sessionRoute` | 只要求登入，不要求教室 | 管理教室本身的路由（列出／建立／切換／退出／封存）——這些必須在 JWT 的教室已失效時仍然打得通，否則使用者會被鎖死沒有救回路徑 |
  | `publicApiRoute` | 不要求登入 | 本意是 login/signup、LINE webhook、LIFF、現場 QR 簽到；目前實際只有 `/api/cron/renewal-reminders` 用它（自己比對 `CRON_SECRET`），其餘公開 route 仍是沒包 wrapper 的一般 handler |

- Middleware（`src/middleware.ts`）保護除 `/`、`/login`、`/signup`、`/invitations`、`/liff`、`/checkin/`、`/api`、`/public-students`、`/privacy`、`/terms`（加上靜態資源）外的所有路由。
  （`/api` 整段在 middleware 層是公開的，真正的把關在各 handler。）
- 前端資料層全部走 RTK Query（`src/store/slices/`，一 resource 一檔），
  mutation 用 tag invalidation 同步 UI（`TAG_TYPES` 在 `store/api.ts`）。
- 學生 API 回傳的 `danceQualifications` 是扁平的舞種 id 陣列 `number[]`（不是 join table 物件）。
- PATCH student 時 `danceLevels` 與 `danceQualifications` 都是 `undefined` → 不動資格（保護舊 client）；
  給 `danceLevels`（`{ [danceStyleId]: level }`）或舊的 `danceQualifications` 陣列 → 整組同步（transaction 內 delete notIn + 逐筆 upsert；
  舊陣列新加的舞種給初階、已存在的保留原等級）。舞種 id 不屬於本教室 → 400 `DANCE_STYLE_NOT_FOUND`。

## 學生頭像（Student Avatars）

`Student.avatarUrl` 只是一個字串，可以是內建預設圖（`/images/avatars/*.png`）、上傳到 Cloudinary 後的 URL，或綁定 LINE 帶進來的 LINE 大頭照（`profile.line-scdn.net`，規則見「LINE（只給學生用）」的「LINE 名稱與大頭照」）——DB schema 不區分，靠網址前綴判斷（`src/lib/lineProfile.ts`）。

**預設頭像**（2026-10 起）：奇異鳥 × 學生在雙人舞裡的身分——Leader、Follower、Both、Not Sure、工作人員，新學生預設 Not Sure。圖是自己畫的，由 `scripts/generate-avatars.mjs` 從 `public/kiwi-bird.svg` 產生 PNG，要改圖就改腳本再重跑。原本 8 張預設圖不是自己的，已刪除，還在用的學生由 migration 改成 Not Sure。只是頭像，**不是**學生資料欄位（沒有「這位學生是 Leader」的資料可以篩選）。

- **選圖 UI**：`src/features/students/AvatarPicker.tsx`（可重用），由 NewStudent、EditStudent 與點名頁的 CreateStudent 共用。內含 5 張預設（下面有名稱）+ 一個「上傳」格子，預設清單在同檔的 `PRESET_AVATARS`。
- **上傳流程**：signed direct upload。前端先 `POST /api/upload-signature`（`decodeAuthToken` 把關，登入才給簽章），拿到簽章後把檔案**直接** POST 到 Cloudinary，避開 Vercel serverless 4.5MB body 限制、也讓 Cloudinary 處理 HEIC。回傳的 `secure_url` 存回 `avatarUrl`。
- **裁切設定**寫死在 `src/app/api/upload-signature/route.ts` 的 `UPLOAD_KINDS`（頭像 `c_fill,g_auto,256×256,q_auto`；另有每月課表海報 `poster`），簽章只簽伺服器決定的資料夾＋轉換，前端照回傳的送（`src/lib/cloudinaryUpload.ts`）。
- **環境變數**：`CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET`（cloud name 與 api key 會回給前端，api secret 只留伺服器端）。沒設定時上傳會回 500，但預設頭像照常運作。不需要在 Cloudinary 後台建 upload preset。
- 上傳期間 `AvatarPicker` 透過 `onUploadingChange` 通知父層，Drawer 的 submit 以 `disabled` 鎖住，避免在拿到 URL 前送出。
- `next.config.ts` 的 `images.remotePatterns` 已允許 `res.cloudinary.com`（給 `next/image` 用）。

## 返回來源（StudentDetail back navigation）

進入 `/students/[id]` 的連結可帶 `?from=<encodedPath>`，返回鍵讀它決定回哪：有就回該頁、沒有（或非站內路徑）fallback 回 `/students`。helper 在 `src/lib/studentNav.ts`（`studentDetailHref` / `resolveBackHref`）。目前 check-success（`StudentInfo`）、課程詳情（`AttendanceOverview/RosterList`／`RosterTable`、`AttentionList`）與老師詳情（`TeacherDetail`）的入口會帶來源；桌面分割檢視的「完整頁面」帶 `/students?sel=<id>`，返回時會回到同一位學生被選取的名單；手機列表不帶、維持回 `/students`。未來其他頁面要此行為，連結改用 `studentDetailHref(id, pathname)` 即可。

## 學生頁版面（全寬名單＋右側抽屜，2026-10-26 改版）

**篩選（2026-11-26 整理）**：名單上方只有活躍度分區、「上的課」和「已經沒卡」（＝ Needs Renewal 標籤，畫面一律寫「已經沒卡」）。「上這堂課」＝課程進行中，而且學生近 63 天在這堂課有出席紀錄或有報名整期——`GET /api/students` 回 `recentLessonIds`（舊的 `activeLessonIds`／`isInActiveLesson`／`?needsRenewal` 已移除）。抽屜留排序、舞種資格、剩 2 堂以下／未付款／未綁 LINE；自由標籤篩選只在教室真的有自訂標籤時出現。近 7 天有上課、上課中、沒有課卡三個條件已刪。

`/students` 依寬度掛載**其中一棵樹**（`useSizeClass()`，≥1024px）——不是用 CSS 藏，因為兩棵都掛的話兩份篩選狀態會各自寫 localStorage 而分岔。設計稿：https://claude.ai/artifact/5K55zKbFRV5ef7NUGSmahz（方向 A）。

- **名單本身是同一套**：`StudentList` 的列由 `StudentTable` 畫，底下是 `DataView`——手機卡片、桌面表格，同一份 DOM。欄位：學生／舞種／剩餘／最近上課／近 8 週出席方格／狀態（需續約、未付 $X）。
- **手機**（`variant="page"`）：列是 `<Link>`，點了進整頁 `/students/[id]`。
- **桌面**（`variant="table"`）：`StudentsTableView` = 全寬名單 ＋ `SideSheet`（600px）。抽屜裡是 `StudentDetailHeader variant="pane"` ＋ `AttentionBar` ＋ `StudentDetail variant="pane"`，頂端有「開啟完整頁」。鍵盤：`/` 聚焦搜尋；抽屜開著時 ↑↓ 換人、Esc 關閉。
- 整列可點但仍可用鍵盤：primary 格是真的 `<button>`／`<Link>`，用 `after:absolute after:inset-0` 撐滿整列（`DataView` 每列都是 `relative`）。

**活躍度三區**（`activityOf()`，`studentFilters.ts`，門檻 `ACTIVE_DAYS = 30`）——production 有很多早就不來的學生，藏起來怪、混在一起又拖慢瀏覽，所以分區而不是隱藏：
- **在上課**：30 天內有出席；或從沒上過課、但 30 天內才加入（新生）。
- **有卡沒來**：不在上課，但還有剩餘堂數（已付錢卻沒在用，值得聯絡）。
- **已離開**：其他人。「全部」時這區預設收起來，只顯示「展開 N 位」。
分區在篩選＋排序**之後**才切；有輸入搜尋字時不分區、整份平鋪——找人不該被藏進收起來的區。目前選的分區存在 localStorage（`student-activity:<classroomId>`）。

「近 8 週出席」：`GET /api/students` 多回 `recentAttendAt`（近 63 天每次出席那堂課的上課時間，一個 `findMany` 不拉整份出席史），週在前端用 `weeklyCounts()` 依瀏覽器時區切——跟詳情頁的 13 週方格同一個定義與同一組深淺（`HEAT`）。

**提醒列** `AttentionBar`（抽屜、桌面完整頁、手機詳情頁都有）：一次只講一件，未付款 > 需續約 > 有卡沒來（`attentionFor()`，`StudentDetail/attention.ts`）。只有一張未付卡時可直接「確認收款」；需續約不放按鈕（頁首就有「購買課卡」）；刻意不做「傳 LINE 提醒」（沒有這個功能）。

選取狀態同時活在 React state 與網址：**state 是畫面的真相**（`router.replace` 只改 query 時不會讓這頁的 `useSearchParams()` 重繪，靠網址驅動會整個選不動），**網址是可分享的鏡射**，用 `history.replaceState` 寫回，所以連續看十位學生不會在瀏覽紀錄堆十筆。

抽屜與獨立學生頁 `/students/[id]`（桌面）是**同一套**版面（2026-10 改版，舊的三欄完整頁已移除）：
頁首（大頭貼、舞種 pill、標籤、編輯／⋯／購買課卡；2026-10-29 起不放統計列，剩幾堂看課卡分頁、出席數字看出席分頁）＋ 底線分頁 課卡／出席／動態 ＋
右側欄 `ProfilePanels`（舞種資格點一下就存、學生資料、公開頁）。側欄要內容寬度 ≥ `SIDE_PANEL_MIN_WIDTH`
（1000px，`useElementWidth` 量的是詳情容器，不是 viewport）才擺在右邊；不夠寬就收成第四個「資料」分頁。
⋯ 選單：複製公開頁連結、複製 LINE 綁定連結（未綁定時）、合併到另一位學員、封存／還原學生。
手機老師端是 課卡／出席／動態／資料 四個分頁（「資料」就是桌面的側欄）；公開頁、LIFF 仍是舊的「概要／課卡／出席／動態」分頁。

排序有四種（`SORT_OPTIONS`，`studentFilters.ts`）：姓名／編號／剩餘堂數（少到多）／最近上課（久到近），每種都可以切正序／倒序（`SortMenu` 底下的 `SortDirectionToggle`，篩選抽屜也有一份；倒序只反轉主要欄位，同分仍依姓名正序；換排序欄位會回到正序）。排序欄位與方向存在 localStorage（`student-sort:<classroomId>`、`student-sort-dir:<classroomId>`；沒存過預設依編號）。**一律在前端排**——列表沒有分頁，而且後兩者不是 DB 單一欄位排得出來的。`GET /api/students` 為此多回 `lastAttendAt` / `lastAttendLessonName`（巢狀 `take: 1`，靠 `AttendanceRecord @@index([studentId])`）。「最近上課」= 最近一次出席**那堂課的上課時間**（`lessonPeriod.startTime`），不是點名時間；學生自助簽到、尚未定案的也算。三個出口（名單、學生詳情、LIFF／分享頁）共用 `src/service/studentDetail.ts` 的 `lastAttendanceQuery` / `toLastAttendance`，別再各寫一份。

### 學生頁：要追的（2026-12-23，每日營運改版 S5）

學生名單上方三個分頁：**要追的**（預設）／**在上課**／**全部**（`ActivityView`，`StudentList/studentFilters.ts`）。有搜尋字時不分頁。分頁記在 localStorage `student-tab:<classroomId>`（舊 key `student-activity:` 不沿用——裡面的「全部」是自動存的預設，沿用的話沒人看得到新預設），`parseActivityView()` 遇到不認得的值一律退回「要追的」。

「要追的」分三組，一個人只出現在最前面符合的那一組（`chaseGroupOf` / `groupChase`，純函式，有單元測試）：
1. 沒卡了還在上課：有系統標籤 Needs Renewal，且 `ACTIVE_DAYS`（30）天內有出席（從沒來過的不算）。
2. 快用完：沒過期的卡合計剛好剩 1 堂。
3. 有卡，一個月沒來：`activityOf() === "idle"`。

畫面（`StudentList/ChaseList.tsx`，手機和電腦同一份）：每組小標題＋人數，先列 3 人，其餘「看全部 N 人」。每列的動作：賣卡（`BuyCardDialog`）、收錢（名單帶的未過期卡裡有未付款時，開 `ConfirmPaymentDrawer`，多張先收最早那張）、已綁 LINE 的人「複製提醒」（`chaseReminderText`，依組別換句子）、未綁 LINE 的人「未綁 LINE」標籤＋「複製邀請」（`LineInvites/useCopyLineInvite.ts`，跟邀請清單頁同一套；盤點 F2）。有未付款時改成「收錢」加 ⋯（賣卡、複製收進 ⋯），一列最多兩個控制項。三組都沒人顯示「沒有要追的人」。
「全部」分頁維持在上課／有卡沒來／已離開三區，已離開預設收合在最下面。

## 導覽與全站搜尋（2026-12-23，全站優化 1-8）

- **行事曆併進課程頁**（盤點 D1）：課程頁的看法變成「週曆／月曆／列表」，「月曆」就是原本的行事曆（`features/calendar/CalendarView.tsx`，`next/dynamic` 點到才載入）——課、課表事件、每月課表海報都在這裡。`/calendar` 只剩轉址到 `/lessons?view=month`（書籤、App「教室」分頁的連結照樣能用）；`?view=` 只決定這一次看哪個，不改掉裝置上記住的看法。側欄剩 7 項、手機「更多」剩課卡／老師兩格。月曆有自己的舞種篩選，課程頁的「我的課／分部」在月曆看法不顯示；還沒點名的提醒只留課程頁上面那條 `OverdueNotice`（月曆原本自己的那條和右欄清單拿掉了）。
- **月曆上直接排課**（盤點 C4）：選到的那天標題右邊「＋排課」（旁邊是「＋事件」）→ `features/calendar/AddPeriodDrawer.tsx`：選一門開課中的課、時間預設沿用那門課上一堂的，用既有的 `POST /api/lessons/[id]/periods`。整期課已排滿（時段數 = `termSessions`）的選項停用。
- **手機底欄五格常駐顯示文字**（盤點 D3，`features/nav/BottomNav.tsx`）：圖示在上、小字在下，目前那格是深綠底。
- **全站搜尋**（盤點 F4）：⌘K／Ctrl+K、側欄的「搜尋」列、手機頁首的放大鏡（`Navbar` 沒有自己 `actions` 的頁面＋今天頁；課程列表保留它自己的課程搜尋）都打開 `features/search/GlobalSearch.tsx`（整個老師端只在 `app/(main)/layout.tsx` 掛一個，用 `openGlobalSearch()` 叫它）。`GET /api/search?q=`（`src/service/search.ts`）只找目前教室：學生名字（封存的排後面，最多 8）、課名（開課中的排前面，最多 6）、卡號（輸入符合 `parseCardSerial` 才查）。結果 ↑↓／Enter 選，學生和卡跳學生頁、課跳課程頁。

## 測試

```bash
npm test            # 跑全部（需先 docker-compose up -d）
npm run test:watch  # watch 模式
```

| 層 | 位置 | DB |
|---|---|---|
| 單元（資格規則） | `src/domains/qualification/index.test.ts` | 不需要 |
| 整合（API route + service） | `tests/api/*.test.ts` | `googoocard_test`（自動建立） |

- 整合測試用既有 docker Postgres（port 54330）裡**獨立的 `googoocard_test` database**，
  `tests/global-setup.ts` 自動 `prisma migrate deploy` 建立 schema。
- `tests/test-db-url.ts` 強制檢查 localhost——**絕不可能打到 production**。
- 測試資料用 `tests/factories.ts` 工廠建立；每個測試前 `resetDb()` truncate 全表。
- route handler 直接 import 呼叫（`GET/POST(request, { params })`），
  auth 以 `vi.hoisted` + `vi.mock("@/lib/auth")` 注入 classroomId。

## 環境與部署注意 ⚠️

- **環境變數採 fail-safe：本地是預設，production 需明確 opt-in。**
  - `.env` 只放本地（docker Postgres on `:54330`），**絕不放 production 憑證**：
    `postgresql://postgres:password@localhost:54330/googoocard?schema=public`
  - `.env.production`（gitignored）放 production RDS 的 `DATABASE_URL`，**只**被 `npm run db:deploy` 使用。
  - `npm run db:migrate` 會先跑 `scripts/require-local-db.mjs`，對任何非 localhost 的 URL **硬性拒絕**——即使 `DATABASE_URL` 不小心指向 production，`migrate dev` 也會被擋下。
- Migration 用 `npm run db:migrate`（dev）/ `npm run db:deploy`（prod）。
  **禁止 `prisma db push`**（schema drift）與 **`prisma migrate reset`**（清空資料）。
- 含 DROP COLUMN 的 migration 部署前先做 RDS snapshot；程式碼與 migration 同次部署。
- Migration 含資料 backfill 時，手寫 SQL 並確保 backfill 在 DROP 之前
  （範例：`prisma/migrations/20260611000000_replace_qualification_booleans_with_join_table/`）。

### ⚠️ 首次部署前必做：baseline 已用 db push 套用過的 migration

Production 過去是用 `prisma db push` 套 schema 的，所以 `Tag` / `StudentTag` 兩張表與
`DanceType` 的 `KIZOMBA` 值**早就存在於 RDS**，但 `_prisma_migrations` 表裡**沒有**對應紀錄。
直接跑 `prisma migrate deploy` 會從頭執行這些「待套用」的 migration，跑到
`CREATE TABLE "Tag"` / `ALTER TYPE ... ADD VALUE 'KIZOMBA'` 時報
`already exists` 而中斷——而且會**停在 `20260611...` 之前**，導致資格 backfill 根本沒跑，
但新程式碼已經預期 `StudentDanceQualification` / `Card.danceType` 存在。

**部署前，先在 production 把這些「已存在但沒紀錄」的 migration 標記為已套用（baseline）：**

```bash
# 1. 先確認目前 production 的 migration 狀態（哪些被視為 pending）
npm run db:status            # = prisma migrate status

# 2. 把所有「物件已存在、但只是缺紀錄」的 migration 逐一 resolve 成 applied
#    （依 db:status 的輸出為準；至少包含下列兩個 catch-up migration）
npx prisma migrate resolve --applied 20260315160000_add_tag_and_student_tag
npx prisma migrate resolve --applied 20260315161000_add_dance_type_kizomba
#    若 db:status 顯示更早的 migration 也未紀錄（db push 時期遺留），一併 resolve。

# 3. 再跑 deploy——此時只剩真正要套用的 20260611 會執行
npm run db:deploy            # = prisma migrate deploy
npm run db:status            # 確認全部 applied、無 pending
```

> `migrate resolve --applied` 只寫 `_prisma_migrations` 紀錄、**不執行** SQL，因此對既有
> 資料零影響；這是 Prisma 官方把「db push 過的庫」接回 migration 流程的標準做法。
> 之後的部署就回到單純 `npm run db:deploy` 即可，不需再 baseline。
