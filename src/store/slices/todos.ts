import { api } from "../api";

export interface TodoStudent {
  id: number;
  name: string;
  avatarUrl: string;
}

export interface Todos {
  unpaidCards: {
    id: number;
    serialNumber: number;
    cardName: string;
    finalPrice: number;
    purchaseSource: "STAFF" | "STUDENT";
    usedSessions: number;
    totalSessions: number;
    createdAt: string;
    student: TodoStudent;
    /** 這張卡在哪幾堂被扣過（今天頁「下課要收的錢」認今天的課）；舊版 API 沒有。 */
    usedIn?: { lessonId: number; lessonPeriodId: number; startTime: string }[];
  }[];
  /** 付單堂但還沒收到錢 */
  unpaidDropIns: {
    id: number;
    amount: number;
    /** 選的單堂方案名稱；沒名字的單一價是 null。 */
    optionName: string | null;
    createdAt: string;
    student: TodoStudent;
    lessonId: number;
    lessonName: string;
    lessonPeriodId: number;
    lessonPeriodStartTime: string;
  }[];
  /** 報了整期但還沒收到錢 */
  unpaidEnrollments: {
    id: number;
    price: number;
    sessions: number;
    createdAt: string;
    student: TodoStudent;
    lessonId: number;
    lessonName: string;
    /** 第一堂的時間；提早報的從那天才算欠。舊版 API 沒有。 */
    firstPeriodAt?: string | null;
  }[];
  /** 還沒開課、先報了的整期：不算待處理，只在收款頁列出來 */
  upcomingEnrollments?: Todos["unpaidEnrollments"];
  /** 已經沒卡（沒有任何能用的卡、不在整期期間）且近 7 天有來上課的人（更久沒來的只在 inactiveRenewalCount） */
  needsRenewal: {
    student: TodoStudent;
    since: string;
    lastAttendedAt: string;
    lineBound: boolean;
    /** 這次用完之後 LINE 續卡提醒發出的時間；沒發過是 null */
    lastRemindedAt: string | null;
  }[];
  inactiveRenewalCount: number;
  unboundAttendance: {
    id: number;
    source: "TEACHER" | "STUDENT";
    student: TodoStudent;
    lessonId: number;
    lessonName: string;
    lessonPeriodId: number;
    lessonPeriodStartTime: string;
  }[];
  /** 14 天內上過體驗課、還沒買正式卡 */
  trialFollowUps: {
    student: TodoStudent;
    lessonId: number;
    lessonName: string;
    trialAt: string;
  }[];
  /** 同名的在籍學生組（多半是自助登記的新同學 ↔ 沒綁 LINE 的舊生） */
  possibleDuplicates: {
    name: string;
    students: (TodoStudent & { lineBound: boolean; createdAt: string })[];
  }[];
  /** 學生掃現場 QR 從名單認領自己、綁了 LINE，等老師確認是本人（舊版 API 沒有） */
  lineSelfClaims?: {
    student: TodoStudent;
    lineDisplayName: string | null;
    claimedAt: string;
  }[];
  /** 要處理（未付款課卡 + 未付單堂 + 出席沒綁課卡）：紅色數字、圖示 badge */
  urgentCount: number;
  /** 提醒（需續約 + 體驗後沒買卡 + 可能重複 + LINE 自助認領）：只顯示灰點 */
  reminderCount: number;
  /** 同 urgentCount（App 舊版拿它設圖示數字） */
  total: number;
}

/** `mine` = 我教的＋我當小幫手的課；`all` = 全教室。 */
export type TodoScope = "mine" | "all";

const todosApi = api.injectEndpoints({
  endpoints: (builder) => ({
    // 「待處理」由收款、續卡、點名綁卡等狀態推導而來，任一邊變動都要重抓。
    // 學生在 LIFF 自助買卡／簽到不會觸發本頁的 mutation，所以另外靠 refetchOnFocus。
    getTodos: builder.query<Todos, TodoScope>({
      query: (scope) => (scope === "mine" ? "todos?scope=mine" : "todos"),
      providesTags: ["Lesson", "Student", "StudentCard", "AttendanceRecord", "Tag"],
    }),
  }),
});

export const { useGetTodosQuery } = todosApi;
