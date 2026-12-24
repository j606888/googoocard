import { useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import Field from "@/components/Field";
import { Button } from "@/components/ui/button";
import { keyFromDate } from "@/lib/cardValidity";
import { addDaysToDateKey, toTaipeiDateKey } from "@/lib/taipei-date";
import { useSetCardValidityMutation, type StudentCardWithCard } from "@/store/slices/students";

/** 改一張卡的使用期限：延長 30 天、挑日期、或改成不限期。已經到期的卡延長後就能再用。 */
const ValidityDrawer = ({ studentCard, onClose }: { studentCard: StudentCardWithCard; onClose: () => void }) => {
  const today = toTaipeiDateKey(new Date());
  const current = studentCard.validUntil ? keyFromDate(studentCard.validUntil) : null;
  const [date, setDate] = useState(current ?? "");
  const [setValidity, { isLoading }] = useSetCardValidityMutation();
  const past = date !== "" && date < today;

  const save = async () => {
    try {
      await setValidity({
        id: studentCard.studentId,
        studentCardId: studentCard.id,
        validUntil: date || null,
      }).unwrap();
      toast.success(date ? `可以用到 ${date.replaceAll("-", "/")}` : "改成不限期了");
      onClose();
    } catch {
      toast.error("沒有改成功，請再試一次");
    }
  };

  return (
    <Drawer
      title="使用期限"
      open
      onClose={onClose}
      onSubmit={save}
      submitText="儲存"
      isLoading={isLoading}
      disabled={past || date === (current ?? "")}
    >
      <Field
        label="最後能用的那天"
        type="date"
        min={today}
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={past ? "要選今天或之後的日期" : undefined}
        hint={date ? undefined : "沒有填就是不限期"}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setDate((d) => addDaysToDateKey(d && d > today ? d : today, 30))}
        >
          延長 30 天
        </Button>
        {date && (
          <Button type="button" variant="text" size="sm" onClick={() => setDate("")}>
            改成不限期
          </Button>
        )}
      </div>
    </Drawer>
  );
};

export default ValidityDrawer;
