import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import Drawer from "@/components/Drawer";
import {
  useDeleteClassroomMutation,
  useGetClassroomQuery,
  useGetClassroomsQuery,
  useLeaveClassroomMutation,
} from "@/store/slices/classrooms";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel, fieldControlClass } from "@/components/Field";
import { cn } from "@/lib/utils";

/**
 * The two ways out of a classroom, kept together at the bottom of the team page
 * and behind a confirmation each.
 *
 * Which one you get is decided by role: any other member leaves, the owner deletes.
 * An owner can't leave — the classroom would be left without one — so they see
 * only the delete action.
 */
// A fixed word instead of the classroom name: names can hold curly quotes or
// invisible characters that copy-paste and keyboards don't reproduce.
const CONFIRM_TEXT = "刪除";

const DangerZone = ({ role }: { role: string }) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState("");
  const confirmInputId = useId();

  const { data, isLoading: isClassroomsLoading } = useGetClassroomsQuery();
  const classroom = data?.classrooms.find((c) => c.id === data.currentClassroomId);
  const isOwner = role === "owner";

  // Only the owner may read the counts, and only the delete dialog shows them.
  const { data: detail } = useGetClassroomQuery(
    { id: classroom?.id ?? 0 },
    { skip: !open || !isOwner || !classroom }
  );

  const [deleteClassroom, { isLoading: isDeleting }] = useDeleteClassroomMutation();
  const [leaveClassroom, { isLoading: isLeaving }] = useLeaveClassroomMutation();

  if (isClassroomsLoading) {
    return (
      <section className="mt-9 flex flex-col">
        <h2 className="mb-1 text-[17px] font-semibold text-ink">危險操作</h2>
        <div className="flex flex-wrap items-center gap-3 border-y border-line py-3 lg:gap-4">
          <div className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-9 w-24 shrink-0 rounded-lg" />
        </div>
      </section>
    );
  }
  if (!classroom) return null;

  const close = () => {
    setOpen(false);
    setConfirmName("");
    setError("");
  };

  const handleSubmit = async () => {
    setError("");
    try {
      const { nextClassroomId } = isOwner
        ? await deleteClassroom({ id: classroom.id }).unwrap()
        : await leaveClassroom({ id: classroom.id }).unwrap();

      close();
      // The server already re-issued the auth cookie for whichever classroom is
      // next; with none left the user has to create one before anything works.
      router.push(nextClassroomId ? "/today" : "/onboarding");
    } catch {
      setError("發生錯誤，請再試一次");
    }
  };

  return (
    <>
      <section className="mt-9 flex flex-col">
        <h2 className="mb-1 text-[17px] font-semibold text-ink">危險操作</h2>
        <div className="flex flex-wrap items-center gap-3 border-y border-line py-3 lg:gap-4">
          <div className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-0.5">
            <span className="text-[15px] font-medium text-ink">{isOwner ? "刪除教室" : "退出教室"}</span>
            <span className="text-[13px] leading-relaxed text-ink-3">
              {isOwner
                ? "整間教室會被封存：所有成員都看不到它，牆上的簽到 QR 也會失效。"
                : `你將失去 ${classroom.name} 的存取權，之後可以請管理員再邀請你回來。`}
            </span>
          </div>
          <Button
            type="button"
            variant="text"
            size="sm"
            onClick={() => setOpen(true)}
            className="-mr-2 shrink-0 text-danger-700 hover:bg-danger-50 hover:text-danger-700"
          >
            {isOwner ? "刪除教室…" : "退出…"}
          </Button>
        </div>
      </section>

      <Drawer
        title={isOwner ? "刪除教室" : "退出教室"}
        open={open}
        onClose={close}
        onSubmit={handleSubmit}
        isLoading={isDeleting || isLeaving}
        variant="danger"
        submitText={isOwner ? "刪除" : "退出"}
        // Typing the confirm word is the whole guardrail for an action that
        // takes the classroom away from every member at once.
        disabled={isOwner && confirmName.trim() !== CONFIRM_TEXT}
      >
        {isOwner ? (
          <>
            <p className="mb-3 text-sm text-ink-2">
              <span className="font-semibold text-ink">{classroom.name}</span>{" "}
              以及裡面的所有資料都會被封存：
            </p>
            <ul className="mb-4 space-y-1 rounded-xl bg-surface p-3 text-sm text-ink-2">
              <li>{detail?.counts.students ?? "—"} 位學生</li>
              <li>{detail?.counts.lessons ?? "—"} 堂課程</li>
              <li>{detail?.counts.studentCards ?? "—"} 張學生課卡</li>
            </ul>
            <div className="mb-2 flex flex-col gap-1.5">
              <FieldLabel htmlFor={confirmInputId}>
                請輸入「<span className="font-semibold">{CONFIRM_TEXT}</span>」以確認
              </FieldLabel>
              <input
                id={confirmInputId}
                className={cn(fieldControlClass(), "h-12")}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={CONFIRM_TEXT}
              />
            </div>
          </>
        ) : (
          <p className="text-sm text-ink-2">
            你將被移出{" "}
            <span className="font-semibold text-ink">{classroom.name}</span>
            ，並失去其中學生、課程與收入資料的存取權。
          </p>
        )}
        <div className="mt-2">
          <FieldError>{error}</FieldError>
        </div>
      </Drawer>
    </>
  );
};

export default DangerZone;
