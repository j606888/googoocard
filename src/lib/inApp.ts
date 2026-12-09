// The iOS App's WebView appends this to its user agent
// (`applicationNameForUserAgent` in mobile/), so the site can hide what the App
// already does natively — e.g. the "add to home screen" guide.
export const APP_USER_AGENT_MARKER = "GoogoocardApp";

// Inside the App's WebView, elements marked `data-in-app="hide"` (the bottom
// nav, the to-do bell, the classroom switcher — all native there) are hidden
// by a stylesheet the App injects before the page loads (mobile/src/lib/web.ts),
// so the page needs no client-side check and renders the same HTML.
// Also hidden there because a WKWebView can't do them: 列印看板 (window.print)
// and 開啟獨立顯示 (target=_blank kiosk). The income CSV download (blob URL)
// is hidden in App 1.0 only: marked `data-in-app-ok` as well, App 1.1+ keeps
// it and receives the file through `postToApp("app:share-file…")`.
// `data-in-app="navbar"` (the mobile top bar with the classroom name) is hidden
// only on pages the App pushes with its own native title bar (from 更多).
// `data-in-app="flush-bottom"` drops a bar that is lifted above the web bottom
// nav back to `bottom: 0`, and `no-bottom-pad` removes the room kept for it.
// App 1.0（`GoogoocardApp/1.0`）的「待處理」橋接只認得剛好等於 "app:todos" 的訊息；
// 1.1 起才收得到帶範圍與分頁的 `app:todos?scope=…&tab=…`。
export const isLegacyTodosApp = (userAgent: string) => userAgent.includes(`${APP_USER_AGENT_MARKER}/1.0`);

export const isInApp = (userAgent: string) => userAgent.includes(APP_USER_AGENT_MARKER);

type AppBridge = { postMessage: (message: string) => void };

/**
 * Send a message to the iOS App hosting this page (mobile/src/components/WebScreen.tsx).
 * Returns false in a browser, so callers can fall back. Messages the App
 * doesn't know are ignored, so new ones are safe for older App versions:
 * - `app:classroom-changed` — the current classroom was created／joined／left／deleted here
 * - `app:share-file{json}` — `{ name, mime, content }`, opens the iOS share sheet
 */
export const postToApp = (message: string): boolean => {
  if (typeof window === "undefined") return false;
  const bridge = (window as unknown as { ReactNativeWebView?: AppBridge }).ReactNativeWebView;
  if (!bridge) return false;
  bridge.postMessage(message);
  return true;
};

/** The App keeps its own tabs and 更多 page per classroom; tell it the current one changed. */
export const notifyAppClassroomChanged = () => postToApp("app:classroom-changed");
