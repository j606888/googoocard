// 從「待處理」、「教室」分頁或通知打開網站的某一頁。
// - 有網頁返回鍵的頁面（學生、點名結果…）不顯示原生標題列；按了會回到列表頁或沒有上一頁，
//   WebScreen 的 onLeave 就把這一頁關掉
// - 從「教室」分頁開的頁面（課卡、老師、教室設定）和待處理的「久未上課」（學生名單）網頁上沒有返回鍵，帶 `title` 進來顯示原生標題列
// - `raw`：原生點名頁交回來的網頁版點名頁，不要再攔回原生
// - `stay`：從待處理開的。網頁按返回只關掉這一頁、回到待處理，不要跳去「學生」分頁
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WebScreen } from '../components/WebScreen';
import { tabRouteOf } from '../lib/web';
import { colors } from '../theme';

export default function WebPage() {
  const { path, title, stay, raw } = useLocalSearchParams<{ path?: string; title?: string; stay?: string; raw?: string }>();

  const leave = (tabRoot: string | null) => {
    if (router.canGoBack()) router.back();
    // 網頁要回的是某個分頁的首頁，就切到那個分頁
    if (tabRoot && !stay) router.navigate(tabRouteOf(tabRoot) as '/');
  };

  return (
    // 底部也留安全區：網頁貼底的按鈕列才不會壓在 Home 指示條上
    <SafeAreaView edges={title ? ['bottom'] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: !!title, title: title ?? '' }} />
      <WebScreen path={path?.startsWith('/') ? path : '/'} onLeave={leave} hideNavbar={!!title} webCheck={!!raw} />
    </SafeAreaView>
  );
}
