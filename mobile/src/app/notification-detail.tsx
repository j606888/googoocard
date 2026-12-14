// 一種通知的細節：長什麼樣、要不要響、什麼時候響、誰會收到、點開到哪。從 notifications.tsx 推進來。
// 網頁版：../src/features/notifications/NotificationDetail.tsx
import { Stack, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { PushPreview } from '../components/PushPreview';
import { Text } from '../components/Text';
import { type Pref, SCOPE_LABELS, setScope, toggle, useNotificationPrefs } from '../lib/notifications';
import { colors } from '../theme';

export default function NotificationDetailScreen() {
  const { type, title } = useLocalSearchParams<{ type: string; title?: string }>();
  const { items, failed } = useNotificationPrefs();
  const pref = items?.find((p) => p.type === type);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: pref?.label ?? title ?? '通知' }} />
      {pref ? (
        <Detail pref={pref} />
      ) : failed || items ? (
        <Text style={styles.failed}>通知設定讀取失敗，請稍後再試。</Text>
      ) : (
        <ActivityIndicator style={styles.loading} color={colors.primaryDark} />
      )}
    </ScrollView>
  );
}

const Recommended = () => (
  <View style={styles.badge}>
    <Text style={styles.badgeText}>建議</Text>
  </View>
);

function Detail({ pref }: { pref: Pref }) {
  return (
    <>
      <View style={styles.stage}>
        <PushPreview {...pref.example} />
      </View>

      {pref.options.length > 2 ? (
        <View>
          {pref.options.map((scope) => {
            const checked = pref.scope === scope;
            const hint = pref.optionHints[scope];
            return (
              <Pressable
                key={scope}
                onPress={() => setScope(pref, scope)}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                style={({ pressed }) => [styles.option, pressed && styles.pressed]}
              >
                <View style={styles.optionText}>
                  <Text style={styles.optionLabel}>{SCOPE_LABELS[scope]}</Text>
                  {hint ? <Text style={styles.optionHint}>{hint}</Text> : null}
                </View>
                {pref.recommended === scope && <Recommended />}
                <Check color={checked ? colors.primaryAction : 'transparent'} size={20} strokeWidth={2.5} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.option}>
          <Text style={[styles.optionText, styles.optionLabel]}>開啟</Text>
          {pref.recommended !== 'OFF' && <Recommended />}
          <Switch
            accessibilityLabel={pref.label}
            value={pref.scope !== 'OFF'}
            onValueChange={(on) => toggle(pref, on)}
            trackColor={{ true: colors.primaryAction }}
          />
        </View>
      )}

      <View>
        {[
          ['什麼時候', pref.when],
          ['誰會收到', pref.who],
          ['點開後', pref.opens],
          ['關掉也看得到', pref.fallback],
        ].map(([term, value], i) => (
          <View key={term} style={[styles.fact, i > 0 && styles.factLine]}>
            <Text style={styles.term}>{term}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { gap: 18, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 },
  pressed: { opacity: 0.6 },
  failed: { paddingVertical: 32, fontSize: 14, color: colors.textSecondary },
  loading: { paddingVertical: 48 },
  stage: { paddingHorizontal: 14, paddingVertical: 26, borderRadius: 22, backgroundColor: '#DDEBE4' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  optionText: { flex: 1 },
  optionLabel: { fontSize: 16, fontWeight: '500', color: colors.text },
  optionHint: { fontSize: 13, color: colors.textMuted },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: colors.primarySoft },
  badgeText: { fontSize: 12, fontWeight: '600', color: colors.primaryDeep },
  fact: { flexDirection: 'row', gap: 16, paddingVertical: 12 },
  factLine: { borderTopWidth: 1, borderTopColor: colors.border },
  term: { width: 92, fontSize: 14, lineHeight: 24, color: colors.textMuted },
  value: { flex: 1, fontSize: 15, lineHeight: 24, color: colors.text },
});
