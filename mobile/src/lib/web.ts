// WebView 怎麼進網站：第一個請求 POST /api/app/web-session，帶 App 的 bearer token，
// 伺服器設好網頁的 cookie 再 303 到 `path`（網頁版 src/app/api/app/web-session/route.ts）
import { API_URL } from './config';

export const USER_AGENT_SUFFIX = 'GoogoocardApp/1.1'; // 網頁版 src/lib/inApp.ts 認這個字串；1.1 = 待處理橋接會帶範圍與分頁

export function webSessionSource(token: string, path: string) {
  return {
    uri: `${API_URL}/api/app/web-session?next=${encodeURIComponent(path)}`,
    method: 'POST' as const,
    headers: { Authorization: `Bearer ${token}` },
    body: '',
  };
}

// 網頁上標了 data-in-app 的元素：底部導覽、鈴鐺、切換教室在 App 裡是原生的，藏起來；
// 原本墊在網頁底部導覽上方的按鈕列（flush-bottom）改成貼齊底部。
// 多標了 data-in-app-ok 的（匯出 CSV）是 1.1 起 App 接得住的，不藏。
// 另外：
// - 網頁按返回（router.back()）但已經沒有上一頁時，通知 App 關掉這一頁（WebScreen 的 onLeave）
// - 回報「現在在哪一頁、有沒有開著對話框／抽屜」（app:state），App 用它決定能不能下拉重新整理
export const INJECT_BEFORE_LOAD = `(function () {
  var style = document.createElement('style');
  style.textContent = '[data-in-app="hide"]:not([data-in-app-ok]){display:none!important}[data-in-app="no-bottom-pad"]{padding-bottom:0!important}[data-in-app="flush-bottom"]{bottom:0!important}';
  document.documentElement.appendChild(style);
  var post = function (m) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(m); };
  var back = history.back.bind(history);
  history.back = function () {
    if (history.length <= 1) post('app:back');
    else back();
  };
  var last = '';
  var report = function () {
    var dialog = !!document.querySelector('[role="dialog"],[role="alertdialog"]');
    var next = JSON.stringify({ path: location.pathname, search: location.search, dialog: dialog });
    if (next === last) return;
    last = next;
    post('app:state' + next);
  };
  // 點名頁在 App 裡是原生的（app/check.tsx）：點到連去點名頁的連結就交給 App，不在網頁裡開。
  // 用 router.push 過去的（沒有連結可攔）由 app:state 接手（WebScreen）。__gcWebCheck = 這一頁指定要看網頁版
  document.addEventListener('click', function (e) {
    if (window.__gcWebCheck) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var u;
    try { u = new URL(a.href, location.href); } catch (_) { return; }
    if (u.origin !== location.origin || !/^\\/lessons\\/\\d+\\/periods\\/\\d+\\/check$/.test(u.pathname)) return;
    e.preventDefault();
    e.stopPropagation();
    post('app:check' + u.pathname + u.search);
  }, true);
  var timer = 0;
  var schedule = function () { clearTimeout(timer); timer = setTimeout(report, 60); };
  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function () { var r = original.apply(this, arguments); schedule(); return r; };
  });
  window.addEventListener('popstate', schedule);
  document.addEventListener('DOMContentLoaded', function () {
    report();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  });
})(); true;`;

// 從「教室」分頁推進來、有原生標題列的頁面：網頁自己那條教室名稱列（Navbar）再出現就是兩層標題，藏起來
export const INJECT_HIDE_NAVBAR = `(function () {
  var style = document.createElement('style');
  style.textContent = '[data-in-app="navbar"]{display:none!important}';
  document.documentElement.appendChild(style);
})(); true;`;

// 原生點名頁的「網頁版」、和 App 不接的堂（點過名、有人報整期）：這一頁就是要看網頁的點名頁，不要再攔回原生
export const INJECT_WEB_CHECK = `window.__gcWebCheck = true; true;`;

// 只有這些「看資料」的頁面可以下拉重新整理；點名、表單、精靈往下拉會把填到一半的東西刷掉
const REFRESHABLE = /^\/(today|lessons|lessons\/\d+|students|students\/\d+|income|payments|cards|teachers|teachers\/\d+)\/?$/;
export const canPullToRefresh = (pathname: string) => REFRESHABLE.test(pathname);

// 分頁的首頁。從「待處理」、「教室」分頁推進來的網頁一走到這些頁面（多半是網頁的返回鍵），就關掉回分頁
export const TAB_ROOTS = ['/', '/today', '/lessons', '/students', '/income'] as const;

// 網頁的路徑 → App 的分頁。今天頁在網站是 /today，在 App 是第一個分頁（/）
export const tabRouteOf = (tabRoot: string) => (tabRoot === '/today' ? '/' : tabRoot);

// 點推播要回到某個分頁（常態課沒排 → 今天頁的一鍵開課卡）：那個分頁可能早就載好、停在舊資料或別的頁面，
// 請它整個重來。只有分頁裡的 WebScreen 會聽（components/WebScreen.tsx）
const tabReloadListeners = new Set<(tabRoot: string) => void>();
export function onTabReload(listener: (tabRoot: string) => void) {
  tabReloadListeners.add(listener);
  return () => {
    tabReloadListeners.delete(listener);
  };
}
export const reloadTab = (tabRoot: string) => tabReloadListeners.forEach((l) => l(tabRoot));

export const isSameSite = (url: string) => url.startsWith(API_URL);

export function pathOf(url: string): string {
  return isSameSite(url) ? url.slice(API_URL.length) || '/' : url;
}
