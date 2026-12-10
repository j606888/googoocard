// 教室（底欄第 5 格）：這間教室的其他頁面、通知設定。
// 標題是目前教室名稱，有好幾間才可以按，按了跳出選單再選——不會一碰就換掉。
// 帳號（登出、刪除帳號）收在右上角頭像裡（app/account.tsx）
import { router, useFocusEffect } from 'expo-router';
import { CalendarDays, ChevronDown, CreditCard, GraduationCap, ListChecks, type LucideIcon, Settings, User } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActionSheetIOS, Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { groupedStyles, Row, Section } from '../../components/Grouped';
import { api } from '../../lib/api';
import { notificationsAllowed, registerForPush } from '../../lib/push';
import { switchClassroom, useSession } from '../../lib/session';
import { colors } from '../../theme';
import { Text } from '../../components/Text';

type Classroom = { id: number; name: string; role: string };
type NotificationType = 'LESSON_START' | 'ATTENDANCE_DUE' | 'UNPAID_CARD' | 'NEEDS_RENEWAL' | 'UNBOUND_ATTENDANCE';
type Me = { name: string; email: string };

// 網頁版 SECONDARY_LINKS（src/features/nav/navConfig.ts），加上「教室設定」（網頁那四頁共用一條分頁列）
const PAGES: { title: string; path: string; icon: LucideIcon }[] = [
  { title: '老師', path: '/teachers', icon: GraduationCap },
  { title: '課卡', path: '/cards', icon: CreditCard },
  { title: '行事曆', path: '/calendar', icon: CalendarDays },
];
const SETTINGS = { title: '教室設定', hint: '舞種、分部、團隊、簽到 QR', path: '/dance-styles', icon: Settings };

// 跟網頁 src/features/account/AccountSettings.tsx 同一份。前兩個只發給那堂課的老師與小幫手。
const NOTIFICATION_TYPES: { type: NotificationType; label: string; hint: string }[] = [
  { type: 'LESSON_START', label: '上課前提醒', hint: '我的課開始前 30 分鐘' },
  { type: 'ATTENDANCE_DUE', label: '該點名了', hint: '我的課下課 15 分鐘後還沒點名' },
  { type: 'UNPAID_CARD', label: '待確認收款', hint: '學生在 LINE 自助購買課卡時' },
  { type: 'NEEDS_RENEWAL', label: '已經沒卡', hint: '學生的課卡剛用完時' },
  { type: 'UNBOUND_ATTENDANCE', label: '出席沒有課卡', hint: '學生自助簽到但沒有可用的課卡時' },
];

// 這些頁面在網頁上沒有返回鍵，帶 title 讓 /web 顯示原生標題列
const openWeb = (path: string, title: string) => router.push({ pathname: '/web', params: { path, title } });

export default function ClassroomScreen() {
  const { epoch } = useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [classrooms, setClassrooms] = useState<{ classrooms: Classroom[]; currentClassroomId: number | null } | null>(
    null,
  );
  const [prefs, setPrefs] = useState<Record<NotificationType, boolean> | null>(null);
  const [allowed, setAllowed] = useState(true);

  useFocusEffect(
    useCallback(() => {
      void api<Me>('/api/me').then(setMe).catch(() => {});
      void api<typeof classrooms>('/api/classrooms').then(setClassrooms).catch(() => {});
      void api<Record<NotificationType, boolean>>('/api/notification-preferences')
        .then(setPrefs)
        .catch(() => setPrefs(null));
      void notificationsAllowed().then(setAllowed);
      // epoch：換了教室，通知設定是每間教室分開的，要重抓
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [epoch]),
  );

  const current = classrooms?.classrooms.find((c) => c.id === classrooms.currentClassroomId);

  const canSwitch = (classrooms?.classrooms.length ?? 0) > 1;

  const chooseClassroom = (c: Classroom) => {
    if (c.id === classrooms?.currentClassroomId) return;
    switchClassroom(c.id)
      .then(() => setClassrooms((prev) => (prev ? { ...prev, currentClassroomId: c.id } : prev)))
      .catch(() => Alert.alert('切換失敗', '請稍後再試'));
  };

  const pickClassroom = () => {
    const list = classrooms?.classrooms ?? [];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: '切換教室',
        options: [...list.map((c) => (c.id === classrooms?.currentClassroomId ? `${c.name}（目前）` : c.name)), '取消'],
        cancelButtonIndex: list.length,
        disabledButtonIndices: [list.findIndex((c) => c.id === classrooms?.currentClassroomId)].filter((i) => i >= 0),
        tintColor: colors.primaryDark,
      },
      (i) => {
        if (i < list.length) chooseClassroom(list[i]);
      },
    );
  };

  const togglePref = (type: NotificationType, enabled: boolean) => {
    setPrefs((p) => (p ? { ...p, [type]: enabled } : p));
    api('/api/notification-preferences', { method: 'PUT', body: JSON.stringify({ type, enabled }) }).catch(() => {
      setPrefs((p) => (p ? { ...p, [type]: !enabled } : p));
      Alert.alert('儲存失敗', '請稍後再試');
    });
  };

  const enableNotifications = async () => {
    await registerForPush();
    if (await notificationsAllowed()) setAllowed(true);
    else void Linking.openSettings();
  };

  return (
    <SafeAreaView edges={['top']} style={groupedStyles.root}>
      <ScrollView contentContainerStyle={groupedStyles.content}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={pickClassroom}
            disabled={!canSwitch}
            accessibilityRole={canSwitch ? 'button' : 'header'}
            accessibilityHint={canSwitch ? '切換教室' : undefined}
            style={({ pressed }) => [styles.classroomButton, pressed && canSwitch && styles.pressedText]}
          >
            <Text style={styles.header} numberOfLines={1}>
              {current?.name ?? '教室'}
            </Text>
            {canSwitch && <ChevronDown color={colors.text} size={22} style={styles.headerChevron} />}
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/account')}
            accessibilityRole="button"
            accessibilityLabel="帳號"
            hitSlop={8}
            style={({ pressed }) => [styles.avatar, pressed && styles.pressedText]}
          >
            {me?.name.trim() ? (
              <Text style={styles.avatarText}>{me.name.trim().charAt(0)}</Text>
            ) : (
              <User color={colors.primaryDeep} size={18} />
            )}
          </Pressable>
        </View>

        <Section>
          {PAGES.map((p) => (
            <Row key={p.path} title={p.title} icon={p.icon} onPress={() => openWeb(p.path, p.title)} chevron />
          ))}
        </Section>

        <Section>
          <Row title="待處理" icon={ListChecks} onPress={() => router.push('/todos')} chevron />
          <Row title={SETTINGS.title} subtitle={SETTINGS.hint} icon={SETTINGS.icon} onPress={() => openWeb(SETTINGS.path, SETTINGS.title)} chevron />
        </Section>

        <Section title="通知" footer="上課前、下課還沒點名，或有事情需要處理時推播到這支手機。每間教室分開設定。">
          {!allowed && <Row title="開啟通知" onPress={enableNotifications} tint={colors.primaryDark} chevron />}
          {NOTIFICATION_TYPES.map(({ type, label, hint }) => (
            <Row key={type} title={label} subtitle={hint}>
              <Switch
                value={prefs?.[type] ?? true}
                disabled={!prefs}
                onValueChange={(v) => togglePref(type, v)}
                trackColor={{ true: colors.primaryDark }}
              />
            </Row>
          ))}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12 },
  classroomButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  header: { flexShrink: 1, fontSize: 28, fontWeight: '700', color: colors.text },
  headerChevron: { marginTop: 4 },
  pressedText: { opacity: 0.5 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  avatarText: { fontSize: 16, fontWeight: '600', color: colors.primaryDeep },
});
