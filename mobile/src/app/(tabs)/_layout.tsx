import { Tabs, useFocusEffect } from 'expo-router';
import { BookOpenText, DollarSign, Home, type LucideIcon, MoreHorizontal, Users } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import type { ColorValue } from 'react-native';

import BubbleTabBar from '../../components/BubbleTabBar';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';

// 更多是原生畫面；今天、課程、學生、收入是網站（WebScreen）。待處理是推進來的原生頁（app/todos.tsx）。
// 網站自己的底部導覽在 App 裡會藏起來（網頁版 src/lib/inApp.ts）
function icon(Icon: LucideIcon) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon color={color} size={size} />;
  };
}

// 「收入」上的紅點數字：還沒收款的課卡張數（跟網頁的底部導覽同一支 API）
function useUnpaidCount() {
  const { epoch } = useSession();
  const [count, setCount] = useState(0);
  useFocusEffect(
    useCallback(() => {
      api<unknown[]>('/api/student-cards/unpaid')
        .then((cards) => setCount(cards.length))
        .catch(() => {});
      // eslint-disable-next-line react-hooks/exhaustive-deps -- epoch 只是「換教室了要重抓」的訊號
    }, [epoch]),
  );
  return count;
}

export default function TabsLayout() {
  const unpaidCount = useUnpaidCount();
  return (
    <Tabs
      tabBar={(props) => <BubbleTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="index" options={{ title: '今天', tabBarIcon: icon(Home) }} />
      <Tabs.Screen name="lessons" options={{ title: '課程', tabBarIcon: icon(BookOpenText) }} />
      <Tabs.Screen name="students" options={{ title: '學生', tabBarIcon: icon(Users) }} />
      <Tabs.Screen name="income" options={{ title: '收入', tabBarIcon: icon(DollarSign), tabBarBadge: unpaidCount > 0 ? unpaidCount : undefined }} />
      <Tabs.Screen name="more" options={{ title: '更多', tabBarIcon: icon(MoreHorizontal) }} />
    </Tabs>
  );
}
