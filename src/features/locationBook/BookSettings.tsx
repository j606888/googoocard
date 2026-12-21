"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import Field from "@/components/Field";
import Select from "@/components/Select";
import { useSaveLocationBookMutation, type LocationBook } from "@/store/slices/locations";
import { useGetMeQuery } from "@/store/slices/me";
import { toTaipeiDateKey } from "@/lib/taipei-date";

/** 帳的設定：錢在誰手上、從哪天起算、哪幾門課晚一點才算進來。 */
const BookSettings = ({ book, onClose }: { book: LocationBook; onClose: () => void }) => {
  const { data: me } = useGetMeQuery();
  const ownerId = useId();
  const [ownerUserId, setOwnerUserId] = useState<number | undefined>(book.config?.ownerUserId);
  const [startDate, setStartDate] = useState(book.config?.startDate ?? toTaipeiDateKey(new Date()));
  const [lessonStarts, setLessonStarts] = useState<Record<string, string>>(book.config?.lessonStarts ?? {});
  const [save, { isLoading }] = useSaveLocationBookMutation();
  const owner = ownerUserId ?? me?.id;

  const submit = async () => {
    if (!owner || !startDate) return;
    try {
      await save({
        id: book.location.id,
        ownerUserId: owner,
        startDate,
        lessonStarts: Object.fromEntries(Object.entries(lessonStarts).filter(([, date]) => date)),
      }).unwrap();
      onClose();
    } catch {
      toast.error("儲存失敗，請稍後再試");
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`${book.location.name}帳設定`}
      submitText="儲存"
      onSubmit={submit}
      isLoading={isLoading}
      disabled={!owner || !startDate}
    >
      <div className="mb-6 flex flex-col gap-5 px-1">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ownerId} className="text-sm font-medium text-ink">錢在誰手上</label>
          <Select
            id={ownerId}
            value={owner}
            onChange={setOwnerUserId}
            options={book.setup.members.map((m) => ({ value: m.id, label: m.name }))}
          />
          <p className="text-[13px] text-ink-3">這個人收的錢才算收入。課卡不分分部，他收的都算。</p>
        </div>
        <Field label="從哪天開始算" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        {book.setup.lessons.length > 0 && (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium text-ink">晚一點才算進來的課</legend>
            <p className="text-[13px] text-ink-3">沒填就跟上面同一天。</p>
            {book.setup.lessons.map((lesson) => (
              <Field
                key={lesson.id}
                label={lesson.name}
                type="date"
                value={lessonStarts[lesson.id] ?? ""}
                onChange={(e) => setLessonStarts((prev) => ({ ...prev, [lesson.id]: e.target.value }))}
              />
            ))}
          </fieldset>
        )}
      </div>
    </Drawer>
  );
};

export default BookSettings;
