// 從 App 外面進來的連結。邀請連結（https://googoocard.vercel.app/invitations?token=…，
// 網站的 /.well-known/apple-app-site-association 只列這一種）先記下來、回首頁，
// 等登入好了再由 app/_layout.tsx 用網頁打開——還沒登入的人登入完也接得上。
import { setPendingLink } from '../lib/pendingLink';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const match = /^https?:\/\/[^/]+(\/invitations\?.*)$/.exec(path);
    if (match) {
      setPendingLink(match[1]);
      return '/';
    }
  } catch {
    // 看不懂的連結就照原樣交給 expo-router
  }
  return path;
}
