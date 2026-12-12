"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import Drawer from "@/components/Drawer";
import Field, { FieldLabel, fieldControlClass } from "@/components/Field";
import FilterChip from "@/components/FilterChip";
import Select from "@/components/Select";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useDanceStyles } from "@/hooks/useDanceStyles";
import { useGetLocationsQuery } from "@/store/slices/locations";
import { useDeletePeriodMutation } from "@/store/slices/lessons";
import {
  useCreateScheduleEventMutation,
  useDeleteScheduleEventMutation,
  useUpdateScheduleEventMutation,
  type ClosedConflict,
  type ScheduleEvent,
} from "@/store/slices/scheduleEvents";
import { SCHEDULE_EVENT_KINDS, type ScheduleEventKind } from "@/lib/scheduleEvents";
import { cn } from "@/lib/utils";
import { EVENT_KIND_META } from "./eventKindMeta";

export type ScheduleEventFormTarget = { mode: "new"; date: string } | { mode: "edit"; event: ScheduleEvent };

const NONE = 0;

type ApiErrorBody = { error?: string; [field: string]: unknown };

/** The API answers `{ field: message }` for a bad field, `{ error }` otherwise. */
function errorMessage(err: unknown): string {
  const data = (err as { data?: ApiErrorBody })?.data;
  if (!data) return "儲存失敗，請稍後再試";
  const fieldMessage = Object.entries(data).find(([key, value]) => key !== "error" && key !== "code" && typeof value === "string");
  if (fieldMessage) return String(fieldMessage[1]);
  if (data.error === "DANCE_STYLE_NOT_FOUND") return "找不到這個舞種";
  if (data.error === "LOCATION_NOT_FOUND") return "找不到這個分部";
  return typeof data.error === "string" && !/^[A-Z_]+$/.test(data.error) ? data.error : "儲存失敗，請稍後再試";
}

/**
 * 新增／編輯課表事件。存了停課後，如果那幾天還排著同舞種（分部）的課程時段，抽屜換成
 * 「這些時段還在」的清單讓老師一個個刪——停課本身從不刪任何東西。
 */
export default function ScheduleEventFormDrawer({
  target,
  onClose,
}: {
  target: ScheduleEventFormTarget | null;
  onClose: () => void;
}) {
  // Re-mount per target so the fields start from that event / day.
  if (!target) return null;
  const key = target.mode === "edit" ? `edit-${target.event.id}` : `new-${target.date}`;
  return <EventForm key={key} target={target} onClose={onClose} />;
}

function EventForm({ target, onClose }: { target: ScheduleEventFormTarget; onClose: () => void }) {
  const fieldId = useId();
  const initial = target.mode === "edit" ? target.event : null;
  const { styles } = useDanceStyles();
  const { data: locationData } = useGetLocationsQuery();
  const locations = (locationData?.locations ?? []).filter((l) => !l.archivedAt || l.id === initial?.locationId);

  const [kind, setKind] = useState<ScheduleEventKind>(initial?.kind ?? "practice");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [startDate, setStartDate] = useState(initial?.startDate ?? (target.mode === "new" ? target.date : ""));
  const [endDate, setEndDate] = useState(initial && initial.endDate !== initial.startDate ? initial.endDate : "");
  const [startTime, setStartTime] = useState(initial?.startTime ?? "");
  const [endTime, setEndTime] = useState(initial?.endTime ?? "");
  const [danceStyleId, setDanceStyleId] = useState<number>(initial?.danceStyleId ?? NONE);
  const [locationId, setLocationId] = useState<number>(initial?.locationId ?? NONE);
  const [note, setNote] = useState(initial?.note ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [conflicts, setConflicts] = useState<ClosedConflict[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [createEvent, { isLoading: creating }] = useCreateScheduleEventMutation();
  const [updateEvent, { isLoading: updating }] = useUpdateScheduleEventMutation();
  const [deleteEvent, { isLoading: deleting }] = useDeleteScheduleEventMutation();
  const [deletePeriod] = useDeletePeriodMutation();
  const [removingPeriodId, setRemovingPeriodId] = useState<number | null>(null);

  const closed = kind === "closed";

  const submit = async () => {
    if (!startDate) {
      toast.error("請選日期");
      return;
    }
    const body = {
      kind,
      title: title.trim() || null,
      startDate,
      endDate: endDate || null,
      startTime: closed ? null : startTime || null,
      endTime: closed ? null : endTime || null,
      danceStyleId: danceStyleId || null,
      locationId: locationId || null,
      note: note.trim() || null,
      url: url.trim() || null,
    };
    try {
      const result =
        target.mode === "edit"
          ? await updateEvent({ id: target.event.id, ...body }).unwrap()
          : await createEvent(body).unwrap();
      if (result.conflicts.length > 0) {
        setConflicts(result.conflicts);
        return;
      }
      toast.success(target.mode === "edit" ? "已更新" : "已加到課表");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    if (target.mode !== "edit") return;
    try {
      await deleteEvent(target.event.id).unwrap();
      toast.success("已刪除");
      setConfirmDelete(false);
      onClose();
    } catch {
      toast.error("刪除失敗，請稍後再試");
    }
  };

  const removePeriod = async (c: ClosedConflict) => {
    setRemovingPeriodId(c.periodId);
    try {
      await deletePeriod({ id: c.lessonId, periodId: c.periodId }).unwrap();
      setConflicts((list) => (list ?? []).filter((x) => x.periodId !== c.periodId));
    } catch {
      toast.error("這個時段刪不掉（可能已經有人簽到），請到課程頁處理");
    } finally {
      setRemovingPeriodId(null);
    }
  };

  if (conflicts) {
    return (
      <Drawer title="這幾天還有排課" open onClose={onClose} onSubmit={onClose} submitText="完成">
        <div className="flex flex-col gap-3 pb-4">
          <p className="text-sm leading-relaxed text-neutral-700">
            停課已經加到課表。下面這些課程時段還在，學生的月曆上會同時看到「停課」和這堂課——不上的話就刪掉時段。
          </p>
          {conflicts.length === 0 ? (
            <p className="rounded-xl bg-success-50 p-3 text-sm text-success-900">都處理好了。</p>
          ) : (
            <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
              {conflicts.map((c) => (
                <li key={c.periodId} className="flex items-center gap-3 p-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold text-neutral-900">{c.lessonName}</span>
                    <span className="text-[13px] tabular-nums text-neutral-500">
                      {format(new Date(c.startTime), "M/d HH:mm")}
                      {c.attendanceCount > 0 && ` · 已有 ${c.attendanceCount} 筆出席`}
                    </span>
                  </div>
                  {c.attendanceCount > 0 ? (
                    <span className="shrink-0 text-[13px] text-neutral-500">到課程頁處理</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => removePeriod(c)}
                      disabled={removingPeriodId !== null}
                      className="shrink-0"
                    >
                      {removingPeriodId === c.periodId ? "刪除中…" : "刪除時段"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Drawer>
    );
  }

  return (
    <>
      <Drawer
        title={target.mode === "edit" ? "編輯課表事件" : "新增課表事件"}
        subtitle="不點名、不扣卡，只顯示在課表上"
        open
        onClose={onClose}
        onSubmit={submit}
        submitText={target.mode === "edit" ? "儲存" : "加到課表"}
        isLoading={creating || updating}
        footerStart={
          target.mode === "edit" ? (
            <Button type="button" variant="text" className="text-danger-700" onClick={() => setConfirmDelete(true)}>
              刪除
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-5 pb-4">
          <div className="flex flex-col gap-1.5">
            <FieldLabel>類型</FieldLabel>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="類型">
              {SCHEDULE_EVENT_KINDS.map((k) => {
                const { Icon, label, ink } = EVENT_KIND_META[k];
                return (
                  <FilterChip key={k} active={kind === k} onClick={() => setKind(k)}>
                    <Icon aria-hidden className={cn("size-4", kind === k ? "" : ink)} />
                    {label}
                  </FilterChip>
                );
              })}
            </div>
          </div>

          <Field
            label="標題"
            hint="（選填）"
            value={title}
            maxLength={60}
            placeholder={closed ? "不填就顯示「停課」" : `不填就顯示「${EVENT_KIND_META[kind].label}」`}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div className="grid grid-cols-2 gap-3">
            <Field label="日期" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <Field
              label="到"
              hint="（跨天才填）"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          {!closed && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="開始時間" hint="（選填）" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              <Field label="結束時間" hint="（選填）" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor={`${fieldId}-style`} hint={closed ? "（只停某個舞種就選）" : "（選填）"}>
              舞種
            </FieldLabel>
            <Select<number>
              id={`${fieldId}-style`}
              value={danceStyleId}
              onChange={setDanceStyleId}
              options={[
                { value: NONE, label: closed ? "全部舞種都停" : "不限舞種" },
                ...styles.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>

          {locations.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor={`${fieldId}-location`} hint="（選填）">
                分部
              </FieldLabel>
              <Select<number>
                id={`${fieldId}-location`}
                value={locationId}
                onChange={setLocationId}
                options={[{ value: NONE, label: "所有分部" }, ...locations.map((l) => ({ value: l.id, label: l.name }))]}
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor={`${fieldId}-note`} hint="（選填，學生看得到）">
              備註
            </FieldLabel>
            <textarea
              id={`${fieldId}-note`}
              value={note}
              maxLength={500}
              rows={2}
              placeholder={closed ? "例如：國定假日" : "例如：國定假日照常上課"}
              onChange={(e) => setNote(e.target.value)}
              className={cn(fieldControlClass(), "py-3")}
            />
          </div>

          <Field
            label="連結"
            hint="（選填，例如報名表）"
            type="url"
            inputMode="url"
            value={url}
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        title="刪除這個事件？"
        message="學生的課表上就不會再看到它。"
        confirmLabel="刪除"
        variant="danger"
        isLoading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
