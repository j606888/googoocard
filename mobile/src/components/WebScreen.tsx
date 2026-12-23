// 用 WebView 顯示網站的某一頁。登入狀態由 /api/app/web-session 交給 WebView（見 lib/web.ts）
import * as Linking from 'expo-linking';
import { router, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { parseCheckPath } from '../lib/attendance';
import { bumpEpoch, sessionStillValid, useSession } from '../lib/session';
import { shareTextFile } from '../lib/share';
import {
  INJECT_BEFORE_LOAD,
  INJECT_HIDE_NAVBAR,
  INJECT_WEB_CHECK,
  TAB_ROOTS,
  USER_AGENT_SUFFIX,
  canPullToRefresh,
  isSameSite,
  onTabReload,
  pathOf,
  tabRouteOf,
  webSessionSource,
} from '../lib/web';
import { colors } from '../theme';

// 網頁回報的狀態（lib/web.ts 的 app:state）
type PageState = { path: string; search?: string; dialog: boolean };

const openNativeCheck = (check: NonNullable<ReturnType<typeof parseCheckPath>>) =>
  router.push({ pathname: '/check', params: check });

// onLeave：推進來的網頁（app/web.tsx）才有。網頁要回到分頁首頁、或按返回已經沒有上一頁時呼叫，
// 讓 App 關掉這一頁，不會在推進來的畫面裡又開一份列表、也不會疊兩個返回鍵
// hideNavbar：這一頁有原生標題列，網頁自己的教室名稱列不要再出現
// webCheck：這一頁要看網頁版的點名頁，不要攔回原生點名（app/check.tsx）
export function WebScreen({
  path,
  onLeave,
  hideNavbar,
  webCheck,
}: {
  path: string;
  onLeave?: (tabRoot: string | null) => void;
  hideNavbar?: boolean;
  webCheck?: boolean;
}) {
  const { token, epoch } = useSession();
  // 分頁裡的網頁要「回到自己的首頁」時 +1，整個 WebView 重來
  const [reset, setReset] = useState(0);
  const [page, setPage] = useState<PageState>({ path, dialog: false });
  const pageRef = useRef(page);
  const webRef = useRef<WebView>(null);
  const lastLoginBounce = useRef(0);
  const navigation = useNavigation();

  // 再點一次目前的分頁：已經在分頁首頁就捲回最上面，不然回到分頁首頁
  useEffect(() => {
    if (onLeave) return;
    // 推進來的頁面（Stack）沒有 tabPress 這個事件，訂了也不會收到
    return (navigation as unknown as { addListener: (type: string, cb: () => void) => () => void }).addListener(
      'tabPress',
      () => {
        if (!navigation.isFocused()) return;
        if (pageRef.current.path === path) {
          webRef.current?.injectJavaScript("window.scrollTo({ top: 0, behavior: 'smooth' }); true;");
        } else {
          setReset((n) => n + 1);
        }
      },
    );
  }, [navigation, onLeave, path]);

  // 點推播回到這個分頁：重新進站，拿最新的資料（app/_layout.tsx 的 reloadTab）
  useEffect(() => {
    if (onLeave) return;
    return onTabReload((tabRoot) => {
      if (tabRoot === path) setReset((n) => n + 1);
    });
  }, [onLeave, path]);

  if (!token) return null;

  // 網站遇到 401 會把頁面導去 /login。token 真的失效 → App 一起登出；
  // 還有效（剛被移出教室、教室被封存…）→ 關掉這一頁，或讓分頁重新進站，不要把人登出
  const onLoginPage = async () => {
    if (!(await sessionStillValid())) return;
    if (onLeave) return onLeave(null);
    // 重新進站後又被導回登入頁就停手，免得一直轉圈
    if (Date.now() - lastLoginBounce.current < 15_000) return;
    lastLoginBounce.current = Date.now();
    setReset((n) => n + 1);
  };

  const onNavigation = (nav: WebViewNavigation) => {
    const p = pathOf(nav.url);
    if (p.startsWith('/login') || p.startsWith('/signup')) void onLoginPage();
    const pathname = p.split(/[?#]/)[0];
    if (!(TAB_ROOTS as readonly string[]).includes(pathname)) return;
    // 推進來的就是這一頁（待處理的「久未上課」→ /students?renewal=1）：不是「走回分頁首頁」，留著
    if (onLeave && p === path) return;
    if (onLeave) return onLeave(pathname);
    // 分頁裡的網頁走到「別的分頁」的首頁（今天頁的「看課程」、點名完的「回今天」）：
    // 切到那個分頁，這個分頁回到自己的首頁，不要在「今天」底下顯示課程列表
    if (pathname !== '/' && pathname !== path) {
      setReset((n) => n + 1);
      router.navigate(tabRouteOf(pathname) as '/');
    }
  };

  const onMessage = (data: string) => {
    if (data === 'app:back') return onLeave?.(null);
    if (data.startsWith('app:state')) {
      try {
        const next = JSON.parse(data.slice('app:state'.length)) as PageState;
        const previous = pageRef.current;
        pageRef.current = next;
        setPage(next);
        // 網頁用 router.push 走到點名頁（沒有連結可攔）：改開原生點名，網頁退回上一頁
        const check = webCheck || next.path === previous.path ? null : parseCheckPath(next.path + (next.search ?? ''));
        if (check) {
          openNativeCheck(check);
          webRef.current?.injectJavaScript('history.back(); true;');
        }
      } catch {
        // 格式不對就當沒收到
      }
      return;
    }
    // 點了連去點名頁的連結（lib/web.ts 攔下來的）：開原生點名
    if (data.startsWith('app:check')) {
      const check = parseCheckPath(data.slice('app:check'.length));
      if (check) openNativeCheck(check);
      return;
    }
    // 今天頁的「待處理」那一列：網頁的鈴鐺在 App 裡是藏起來的，改開原生的待處理頁
    // 帶著網頁那邊的範圍（我的課／全教室）和分頁（要處理／提醒）：app:todos?scope=mine&tab=urgent
    if (data === 'app:todos' || data.startsWith('app:todos?')) {
      const query = new URLSearchParams(data.split('?')[1] ?? '');
      router.push({ pathname: '/todos', params: { scope: query.get('scope') ?? '', tab: query.get('tab') ?? '' } });
      return;
    }
    // 網頁裡建立／加入／退出／刪除了教室：「目前的教室」換了，所有分頁和「教室」分頁都要重抓。
    // 推進來的頁面（教室設定）先關掉，它顯示的是上一間教室
    if (data === 'app:classroom-changed') {
      if (onLeave) onLeave(null);
      bumpEpoch();
      return;
    }
    // 匯出 CSV：WKWebView 不會下載 blob，改由網頁把內容交給 App 開分享面板
    if (data.startsWith('app:share-file')) {
      try {
        const file = JSON.parse(data.slice('app:share-file'.length)) as { name: string; mime: string; content: string };
        void shareTextFile(file);
      } catch {
        // 格式不對就當沒收到
      }
    }
  };

  return (
    <WebView
      ref={webRef}
      // 換教室、重新登入就整個重來，拿新的 cookie
      key={`${epoch}:${reset}:${path}`}
      source={webSessionSource(token, path)}
      applicationNameForUserAgent={USER_AGENT_SUFFIX}
      injectedJavaScriptBeforeContentLoaded={
        INJECT_BEFORE_LOAD + (hideNavbar ? INJECT_HIDE_NAVBAR : '') + (webCheck ? INJECT_WEB_CHECK : '')
      }
      onNavigationStateChange={onNavigation}
      onShouldStartLoadWithRequest={(req) => {
        // 站外連結（LINE、mailto、tel…）交給系統開
        if (isSameSite(req.url) || req.url === 'about:blank') return true;
        // blob:、data: 這類系統開不了的網址就算了
        void Linking.openURL(req.url).catch(() => {});
        return false;
      }}
      onMessage={(e) => onMessage(e.nativeEvent.data)}
      // 開著對話框／抽屜、或在點名和表單頁時不給下拉重新整理，免得把填到一半的東西刷掉
      pullToRefreshEnabled={!page.dialog && canPullToRefresh(page.path)}
      // 推進來的頁面用 App 的左緣滑動返回，兩個手勢不要打架
      allowsBackForwardNavigationGestures={!onLeave}
      startInLoadingState
      renderLoading={() => (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
        </View>
      )}
      style={styles.web}
    />
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: colors.bg },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
