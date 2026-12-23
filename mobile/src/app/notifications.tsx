// 通知設定：從「教室」分頁推進來。列表只有名稱和開關，點進去（notification-detail）才看細節。
// 跟網頁的 /account/notifications（../src/features/notifications/）對齊，那邊改了這裡要跟著改
import { router, useFocusEffect } from 'expo-router';
import {
  AlarmClock,
  Bell,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  DollarSign,
  History,
  ListChecks,
  type LucideIcon,
  RefreshCw,
  UserPlus,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { PushPreview } from '../components/PushPreview';
import { Text } from '../components/Text';
import { type Pref, resetToRecommended, SCOPE_LABELS, toggle, useNotificationPrefs } from '../lib/notifications';
import { notificationsAllowed, registerForPush } from '../lib/push';
import { colors } from '../theme';

// 網站之後多了新的類別，這裡沒有圖示就用鈴鐺
const ICONS: Record<string, LucideIcon> = {
  LESSON_START: AlarmClock,
  USUAL_LESSON_UNOPENED: CalendarClock,
  ATTENDANCE_DUE: ListChecks,
  LESSON_ASSIGNED: CalendarPlus,
  ATTENDANCE_OVERDUE: History,
  CHECKOUT: DollarSign,
  NEEDS_RENEWAL: RefreshCw,
  NEW_STUDENT: UserPlus,
};

export default function NotificationsScreen() {
  const { items, failed } = useNotificationPrefs();
  const [allowed, setAllowed] = useState(true);

  useFocusEffect(
    useCallback(() => {
      void notificationsAllowed().then(setAllowed);
    }, []),
  );

  const enable = async () => {
    await registerForPush();
    if (await notificationsAllowed()) setAllowed(true);
    else void Linking.openSettings();
  };

  const groups = [...new Set(items?.map((p) => p.group))];

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {!allowed && (
        <View style={styles.offCard}>
          <View>
            <Text style={styles.offTitle}>這支手機還不會響</Text>
            <Text style={styles.offHint}>開啟後會收到像這樣的通知</Text>
          </View>
          <PushPreview title="還沒點名：Bachata 初階" body="19:30–21:00 已經下課，8 人自助簽到了" />
          <Pressable
            onPress={enable}
            accessibilityRole="button"
            style={({ pressed }) => [styles.offButton, pressed && styles.pressed]}
          >
            <Text style={styles.offButtonText}>開啟通知</Text>
          </Pressable>
        </View>
      )}

      {failed && <Text style={styles.failed}>通知設定讀取失敗，請稍後再試。</Text>}
      {!items && !failed && <ActivityIndicator style={styles.loading} color={colors.primaryDark} />}

      {groups.map((group) => (
        <View key={group}>
          <Text style={styles.group}>{group}</Text>
          {items?.filter((p) => p.group === group).map((p) => <PrefRow key={p.type} pref={p} />)}
        </View>
      ))}

      {items?.some((p) => p.scope !== p.recommended) && (
        <Pressable
          onPress={resetToRecommended}
          accessibilityRole="button"
          style={({ pressed }) => [styles.reset, pressed && styles.pressed]}
        >
          <Text style={styles.resetText}>恢復建議設定</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function PrefRow({ pref }: { pref: Pref }) {
  const Icon = ICONS[pref.type] ?? Bell;
  const on = pref.scope !== 'OFF';
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => router.push({ pathname: '/notification-detail', params: { type: pref.type, title: pref.label } })}
        accessibilityRole="button"
        accessibilityHint="看這種通知的說明"
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
      >
        <Icon color={colors.textSecondary} size={20} />
        <Text style={[styles.label, !on && styles.labelOff]}>{pref.label}</Text>
        <ChevronRight color={colors.textMuted} size={16} />
        <Text style={styles.scope}>{on && pref.options.length > 2 ? SCOPE_LABELS[pref.scope] : ''}</Text>
      </Pressable>
      <Switch
        accessibilityLabel={pref.label}
        value={on}
        onValueChange={(next) => toggle(pref, next)}
        trackColor={{ true: colors.primaryAction }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 },
  pressed: { opacity: 0.6 },
  offCard: { gap: 14, marginTop: 12, padding: 18, borderRadius: 20, backgroundColor: colors.primarySoft },
  offTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  offHint: { marginTop: 2, fontSize: 14, color: colors.textSecondary },
  offButton: {
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryAction,
  },
  offButtonText: { fontSize: 16, fontWeight: '600', color: colors.bg },
  failed: { paddingVertical: 32, fontSize: 14, color: colors.textSecondary },
  loading: { paddingVertical: 48 },
  group: { paddingTop: 18, paddingBottom: 6, fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54 },
  label: { fontSize: 16, fontWeight: '500', color: colors.text },
  labelOff: { color: colors.textMuted },
  scope: { flex: 1, textAlign: 'right', fontSize: 14, color: colors.textMuted },
  reset: { minHeight: 48, marginTop: 14, justifyContent: 'center' },
  resetText: { fontSize: 15, fontWeight: '600', color: colors.primaryAction },
});
