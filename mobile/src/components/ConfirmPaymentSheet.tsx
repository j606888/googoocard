// 確認收款：跟網頁版 src/features/students/ConfirmPaymentDrawer.tsx 同一張表
// 記下怎麼付的（現金／轉帳＋末五碼）和錢現在在誰手上（預設自己）
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Check, X } from "lucide-react-native";

import { api } from "../lib/api";
import { formatCardSerial, formatMoney } from "../lib/todos";
import { colors } from "../theme";
import { Text, TextInput } from "./Text";

export type ConfirmPaymentTarget = {
  studentId: number;
  /** 課卡；整期報名給 enrollmentId；單堂費給 dropInChargeId */
  studentCardId?: number;
  enrollmentId?: number;
  dropInChargeId?: number;
  studentName: string;
  cardName: string;
  serialNumber?: number;
  finalPrice: number;
};

type Method = "CASH" | "TRANSFER";
type Member = { userId: number; user: { name: string } };

const METHODS: { value: Method; label: string }[] = [
  { value: "CASH", label: "現金" },
  { value: "TRANSFER", label: "轉帳" },
];

export function ConfirmPaymentSheet({
  target,
  onClose,
  onConfirmed,
}: {
  target: ConfirmPaymentTarget | null;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  return (
    <Modal
      visible={target !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {/* 每次打開都是新的一張表（付款方式回到現金、收款人回到自己） */}
      {target && (
        <Sheet target={target} onClose={onClose} onConfirmed={onConfirmed} />
      )}
    </Modal>
  );
}

function Sheet({
  target,
  onClose,
  onConfirmed,
}: {
  target: ConfirmPaymentTarget;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const [method, setMethod] = useState<Method>("CASH");
  const [reference, setReference] = useState("");
  const [members, setMembers] = useState<Member[] | null>(null);
  const [myId, setMyId] = useState<number | null>(null);
  const [receiverId, setReceiverId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 收款人預設是自己
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api<{ id: number }>("/api/me"),
      api<Member[]>("/api/memberships"),
    ])
      .then(([me, list]) => {
        if (cancelled) return;
        setMyId(me.id);
        setMembers(list);
      })
      .catch(() => {
        // 抓不到名單就不給選，伺服器會把收款人記成自己
        if (!cancelled) setMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const receiver = receiverId ?? myId;

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const path =
        target.dropInChargeId !== undefined
          ? `/api/drop-in-charges/${target.dropInChargeId}/confirm-payment`
          : target.enrollmentId !== undefined
          ? `/api/lesson-enrollments/${target.enrollmentId}/confirm-payment`
          : `/api/students/${target.studentId}/student-cards/${target.studentCardId}/confirm-payment`;
      await api(path, {
        method: "POST",
        body: JSON.stringify({
          paymentMethod: method,
          paymentReference:
            method === "TRANSFER" ? reference.trim() || null : null,
          receiverUserId: receiver ?? undefined,
        }),
      });
      onConfirmed();
      onClose();
    } catch {
      Alert.alert("確認收款失敗", "請稍後再試");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>確認收款</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {target.studentName}
          </Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="關閉">
          <X color={colors.textMuted} size={22} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.summary}>
          <View style={styles.summaryText}>
            <Text style={styles.cardName} numberOfLines={1}>
              {target.cardName}
            </Text>
            {target.serialNumber !== undefined && (
              <Text style={styles.serial}>
                {formatCardSerial(target.serialNumber)}
              </Text>
            )}
          </View>
          <Text style={styles.price}>${formatMoney(target.finalPrice)}</Text>
        </View>

        <View style={styles.group}>
          <Text style={styles.label}>怎麼付的</Text>
          <View style={styles.segment}>
            {METHODS.map((m) => (
              <Pressable
                key={m.value}
                onPress={() => setMethod(m.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: method === m.value }}
                style={[
                  styles.segmentItem,
                  method === m.value && styles.segmentItemActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    method === m.value && styles.segmentTextActive,
                  ]}
                >
                  {m.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {method === "TRANSFER" && (
          <View style={styles.group}>
            <Text style={styles.label}>
              轉帳末五碼<Text style={styles.hint}>（選填）</Text>
            </Text>
            <TextInput
              style={styles.input}
              value={reference}
              onChangeText={setReference}
              keyboardType="number-pad"
              maxLength={20}
            />
          </View>
        )}

        <View style={styles.group}>
          <Text style={styles.label}>錢現在在誰手上</Text>
          {members === null ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            members.length > 0 && (
              <View style={styles.list}>
                {members.map((m, i) => (
                  <Pressable
                    key={m.userId}
                    onPress={() => setReceiverId(m.userId)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: receiver === m.userId }}
                    style={[styles.listRow, i > 0 && styles.listRowBorder]}
                  >
                    <Text style={styles.listText} numberOfLines={1}>
                      {m.user.name}
                      {m.userId === myId ? "（我）" : ""}
                    </Text>
                    {receiver === m.userId && (
                      <Check color={colors.primaryDark} size={18} />
                    )}
                  </Pressable>
                ))}
              </View>
            )
          )}
          <Text style={styles.footnote}>
            預設是你自己；學生轉到其他老師的帳戶就改選那位老師
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={submit}
          disabled={submitting}
          style={({ pressed }) => [
            styles.submit,
            (pressed || submitting) && styles.submitPressed,
          ]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitText}>
              已收到 ${formatMoney(target.finalPrice)}
            </Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 18, fontWeight: "700", color: colors.text },
  subtitle: { fontSize: 14, color: colors.textMuted },
  body: { paddingHorizontal: 20, paddingBottom: 16, gap: 20 },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.bgSubtle,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  summaryText: { flex: 1 },
  cardName: { fontSize: 16, fontWeight: "600", color: colors.text },
  serial: { fontSize: 12, color: colors.textMuted },
  price: { fontSize: 18, fontWeight: "700", color: colors.text },
  group: { gap: 8 },
  label: { fontSize: 14, fontWeight: "500", color: colors.text },
  hint: { fontWeight: "400", color: colors.textMuted },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.bgMuted,
    borderRadius: 10,
    padding: 3,
  },
  segmentItem: {
    flex: 1,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  segmentItemActive: { backgroundColor: colors.bg },
  segmentText: { fontSize: 15, color: colors.textSecondary },
  segmentTextActive: { fontWeight: "600", color: colors.text },
  input: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: colors.bgMuted,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.text,
  },
  loading: { paddingVertical: 12 },
  list: { backgroundColor: colors.bgSubtle, borderRadius: 12 },
  listRow: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 12,
  },
  listRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  listText: { flex: 1, fontSize: 16, color: colors.text },
  footnote: { fontSize: 12, color: colors.textMuted },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28 },
  submit: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primaryDeep,
    alignItems: "center",
    justifyContent: "center",
  },
  submitPressed: { opacity: 0.7 },
  submitText: { fontSize: 16, fontWeight: "600", color: "#FFFFFF" },
});
