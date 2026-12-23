// 用 LINE 登入（學生）。伺服器那邊見網頁版 src/lib/studentToken.ts：App 留著 verifier，
// 只把它的 SHA-256 交出去；回來的 grant 要配 verifier 才換得到 token
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { API_URL } from './config';

const REDIRECT = 'googoocard://line-login';

export type LineLoginResult =
  | { ok: true; studentToken: string; teacherToken: string | null }
  | { ok: false; error: 'CANCELED' | 'NETWORK' | 'UNKNOWN' };

export async function loginWithLine(): Promise<LineLoginResult> {
  const verifier = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  let query: URLSearchParams;
  try {
    const result = await WebBrowser.openAuthSessionAsync(
      `${API_URL}/api/student-app/line/start?challenge=${challenge}`,
      REDIRECT,
    );
    if (result.type !== 'success') return { ok: false, error: 'CANCELED' };
    query = new URLSearchParams(result.url.split('?')[1] ?? '');
  } catch {
    return { ok: false, error: 'UNKNOWN' };
  }
  const grant = query.get('grant');
  if (!grant) return { ok: false, error: query.get('error') === 'canceled' ? 'CANCELED' : 'UNKNOWN' };

  try {
    const res = await fetch(`${API_URL}/api/student-app/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant, verifier }),
      credentials: 'omit',
    });
    if (!res.ok) return { ok: false, error: 'UNKNOWN' };
    const body = (await res.json()) as { token: string; teacherToken: string | null };
    return { ok: true, studentToken: body.token, teacherToken: body.teacherToken };
  } catch {
    return { ok: false, error: 'NETWORK' };
  }
}
