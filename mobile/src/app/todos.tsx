// 「待處理」：事情沒處理完就一直列著，處理完自動消失（不是通知紀錄）
// 從「今天」分頁的待處理那一列、或「教室」分頁推進來。內容跟網頁的鈴鐺（src/features/TodoBell.tsx）對齊：
//  - 要處理：點名沒課卡、買卡／單堂／整期未付款（圖示上的數字只算這些）；未付的就地「確認收款」，
//    沒課卡的去網頁的補卡頁（/payments/bind-cards），上面兩格點下去是補卡頁、收款頁（/payments）
//  - 提醒：LINE 自助認領、已經沒卡、體驗後還沒買卡、可能重複
// 範圍「我的課／全教室」誰都能切；管理員預設全教室，老師與小幫手預設我的課
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { ConfirmPaymentSheet, type ConfirmPaymentTarget } from '../components/ConfirmPaymentSheet';
import { api } from '../lib/api';
import { API_URL } from '../lib/config';
import { useSession } from '../lib/session';
import {
  type StudentRef,
  type TodoScope,
  type TodoTab,
  type Todos,
  daysSince,
  formatCardSerial,
  formatDate,
  formatMoney,
  useTodos,
} from '../lib/todos';
import { colors } from '../theme';
import { Text } from '../components/Text';

// 未付超過這麼多天，標籤變紅（跟網頁同一個數字）
const UNPAID_OVERDUE_DAYS = 7;

const SCOPES: { value: TodoScope; label: string }[] = [
  { value: 'mine', label: '我的課' },
  { value: 'all', label: '全教室' },
];

// 預設頭像是網站上的相對路徑（/images/avatars/…），上傳的照片是 Cloudinary 的完整網址
const avatarSource = (url: string) => ({ uri: url.startsWith('/') ? `${API_URL}${url}` : url });

// stay：網頁按返回時只關掉那一頁，回到待處理
const openWeb = (path: string) => router.push({ pathname: '/web', params: { path, stay: '1' } });
const studentPath = (id: number) => `/students/${id}`;
const checkSuccessPath = (lessonId: number, periodId: number) => `/lessons/${lessonId}/periods/${periodId}/check-success`;
// 網頁的補卡頁、收款頁、學生名單的「已經沒卡」（src/lib/studentNav.ts 的 RENEWAL_STUDENTS_HREF）
const BIND_CARDS_PATH = '/payments/bind-cards';
const PAYMENTS_PATH = '/payments';
const RENEWAL_STUDENTS_PATH = '/students?renewal=1';
// 跟網頁 src/lib/dropInOptions.ts 的 dropInLabel 同一個寫法
const dropInLabel = (optionName: string | null) => (optionName ? `單堂・${optionName}` : '單堂');

type Classrooms = { classrooms: { id: number; role: string }[]; currentClassroomId: number | null };

/** 目前教室裡我的角色；undefined = 還在抓，null = 沒有教室。 */
function useRole() {
  const { epoch } = useSession();
  const [role, setRole] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    api<Classrooms>('/api/classrooms')
      .then((data) => {
        if (cancelled) return;
        setRole(data.classrooms.find((c) => c.id === data.currentClassroomId)?.role ?? null);
      })
      .catch(() => {
        // 抓不到角色就當一般老師，至少看得到自己的課
        if (!cancelled) setRole('teacher');
      });
    return () => {
      cancelled = true;
    };
  }, [epoch]);
  return role;
}

export default function TodosScreen() {
  const params = useLocalSearchParams<{ scope?: string; tab?: string }>();
  const role = useRole();
  const [pickedScope, setPickedScope] = useState<TodoScope | null>(
    params.scope === 'mine' || params.scope === 'all' ? params.scope : null,
  );
  const scope: TodoScope | null = role
    ? (pickedScope ?? (role === 'owner' || role === 'admin' ? 'all' : 'mine'))
    : null;
  const { todos, error, refreshing, refresh, reload } = useTodos(scope);
  const [pickedTab, setPickedTab] = useState<TodoTab | null>(
    params.tab === 'urgent' || params.tab === 'reminders' ? params.tab : null,
  );
  const [payTarget, setPayTarget] = useState<ConfirmPaymentTarget | null>(null);

  if (role === null) {
    return (
      <View style={[styles.root, styles.empty]}>
        <Text style={styles.emptyTitle}>還沒有教室</Text>
        <Text style={[styles.emptyText, styles.link]} onPress={() => openWeb('/onboarding')}>
          建立或加入一間教室
        </Text>
      </View>
    );
  }

  // 沒指定分頁：要處理是空的、提醒有東西，就直接停在提醒
  const tab: TodoTab = pickedTab ?? (todos && todos.urgentCount === 0 && todos.reminderCount > 0 ? 'reminders' : 'urgent');

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <View style={styles.scopes}>
          {SCOPES.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => setPickedScope(option.value)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: scope === option.value }}
            >
              <Text style={[styles.scope, scope === option.value && styles.scopeActive]}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.tabs}>
          <TabButton label="要處理" count={todos?.urgentCount ?? 0} tone="danger" active={tab === 'urgent'} onPress={() => setPickedTab('urgent')} />
          <TabButton label="提醒" count={todos?.reminderCount ?? 0} tone="neutral" active={tab === 'reminders'} onPress={() => setPickedTab('reminders')} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {!todos ? (
          error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>載入失敗</Text>
              <Text style={styles.emptyText}>下拉重新整理</Text>
            </View>
          ) : (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          )
        ) : tab === 'urgent' ? (
          <UrgentTab todos={todos} onPay={setPayTarget} onShowReminders={() => setPickedTab('reminders')} />
        ) : (
          <RemindersTab todos={todos} onChanged={reload} />
        )}
      </ScrollView>

      <ConfirmPaymentSheet target={payTarget} onClose={() => setPayTarget(null)} onConfirmed={reload} />
    </View>
  );
}

function UrgentTab({
  todos,
  onPay,
  onShowReminders,
}: {
  todos: Todos;
  onPay: (target: ConfirmPaymentTarget) => void;
  onShowReminders: () => void;
}) {
  const unpaidCount = todos.unpaidCards.length + todos.unpaidDropIns.length + todos.unpaidEnrollments.length;
  const unpaidTotal =
    todos.unpaidCards.reduce((sum, item) => sum + item.finalPrice, 0) +
    todos.unpaidDropIns.reduce((sum, item) => sum + item.amount, 0) +
    todos.unpaidEnrollments.reduce((sum, item) => sum + item.price, 0);
  const otherReminders = todos.trialFollowUps.length + todos.possibleDuplicates.length + todos.lineSelfClaims.length;

  return (
    <>
      {todos.urgentCount === 0 ? (
        <Text style={styles.done}>要處理的都處理完了</Text>
      ) : (
        <View style={styles.tiles}>
          <SummaryTile tone="danger" title="點名沒課卡" value={todos.unboundAttendance.length} unit="位" hint="這幾堂沒扣到" onPress={() => openWeb(BIND_CARDS_PATH)} />
          <SummaryTile tone="warning" title="未付款" value={unpaidCount} unit="筆" hint={`共 NT$${formatMoney(unpaidTotal)} 待收`} onPress={() => openWeb(PAYMENTS_PATH)} />
        </View>
      )}

      <Section title="點名沒課卡" count={todos.unboundAttendance.length} dot={colors.danger}>
        {todos.unboundAttendance.map((item) => {
          const path = checkSuccessPath(item.lessonId, item.lessonPeriodId);
          return (
            <Row
              key={`unbound-${item.id}`}
              path={path}
              student={item.student}
              subtitle={`${formatDate(item.lessonPeriodStartTime)} ${item.lessonName}${item.source === 'STUDENT' ? '（自助簽到）' : ''}`}
              // 補卡（扣後來買的卡／賣卡／單堂／這堂不收）整套在網頁的補卡頁
              action={<SmallButton label="補卡" variant="primary" onPress={() => openWeb(BIND_CARDS_PATH)} />}
            />
          );
        })}
      </Section>

      <Section title="買卡未付款" count={todos.unpaidCards.length} dot={colors.warning}>
        {todos.unpaidCards.map((item) => {
          const days = daysSince(item.createdAt);
          return (
            <Row
              key={`unpaid-${item.id}`}
              path={studentPath(item.student.id)}
              student={item.student}
              tag={<Tag tone={days > UNPAID_OVERDUE_DAYS ? 'danger' : 'neutral'}>未付 {days} 天</Tag>}
              subtitle={`${item.cardName} ${formatCardSerial(item.serialNumber)}`}
              detail={item.usedSessions > 0 ? `已用 ${item.usedSessions} / ${item.totalSessions} 堂` : undefined}
              action={
                <View style={styles.actionColumn}>
                  <Text style={styles.amount}>${formatMoney(item.finalPrice)}</Text>
                  <SmallButton
                    label="確認收款"
                    onPress={() =>
                      onPay({
                        studentId: item.student.id,
                        studentCardId: item.id,
                        studentName: item.student.name,
                        cardName: item.cardName,
                        serialNumber: item.serialNumber,
                        finalPrice: item.finalPrice,
                      })
                    }
                  />
                </View>
              }
            />
          );
        })}
      </Section>

      <Section title="單堂未付" count={todos.unpaidDropIns.length} dot={colors.warning}>
        {todos.unpaidDropIns.map((item) => (
          <Row
            key={`dropin-${item.id}`}
            path={checkSuccessPath(item.lessonId, item.lessonPeriodId)}
            student={item.student}
            subtitle={`${formatDate(item.lessonPeriodStartTime)} ${item.lessonName}${item.optionName ? ` · ${item.optionName}` : ''}`}
            action={
              <View style={styles.actionColumn}>
                <Text style={styles.amount}>${formatMoney(item.amount)}</Text>
                <SmallButton
                  label="確認收款"
                  onPress={() =>
                    onPay({
                      studentId: item.student.id,
                      dropInChargeId: item.id,
                      studentName: item.student.name,
                      cardName: dropInLabel(item.optionName),
                      detail: `${formatDate(item.lessonPeriodStartTime)} ${item.lessonName}`,
                      finalPrice: item.amount,
                    })
                  }
                />
              </View>
            }
          />
        ))}
      </Section>

      <Section title="整期未付" count={todos.unpaidEnrollments.length} dot={colors.warning}>
        {todos.unpaidEnrollments.map((item) => (
          <Row
            key={`enrollment-${item.id}`}
            path={`/lessons/${item.lessonId}`}
            student={item.student}
            subtitle={`${item.lessonName} · 整期 ${item.sessions} 堂`}
            action={
              <SmallButton
                label={`收 $${formatMoney(item.price)}`}
                onPress={() =>
                  onPay({
                    studentId: item.student.id,
                    enrollmentId: item.id,
                    studentName: item.student.name,
                    cardName: `${item.lessonName} 整期`,
                    finalPrice: item.price,
                  })
                }
              />
            }
          />
        ))}
      </Section>

      {todos.reminderCount > 0 && (
        <Pressable style={({ pressed }) => [styles.moreCard, pressed && styles.pressed]} onPress={onShowReminders}>
          <View style={styles.moreText}>
            <Text style={styles.moreTitle}>還有 {todos.reminderCount} 件提醒</Text>
            <Text style={styles.moreDetail}>
              {[
                todos.needsRenewal.length > 0 && `已經沒卡 ${todos.needsRenewal.length}`,
                otherReminders > 0 && `其他 ${otherReminders}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
      )}
    </>
  );
}

function RemindersTab({ todos, onChanged }: { todos: Todos; onChanged: () => void }) {
  return (
    <>
      {todos.reminderCount === 0 && <Text style={styles.done}>目前沒有提醒</Text>}

      <Section title="LINE 自助認領" hint="學生掃門口 QR 選了自己，確認是本人" count={todos.lineSelfClaims.length}>
        {todos.lineSelfClaims.map((item) => (
          <SelfClaimRow key={`claim-${item.student.id}`} item={item} onChanged={onChanged} />
        ))}
      </Section>

      <Section title="已經沒卡" hint="近 7 天有來上課，手上沒有能用的課卡" count={todos.needsRenewal.length}>
        {todos.needsRenewal.map((item) => (
          <Row
            key={`renewal-${item.student.id}`}
            path={studentPath(item.student.id)}
            student={item.student}
            subtitle={`課卡已用完 · 上次上課 ${formatDate(item.lastAttendedAt)}`}
            action={
              item.lastRemindedAt ? (
                <Tag tone="positive">LINE 已提醒 {formatDate(item.lastRemindedAt)}</Tag>
              ) : !item.lineBound ? (
                <Tag tone="neutral">未綁 LINE</Tag>
              ) : undefined
            }
          />
        ))}
      </Section>

      <Section title="體驗後還沒買卡" hint="上完體驗課 14 天內" count={todos.trialFollowUps.length}>
        {todos.trialFollowUps.map((item) => (
          <Row
            key={`trial-${item.student.id}`}
            path={studentPath(item.student.id)}
            student={item.student}
            subtitle={`${formatDate(item.trialAt)} 體驗 ${item.lessonName}`}
          />
        ))}
      </Section>

      <Section title="可能重複" hint="同名學員，確認後合併" count={todos.possibleDuplicates.length}>
        {todos.possibleDuplicates.map((group) => {
          // 最新的那位多半是門口自助登記的，打開它、預選最早那位當合併對象
          const newest = group.students[group.students.length - 1];
          const oldest = group.students[0];
          return (
            <Row
              key={`dup-${newest.id}`}
              path={`${studentPath(newest.id)}?mergeInto=${oldest.id}`}
              student={newest}
              subtitle={`${group.students.length} 位同名 · 可能是同一人，確認後合併`}
            />
          );
        })}
      </Section>

      {todos.inactiveRenewalCount > 0 && (
        <Pressable
          style={({ pressed }) => [styles.moreCard, pressed && styles.pressed]}
          // 學生名單在網頁上沒有返回鍵，帶 title 讓 /web 顯示原生標題列
          onPress={() => router.push({ pathname: '/web', params: { path: RENEWAL_STUDENTS_PATH, title: '已經沒卡', stay: '1' } })}
        >
          <View style={styles.moreText}>
            <Text style={styles.moreTitle}>久未上課 {todos.inactiveRenewalCount} 位</Text>
            <Text style={styles.moreDetail}>課卡用完、超過 7 天沒來；到學生名單看是誰</Text>
          </View>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
      )}
    </>
  );
}

function SelfClaimRow({ item, onChanged }: { item: Todos['lineSelfClaims'][number]; onChanged: () => void }) {
  const [busy, setBusy] = useState<'confirm' | 'unbind' | null>(null);
  const { student } = item;

  const run = async (kind: 'confirm' | 'unbind') => {
    setBusy(kind);
    try {
      await api(`/api/students/${student.id}/${kind === 'confirm' ? 'line-claim' : 'line-binding'}`, { method: 'DELETE' });
      if (kind === 'unbind') Alert.alert(`已解除 ${student.name} 的 LINE 綁定`, '認錯人的那堂請到點名取消勾選');
      onChanged();
    } catch {
      Alert.alert(kind === 'confirm' ? '操作失敗' : '解除失敗', '請稍後再試');
    } finally {
      setBusy(null);
    }
  };

  const confirmUnbind = () =>
    Alert.alert(`解除 ${student.name} 的 LINE 綁定？`, '這個 LINE 帳號之後要重新綁定才能簽到', [
      { text: '取消', style: 'cancel' },
      { text: '解除', style: 'destructive', onPress: () => void run('unbind') },
    ]);

  return (
    <Row
      path={studentPath(student.id)}
      student={student}
      subtitle={`${formatDate(item.claimedAt)} 認領${item.lineDisplayName ? ` · LINE「${item.lineDisplayName}」` : ''}`}
      action={
        <View style={styles.actionRow}>
          <SmallButton label="解除" variant="danger" disabled={busy !== null} loading={busy === 'unbind'} onPress={confirmUnbind} />
          <SmallButton label="沒問題" disabled={busy !== null} loading={busy === 'confirm'} onPress={() => void run('confirm')} />
        </View>
      }
    />
  );
}

function TabButton({
  label,
  count,
  tone,
  active,
  onPress,
}: {
  label: string;
  count: number;
  tone: 'danger' | 'neutral';
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.tab, active && styles.tabActive]}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
      {count > 0 && (
        <View style={[styles.pill, tone === 'danger' ? styles.pillDanger : styles.pillNeutral]}>
          <Text style={[styles.pillText, tone === 'danger' && styles.pillTextDanger]}>{count}</Text>
        </View>
      )}
    </Pressable>
  );
}

function SummaryTile({
  tone,
  title,
  value,
  unit,
  hint,
  onPress,
}: {
  tone: 'danger' | 'warning';
  title: string;
  value: number;
  unit: string;
  hint: string;
  /** 整格點下去：補卡頁／收款頁 */
  onPress: () => void;
}) {
  const color = tone === 'danger' ? colors.dangerDark : colors.warningDeep;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.tile, tone === 'danger' ? styles.tileDanger : styles.tileWarning, pressed && styles.pressed]}
    >
      <View style={styles.tileTitleRow}>
        <Text style={[styles.tileTitle, { color }]}>{title}</Text>
        <ChevronRight color={color} size={16} />
      </View>
      <Text style={[styles.tileValue, { color }]}>
        {value}
        <Text style={styles.tileUnit}> {unit}</Text>
      </Text>
      <Text style={[styles.tileHint, { color }]} numberOfLines={1}>
        {hint}
      </Text>
    </Pressable>
  );
}

function Section({
  title,
  hint,
  count,
  dot,
  children,
}: {
  title: string;
  hint?: string;
  count: number;
  /** 要處理那幾類的色點 */
  dot?: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <View>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          {dot && <View style={[styles.dot, { backgroundColor: dot }]} />}
          <Text style={styles.sectionTitle}>
            {title}（{count}）
          </Text>
        </View>
        {hint && <Text style={styles.sectionHint}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

function Row({
  path,
  student,
  subtitle,
  detail,
  tag,
  action,
}: {
  path: string;
  student: StudentRef;
  subtitle: string;
  /** 副標下面再一行小字（已用 N / M 堂） */
  detail?: string;
  /** 名字旁的小標籤（未付 N 天） */
  tag?: ReactNode;
  /** 右側：就地操作的按鈕或狀態 */
  action?: ReactNode;
}) {
  return (
    <View style={styles.row}>
      <Pressable style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]} onPress={() => openWeb(path)}>
        <Image source={avatarSource(student.avatarUrl)} style={styles.avatar} />
        <View style={styles.rowText}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {student.name}
            </Text>
            {tag}
          </View>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
          {detail && <Text style={styles.detail}>{detail}</Text>}
        </View>
      </Pressable>
      {action}
    </View>
  );
}

function Tag({ tone, children }: { tone: 'danger' | 'neutral' | 'positive'; children: ReactNode }) {
  const tones = {
    danger: { backgroundColor: colors.dangerSoft, color: colors.dangerDark },
    neutral: { backgroundColor: colors.bgMuted, color: colors.textSecondary },
    positive: { backgroundColor: colors.successSoft, color: colors.successDark },
  }[tone];
  return (
    <View style={[styles.tag, { backgroundColor: tones.backgroundColor }]}>
      <Text style={[styles.tagText, { color: tones.color }]}>{children}</Text>
    </View>
  );
}

function SmallButton({
  label,
  variant = 'secondary',
  disabled,
  loading,
  onPress,
}: {
  label: string;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
}) {
  const textColor = variant === 'primary' ? '#FFFFFF' : variant === 'danger' ? colors.dangerDark : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={textColor} /> : <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  toolbar: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 10 },
  scopes: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16 },
  scope: { fontSize: 14, color: colors.textMuted },
  scopeActive: { fontWeight: '600', color: colors.primaryDeep },
  tabs: { flexDirection: 'row', backgroundColor: colors.bgMuted, borderRadius: 10, padding: 3 },
  tab: { flex: 1, minHeight: 36, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  tabActive: { backgroundColor: colors.bg },
  tabText: { fontSize: 15, color: colors.textSecondary },
  tabTextActive: { fontWeight: '600', color: colors.text },
  pill: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pillDanger: { backgroundColor: colors.danger },
  pillNeutral: { backgroundColor: colors.border },
  pillText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  pillTextDanger: { color: '#FFFFFF' },
  content: { flexGrow: 1, paddingBottom: 32 },
  loading: { paddingTop: 48 },
  done: { paddingHorizontal: 16, paddingVertical: 28, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  tiles: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 4 },
  tile: { flex: 1, gap: 2, borderRadius: 12, borderWidth: 1, padding: 12 },
  tileDanger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  tileWarning: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  tileTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileTitle: { fontSize: 13, fontWeight: '500' },
  tileValue: { fontSize: 24, fontWeight: '700' },
  tileUnit: { fontSize: 13, fontWeight: '500' },
  tileHint: { fontSize: 12 },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, gap: 2 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  sectionHint: { fontSize: 12, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bgMuted },
  rowText: { flex: 1, gap: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  subtitle: { fontSize: 13, color: colors.textSecondary },
  detail: { fontSize: 12, color: colors.textSecondary },
  tag: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  tagText: { fontSize: 12, fontWeight: '500' },
  actionColumn: { alignItems: 'flex-end', gap: 4 },
  actionRow: { flexDirection: 'row', gap: 6 },
  amount: { fontSize: 14, fontWeight: '600', color: colors.text },
  button: { minHeight: 34, minWidth: 52, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: colors.primaryDeep },
  buttonSecondary: { backgroundColor: colors.bgMuted },
  buttonText: { fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  moreCard: {
    marginHorizontal: 16,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    backgroundColor: colors.bgMuted,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  moreText: { flex: 1, gap: 2 },
  moreTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  moreDetail: { fontSize: 12, color: colors.textSecondary },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  emptyText: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
  link: { color: colors.primaryDark, fontWeight: '600' },
});
