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
// GET /api/notification-preferences?v=2：類別、文字、能選的範圍都由網站決定（src/lib/notificationTypes.ts），App 不寫死。
type Scope = 'OFF' | 'MINE' | 'ALL';
type Pref = { type: string; label: string; hint: string; scope: Scope; options: Scope[] };
type Me = { name: string; email: string };

// 網頁版 SECONDARY_LINKS（src/features/nav/navConfig.ts），加上「教室設定」（網頁那四頁共用一條分頁列）
const PAGES: { title: string; path: string; icon: LucideIcon }[] = [
  { title: '老師', path: '/teachers', icon: GraduationCap },
  { title: '課卡', path: '/cards', icon: CreditCard },
  { title: '行事曆', path: '/calendar', icon: CalendarDays },
];
const SETTINGS = { title: '教室設定', hint: '舞種、分部、團隊、簽到 QR', path: '/dance-styles', icon: Settings };

const SCOPE_LABELS: Record<Scope, string> = { OFF: '關', MINE: '我的課', ALL: '全教室' };

// 這些頁面在網頁上沒有返回鍵，帶 title 讓 /web 顯示原生標題列
const openWeb = (path: string, title: string) => router.push({ pathname: '/web', params: { path, title } });

export default function ClassroomScreen() {
  const { epoch } = useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [classrooms, setClassrooms] = useState<{ classrooms: Classroom[]; currentClassroomId: number | null } | null>(
    null,
  );
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [allowed, setAllowed] = useState(true);

  useFocusEffect(
    useCallback(() => {
      void api<Me>('/api/me').then(setMe).catch(() => {});
      void api<typeof classrooms>('/api/classrooms').then(setClassrooms).catch(() => {});
      void api<{ items: Pref[] }>('/api/notification-preferences?v=2')
        .then((r) => setPrefs(r.items))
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

  const setScope = (type: string, scope: Scope) => {
    const was = prefs?.find((x) => x.type === type)?.scope;
    const put = (s: Scope | undefined) => setPrefs((p) => p?.map((x) => (x.type === type && s ? { ...x, scope: s } : x)) ?? p);
    put(scope);
    api('/api/notification-preferences', { method: 'PUT', body: JSON.stringify({ type, scope }) }).catch(() => {
      put(was);
      Alert.alert('儲存失敗', '請稍後再試');
    });
  };

  // 三段（關／我的課／全教室）用選單選；兩段就是開關。
  const pickScope = ({ type, label, scope, options }: Pref) => {
    const labels = options.map((o) => (o === scope ? `${SCOPE_LABELS[o]}（目前）` : SCOPE_LABELS[o]));
    ActionSheetIOS.showActionSheetWithOptions(
      { title: label, options: [...labels, '取消'], cancelButtonIndex: options.length, tintColor: colors.primaryDark },
      (i) => {
        if (i < options.length && options[i] !== scope) setScope(type, options[i]);
      },
    );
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

        <Section title="通知" footer="「我的課」＝你教的和當小幫手的課。每間教室分開設定。">
          {!allowed && <Row title="開啟通知" onPress={enableNotifications} tint={colors.primaryDark} chevron />}
          {prefs?.map((p) =>
            p.options.length > 2 ? (
              <Row key={p.type} title={p.label} subtitle={p.hint} onPress={() => pickScope(p)} chevron>
                <Text style={styles.scopeValue}>{SCOPE_LABELS[p.scope]}</Text>
              </Row>
            ) : (
              <Row key={p.type} title={p.label} subtitle={p.hint}>
                <Switch
                  value={p.scope !== 'OFF'}
                  onValueChange={(on) => setScope(p.type, on ? p.options.find((o) => o !== 'OFF')! : 'OFF')}
                  trackColor={{ true: colors.primaryDark }}
                />
              </Row>
            ),
          )}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scopeValue: { fontSize: 15, color: colors.textMuted },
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
