"use client";

import { useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import RoundCheckbox from "@/components/RoundCheckbox";
import { AvatarImg } from "@/components/StudentAvatar";
import { formatMoney } from "@/lib/money";
import { type EnrollmentRoster, useRenewEnrollmentsMutation } from "@/store/slices/lessons";

/**
 * 一鍵續報：上一期報整期的人列出來（預設全勾），拿掉不續的，一次登記到這一期。
 * 都先記成還沒收錢——收到再一個一個確認。
 */
const RenewDrawer = ({
  lessonId,
  rows,
  onClose,
}: {
  lessonId: number;
  rows: EnrollmentRoster["renewable"];
  onClose: () => void;
}) => {
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [renew, { isLoading }] = useRenewEnrollmentsMutation();
  const picked = rows.filter((r) => !skipped.has(r.student.id));

  const submit = async () => {
    try {
      const { count } = await renew({ id: lessonId, studentIds: picked.map((r) => r.student.id) }).unwrap();
      toast.success(`${count} 人續報好了，收到錢再確認`);
      onClose();
    } catch {
      toast.error("沒有全部登記成功，名單更新後再試一次");
    }
  };

  return (
    <Drawer
      open
      title="上一期的人續報"
      subtitle="先記成還沒收錢"
      onClose={onClose}
      onSubmit={submit}
      isLoading={isLoading}
      disabled={picked.length === 0}
      submitText={`續報 ${picked.length} 人`}
      secondaryText="取消"
    >
      <ul className="-mx-1 divide-y divide-line pb-4">
        {rows.map(({ student, price }) => {
          const checked = !skipped.has(student.id);
          return (
            <li key={student.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() =>
                  setSkipped((prev) => {
                    const next = new Set(prev);
                    if (checked) next.add(student.id);
                    else next.delete(student.id);
                    return next;
                  })
                }
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg px-1 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
              >
                <AvatarImg src={student.avatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink">{student.name}</span>
                <span className="text-[15px] tabular-nums text-ink-2">${formatMoney(price)}</span>
                <RoundCheckbox isChecked={checked} className="size-6 shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
};

export default RenewDrawer;
