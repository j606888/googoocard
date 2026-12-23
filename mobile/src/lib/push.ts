// 推播：登入後要權限、把 Expo push token 交給伺服器，登出時刪掉。老師掛在帳號上（/api/push-tokens），
// 學生掛在 LINE 上（/api/student-app/push-tokens）；兩種身分都有就兩邊都註冊，不管現在用哪一個。
// 伺服器什麼時候推見網頁版 src/service/push.ts；點通知的處理在 app/_layout.tsx
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';

import { api } from './api';
import { currentStudentToken, currentToken, onSignOut, onStudentSignOut, studentFetch } from './session';

const PUSH_TOKEN_KEY = 'push-token';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// audience: 'student' = 給學生身分的（網頁版 src/service/studentPush.ts），studentId 是哪一間教室的學生
export type PushData = {
  classroomId?: number;
  type?: string;
  path?: string;
  audience?: 'student';
  studentId?: number;
};

// 登入後呼叫。使用者拒絕、模擬器、沒網路都安靜地放棄，下次打開 App 再試
export async function registerForPush(): Promise<void> {
  if (!Device.isDevice) return;
  const current = await Notifications.getPermissionsAsync();
  let granted = current.granted;
  if (!granted && current.canAskAgain) {
    granted = (await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    })).granted;
  }
  if (!granted) return;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    // 先記下來：只成功一邊時，登出也刪得到
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
    const body = { token, platform: 'ios' };
    const studentToken = currentStudentToken();
    await Promise.all([
      currentToken() ? api('/api/push-tokens', { method: 'POST', body: JSON.stringify(body) }) : null,
      studentToken ? studentFetch('/api/student-app/push-tokens', studentToken, 'POST', body) : null,
    ]);
  } catch {
    // 下次啟動再註冊
  }
}

// 登出時：這支手機不要再收到這個帳號的通知
onStudentSignOut(async (studentToken) => {
  const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  if (token) await studentFetch('/api/student-app/push-tokens', studentToken, 'DELETE', { token });
});

onSignOut(async () => {
  const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
  await Notifications.setBadgeCountAsync(0).catch(() => false);
  if (token && currentToken()) await api('/api/push-tokens', { method: 'DELETE', body: JSON.stringify({ token }) });
});

export async function notificationsAllowed(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}
