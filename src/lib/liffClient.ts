import {
  encodeMockToken,
  isLineMockEnabled,
  MOCK_CLOSE_MESSAGE,
  MOCK_FRAME_PREFIX,
  type MockLineUser,
} from "@/lib/lineMock";
import { postToApp } from "@/lib/inApp";
import { isAppleIdentity } from "@/lib/studentIdentity";

/** The slice of the LIFF SDK the student pages use. */
export type LiffClient = {
  init: (config: { liffId: string }) => Promise<void>;
  isLoggedIn: () => boolean;
  login: () => void;
  getIDToken: () => string | null;
  isInClient: () => boolean;
  closeWindow: () => void;
  /** Whether this user has added the linked official account as a friend. */
  getFriendship: () => Promise<{ friendFlag: boolean }>;
  /** Whether an optional API (e.g. "scanCodeV2") works here. Absent in the simulator. */
  isApiAvailable?: (api: string) => boolean;
  /** LINE's QR scanner — needs「Scan QR」enabled in the LIFF app's settings. */
  scanCodeV2?: () => Promise<{ value: string | null }>;
};

// The persona the /dev/line simulator put on this frame, if any.
function mockPersona(): MockLineUser | null {
  if (!isLineMockEnabled() || typeof window === "undefined") return null;
  if (!window.name.startsWith(MOCK_FRAME_PREFIX)) return null;
  try {
    return JSON.parse(window.name.slice(MOCK_FRAME_PREFIX.length)) as MockLineUser;
  } catch {
    return null;
  }
}

function mockLiff(user: MockLineUser): LiffClient {
  return {
    init: async () => {},
    isLoggedIn: () => true,
    login: () => {},
    getIDToken: () => encodeMockToken(user),
    isInClient: () => true,
    // The simulator shows a "closed" screen instead of a real window close.
    closeWindow: () => window.parent.postMessage({ type: MOCK_CLOSE_MESSAGE }, window.location.origin),
    getFriendship: async () => ({ friendFlag: user.isFriend ?? false }),
  };
}

// 在 Googoocard App 裡：App 載入頁面前把學生 token 放在這個變數（src/lib/studentToken.ts），
// 學生頁就不用 LIFF SDK，也不會被導去 LINE 登入。
function appStudentToken(): string | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { __gcStudentToken?: string }).__gcStudentToken || null;
}

/** True inside the App's student pages. */
export const isStudentApp = () => appStudentToken() !== null;

/**
 * 在 App 裡用 Apple 登入的學生：沒有 LINE，畫面不提 LINE 選單、聊天室、綁定連結。
 * 只是拿來換文案——身分由伺服器驗 token。
 */
export function isAppleStudent(): boolean {
  const payload = appStudentToken()?.split(".")[2];
  if (!payload) return false;
  try {
    // atob 出來是 latin1，名字會是亂碼，但身分是 ASCII。
    return isAppleIdentity(JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).lineUserId);
  } catch {
    return false;
  }
}

/** 簽到、買卡、換教室之後叫一聲：App 的其他學生分頁各是一個 WebView，要重新載入才會是最新的。 */
export const notifyStudentAppChanged = () => {
  if (isStudentApp()) postToApp("app:student-changed");
};

// 掃描器是原生的：請 App 打開，掃到（或關掉）時 App 會呼叫 __gcScanResult。
function scanInApp(): Promise<{ value: string | null }> {
  return new Promise((resolve, reject) => {
    (window as unknown as { __gcScanResult?: (value: string | null) => void }).__gcScanResult = (value) =>
      resolve({ value });
    if (!postToApp("app:scan")) reject(new Error("Not in the App"));
  });
}

function appLiff(token: string): LiffClient {
  return {
    init: async () => {},
    isLoggedIn: () => true,
    login: () => {},
    getIDToken: () => token,
    isInClient: () => true,
    closeWindow: () => void postToApp("app:back"),
    // 不在 LINE 裡，查不到有沒有加好友；AddFriendPrompt 接到錯誤就不顯示。
    getFriendship: async () => {
      throw new Error("Not available in the App");
    },
    isApiAvailable: (api) => api === "scanCodeV2",
    scanCodeV2: scanInApp,
  };
}

/** True inside the /dev/line simulator's phone frame. */
export function isMockLiff() {
  return mockPersona() !== null;
}

/** The LIFF ID to init with — inside the simulator any value works. */
export function getLiffId() {
  if (appStudentToken()) return "app";
  return mockPersona() ? "mock" : process.env.NEXT_PUBLIC_LIFF_ID;
}

/** The LINE LIFF SDK, or a stand-in inside the App or the /dev/line simulator. */
export async function loadLiff(): Promise<LiffClient> {
  const token = appStudentToken();
  if (token) return appLiff(token);
  const persona = mockPersona();
  if (persona) return mockLiff(persona);
  return (await import("@line/liff")).default;
}
