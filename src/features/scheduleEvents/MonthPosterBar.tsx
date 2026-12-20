"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ConfirmDialog from "@/components/ConfirmDialog";
import { MAX_UPLOAD_BYTES, uploadToCloudinary } from "@/lib/cloudinaryUpload";
import {
  useDeleteSchedulePosterMutation,
  useGetSchedulePosterQuery,
  useSetSchedulePosterMutation,
} from "@/store/slices/scheduleEvents";
import PosterViewer from "./PosterViewer";

/**
 * 老師行事曆：這個月的課表海報。沒有就一條虛線「上傳」；有就縮圖＋更換／刪除。
 * 學生在 LINE 課表那個月最上面看到同一張。
 */
export default function MonthPosterBar({ month }: { month: string }) {
  const monthNumber = Number(month.slice(5));
  const { currentData: poster, isFetching } = useGetSchedulePosterQuery(month);
  const [setPoster] = useSetSchedulePosterMutation();
  const [deletePoster, { isLoading: deleting }] = useDeleteSchedulePosterMutation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const pick = () => inputRef.current?.click();

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("請選一張圖片");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("圖片太大了，請小於 10MB");
      return;
    }
    setUploading(true);
    try {
      const image = await uploadToCloudinary(file, "poster");
      await setPoster({ month, imageUrl: image.url, width: image.width, height: image.height }).unwrap();
      toast.success(`${monthNumber} 月海報已上傳`);
    } catch (err) {
      console.error("[poster] upload error", err);
      toast.error("上傳失敗，請稍後再試");
    } finally {
      setUploading(false);
    }
  };

  const remove = async () => {
    try {
      await deletePoster(month).unwrap();
      setConfirmDelete(false);
    } catch {
      toast.error("刪除失敗，請稍後再試");
    }
  };

  const input = (
    <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={onFile} aria-hidden tabIndex={-1} />
  );

  if (poster === undefined && isFetching) return <Skeleton className="h-14 w-full rounded-xl" />;

  if (!poster) {
    return (
      <>
        {input}
        <button
          type="button"
          onClick={pick}
          disabled={uploading}
          className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border-[1.5px] border-dashed border-line px-4 py-2.5 text-left hover:bg-primary-50 disabled:cursor-wait"
        >
          {uploading ? (
            <Loader2 className="size-5 shrink-0 animate-spin text-primary-700" aria-hidden />
          ) : (
            <ImagePlus className="size-5 shrink-0 text-primary-700" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-ink">
              {uploading ? "上傳中…" : `上傳 ${monthNumber} 月課表海報`}
            </span>
            <span className="block text-[13px] text-ink-3">學生在 LINE 課表的這個月最上面看得到，點了放大</span>
          </span>
        </button>
      </>
    );
  }

  return (
    <>
      {input}
      <div className="flex min-h-14 items-center gap-3 rounded-xl border border-line px-3 py-2">
        <button
          type="button"
          onClick={() => setViewing(true)}
          aria-label={`看 ${monthNumber} 月課表海報`}
          className="shrink-0 cursor-pointer overflow-hidden rounded-md border border-line"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- small Cloudinary thumbnail */}
          <img src={poster.imageUrl} alt="" className="h-12 w-10 object-cover object-top" />
        </button>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">{monthNumber} 月課表海報</span>
          <span className="block text-[13px] text-ink-3">學生在 LINE 課表看得到</span>
        </span>
        <Button size="sm" variant="secondary" onClick={pick} disabled={uploading}>
          {uploading ? "上傳中…" : "更換"}
        </Button>
        <Button size="sm" variant="text" className="text-danger-700" onClick={() => setConfirmDelete(true)}>
          刪除
        </Button>
      </div>

      {viewing && (
        <PosterViewer src={poster.imageUrl} alt={`${monthNumber} 月課表海報`} onClose={() => setViewing(false)} />
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={`刪除 ${monthNumber} 月海報？`}
        message="學生的 LINE 課表上就看不到這張圖了。課表事件不受影響。"
        confirmLabel="刪除"
        variant="danger"
        isLoading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
