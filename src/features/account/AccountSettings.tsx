import { useId, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import Drawer from "@/components/Drawer";
import {
  useDeleteAccountMutation,
  useGetMeQuery,
  useGetNotificationPreferencesQuery,
} from "@/store/slices/me";
import { NOTIFICATIONS_LINK } from "@/features/nav/navConfig";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel, fieldControlClass } from "@/components/Field";
import { cn } from "@/lib/utils";

// Typed, not just clicked: the account can't be brought back.
const CONFIRM_TEXT = "我確認要刪除";

const AccountSettings = () => {
  const { data: me, isLoading: isMeLoading } = useGetMeQuery();

  return (
    <div className="flex w-full max-w-[720px] flex-col gap-6 px-5 py-4 lg:px-8 lg:py-6">
      <h2 className="text-2xl font-bold text-neutral-900">帳號</h2>

      <section className="rounded-2xl border border-neutral-200 bg-white p-4">
        <h3 className="text-lg font-bold text-neutral-900">基本資料</h3>
        <dl className="mt-3 grid grid-cols-[4rem_1fr] gap-y-2 text-sm">
          <dt className="text-neutral-500">名稱</dt>
          <dd>{isMeLoading ? <Skeleton className="my-1 h-3.5 w-24" /> : me?.name}</dd>
          <dt className="text-neutral-500">Email</dt>
          <dd className="break-all">
            {isMeLoading ? <Skeleton className="my-1 h-3.5 w-48" /> : me?.email}
          </dd>
        </dl>
      </section>

      <NotificationsEntry />

      <DeleteAccount />

      <nav className="flex justify-center gap-4 text-sm text-neutral-500">
        <Link href="/privacy">隱私權政策</Link>
        <Link href="/terms">服務條款</Link>
      </nav>
    </div>
  );
};

/** 通知自己一頁（/account/notifications），這裡只留入口。 */
const NotificationsEntry = () => {
  const { data } = useGetNotificationPreferencesQuery();
  const onCount = data?.items.filter((item) => item.scope !== "OFF").length;
  return (
    <Link
      href={NOTIFICATIONS_LINK.href}
      className="flex min-h-14 items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 hover:bg-neutral-50"
    >
      <NOTIFICATIONS_LINK.icon className="size-5 text-ink-2" />
      <span className="flex-1 font-semibold text-ink">{NOTIFICATIONS_LINK.name}</span>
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
      <section className="rounded-2xl border border-danger-200 bg-white p-4">
        <div className="flex items-center gap-2 text-danger-700">
          <AlertTriangle className="h-4 w-4" />
          <h3 className="text-lg font-bold">刪除帳號</h3>
        </div>
        <p className="mt-1.5 text-sm text-neutral-600">
          刪除後無法復原，你會被移出所有教室。如果你是教室擁有者，要先把教室轉給其他成員或刪除教室。
        </p>
        <Button variant="dangerSecondary" onClick={() => setOpen(true)} className="mt-3 w-full">
          刪除帳號
        </Button>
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
