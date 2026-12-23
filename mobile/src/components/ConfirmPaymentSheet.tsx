// 確認收款：跟網頁版 src/features/students/ConfirmPaymentDrawer.tsx 同一張表（設計稿 Ops10）
// 大大的金額、怎麼付的（現金／轉帳＋末五碼）、錢在誰手上（預設自己）。課卡、單堂、整期共用。
// 金額只有單堂、整期能在這裡改（當場給特價）；課卡的價錢是買的時候定的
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
  /** 收的是什麼：「進階6堂」「單堂・學生價」「Salsa 初階 整期」 */
  cardName: string;
  serialNumber?: number;
  /** 補充一行：哪天哪堂課（「12/17 Bachata training」） */
  detail?: string;
  finalPrice: number;
};

type Method = "CASH" | "TRANSFER";
type Member = { userId: number; user: { name: string } };

// 成員不多就一排按鈕直接點；再多才列成清單（跟網頁同一個數字）
const RECEIVER_BUTTONS_MAX = 3;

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
  // null = 沒在改金額（照原價）
  const [amountDraft, setAmountDraft] = useState<string | null>(null);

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
  const canEditAmount = target.dropInChargeId !== undefined || target.enrollmentId !== undefined;
  const amount = amountDraft === null ? target.finalPrice : Number(amountDraft);
  const amountValid = amountDraft === null || (/^\d+$/.test(amountDraft.trim()) && Number.isSafeInteger(amount));
  const changed = amount !== target.finalPrice;
  const what = [
    target.cardName,
    target.serialNumber !== undefined && formatCardSerial(target.serialNumber),
    target.detail,
  ]
    .filter(Boolean)
    .join(" · ");
  const receiverLabel = (m: Member) => (m.userId === myId ? `我（${m.user.name}）` : m.user.name);

  const submit = async () => {
    if (submitting || !amountValid) return;
    setSubmitting(true);
    try {
      const path =
        target.dropInChargeId !== undefined
          ? `/api/drop-in-charges/${target.dropInChargeId}/confirm-payment`
          : target.enrollmentId !== undefined
          ? `/api/lesson-enrollments/${target.enrollmentId}/confirm-payment`
          : `/api/students/${target.studentId}/student-cards/${target.studentCardId}/confirm-payment`;
      // 整期的價錢記在報名上（會回頭改已點名那幾堂的收入），先改價再收款
      if (changed && target.enrollmentId !== undefined) {
        await api(`/api/lesson-enrollments/${target.enrollmentId}`, {
          method: "PATCH",
          body: JSON.stringify({ price: amount }),
        });
      }
      await api(path, {
        method: "POST",
        body: JSON.stringify({
          ...(changed && target.dropInChargeId !== undefined && { amount }),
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
          <Text style={styles.title} numberOfLines={1}>
            確認收到 {target.studentName} 的錢
          </Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            {what}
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
        {amountDraft === null ? (
          <View style={styles.amountRow}>
            <Text style={styles.amount}>${formatMoney(target.finalPrice)}</Text>
            {canEditAmount && (
              <Pressable
                onPress={() => setAmountDraft(String(target.finalPrice))}
                hitSlop={10}
                accessibilityRole="button"
                style={({ pressed }) => pressed && styles.submitPressed}
              >
                <Text style={styles.editAmount}>改金額</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.group}>
            <Text style={styles.label}>
              實收金額<Text style={styles.hint}>（原本 ${formatMoney(target.finalPrice)}）</Text>
            </Text>
            <TextInput
              style={[styles.input, !amountValid && styles.inputError]}
              value={amountDraft}
              onChangeText={setAmountDraft}
              keyboardType="number-pad"
              maxLength={7}
              autoFocus
            />
            {!amountValid && <Text style={styles.error}>請填整數金額</Text>}
          </View>
        )}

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

        {members === null ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          // 只有自己一個人就不用問，伺服器會記成自己
          members.length > 1 && (
            <View style={styles.group}>
              <Text style={styles.label}>錢在誰手上</Text>
              {members.length <= RECEIVER_BUTTONS_MAX ? (
                <View style={styles.segment}>
                  {members.map((m) => (
                    <Pressable
                      key={m.userId}
                      onPress={() => setReceiverId(m.userId)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: receiver === m.userId }}
                      style={[styles.segmentItem, receiver === m.userId && styles.segmentItemActive]}
                    >
                      <Text
                        style={[styles.segmentText, receiver === m.userId && styles.segmentTextActive]}
                        numberOfLines={1}
                      >
                        {receiverLabel(m)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : (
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
                        {receiverLabel(m)}
                      </Text>
                      {receiver === m.userId && <Check color={colors.primaryDark} size={18} />}
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          )
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={submit}
          disabled={submitting || !amountValid}
          style={({ pressed }) => [
            styles.submit,
            (pressed || submitting || !amountValid) && styles.submitPressed,
          ]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitText}>
              確認收到 ${formatMoney(amountValid ? amount : target.finalPrice)}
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
  amountRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: 14, paddingVertical: 4 },
  amount: { fontSize: 44, lineHeight: 54, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  editAmount: { fontSize: 15, fontWeight: "500", color: colors.primaryAction },
  inputError: { borderWidth: 1, borderColor: colors.danger },
  error: { fontSize: 13, color: colors.dangerDark },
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
    paddingHorizontal: 6,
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
