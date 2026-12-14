// 一則推播在手機上的樣子（範例，不是真的通知）。網頁版：../src/features/notifications/PushPreview.tsx
import { Image, StyleSheet, View } from 'react-native';

import { colors } from '../theme';
import { Text } from './Text';

export function PushPreview({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.bubble}>
      <Image source={require('../../assets/icon.png')} style={styles.icon} accessibilityIgnoresInvertColors />
      <View style={styles.text}>
        <View style={styles.head}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.time}>現在</Text>
        </View>
        <Text style={styles.body}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.bg,
    shadowColor: colors.text,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
  },
  icon: { width: 38, height: 38, borderRadius: 9 },
  text: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  time: { fontSize: 12, color: colors.textMuted },
  body: { fontSize: 14, lineHeight: 21, color: colors.text },
});
