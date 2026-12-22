"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import RoundCheckbox from "@/components/RoundCheckbox";
import StudentAvatar from "@/components/StudentAvatar";
import { fieldControlClass } from "@/components/Field";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { lessonDropInOptions } from "@/lib/dropInOptions";
import { cardOptionTitle } from "@/hooks/attendanceRows";
import { useGetStudentsQuery } from "@/store/slices/students";
import {
  type Lesson,
  useChargeDropInMutation,
  useGetAttendanceCardPreviewQuery,
  useUpdateAttendanceMutation,
} from "@/store/slices/lessons";
import { describeAttendanceSubmitError } from "../attendanceSubmitError";
import { latecomerPayOptions, type LatecomerPay } from "./latecomer";

const MAX_SUGGESTIONS = 6;

/**
 * 補簽：點完名才發現漏了人。選人 →「這堂怎麼付」（他的卡／單堂／先記著）→ 補進這堂的點名。
 * 走既有的「修改點名」API（送出的名單為準：原本的人原封不動，只多這一位），單堂再另外記一筆。
 */
const AddLatecomerDrawer = ({
  open,
  onClose,
  lesson,
  periodId,
  periodLabel,
  attendedIds,
  suggestedIds,
}: {
  open: boolean;
  onClose: () => void;
  lesson: Lesson;
  periodId: number;
  /** 「12/3」 */
  periodLabel: string;
  /** 這堂已經在點名紀錄裡的人。 */
  attendedIds: number[];
  /** 常來這堂、這次沒來的人——沒打字時先列他們。 */
  suggestedIds: number[];
}) => {
  const { data: students } = useGetStudentsQuery(undefined, { skip: !open });
  const [updateAttendance, { isLoading: isUpdating }] = useUpdateAttendanceMutation();
  const [chargeDropIn, { isLoading: isCharging }] = useChargeDropInMutation();
  const [keyword, setKeyword] = useState("");
  const [studentId, setStudentId] = useState<number | null>(null);
  const [payKey, setPayKey] = useState<string | null>(null);

  const { data: previews, isFetching: isPreviewLoading } = useGetAttendanceCardPreviewQuery(
    { id: lesson.id, periodId, extraStudentIds: studentId ? [studentId] : [] },
    { skip: !open || studentId === null }
  );

  const candidates = useMemo(() => {
    const attended = new Set(attendedIds);
    const pool = (students ?? []).filter((student) => !attended.has(student.id));
    const needle = keyword.trim().toLowerCase();
    if (needle) return pool.filter((student) => student.name.toLowerCase().includes(needle)).slice(0, MAX_SUGGESTIONS);
    const suggested = new Set(suggestedIds);
    return pool.filter((student) => suggested.has(student.id)).slice(0, MAX_SUGGESTIONS);
  }, [students, attendedIds, suggestedIds, keyword]);

  const student = studentId !== null ? (students ?? []).find((s) => s.id === studentId) : undefined;
  const payOptions = useMemo(
    () => (studentId !== null && previews ? latecomerPayOptions(previews[studentId], lessonDropInOptions(lesson)) : []),
    [studentId, previews, lesson]
  );
  const pay: LatecomerPay | undefined = payOptions.find((option) => option.key === payKey) ?? payOptions[0];

  const close = () => {
    setKeyword("");
    setStudentId(null);
    setPayKey(null);
    onClose();
  };

  const submit = async () => {
    if (studentId === null || !pay) return;
    try {
      await updateAttendance({
        id: lesson.id,
        periodId,
        studentIds: [...attendedIds, studentId],
        ...(pay.kind === "card" ? { cardChoices: { [String(studentId)]: pay.studentCardId } } : {}),
      }).unwrap();
    } catch (err) {
      toast.error(`補簽失敗：${describeAttendanceSubmitError(err).message}`);
      return;
    }
    if (pay.kind === "dropIn") {
      try {
        await chargeDropIn({
          id: lesson.id,
          periodId,
          studentId,
          amount: pay.amount,
          ...(pay.optionName ? { optionName: pay.optionName } : {}),
          isPaid: false,
        }).unwrap();
      } catch {
        toast.error("人補進去了，但單堂沒記成功——請在「還沒決定怎麼付」那裡再選一次");
        close();
        return;
      }
    }
    toast.success(`${student?.name ?? ""} 補進 ${periodLabel} 這堂了`);
    close();
  };

  const submitText = !pay
    ? "補簽"
    : pay.kind === "card"
      ? `補簽，扣 ${lesson.sessionsPerAttendance ?? 1} 堂`
      : pay.kind === "dropIn"
        ? `補簽，單堂 $${formatMoney(pay.amount)}`
        : "補簽，先記著";

  return (
    <Drawer
      open={open}
      title={`補一個人到 ${periodLabel} 這堂`}
      onClose={close}
      onSubmit={submit}
      isLoading={isUpdating || isCharging}
      disabled={studentId === null || !pay || isPreviewLoading}
      submitText={submitText}
    >
      <input
        value={keyword}
        onChange={(e) => {
          setKeyword(e.target.value);
          setStudentId(null);
          setPayKey(null);
        }}
        placeholder="找學生"
        aria-label="找學生"
        className={cn(fieldControlClass(), "h-12")}
      />
      <ul className="mt-1 flex flex-col">
        {candidates.map((candidate) => {
          const on = candidate.id === studentId;
          return (
            <li key={candidate.id}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setStudentId(on ? null : candidate.id);
                  setPayKey(null);
                }}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 border-b border-line py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
              >
                <StudentAvatar
                  src={candidate.avatarUrl}
                  width={36}
                  height={36}
                  alt=""
                  className="size-9 shrink-0 rounded-full object-cover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-ink">{candidate.name}</span>
                  {suggestedIds.includes(candidate.id) && (
                    <span className="block truncate text-[13px] text-ink-2">最近常來這堂課</span>
                  )}
                </span>
                <RoundCheckbox isChecked={on} className="size-[26px] shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
      {candidates.length === 0 && (
        <p className="py-4 text-sm text-ink-2">
          {keyword.trim() ? `沒有「${keyword.trim()}」` : "打名字找學生。"}
        </p>
      )}

      {studentId !== null && (
        <div className="mt-4 pb-3">
          <p className="text-[13px] text-ink-2">這堂怎麼付</p>
          {isPreviewLoading || !previews ? (
            <div className="mt-1.5 h-14 animate-pulse rounded-2xl bg-band" />
          ) : (
            <div role="radiogroup" aria-label="這堂怎麼付" className="mt-1.5 overflow-hidden rounded-2xl bg-band">
              {payOptions.map((option) => {
                const on = option.key === pay?.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setPayKey(option.key)}
                    className="flex min-h-14 w-full cursor-pointer items-center gap-3 border-b border-white px-4 py-3 text-left outline-none last:border-b-0 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">
                        {option.kind === "card"
                          ? cardOptionTitle(option.card)
                          : option.kind === "dropIn"
                            ? `單堂${option.optionName ? ` ${option.optionName}` : ""} $${formatMoney(option.amount)}`
                            : "先記著"}
                      </span>
                      <span className="block truncate text-[13px] text-ink-2">{option.note}</span>
                    </span>
                    <RoundCheckbox isChecked={on} className="size-6 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
};

export default AddLatecomerDrawer;
