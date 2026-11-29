import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import ConfirmDialog from "@/components/ConfirmDialog";
import CardSerial from "@/components/CardSerial";
import RoundCheckbox from "@/components/RoundCheckbox";
import { FieldLabel, fieldControlClass } from "@/components/Field";
import { StudentCardWithCard, useMergeStudentCardsMutation } from "@/store/slices/students";
import { canBuyCard, type DanceLevels } from "@/domains/qualification";
import { mergeResultOf, residualValueOf } from "@/domains/cardConversion";
import { formatCardSerial } from "@/lib/cardSerial";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

// 課卡合併 —— 同一位學生幾張卡各剩一點（外師課一次扣 2 格、兩張卡各剩 1 堂），
// 併成一張新卡。新卡堂數 = 剩餘堂數加總、帶入價值 = 剩餘價值加總，不產生新營收；
// 舊卡停用並標記「已轉換 → 新卡」。卡種從被合併的卡裡挑，預設是打開的這張。
const MergeCard = ({
  studentCard,
  candidates,
  danceLevels,
  open,
  onClose,
}: {
  /** 從這張卡打開 */
  studentCard: StudentCardWithCard;
  /** 同一位學生其他可以合併的卡（canMergeCard） */
  candidates: StudentCardWithCard[];
  danceLevels: DanceLevels;
  open: boolean;
  onClose: () => void;
}) => {
  const [mergeStudentCards, { isLoading }] = useMergeStudentCardsMutation();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [targetCardId, setTargetCardId] = useState(studentCard.cardId);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (open) {
      // 只有一張可以併時直接勾好。
      setSelectedIds(candidates.length === 1 ? [candidates[0].id] : []);
      setTargetCardId(studentCard.cardId);
      setNote("");
      setError("");
      setConfirmOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sources = useMemo(
    () => [studentCard, ...candidates.filter((card) => selectedIds.includes(card.id))],
    [studentCard, candidates, selectedIds]
  );
  // 新卡的卡種：被合併的卡各自的卡種（去重）。
  const targetOptions = useMemo(() => {
    const seen = new Map<number, StudentCardWithCard["card"]>();
    for (const card of sources) if (!seen.has(card.cardId)) seen.set(card.cardId, card.card);
    return [...seen.values()];
  }, [sources]);
  const target = targetOptions.find((card) => card.id === targetCardId) ?? studentCard.card;
  const targetBlocked = !canBuyCard(target, danceLevels ?? {}).allowed;
  const result = mergeResultOf(sources);
  const serials = sources.map((card) => formatCardSerial(card.serialNumber)).join("、");

  const toggle = (id: number) => {
    setError("");
    setSelectedIds((ids) => {
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
      // 取消勾選的卡如果是目前選的卡種，退回打開的這張。
      const stillThere = [studentCard, ...candidates.filter((card) => next.includes(card.id))].some(
        (card) => card.cardId === targetCardId
      );
      if (!stillThere) setTargetCardId(studentCard.cardId);
      return next;
    });
  };

  const handleSubmit = () => {
    if (selectedIds.length === 0) {
      setError("請勾選要一起合併的卡");
      return;
    }
    if (targetBlocked) {
      setError(`還沒有「${target.name}」的複習資格，請改選其他卡種`);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    try {
      await mergeStudentCards({
        id: studentCard.studentId,
        studentCardIds: sources.map((card) => card.id),
        targetCardId: target.id,
        note: note.trim() || undefined,
      }).unwrap();
      toast.success("已合併課卡");
      setConfirmOpen(false);
      onClose();
    } catch {
      toast.error("合併失敗");
      setConfirmOpen(false);
    }
  };

  const cardRow = (card: StudentCardWithCard) => (
    <span className="flex-1 min-w-0 flex flex-col gap-0.5">
      <span className="flex items-center gap-2 min-w-0">
        <CardSerial serialNumber={card.serialNumber} />
        <span className="font-semibold text-ink truncate">{card.card.name}</span>
      </span>
      <span className="text-xs text-ink-3">剩餘價值 ${formatMoney(residualValueOf(card))}</span>
    </span>
  );

  return (
    <>
      <Drawer
        title="合併課卡"
        open={open}
        onClose={onClose}
        onSubmit={handleSubmit}
        submitText="確認合併"
        isLoading={isLoading}
      >
        <div className="flex flex-col gap-6 text-sm">
          <p className="m-0 text-xs leading-relaxed text-ink-2">
            幾張卡各剩一點、要一次扣好幾格時用：剩下的堂數併成一張新卡，價值照舊卡剩下的算，不會重複計入營收。
          </p>

          <section className="flex flex-col gap-2">
            <p className="m-0 text-xs font-medium text-ink-3">要合併的卡</p>
            <div className="flex items-center gap-3 rounded-xl bg-surface p-3">
              {cardRow(studentCard)}
              <span className="shrink-0 font-semibold text-ink">剩 {studentCard.remainingSessions} 堂</span>
            </div>
            {candidates.map((card) => {
              const checked = selectedIds.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggle(card.id)}
                  className={cn(
                    "flex items-center gap-3 w-full rounded-xl border p-3 text-left cursor-pointer transition-colors",
                    checked ? "border-primary-700 bg-primary-50" : "border-line bg-white hover:border-primary-300"
                  )}
                >
                  <RoundCheckbox isChecked={checked} className="shrink-0" />
                  {cardRow(card)}
                  <span className="shrink-0 font-semibold text-ink">剩 {card.remainingSessions} 堂</span>
                </button>
              );
            })}
          </section>

          {targetOptions.length > 1 && (
            <section className="flex flex-col gap-2">
              <p className="m-0 text-xs font-medium text-ink-3">新卡的卡種</p>
              <div className="flex flex-col gap-2" role="radiogroup" aria-label="新卡的卡種">
                {targetOptions.map((card) => {
                  const selected = card.id === target.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setTargetCardId(card.id);
                        setError("");
                      }}
                      className={cn(
                        "flex items-center gap-3 w-full rounded-xl border p-3 text-left cursor-pointer transition-colors",
                        selected ? "border-primary-700 bg-primary-50" : "border-line bg-white hover:border-primary-300"
                      )}
                    >
                      <span
                        className={cn(
                          "w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center",
                          selected ? "border-primary-700" : "border-neutral-300"
                        )}
                      >
                        {selected && <span className="w-2.5 h-2.5 rounded-full bg-primary-700" />}
                      </span>
                      <span className="font-semibold text-ink">{card.name}</span>
                    </button>
                  );
                })}
              </div>
              <p className="m-0 text-[11px] text-ink-3">點名時只看卡種，選這堂課有掛的那一種。</p>
            </section>
          )}

          {selectedIds.length > 0 && (
            <section className="flex flex-col gap-1 rounded-xl bg-primary-50 px-3.5 py-3 text-primary-900">
              <p className="m-0 font-semibold">
                新卡「{target.name}」{result.sessions} 堂
              </p>
              <p className="m-0 text-xs">帶入價值 ${formatMoney(result.value)}（{serials} 剩餘價值加總）</p>
            </section>
          )}

          {selectedIds.length > 0 && (
            <div className="flex flex-col gap-2">
              <FieldLabel htmlFor="merge-note">新卡備註</FieldLabel>
              <textarea
                id="merge-note"
                className={cn(fieldControlClass(), "py-3")}
                rows={2}
                maxLength={500}
                value={note}
                placeholder={`由 ${serials} 合併而來。`}
                onChange={(e) => setNote(e.target.value)}
              />
              <p className="m-0 text-[11px] text-ink-3">留白就自動寫上每張卡剩幾堂。</p>
            </div>
          )}

          {error && <p className="m-0 text-[13px] text-danger-700">{error}</p>}
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmOpen}
        title="確認合併？"
        message={`${serials} → 「${target.name}」${result.sessions} 堂。舊卡會停用並標記已轉換，合併後無法復原。`}
        confirmLabel="確認合併"
        onConfirm={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
        isLoading={isLoading}
      />
    </>
  );
};

export default MergeCard;
