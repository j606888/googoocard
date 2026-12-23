// 「今天」：登入後的第一頁，是網站的 /today（下一堂課、待處理、最近上過）。
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WebScreen } from '../../components/WebScreen';
import { prefetchToday } from '../../lib/attendance';
import { refreshBadge } from '../../lib/todos';
import { colors } from '../../theme';

export default function Tab() {
  useFocusEffect(
    useCallback(() => {
      // 待處理不再是分頁，圖示上的數字改成每次回到今天頁時更新
      void refreshBadge();
      // 今天前後還沒點名的幾堂先把名單抓下來，到教室沒網路也能點名
      void prefetchToday();
    }, []),
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <WebScreen path="/today" />
    </SafeAreaView>
  );
}
