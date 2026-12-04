"use client";

import ConfirmDialog from "@/components/ConfirmDialog";
import ResponsiveDialog, { ResponsiveDialogTitle } from "@/components/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import type { LessonDeletionCheck } from "@/service/lessonDeletion";

/** 「刪除課程」按下去之後：能刪就確認（寫明會一起刪掉什麼），不能刪就說要先處理什麼。 */
const DeleteLessonDialog = ({
  check,
  open,
  isDeleting,
  onConfirm,
  onClose,
}: {
  check: LessonDeletionCheck | undefined;
  open: boolean;
  isDeleting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) => {
  if (!check) return null;

  if (check.canDelete) {
    const extras = [
      check.periodCount > 0 ? `${check.periodCount} 堂時段` : "",
      check.bookedStudentCount > 0 ? `${check.bookedStudentCount} 人的「預計會來」` : "",
    ].filter(Boolean);
    return (
      <ConfirmDialog
        open={open}
        title="刪除這門課程？"
        message={`${extras.length > 0 ? `會一併刪除 ${extras.join("和 ")}。` : ""}刪除後無法復原。`}
        confirmLabel="刪除"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={onConfirm}
        onCancel={onClose}
      />
    );
  }

  // 順序就是要做的順序：整期報名有出席時取消不了，所以先處理點名。
  const steps = [
    check.checkedInPeriodCount > 0
      ? `${check.checkedInPeriodCount} 堂已有人簽到、還沒點名：先完成點名，再重置`
      : "",
    check.takenPeriodCount > 0 ? `${check.takenPeriodCount} 堂已點名：到時段的 ⋯ 選「重置」` : "",
    check.enrollmentCount > 0 ? `${check.enrollmentCount} 人報了整期：先取消報名` : "",
  ].filter(Boolean);

  return (
    <ResponsiveDialog open={open} onClose={onClose} className="min-h-0 max-w-sm p-6">
      <ResponsiveDialogTitle className="mb-1.5 text-lg font-bold text-neutral-900">
        這門課還不能刪除
      </ResponsiveDialogTitle>
      <p className="text-sm text-neutral-600">需要先清空課程內容：</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-800">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      <p className="mt-3 mb-6 text-sm text-neutral-600">只是不再開課的話，用「結束課程」就好，紀錄會保留。</p>
      <div className="flex justify-end">
        <Button onClick={onClose}>知道了</Button>
      </div>
    </ResponsiveDialog>
  );
};

export default DeleteLessonDialog;
