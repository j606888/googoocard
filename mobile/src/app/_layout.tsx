import * as Notifications from 'expo-notifications';
import { DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';

import { FONT_FAMILY } from '../components/Text';
import { attendancePath, flushPending, parseCheckPath, usePendingAttendance } from '../lib/attendance';
import { setPendingLink, usePendingLink } from '../lib/pendingLink';
import { type PushData, registerForPush } from '../lib/push';
import { restoreSession, switchClassroom, switchMode, useSession } from '../lib/session';
import { STUDENT_TABS, studentRouteOf } from '../lib/studentWeb';
import { refreshBadge } from '../lib/todos';
import { TAB_ROOTS, reloadTab, tabRouteOf } from '../lib/web';
import { colors } from '../theme';

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: colors.primaryDark, background: colors.bg },
};

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { status, mode, token, studentToken } = useSession();
  const signedIn = status === 'signedIn';
  const isTeacher = signedIn && mode === 'teacher';
  const isStudent = signedIn && mode === 'student';

  useEffect(() => {
    void restoreSession();
  }, []);

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  // 兩種身分的通知都收，不管現在切到哪一個。多了一種身分就再註冊一次
  const hasTeacher = signedIn && !!token;
  const hasStudent = signedIn && !!studentToken;
  useEffect(() => {
    if (hasTeacher || hasStudent) void registerForPush();
  }, [hasTeacher, hasStudent]);

  useOpenNotification(hasTeacher, isTeacher);
  useOpenStudentNotification(hasStudent, isStudent);
  useOpenPendingLink(isTeacher);
  useFlushAttendance(isTeacher);

  if (status === 'loading') return null;

  return (
    <ThemeProvider value={theme}>
      {/* 登入頁和學生分頁的頁首是深綠色 */}
      <StatusBar style={isTeacher ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerBackButtonDisplayMode: 'minimal',
          headerTintColor: colors.primaryDark,
          headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: '600', color: colors.text },
        }}
      >
        <Stack.Protected guard={isTeacher}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="web" options={{ headerShown: false }} />
          <Stack.Screen name="todos" options={{ title: '待處理' }} />
          <Stack.Screen name="check" options={{ title: '點名' }} />
          <Stack.Screen name="account" options={{ title: '帳號' }} />
          <Stack.Screen name="notifications" options={{ title: '通知' }} />
          <Stack.Screen name="notification-detail" options={{ title: '通知' }} />
        </Stack.Protected>
        <Stack.Protected guard={isStudent}>
          <Stack.Screen name="student" options={{ headerShown: false }} />
          <Stack.Screen name="student-account" options={{ title: '帳號' }} />
          <Stack.Screen name="add-teacher" options={{ title: '登入老師帳號' }} />
          <Stack.Screen name="scan" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="teacher-login" options={{ title: '登入老師帳號' }} />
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
function useOpenNotification(hasTeacher: boolean, isTeacher: boolean) {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!hasTeacher || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    if ((response.notification.request.content.data as PushData).audience === 'student') return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    // 正在用學生身分：先切回老師，切好了這個 effect 會再跑一次
    if (!isTeacher) return void switchMode('teacher');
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
      // 上課前提醒、該點名了 → 原生點名頁
      const check = parseCheckPath(data.path);
      if (check) return router.push({ pathname: '/check', params: check });
      router.push({ pathname: '/web', params: { path: data.path } });
    })();
  }, [hasTeacher, isTeacher, response]);
}

// 點給學生的通知（上課提醒 → 簽到、課卡用完 → 方案）：切成那位學生，再打開對應的分頁
function useOpenStudentNotification(hasStudent: boolean, isStudent: boolean) {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!hasStudent || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data as PushData;
    if (data.audience !== 'student') return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    // 正在用老師身分：先切過去，切好了這個 effect 會再跑一次
    if (!isStudent) return void switchMode('student', data.studentId);
    handled.current = id;

    const tab = STUDENT_TABS.find((t) => t === data.path) ?? STUDENT_TABS[0];
    void (async () => {
      // 一個 LINE 在好幾間教室：換成通知說的那一位，分頁也順便重新載入
      await switchMode('student', data.studentId);
      if (router.canDismiss()) router.dismissAll();
      router.navigate(studentRouteOf(tab));
    })();
  }, [hasStudent, isStudent, response]);
}

// 沒網路時先記下的點名（lib/attendance.ts）：App 打開、回到前景、每 20 秒試著送一次。
// 換了教室（epoch）也重跑：待送的只在「目前教室」是那一間時送得出去
function useFlushAttendance(signedIn: boolean) {
  const { epoch } = useSession();
  const waiting = usePendingAttendance().length;

  useEffect(() => {
    if (!signedIn) return;
    const run = async () => {
      for (const { item, result } of await flushPending()) {
        if (result === 'rejected') {
          Alert.alert(`${item.lessonName} 的點名送不出去`, '這堂課可能被改過了，請打開這堂課重新點名');
          continue;
        }
        reloadTab('/today');
        reloadTab('/lessons');
        void refreshBadge();
        if (result !== 'sent') continue;
        Alert.alert(`${item.lessonName} 的點名送出去了`, `${item.studentIds.length} 人`, [
          { text: '好', style: 'cancel' },
          {
            text: '去結帳',
            onPress: () =>
              router.push({
                pathname: '/web',
                params: { path: `${attendancePath(item.lessonId, item.periodId)}/check-success?justSubmitted=1` },
              }),
          },
        ]);
      }
    };
    void run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    const timer = waiting > 0 ? setInterval(() => void run(), 20_000) : null;
    return () => {
      subscription.remove();
      if (timer) clearInterval(timer);
    };
  }, [signedIn, epoch, waiting]);
}
