import { useId, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import Drawer from "@/components/Drawer";
import {
  useDeleteAccountMutation,
  useGetMeQuery,
  useGetNotificationPreferencesQuery,
} from "@/store/slices/me";
import { NOTIFICATIONS_LINK } from "@/features/nav/navConfig";
import ArchivedClassrooms from "./ArchivedClassrooms";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel, fieldControlClass } from "@/components/Field";
import { cn } from "@/lib/utils";

// Typed, not just clicked: the account can't be brought back.
const CONFIRM_TEXT = "我確認要刪除";

const AccountSettings = () => {
  const { data: me, isLoading: isMeLoading } = useGetMeQuery();

  return (
    // 外框和標題跟其他設定頁（舞種、分部）同一套；不用有框的卡片，分組之間用細線。
    <div className="flex w-full flex-col px-5 pb-10 pt-3 lg:max-w-[720px] lg:px-12 lg:pt-9">
      <h1 className="text-[26px] font-semibold leading-9 text-ink">帳號</h1>

      <section aria-labelledby="account-profile" className="mt-5">
        <h2 id="account-profile" className={GROUP_HEADING}>
          基本資料
        </h2>
        <dl className="divide-y divide-line border-y border-line text-[15px]">
          <div className={ROW}>
            <dt className="w-16 shrink-0 text-ink-2">名稱</dt>
            <dd className="min-w-0 flex-1 text-ink">
              {isMeLoading ? <Skeleton className="h-4 w-24" /> : me?.name}
            </dd>
          </div>
          <div className={ROW}>
            <dt className="w-16 shrink-0 text-ink-2">Email</dt>
            <dd className="min-w-0 flex-1 break-all text-ink">
              {isMeLoading ? <Skeleton className="h-4 w-48" /> : me?.email}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="account-settings" className="mt-7">
        <h2 id="account-settings" className={GROUP_HEADING}>
          設定
        </h2>
        <div className="border-y border-line">
          <NotificationsEntry />
        </div>
      </section>

      <ArchivedClassrooms />

      <DeleteAccount />

      <nav className="mt-8 flex gap-4 text-sm text-ink-3">
        <Link href="/privacy">隱私權政策</Link>
        <Link href="/terms">服務條款</Link>
      </nav>
    </div>
  );
};

const GROUP_HEADING = "mb-1 text-[13px] font-semibold text-ink-3";
const ROW = "flex min-h-13 items-center gap-3 py-2";

/** 通知自己一頁（/account/notifications），這裡只留入口。 */
const NotificationsEntry = () => {
  const { data } = useGetNotificationPreferencesQuery();
  const onCount = data?.items.filter((item) => item.scope !== "OFF").length;
  return (
    <Link
      href={NOTIFICATIONS_LINK.href}
      className="-mx-3 flex min-h-13 items-center gap-3 rounded-xl px-3 text-[15px] hover:bg-primary-50"
    >
      <NOTIFICATIONS_LINK.icon className="size-5 text-ink-2" />
      <span className="flex-1 text-ink">{NOTIFICATIONS_LINK.name}</span>
      {onCount !== undefined && <span className="text-sm text-ink-3">開 {onCount} 種</span>}
      <ChevronRight className="size-4 text-ink-3" />
    </Link>
  );
};

type OwnedClassroom = { id: number; name: string };

const DeleteAccount = () => {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState("");
  const [ownedClassrooms, setOwnedClassrooms] = useState<OwnedClassroom[]>([]);
  const [deleteAccount, { isLoading }] = useDeleteAccountMutation();
  const confirmInputId = useId();

  const close = () => {
    setOpen(false);
    setConfirmText("");
    setError("");
    setOwnedClassrooms([]);
  };

  const handleSubmit = async () => {
    setError("");
    setOwnedClassrooms([]);
    try {
      await deleteAccount().unwrap();
      // Hard navigation drops the RTK Query cache along with the session.
      window.location.href = "/login";
    } catch (e) {
      const data = (e as { data?: { code?: string; classrooms?: OwnedClassroom[] } }).data;
      if (data?.code === "OWNS_CLASSROOMS") {
        setOwnedClassrooms(data.classrooms ?? []);
      } else {
        setError("刪除失敗，請稍後再試。");
      }
    }
  };

  return (
    <>
      <section aria-labelledby="account-delete" className="mt-7">
        <h2 id="account-delete" className={GROUP_HEADING}>
          刪除帳號
        </h2>
        <div className="flex flex-col gap-3 border-y border-line py-3 lg:flex-row lg:items-center lg:gap-6">
          <p className="flex-1 text-sm text-ink-2">
            刪除後無法復原，你會被移出所有教室。如果你是教室擁有者，要先把教室轉給其他成員或刪除教室。
          </p>
          <Button variant="dangerSecondary" onClick={() => setOpen(true)} className="shrink-0 self-start lg:self-center">
            刪除帳號
          </Button>
        </div>
      </section>

      <Drawer
        title="刪除帳號"
        open={open}
        onClose={close}
        onSubmit={handleSubmit}
        isLoading={isLoading}
        variant="danger"
        submitText="刪除"
        disabled={confirmText.trim() !== CONFIRM_TEXT}
      >
        <p className="mb-3 text-sm text-neutral-600">
          你的名稱、Email 與 LINE 綁定都會清除，所有教室都會把你移出，之後無法再用這個帳號登入。
          教室裡的學生、課卡與收入紀錄不受影響。
        </p>
        <div className="mb-2 flex flex-col gap-1.5">
          <FieldLabel htmlFor={confirmInputId}>
            請輸入 <span className="font-semibold">{CONFIRM_TEXT}</span> 以確認
          </FieldLabel>
          <input
            id={confirmInputId}
            className={cn(fieldControlClass(), "h-12")}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={CONFIRM_TEXT}
          />
        </div>
        {ownedClassrooms.length > 0 && (
          <div className="mt-2 rounded-xl bg-warning-100 p-3 text-sm text-warning-950">
            <p>你還是這些教室的擁有者，請先到「團隊」把教室轉給其他成員，或刪除教室：</p>
            <ul className="mt-1 list-disc pl-5">
              {ownedClassrooms.map((c) => (
                <li key={c.id}>{c.name}</li>
              ))}
            </ul>
            <Link href="/teams" className="mt-2 inline-block font-semibold underline">
              前往團隊
            </Link>
          </div>
        )}
        <div className="mt-2">
          <FieldError>{error}</FieldError>
        </div>
      </Drawer>
    </>
  );
};

export default AccountSettings;
