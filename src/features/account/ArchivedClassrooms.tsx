import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  useGetArchivedClassroomsQuery,
  useRestoreClassroomMutation,
  type ArchivedClassroom,
} from "@/store/slices/classrooms";

/** 我刪除過的教室，可以還原。沒有就整段不出現。帳號頁和「建立教室」頁共用。 */
const ArchivedClassrooms = () => {
  const router = useRouter();
  const { data } = useGetArchivedClassroomsQuery();
  const [restore, { isLoading }] = useRestoreClassroomMutation();
  const [target, setTarget] = useState<ArchivedClassroom | null>(null);
  if (!data || data.length === 0) return null;

  const handleRestore = async () => {
    if (!target) return;
    try {
      await restore({ id: target.id }).unwrap();
      toast.success(`「${target.name}」還原了`);
      setTarget(null);
      router.push("/today");
    } catch {
      toast.error("還原失敗，請稍後再試");
    }
  };

  return (
    <section aria-labelledby="archived-classrooms" className="mt-7">
      <h2 id="archived-classrooms" className="mb-1 text-[13px] font-semibold text-ink-3">
        刪除過的教室
      </h2>
      <ul className="divide-y divide-line border-y border-line">
        {data.map((classroom) => (
          <li key={classroom.id} className="flex min-h-14 items-center gap-3 py-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] text-ink">{classroom.name}</span>
              <span className="text-[13px] tabular-nums text-ink-3">
                {format(new Date(classroom.deletedAt), "yyyy/M/d")} 刪除 · {classroom.students} 位學生
              </span>
            </span>
            <Button variant="secondary" size="sm" aria-label={`還原 ${classroom.name}`} onClick={() => setTarget(classroom)}>
              還原
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        title="還原教室"
        message={`「${target?.name ?? ""}」的學生、課程、課卡和團隊成員都會回來。門口的簽到 QR 已經作廢，還原後要重新印一張。`}
        confirmLabel="還原"
        isLoading={isLoading}
        onConfirm={handleRestore}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
};

export default ArchivedClassrooms;
