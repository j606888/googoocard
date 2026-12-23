// 登入狀態。token 存在 Keychain（expo-secure-store）；App 跟它的 WebView 共用伺服器上的
// User.currentClassroomId 當「目前的教室」，切換教室後 bump `epoch` 讓所有 WebView 重新進站。
//
// 一支手機可以同時有兩種身分：老師（token）和學生（studentToken，身分是 LINE）。`mode` 是現在用哪一個，
// 決定看到哪一組分頁（app/_layout.tsx）。老師帳號連過 LINE 的話，登入任一邊就兩邊都有。
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { api, apiFetch, ApiError, setApiToken } from './api';
import { API_URL, GOOGLE_IOS_CLIENT_ID } from './config';
import { loginWithLine } from './lineLogin';

const TOKEN_KEY = 'auth-token';
const STUDENT_TOKEN_KEY = 'student-token';
const MODE_KEY = 'mode';

export type Mode = 'teacher' | 'student';
/** 這個 LINE 在某間教室的學生資料 */
export type StudentIdentity = {
  id: number;
  name: string;
  classroom: { id: number; name: string };
  /** 還能用的課卡總共剩幾堂 */
  remainingSessions: number;
};

type State = {
  status: 'loading' | 'signedOut' | 'signedIn';
  token: string | null;
  studentToken: string | null;
  mode: Mode;
  students: StudentIdentity[];
  // 從 App 的清單選了哪一位學生（哪間教室）。nonce 每選一次換一個，網頁只套用一次，之後在網頁裡切換才不會被蓋回來
  studentPick: { id: number; nonce: number } | null;
  // 換教室、重新登入時 +1，WebView 用它當 key 重新載入
  epoch: number;
};

const EMPTY = { token: null, studentToken: null, mode: 'teacher' as Mode, students: [], studentPick: null };
let state: State = { status: 'loading', epoch: 0, ...EMPTY };
const listeners = new Set<() => void>();
const signOutHooks = new Set<() => Promise<void>>();
const studentSignOutHooks = new Set<(studentToken: string) => Promise<void>>();

function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useSession(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const currentToken = () => state.token;
export const currentStudentToken = () => state.studentToken;

// 教室範圍的 API 回 401 不一定是 token 壞了：也可能是剛被移出唯一的教室（帳號還在）。
// 用不需要教室的 /api/app/token 確認一次，真的失效才登出
let checking = false;
async function handleUnauthorized() {
  if (checking || !state.token) return;
  checking = true;
  try {
    const res = await fetch(`${API_URL}/api/app/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.token}` },
      credentials: 'omit',
    });
    if (res.status === 401) await dropTeacher();
  } catch {
    // 沒網路：先不動
  } finally {
    checking = false;
  }
}

// WebView 被網站導到登入頁時用：token 真的失效就登出（回 false），還有效就回 true。
// 網站遇到任何 401 都會把頁面導去 /login，但 401 也可能只是剛被移出教室、教室被封存
export async function sessionStillValid(): Promise<boolean> {
  if (!state.token) return false;
  try {
    const res = await fetch(`${API_URL}/api/app/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.token}` },
      credentials: 'omit',
    });
    if (res.status !== 401) return true;
    await dropTeacher();
    return false;
  } catch {
    // 沒網路：先不動
    return true;
  }
}

// 老師的 token 失效：還有學生身分就留在學生那邊，不要整個登出
async function dropTeacher() {
  if (!state.studentToken) return signOut();
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.setItemAsync(MODE_KEY, 'student');
  setApiToken(null);
  setState({ token: null, mode: 'student', epoch: state.epoch + 1 });
}

async function setToken(token: string) {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(MODE_KEY, 'teacher');
  setApiToken(token, () => void handleUnauthorized());
  // 已經有學生身分還能走到這裡，就是從「我也是老師」來的：把兩邊連起來
  const adding = state.studentToken;
  setState({ status: 'signedIn', token, mode: 'teacher', epoch: state.epoch + 1 });
  if (adding) await linkAccounts(adding).catch(() => {});
  else void loadLinkedStudent();
}

const linkAccounts = (studentToken: string) =>
  api('/api/student-app/link', { method: 'POST', body: JSON.stringify({ studentToken }) });

async function setStudentToken(studentToken: string) {
  await SecureStore.setItemAsync(STUDENT_TOKEN_KEY, studentToken);
  setState({ studentToken });
  await refreshStudents();
}

// 用老師帳號登入（或打開 App）時：這個帳號連過 LINE 就把學生身分一起拿回來
async function loadLinkedStudent() {
  try {
    const { token } = await api<{ token: string | null }>('/api/student-app/link');
    if (token && !state.studentToken) await setStudentToken(token);
  } catch {
    // 沒網路：下次打開 App 再試
  }
}

export const studentFetch = (path: string, studentToken: string, method = 'GET', body?: unknown) =>
  fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${studentToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit',
  });

// 在哪幾間教室是學生。簽到登記、老師剛綁好之後也會變，所以打開切換清單前都重抓
export async function refreshStudents(): Promise<void> {
  if (!state.studentToken) return;
  try {
    const res = await studentFetch('/api/student-app/me', state.studentToken);
    if (res.ok) setState({ students: ((await res.json()) as { students: StudentIdentity[] }).students });
  } catch {
    // 沒網路就先用舊的
  }
}

async function refreshStudentToken() {
  if (!state.studentToken) return;
  try {
    const res = await studentFetch('/api/student-app/token', state.studentToken, 'POST');
    if (res.ok) {
      const { token } = (await res.json()) as { token: string };
      await SecureStore.setItemAsync(STUDENT_TOKEN_KEY, token);
      state = { ...state, studentToken: token };
    } else if (res.status === 401) {
      await dropStudent();
    }
  } catch {
    // 沒網路就先用舊的
  }
}

async function dropStudent() {
  if (!state.token) return signOut();
  await SecureStore.deleteItemAsync(STUDENT_TOKEN_KEY);
  await SecureStore.setItemAsync(MODE_KEY, 'teacher');
  setState({ studentToken: null, students: [], studentPick: null, mode: 'teacher', epoch: state.epoch + 1 });
}

/** 切到學生（studentId = 哪一間教室的），或切回老師 */
export async function switchMode(mode: Mode, studentId?: number): Promise<void> {
  if (mode === 'student' ? !state.studentToken : !state.token) return;
  await SecureStore.setItemAsync(MODE_KEY, mode);
  setState({
    mode,
    studentPick: studentId ? { id: studentId, nonce: Date.now() } : state.studentPick,
    epoch: state.epoch + 1,
  });
}

// 登入頁的「用 LINE 登入」
export async function signInWithLine(): Promise<LoginError | 'CANCELED' | null> {
  const result = await loginWithLine();
  if (!result.ok) return result.error;
  await startStudent(result);
  return null;
}

// 沒有 LINE 的學生：用 Apple 登入。只要名字（登記時帶進暱稱欄），用不到 Email 就不要
export async function signInStudentWithApple(): Promise<LoginError | 'CANCELED' | null> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
    });
  } catch (e) {
    return (e as { code?: string }).code === 'ERR_REQUEST_CANCELED' ? 'CANCELED' : 'UNKNOWN';
  }
  if (!credential.identityToken) return 'UNKNOWN';
  const n = credential.fullName;
  try {
    const res = await fetch(`${API_URL}/api/student-app/apple`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: credential.identityToken,
        name: [n?.familyName, n?.givenName].filter(Boolean).join('').slice(0, 30) || undefined,
        code: credential.authorizationCode ?? undefined,
      }),
      credentials: 'omit',
    });
    if (!res.ok) return 'UNKNOWN';
    const { token, teacherToken } = (await res.json()) as { token: string; teacherToken: string | null };
    await startStudent({ studentToken: token, teacherToken });
    return null;
  } catch {
    return 'NETWORK';
  }
}

async function startStudent(result: { studentToken: string; teacherToken: string | null }) {
  await SecureStore.setItemAsync(STUDENT_TOKEN_KEY, result.studentToken);
  await SecureStore.setItemAsync(MODE_KEY, 'student');
  if (result.teacherToken) {
    await SecureStore.setItemAsync(TOKEN_KEY, result.teacherToken);
    setApiToken(result.teacherToken, () => void handleUnauthorized());
  }
  setState({
    status: 'signedIn',
    studentToken: result.studentToken,
    token: result.teacherToken,
    mode: 'student',
    epoch: state.epoch + 1,
  });
  await refreshStudents();
}

// 學生刪除帳號：伺服器會連推播 token 一起刪。同時是老師的話，老師身分留著
export async function deleteStudentAccount(): Promise<void> {
  if (!state.studentToken) return;
  const res = await studentFetch('/api/student-app/account', state.studentToken, 'DELETE');
  if (!res.ok) throw new ApiError(res.status, null);
  await dropStudent();
}

// 帳號頁的「連結 LINE」：已經用老師帳號登入，加上學生身分
export async function connectLine(): Promise<'TAKEN' | LoginError | 'CANCELED' | null> {
  const result = await loginWithLine();
  if (!result.ok) return result.error;
  try {
    await linkAccounts(result.studentToken);
  } catch (e) {
    if (e instanceof ApiError) return e.status === 409 ? 'TAKEN' : 'UNKNOWN';
    return 'NETWORK';
  }
  await setStudentToken(result.studentToken);
  return null;
}

export async function disconnectLine(): Promise<void> {
  await api('/api/student-app/link', { method: 'DELETE' });
  await runStudentSignOutHooks();
  await dropStudent();
}

// App 啟動時呼叫：讀 Keychain 的 token，順便換一張新的（一個月內有打開 App 就不會被登出）
export async function restoreSession(): Promise<void> {
  const [token, studentToken, savedMode] = await Promise.all([
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(STUDENT_TOKEN_KEY),
    SecureStore.getItemAsync(MODE_KEY),
  ]);
  if (!token && !studentToken) {
    setState({ status: 'signedOut' });
    return;
  }
  const mode: Mode = !token || (studentToken && savedMode === 'student') ? 'student' : 'teacher';
  if (token) setApiToken(token, () => void handleUnauthorized());
  setState({ status: 'signedIn', token, studentToken, mode });
  if (studentToken) void refreshStudentToken().then(refreshStudents);
  if (!token) return;
  if (!studentToken) void loadLinkedStudent();
  try {
    const { token: fresh } = await api<{ token: string }>('/api/app/token', { method: 'POST' });
    await SecureStore.setItemAsync(TOKEN_KEY, fresh);
    setApiToken(fresh);
    state = { ...state, token: fresh };
  } catch {
    // 沒網路就先用舊的；401 的話 api.ts 已經觸發登出
  }
}

export type LoginError =
  | 'EMAIL_NOT_FOUND'
  | 'INVALID_PASSWORD'
  | 'SOCIAL_ONLY'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'UNKNOWN';

export async function signIn(email: string, password: string): Promise<LoginError | null> {
  try {
    const { token } = await api<{ token: string }>('/api/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), password }),
    });
    await setToken(token);
    return null;
  } catch (e) {
    if (e instanceof ApiError) {
      const code = (e.body as { code?: string } | null)?.code;
      if (
        code === 'EMAIL_NOT_FOUND' ||
        code === 'INVALID_PASSWORD' ||
        code === 'SOCIAL_ONLY' ||
        code === 'RATE_LIMITED'
      )
        return code;
      return 'UNKNOWN';
    }
    return 'NETWORK';
  }
}

// Google／Apple 登入：拿到 ID token 交給 /api/auth/oauth（沒有帳號會直接建一個）。
// 使用者自己取消回 'CANCELED'，畫面不用顯示錯誤
async function oauthSignIn(
  provider: 'google' | 'apple',
  idToken: string,
  name?: string,
  code?: string,
): Promise<LoginError | null> {
  try {
    const { token } = await api<{ token: string }>('/api/auth/oauth', {
      method: 'POST',
      body: JSON.stringify({ provider, idToken, name, code }),
    });
    await setToken(token);
    return null;
  } catch (e) {
    return e instanceof ApiError ? 'UNKNOWN' : 'NETWORK';
  }
}

export async function signInWithApple(): Promise<LoginError | 'CANCELED' | null> {
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!credential.identityToken) return 'UNKNOWN';
    // 名字只有第一次授權時給
    const n = credential.fullName;
    const name = [n?.familyName, n?.givenName].filter(Boolean).join('') || undefined;
    // authorizationCode：伺服器換成 refresh token，刪帳號時拿去撤銷 Apple 授權
    return await oauthSignIn('apple', credential.identityToken, name, credential.authorizationCode ?? undefined);
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return 'CANCELED';
    return 'UNKNOWN';
  }
}

GoogleSignin.configure({ iosClientId: GOOGLE_IOS_CLIENT_ID });

export async function signInWithGoogle(): Promise<LoginError | 'CANCELED' | null> {
  try {
    const res = await GoogleSignin.signIn();
    if (res.type !== 'success' || !res.data.idToken) return 'CANCELED';
    return await oauthSignIn('google', res.data.idToken);
  } catch (e) {
    if (isErrorWithCode(e) && e.code === statusCodes.IN_PROGRESS) return 'CANCELED';
    return 'UNKNOWN';
  }
}

// 登出前要做的事（例如刪除這支手機的推播 token），要在 token 還有效時跑
export function onSignOut(hook: () => Promise<void>) {
  signOutHooks.add(hook);
}

// 學生身分離開這支手機（登出、解除 LINE 連結）前要做的事
export function onStudentSignOut(hook: (studentToken: string) => Promise<void>) {
  studentSignOutHooks.add(hook);
}

async function runStudentSignOutHooks() {
  const { studentToken } = state;
  if (studentToken) await Promise.all([...studentSignOutHooks].map((h) => h(studentToken).catch(() => {})));
}

let signingOut = false;
export async function signOut(): Promise<void> {
  if (signingOut || state.status !== 'signedIn') return;
  signingOut = true;
  try {
    await runStudentSignOutHooks();
    await Promise.all([...signOutHooks].map((h) => h().catch(() => {})));
    await Promise.all([TOKEN_KEY, STUDENT_TOKEN_KEY, MODE_KEY].map((k) => SecureStore.deleteItemAsync(k)));
    // 下次按 Google 登入時要能選別的帳號
    await GoogleSignin.signOut().catch(() => {});
    setApiToken(null);
    setState({ status: 'signedOut', ...EMPTY, epoch: state.epoch + 1 });
  } finally {
    signingOut = false;
  }
}

// 換教室：伺服器更新 User.currentClassroomId，App 這邊重新載入所有 WebView
export async function switchClassroom(classroomId: number): Promise<void> {
  await api(`/api/classrooms/${classroomId}/switch`, { method: 'POST', body: '{}' });
  bumpEpoch();
}

export function bumpEpoch() {
  setState({ epoch: state.epoch + 1 });
}

// 刪除帳號：成功就登出。還擁有教室會丟 ApiError(409)，body 有 classrooms
export async function deleteAccount(): Promise<void> {
  const res = await apiFetch('/api/me', { method: 'DELETE' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  await signOut();
}
