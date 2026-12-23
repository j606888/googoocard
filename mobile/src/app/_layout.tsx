import * as Notifications from 'expo-notifications';
import { DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';

import { FONT_FAMILY } from '../components/Text';
import { setPendingLink, usePendingLink } from '../lib/pendingLink';
import { type PushData, registerForPush } from '../lib/push';
import { restoreSession, switchClassroom, useSession } from '../lib/session';
import { TAB_ROOTS, reloadTab, tabRouteOf } from '../lib/web';
import { colors } from '../theme';

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: colors.primaryDark, background: colors.bg },
};

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { status } = useSession();
  const signedIn = status === 'signedIn';

  useEffect(() => {
    void restoreSession();
  }, []);

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
    if (status === 'signedIn') void registerForPush();
  }, [status]);

  useOpenNotification(signedIn);
  useOpenPendingLink(signedIn);

  if (status === 'loading') return null;

  return (
    <ThemeProvider value={theme}>
      {/* 登入頁的頁首是深綠色 */}
      <StatusBar style={signedIn ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerBackButtonDisplayMode: 'minimal',
          headerTintColor: colors.primaryDark,
          headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: '600', color: colors.text },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="web" options={{ headerShown: false }} />
          <Stack.Screen name="todos" options={{ title: '待處理' }} />
          <Stack.Screen name="account" options={{ title: '帳號' }} />
          <Stack.Screen name="notifications" options={{ title: '通知' }} />
          <Stack.Screen name="notification-detail" options={{ title: '通知' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}

// 從外面點邀請連結進來（+native-intent.tsx 記下的）：登入好了就用網頁打開邀請頁
function useOpenPendingLink(signedIn: boolean) {
  const pending = usePendingLink();
  useEffect(() => {
    if (!signedIn || !pending) return;
    setPendingLink(null);
    router.push({ pathname: '/web', params: { path: pending, title: '加入教室' } });
  }, [signedIn, pending]);
}

// 點通知：切到通知所屬的教室，再打開對應的頁面（學生頁、點名頁、下課結帳＝點名結果頁）。
// 落點是分頁首頁的（常態課沒排、昨天好幾堂沒點名 → 今天頁）直接切到那個分頁並重新載入，不要再疊一層網頁。
// 用 useLastNotificationResponse 才接得到「App 被通知叫起來」那一次
function useOpenNotification(signedIn: boolean) {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!signedIn || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;

    const data = response.notification.request.content.data as PushData;
    void (async () => {
      if (data.classroomId) await switchClassroom(data.classroomId).catch(() => {});
      if (!data.path) return router.navigate('/');
      if ((TAB_ROOTS as readonly string[]).includes(data.path)) {
        // 上面疊著的頁面（待處理、通知設定、推進來的網頁）先收掉
        if (router.canDismiss()) router.dismissAll();
        router.navigate(tabRouteOf(data.path) as '/');
        reloadTab(data.path === '/' ? '/today' : data.path);
        return;
      }
      router.push({ pathname: '/web', params: { path: data.path } });
    })();
  }, [signedIn, response]);
}
