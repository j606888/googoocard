// iOS 設定頁風格的分組清單：灰底上一塊塊白色圓角卡片，每列可帶圖示、副標、右側元件或 ›
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '../theme';
import { Text } from './Text';

export function Section({ title, footer, children }: { title?: string; footer?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title && <Text style={styles.sectionTitle}>{title}</Text>}
      <View style={styles.card}>{children}</View>
      {footer && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

export function Row({
  title,
  subtitle,
  icon: Icon,
  tint,
  chevron,
  onPress,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  tint?: string;
  chevron?: boolean;
  onPress?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, pressed && onPress && styles.rowPressed]}
    >
      {Icon && <Icon color={colors.icon} size={20} />}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, tint ? { color: tint } : null]}>{title}</Text>
        {subtitle && <Text style={styles.rowSubtitle}>{subtitle}</Text>}
      </View>
      {children}
      {chevron && <ChevronRight color={colors.iconMuted} size={18} />}
    </Pressable>
  );
}

export const groupedStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgMuted },
  content: { paddingBottom: 32 },
});

const styles = StyleSheet.create({
  section: { marginTop: 20, paddingHorizontal: 16 },
  sectionTitle: { fontSize: 13, fontWeight: '600', color: colors.textMuted, marginBottom: 6, marginLeft: 4 },
  footer: { fontSize: 12, color: colors.textMuted, marginTop: 6, marginLeft: 4 },
  card: { backgroundColor: colors.bg, borderRadius: 14, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 52,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: { backgroundColor: colors.bgMuted },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, color: colors.text },
  rowSubtitle: { fontSize: 13, color: colors.textMuted },
});
