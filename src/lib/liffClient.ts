import {
  encodeMockToken,
  isLineMockEnabled,
  MOCK_CLOSE_MESSAGE,
  MOCK_FRAME_PREFIX,
  type MockLineUser,
} from "@/lib/lineMock";
import { postToApp } from "@/lib/inApp";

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
