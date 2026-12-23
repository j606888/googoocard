// 學生的分頁，跟 LINE 選單同樣四格（設計稿 2A）。老師的在 (tabs)
import { Tabs } from 'expo-router';
import { CalendarDays, CreditCard, ListChecks, type LucideIcon, ShoppingBag } from 'lucide-react-native';
import type { ColorValue } from 'react-native';

import BubbleTabBar from '../../components/BubbleTabBar';

function icon(Icon: LucideIcon) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon color={color} size={size} />;
  };
}

export default function StudentTabsLayout() {
  return (
    <Tabs tabBar={(props) => <BubbleTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: '簽到', tabBarIcon: icon(ListChecks) }} />
      <Tabs.Screen name="cards" options={{ title: '課卡', tabBarIcon: icon(CreditCard) }} />
      <Tabs.Screen name="schedule" options={{ title: '課表', tabBarIcon: icon(CalendarDays) }} />
      <Tabs.Screen name="plans" options={{ title: '方案', tabBarIcon: icon(ShoppingBag) }} />
    </Tabs>
  );
}
