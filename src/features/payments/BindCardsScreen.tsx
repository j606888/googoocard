"use client";

import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ChevronLeft } from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/features/Navbar";
import ConfirmDialog from "@/components/ConfirmDialog";
import EmptyState from "@/components/EmptyState";
import StatusTag from "@/components/StatusTag";
import { AvatarImg } from "@/components/StudentAvatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { studentDetailHref } from "@/lib/studentNav";
import { WEEKDAYS_SHORT } from "@/features/income/calendarUtils";
import ChooseCardForm from "@/features/lessons/LessonDetail/CheckPeriodSuccess/ChooseCardForm";
import {
  PendingRecordAction,
  uncheckedDescription,
} from "@/features/lessons/LessonDetail/CheckPeriodSuccess/PendingStudents";
import {
  useChargeDropInMutation,
  useConsumeStudentCardMutation,
  useGetAttendanceQuery,
  useGetLessonQuery,
} from "@/store/slices/lessons";
import { useGetStudentCardsByLessonQuery } from "@/store/slices/students";
import { useGetTodosQuery, type Todos } from "@/store/slices/todos";

type Item = Todos["unboundAttendance"][number];

const lessonDay = (iso: string) => {
  const date = new Date(iso);
  return `${format(date, "M/d")}（${WEEKDAYS_SHORT[date.getDay()]}）`;
};

/**
 * 補卡（設計稿 Ops7）：有來上課、但還沒扣到卡也沒付單堂的出席，一頁補完。
 * 後來買了卡的 → 直接建議「扣 X · 剩 6 → 5」一鍵；沒卡的 → 賣卡／單堂／這堂不收。
 * 怎麼扣、能不能扣都是點名結果頁那一套（`PendingRecordAction`、出席 API 算的建議卡），這裡只是換個排法。
 */
export default function BindCardsScreen() {
  const { data: todos, isError, refetch } = useGetTodosQuery("all", { refetchOnFocus: true });
  const items = todos?.unboundAttendance;

  return (
    <>
      <Navbar />
      <div className="flex w-full flex-col px-5 pb-10 pt-2 lg:max-w-[760px] lg:px-12 lg:pt-9">
        <Link
          href="/today"
          className="-ml-1.5 flex min-h-11 w-fit items-center gap-0.5 rounded-lg pr-2 text-[15px] text-ink-2 hover:text-ink"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
          今天
        </Link>
        <h1 className="text-[28px] font-semibold leading-9 text-ink lg:text-[26px]">補卡</h1>

        {!items ? (
          isError ? (
            <p role="alert" className="py-6 text-[15px] text-ink-2">
              讀不到資料。
              <Button variant="link" onClick={refetch} className="underline">
                再試一次
              </Button>
            </p>
          ) : (
            <div className="mt-6 flex flex-col gap-4" aria-busy="true" aria-label="載入中">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          )
        ) : items.length === 0 ? (
          <EmptyState
            kind="page"
            pose="proud"
            className="mt-6"
            title="都扣到卡了"
            description="有來上課但沒扣到卡的，會出現在這裡。"
          />
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-2">這 {items.length} 筆有來上課，但還沒扣到卡。</p>
            <ul className="mt-3.5">
              {items.map((item) => (
                <BindRow key={item.id} item={item} />
              ))}
            </ul>
            <p className="mt-5 text-[13px] leading-5 text-ink-3">
              後來買了卡的，會自動建議用那張補扣，按一下就好。
            </p>
          </>
        )}
      </div>
    </>
  );
}

const BindRow = ({ item }: { item: Item }) => {
  const { data: lesson } = useGetLessonQuery(item.lessonId);
  const { data: records } = useGetAttendanceQuery({ id: item.lessonId, periodId: item.lessonPeriodId });
  const { data: cards } = useGetStudentCardsByLessonQuery({ studentId: item.student.id, lessonId: item.lessonId });
  const [consume, { isLoading: isConsuming }] = useConsumeStudentCardMutation();
  const [chargeDropIn, { isLoading: isWaiving }] = useChargeDropInMutation();
  const [confirmWaive, setConfirmWaive] = useState(false);

  const record = records?.find((r) => r.studentId === item.student.id);
  // 綁好卡的紀錄會帶 cardId；沒有 uncheckedType 也代表已經不用補了（清單下一次重抓就會消失）。
  const pending = record && !record.cardId && record.uncheckedType ? record : null;
  const sessions = pending?.sessionsUsed ?? 1;
  // 建議的那張：出席 API 照資格與優先順序挑的；剩的堂數要夠扣（外師課一次扣好幾格）。
  const suggested =
    pending?.recommendedStudentCardId != null
      ? cards?.find((c) => c.id === pending.recommendedStudentCardId && c.remainingSessions >= sessions)
      : undefined;
  const boughtAfter = suggested && new Date(suggested.createdAt) > new Date(item.lessonPeriodStartTime);
  const ready = lesson && records && cards;

  const deduct = async () => {
    if (!suggested) return;
    try {
      await consume({
        id: item.lessonId,
        periodId: item.lessonPeriodId,
        studentId: item.student.id,
        studentCardId: suggested.id,
      }).unwrap();
      toast.success(`${item.student.name} 扣了 ${suggested.card.name}`);
    } catch {
      toast.error("扣卡失敗，請再試一次");
    }
  };
  const waive = async () => {
    try {
      await chargeDropIn({
        id: item.lessonId,
        periodId: item.lessonPeriodId,
        studentId: item.student.id,
        amount: 0,
        isPaid: true,
      }).unwrap();
      toast.success(`${item.student.name} 這堂不收`);
      setConfirmWaive(false);
    } catch {
      toast.error("沒記成功，請再試一次");
    }
  };

  return (
    <li className="border-b border-line py-2.5">
      <div className="flex min-h-11 items-center gap-3">
        <AvatarImg src={item.student.avatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <Link
              href={studentDetailHref(item.student.id, "/payments/bind-cards")}
              className="truncate text-[15px] font-medium text-ink hover:underline"
            >
              {item.student.name}
            </Link>
            {ready &&
              pending &&
              (suggested ? (
                <StatusTag tone="positive">
                  {boughtAfter ? `${format(new Date(suggested.createdAt), "M/d")} 買了卡` : "有卡還沒扣"}
                </StatusTag>
              ) : (
                <StatusTag tone="warning">{uncheckedDescription(pending, lesson)}</StatusTag>
              ))}
          </p>
          <p className="truncate text-[13px] text-ink-2">
            {lessonDay(item.lessonPeriodStartTime)}
            {item.lessonName}
            {sessions > 1 && ` · 連 ${sessions} 堂`}
            {item.source === "STUDENT" && " · 自助簽到"}
          </p>
        </div>
      </div>

      {!ready ? (
        <Skeleton className="mt-1 h-11 w-40 rounded-xl lg:ml-12" />
      ) : !pending ? (
        <p className="mt-1 text-[13px] text-ink-3 lg:ml-12">這筆已經處理好了。</p>
      ) : (
        // flex-wrap：桌面展開的表單（ExpandableAction）會自己換到下一行。
        <div className="mt-1 flex flex-wrap items-center gap-2 lg:pl-12">
          {suggested ? (
            <>
              <Button size="sm" className="min-h-11 lg:min-h-9" isLoading={isConsuming} onClick={deduct}>
                扣 {suggested.card.name} · 剩 {suggested.remainingSessions} → {suggested.remainingSessions - sessions}
              </Button>
              {(cards?.length ?? 0) > 1 && (
                <ChooseCardForm record={pending} lesson={lesson} studentId={item.student.id} periodId={item.lessonPeriodId} />
              )}
            </>
          ) : (
            <PendingRecordAction record={pending} lesson={lesson} periodId={item.lessonPeriodId} />
          )}
          {!suggested && lesson.dropInPrice !== null && (
            <Button variant="secondary" size="sm" onClick={() => setConfirmWaive(true)}>
              這堂不收
            </Button>
          )}
          {pending.studentNote && (
            <p className="basis-full text-xs leading-snug text-ink-2">學生留言：「{pending.studentNote}」</p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmWaive}
        title={`${item.student.name} 這堂不收錢？`}
        message={`${lessonDay(item.lessonPeriodStartTime)}${item.lessonName} 會記成單堂 $0，不扣卡。`}
        confirmLabel="這堂不收"
        isLoading={isWaiving}
        onConfirm={waive}
        onCancel={() => setConfirmWaive(false)}
      />
    </li>
  );
};
