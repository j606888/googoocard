"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import Drawer from "@/components/Drawer";
import Select from "@/components/Select";
import TimePicker, { Option, generateTimeOptions } from "@/components/TimePicker";
import { FieldError, FieldLabel } from "@/components/Field";
import { useCreatePeriodsMutation, useGetLessonsQuery, type LessonSummary } from "@/store/slices/lessons";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const timeOption = (iso: string | null): Option | null =>
  iso ? generateTimeOptions().find((o) => o.value === format(new Date(iso), "HH:mm")) ?? null : null;

/** 整期課排滿了（時段數不能超過整期堂數）就不能再加。 */
const isFull = (lesson: LessonSummary) =>
  lesson.termSessions !== null && lesson.totalPeriods >= lesson.termSessions;

/**
 * 月曆上某一天的「＋排課」（2026-12 盤點 C4）：選一門開課中的課，在這天排一堂。
 * 時間預設沿用那門課上一堂的；老師、課卡、舞種都跟著課走。
 */
const AddPeriodDrawer = ({ day, onClose }: { day: Date; onClose: () => void }) => {
  const router = useRouter();
  // 跟課程列表同一個查詢（同一份快取）。
  const { data, isLoading: isLoadingLessons } = useGetLessonsQuery({ tab: "all", sort: "name" });
  const lessons = useMemo(
    () => (data?.lessons ?? []).filter((l) => l.status === "inProgress" && !l.endedAt),
    [data?.lessons]
  );
  const [lessonId, setLessonId] = useState<number | null>(null);
  const [fromTime, setFromTime] = useState<Option | null>(null);
  const [toTime, setToTime] = useState<Option | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createPeriods, { isLoading }] = useCreatePeriodsMutation();

  const pickLesson = (id: number) => {
    setError(null);
    setLessonId(id);
    const lesson = lessons.find((l) => l.id === id);
    setFromTime(timeOption(lesson?.lastPeriodStart ?? null));
    setToTime(timeOption(lesson?.lastPeriodEnd ?? null));
  };

  const handleSubmit = async () => {
    if (lessonId === null) return setError("請選擇課程");
    if (!fromTime || !toTime) return setError("請選擇時間");
    if (fromTime.value >= toTime.value) return setError("結束時間必須晚於開始時間");
    const date = format(day, "yyyy-MM-dd");
    try {
      await createPeriods({
        id: lessonId,
        periods: [
          {
            startTime: new Date(`${date}T${fromTime.value}:00+08:00`).toISOString(),
            endTime: new Date(`${date}T${toTime.value}:00+08:00`).toISOString(),
          },
        ],
      }).unwrap();
    } catch {
      return setError("排課失敗，請再試一次");
    }
    onClose();
  };

  const title = `${format(day, "M/d")}（${WEEKDAYS[day.getDay()]}）排一堂課`;

  if (!isLoadingLessons && lessons.length === 0) {
    return (
      <Drawer open title={title} submitText="新增課程" onClose={onClose} onSubmit={() => router.push("/lessons/new")}>
        <p className="pb-4 text-sm text-ink-2">還沒有開課中的課，先新增一門課再排。</p>
      </Drawer>
    );
  }

  return (
    <Drawer open title={title} submitText="新增這一堂" onClose={onClose} onSubmit={handleSubmit} isLoading={isLoading}>
      <div className="flex flex-col gap-4 pb-2">
        <div className="flex flex-col gap-1.5">
          <FieldLabel>課程</FieldLabel>
          <Select
            aria-label="課程"
            placeholder="選一門課"
            value={lessonId ?? undefined}
            onChange={pickLesson}
            options={lessons.map((l) => ({
              value: l.id,
              label: l.name,
              hint: isFull(l) ? "整期已排滿" : l.location?.name,
              disabled: isFull(l),
            }))}
          />
        </div>

        <div className="flex gap-2">
          <div className="flex flex-col gap-1.5">
            <FieldLabel>開始</FieldLabel>
            <TimePicker
              selectedTime={fromTime}
              setSelectedTime={(t) => {
                setError(null);
                setFromTime(t);
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <FieldLabel>結束</FieldLabel>
            <TimePicker
              selectedTime={toTime}
              setSelectedTime={(t) => {
                setError(null);
                setToTime(t);
              }}
            />
          </div>
        </div>

        <FieldError>{error}</FieldError>
      </div>
    </Drawer>
  );
};

export default AddPeriodDrawer;
