"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { LineInviteStudent, useMarkLineInviteSentMutation } from "@/store/slices/students";

/**
 * 「複製 LINE 邀請」：邀請清單頁和學生名單的「要追的」共用同一套。
 * 先同步寫剪貼簿（iOS Safari 在 await 之後寫會被擋），成功才記「已邀請」。
 */
export const useCopyLineInvite = () => {
  const [markSent] = useMarkLineInviteSentMutation();

  return useCallback(
    (student: Pick<LineInviteStudent, "id" | "name" | "inviteMessage">, onCopied?: () => void) => {
      if (!student.inviteMessage) return;
      navigator.clipboard.writeText(student.inviteMessage).then(
        () => {
          toast.success(`已複製 ${student.name} 的邀請，貼到 LINE 傳給他`);
          onCopied?.();
          markSent({ id: student.id }).catch(() => {});
        },
        () => toast.error("無法複製，請稍後再試")
      );
    },
    [markSent]
  );
};
