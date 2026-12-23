// 原生點名（2026-12 全站優化 2-2，設計稿 A「原生只勾人」）：只記誰有來。
// 名單整包存在手機裡（lib/attendance.ts），沒網路也打得開、先勾、按「先記下」，連上後自動送出。
// 沒卡、多張卡都不擋——照伺服器的規則扣（多張卡先扣剩最少的），要改到網頁的下課結帳頁（點名結果頁）改。
// 這堂 App 不接的（點過名、有人報整期）和其他功能（新增學生、預計會來、賣卡）開網頁的點名頁。
// 顏色：綠色只留給打勾；頭像灰、勾了不整列變色、沒勾的名字變淡、沒卡是紅色實心標籤（使用者 2026-12-23 定案）
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Check, ChevronDown, ChevronRight, Search, WifiOff } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, TextInput } from '../components/Text';
import { ApiError, NetworkError } from '../lib/api';
import {
  type AttendanceBundle,
  type AttendanceRow,
  type PendingAttendance,
  activeCheck,
  attendancePath,
  cachedBundle,
  dequeue,
  dropBundle,
  enqueue,
  fetchBundle,
  submitAttendance,
  usePendingAttendance,
} from '../lib/attendance';
import { API_URL } from '../lib/config';
import { refreshBadge } from '../lib/todos';
import { reloadTab } from '../lib/web';
import { colors } from '../theme';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const pad = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const periodLabel = (b: AttendanceBundle) => {
  const start = new Date(b.period.startTime);
  const end = new Date(b.period.endTime);
  const day = `${start.getMonth() + 1}/${start.getDate()}（${WEEKDAYS[start.getDay()]}）`;
  return [`${day}${clock(start)}–${clock(end)}`, b.lesson.locationName].filter(Boolean).join(' · ');
};

const avatarSource = (url: string) => ({ uri: url.startsWith('/') ? `${API_URL}${url}` : url });

const GROUP_TITLES: Record<AttendanceRow['group'], string> = {
  checked: '已經簽到',
  expected: '預計今天會到',
  roster: '這門課的學生',
  other: '教室其他學生',
};

export default function CheckScreen() {
  const params = useLocalSearchParams<{ lessonId: string; periodId: string; query?: string }>();
  const lessonId = Number(params.lessonId);
  const periodId = Number(params.periodId);
  const query = params.query ?? '';
  const base = attendancePath(lessonId, periodId);

  const [bundle, setBundle] = useState<AttendanceBundle | null>(null);
  const [offline, setOffline] = useState(false);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [keyword, setKeyword] = useState('');
  const [othersOpen, setOthersOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // 已經併進勾選的既有紀錄：重抓時只補「新出現的」，不把老師取消勾選的人又勾回去
  const mergedRecords = useRef(new Set<number>());
  // 其中因為「有紀錄」被自動勾上的：重抓時紀錄不見了（自助簽到被取消）要跟著取消勾
  const autoTicked = useRef(new Set<number>());
  const pending = usePendingAttendance().find((p) => p.periodId === periodId);
  const restored = useRef(false);
  const hadPending = useRef(false);
  const busy = useRef(false);
  const sendRef = useRef<((item: PendingAttendance, auto: boolean) => Promise<void>) | null>(null);
  const leaving = useRef(false);

  const openWebCheck = useCallback(() => {
    leaving.current = true;
    router.replace({ pathname: '/web', params: { path: `${base}/check${query}`, raw: '1' } });
  }, [base, query]);

  const openCheckout = useCallback(
    (justSubmitted: boolean) => {
      leaving.current = true;
      const search = [justSubmitted && 'justSubmitted=1', query.slice(1)].filter(Boolean).join('&');
      router.replace({ pathname: '/web', params: { path: `${base}/check-success${search ? `?${search}` : ''}` } });
    },
    [base, query],
  );

  const apply = useCallback((next: AttendanceBundle) => {
    setBundle(next);
    const records = new Set(next.recordStudentIds);
    const fresh = next.recordStudentIds.filter((id) => !mergedRecords.current.has(id));
    const gone = [...autoTicked.current].filter((id) => !records.has(id));
    if (fresh.length === 0 && gone.length === 0) return;
    fresh.forEach((id) => {
      mergedRecords.current.add(id);
      autoTicked.current.add(id);
    });
    gone.forEach((id) => {
      mergedRecords.current.delete(id);
      autoTicked.current.delete(id);
    });
    setSelected((prev) => new Set([...[...prev].filter((id) => !gone.includes(id)), ...fresh]));
  }, []);

  const load = useCallback(async () => {
    const cached = await cachedBundle(periodId);
    if (cached) apply(cached);
    try {
      const fresh = await fetchBundle(lessonId, periodId);
      setOffline(false);
      if (fresh.mode === 'web') return openWebCheck();
      apply(fresh);
    } catch (e) {
      if (e instanceof NetworkError) setOffline(true);
      else if (e instanceof ApiError && e.status === 404) setMissing(true);
      else setOffline(true);
    }
  }, [lessonId, periodId, apply, openWebCheck]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 進頁抓名單（先暫存、再最新的）
    void load();
  }, [load]);

  useEffect(() => {
    activeCheck.periodId = periodId;
    return () => {
      if (activeCheck.periodId === periodId) activeCheck.periodId = null;
    };
  }, [periodId]);

  // 上次沒送出去的那一筆：照當時勾的還原。當時就知道有紀錄、被老師取消勾的人不勾回來；
  // 之後才出現的紀錄（剛自助簽到的，已經被 apply 勾上）留著
  useEffect(() => {
    if (pending) hadPending.current = true;
    if (pending && !restored.current) {
      restored.current = true;
      const known = new Set(pending.knownRecordIds);
      known.forEach((id) => {
        mergedRecords.current.add(id);
        autoTicked.current.delete(id);
      });
      // 待送的檔案讀完才知道，只還原一次
      setSelected((prev) => new Set([...pending.studentIds, ...[...prev].filter((id) => !known.has(id))]));
    } else if (!pending && hadPending.current && !busy.current && !leaving.current) {
      // 這一筆不是這個畫面送掉的（開畫面前背景已經在送）：結果由 _layout 的提醒說，這裡退出去就好
      leaving.current = true;
      if (router.canGoBack()) router.back();
    }
  }, [pending]);

  // 畫面開著時背景不送這一堂（lib/attendance.ts 的 flushPending），由這裡每 20 秒試一次
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void sendRef.current?.(pending, true), 20_000);
    return () => clearInterval(timer);
  }, [pending]);

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sections = useMemo(() => {
    if (!bundle) return [];
    const needle = keyword.trim().toLowerCase();
    const rows = needle ? bundle.rows.filter((r) => r.name.toLowerCase().includes(needle)) : bundle.rows;
    return (['checked', 'expected', 'roster', 'other'] as const)
      .map((group) => {
        const all = rows.filter((r) => r.group === group);
        // 教室其他學生平常收著；搜尋時、或裡面有人勾了就攤開
        const collapsed = group === 'other' && !needle && !othersOpen;
        return { group, count: all.length, collapsed, data: collapsed ? all.filter((r) => selected.has(r.id)) : all };
      })
      .filter((s) => s.count > 0);
  }, [bundle, keyword, othersOpen, selected]);

  /** 送一筆。auto = 背景重試（待送的那一筆）：還是連不上就安靜地等下一次。 */
  const send = async (item: PendingAttendance, auto: boolean) => {
    if (busy.current || leaving.current) return;
    busy.current = true;
    if (!auto) setSubmitting(true);
    const result = await submitAttendance(item);
    if (result === 'offline') {
      if (!auto) {
        await enqueue(item);
        setOffline(true);
      }
    } else if (result === 'failed') {
      if (!auto) {
        Alert.alert('點名送不出去', '伺服器暫時有問題，等一下再按一次；或用網頁版點名', [
          { text: '好', style: 'cancel' },
          { text: '開網頁版', onPress: openWebCheck },
        ]);
      }
    } else if (result === 'rejected') {
      await dequeue(periodId);
      hadPending.current = false;
      Alert.alert('點名送不出去', '這堂課可能被改過了，用網頁版再試一次', [
        { text: '取消', style: 'cancel' },
        { text: '開網頁版', onPress: openWebCheck },
      ]);
    } else {
      leaving.current = true;
      await dequeue(periodId);
      dropBundle(periodId);
      // 分頁裡的今天頁、課程頁還停在點名前的樣子，請它們重新載入
      reloadTab('/today');
      reloadTab('/lessons');
      void refreshBadge();
      if (result === 'alreadyTaken') Alert.alert('這堂已經有人點完了', '帶你去看結果');
      openCheckout(result === 'sent');
    }
    busy.current = false;
    if (!auto) setSubmitting(false);
  };

  useEffect(() => {
    sendRef.current = send;
  });

  const submit = () => {
    if (!bundle || submitting) return;
    if (selected.size === 0) return Alert.alert('還沒勾人', '至少勾一位有來的學生');
    const records = new Set(bundle.recordStudentIds);
    void send(
      {
        classroomId: bundle.classroomId,
        lessonId,
        periodId,
        lessonName: bundle.lesson.name,
        startTime: bundle.period.startTime,
        studentIds: [...selected],
        knownRecordIds: bundle.recordStudentIds,
        // 有好幾張卡、引擎不替老師決定的人：先扣剩最少的那張（已經有紀錄的人不會再扣，不用指定）
        cardChoices: Object.fromEntries(
          bundle.rows
            .filter((r) => selected.has(r.id) && r.defaultCardId !== null && !records.has(r.id))
            .map((r) => [String(r.id), r.defaultCardId as number]),
        ),
        queuedAt: new Date().toISOString(),
      },
      false,
    );
  };

  const title = bundle?.lesson.name ?? '點名';

  if (missing) {
    return (
      <View style={[styles.root, styles.center]}>
        <Stack.Screen options={{ title }} />
        <Text style={styles.emptyTitle}>找不到這堂課</Text>
        <Text style={styles.emptyText}>可能被刪掉了，或是在另一間教室</Text>
      </View>
    );
  }

  if (!bundle || bundle.mode === 'web') {
    return (
      <View style={[styles.root, styles.center]}>
        <Stack.Screen options={{ title }} />
        {offline ? (
          <>
            <WifiOff color={colors.textMuted} size={28} />
            <Text style={styles.emptyTitle}>沒有網路</Text>
            <Text style={styles.emptyText}>
              {bundle ? '這堂要用網頁版點名，連上網路再試' : '這堂的名單還沒下載過，連上網路再試'}
            </Text>
            <Pressable onPress={() => void load()} style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
              <Text style={styles.retryText}>再試一次</Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  const waiting = Boolean(pending);

  return (
    <SafeAreaView edges={['bottom']} style={styles.root}>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <Pressable onPress={openWebCheck} hitSlop={10} accessibilityRole="button" accessibilityHint="新增學生、登記預計會來、賣卡">
              <Text style={styles.headerLink}>網頁版</Text>
            </Pressable>
          ),
        }}
      />
      <View style={styles.head}>
        <Text style={styles.when}>{periodLabel(bundle)}</Text>
        {offline && (
          <View style={styles.offline}>
            <WifiOff color={colors.warningDeep} size={16} />
            <Text style={styles.offlineText}>沒有網路 · 先勾沒關係，連上後自動送出</Text>
          </View>
        )}
        <View style={styles.search}>
          <Search color={colors.textMuted} size={18} />
          <TextInput
            style={styles.searchInput}
            value={keyword}
            onChangeText={setKeyword}
            placeholder="找學生"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="search"
          />
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(row) => String(row.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.list}
        renderSectionHeader={({ section }) =>
          section.group === 'other' && !keyword.trim() ? (
            <Pressable
              onPress={() => setOthersOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: othersOpen }}
              style={({ pressed }) => [styles.sectionHeader, styles.sectionToggle, pressed && styles.pressed]}
            >
              <Text style={styles.sectionTitle}>
                {GROUP_TITLES.other} {section.count} 人
              </Text>
              {othersOpen ? <ChevronDown color={colors.textMuted} size={18} /> : <ChevronRight color={colors.textMuted} size={18} />}
            </Pressable>
          ) : (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{GROUP_TITLES[section.group]}</Text>
            </View>
          )
        }
        renderItem={({ item }) => <Row row={item} checked={selected.has(item.id)} onToggle={toggle} />}
        ListEmptyComponent={
          <Text style={styles.noMatch}>
            {keyword.trim() ? `沒有「${keyword.trim()}」。要新增學生請按右上角「網頁版」` : '這間教室還沒有學生'}
          </Text>
        }
      />

      <View style={styles.footer}>
        <Pressable
          onPress={submit}
          disabled={submitting}
          accessibilityRole="button"
          style={({ pressed }) => [styles.submit, (pressed || submitting) && styles.pressed]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitText}>
              {offline ? '先記下' : '完成，去結帳'}（{selected.size} 人）
            </Text>
          )}
        </Pressable>
        {waiting && pending && (
          <Text style={styles.waiting}>{clock(new Date(pending.queuedAt))} 記下 {pending.studentIds.length} 人 · 等網路，連上自動送出</Text>
        )}
      </View>
    </SafeAreaView>
  );
}

function Row({ row, checked, onToggle }: { row: AttendanceRow; checked: boolean; onToggle: (id: number) => void }) {
  // 教室其他學生多半沒有這堂課能用的卡，整串「沒卡」只是雜訊——勾了才標（跟網頁一樣）
  const showCard = row.group !== 'other' || checked;
  const tag = showCard ? row.tag : null;
  const line = [...row.origins, showCard ? row.line : null].filter(Boolean).join(' · ');
  const noCard = tag?.tone === 'danger' && tag.label === '沒卡';
  return (
    <Pressable
      onPress={() => onToggle(row.id)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={`${row.name}${tag ? `（${tag.label}）` : ''}`}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.avatar, !checked && styles.avatarDim]}>
        <Text style={styles.avatarText}>{row.name.trim().charAt(0)}</Text>
        <Image source={avatarSource(row.avatarUrl)} style={StyleSheet.absoluteFill} />
      </View>
      <View style={styles.rowText}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, !checked && styles.nameOff]} numberOfLines={1}>
            {row.name}
          </Text>
          {row.note ? (
            <Text style={styles.note} numberOfLines={1}>
              （{row.note}）
            </Text>
          ) : null}
          {tag && (
            <View style={[styles.tag, TAG_STYLES[tag.tone].box]}>
              <Text style={[styles.tagText, TAG_STYLES[tag.tone].text]}>{tag.label}</Text>
            </View>
          )}
        </View>
        {line ? (
          <Text style={[styles.line, noCard && checked && styles.lineDanger]} numberOfLines={1}>
            {line}
          </Text>
        ) : null}
        {row.studentNote ? (
          <Text style={styles.sub} numberOfLines={2}>
            「{row.studentNote}」
          </Text>
        ) : null}
        {row.bookingNote ? (
          <Text style={styles.sub} numberOfLines={1}>
            預約備註：{row.bookingNote}
          </Text>
        ) : null}
      </View>
      <View style={[styles.check, checked && styles.checkOn]}>{checked && <Check color="#FFFFFF" size={17} strokeWidth={3} />}</View>
    </Pressable>
  );
}

const TAG_STYLES = {
  danger: { box: { backgroundColor: colors.dangerStrong }, text: { color: '#FFFFFF' } },
  warning: { box: { backgroundColor: colors.warningSoft }, text: { color: colors.warningDeep } },
  neutral: { box: { backgroundColor: colors.bgMuted }, text: { color: colors.textSecondary } },
} as const;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  retry: { marginTop: 8, minHeight: 44, paddingHorizontal: 20, borderRadius: 12, justifyContent: 'center', backgroundColor: colors.bgMuted },
  retryText: { fontSize: 15, fontWeight: '600', color: colors.text },
  pressed: { opacity: 0.6 },
  headerLink: { fontSize: 15, fontWeight: '500', color: colors.primaryAction },
  head: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10, gap: 10 },
  when: { fontSize: 14, color: colors.textSecondary },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.warningSoft },
  offlineText: { flex: 1, fontSize: 13, fontWeight: '500', color: colors.warningDeep },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42, borderRadius: 12, paddingHorizontal: 12, backgroundColor: colors.bgMuted },
  searchInput: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 8 },
  list: { paddingBottom: 16 },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  sectionToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border },
  sectionTitle: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  noMatch: { paddingHorizontal: 24, paddingVertical: 40, textAlign: 'center', fontSize: 14, color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg },
  rowPressed: { backgroundColor: colors.bgSubtle },
  avatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.avatarNeutral },
  avatarDim: { opacity: 0.6 },
  avatarText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary },
  rowText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  nameOff: { fontWeight: '500', color: colors.textSecondary },
  note: { flexShrink: 2, fontSize: 13, color: colors.textMuted },
  tag: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { fontSize: 12, fontWeight: '600' },
  line: { fontSize: 13, color: colors.textSecondary },
  lineDanger: { fontWeight: '600', color: colors.dangerStrong },
  sub: { fontSize: 12, color: colors.textMuted },
  check: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.ringNeutral, alignItems: 'center', justifyContent: 'center' },
  checkOn: { borderColor: colors.primaryDeep, backgroundColor: colors.primaryDeep },
  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg },
  submit: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryDeep },
  submitText: { fontSize: 17, fontWeight: '600', color: '#FFFFFF' },
  waiting: { textAlign: 'center', fontSize: 12, color: colors.textSecondary },
});
