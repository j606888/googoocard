import { Button } from "@/components/ui/button";
import type { useWebPush } from "@/hooks/useWebPush";
import PushPreview from "./PushPreview";

type WebPush = ReturnType<typeof useWebPush>;

/** 這個瀏覽器還收不到時，放在最上面：先看長什麼樣，再開。App 裡用原生推播，藏起來。 */
export const DevicePushOff = ({ status, busy, enable }: WebPush) => {
  if (status !== "off" && status !== "denied" && status !== "needs-install") return null;
  return (
    <section data-in-app="hide" className="flex flex-col gap-3.5 rounded-[20px] bg-primary-100 p-[18px]">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-lg font-bold text-ink">這個裝置還不會響</h2>
        <p className="text-sm text-ink-2">
          {status === "off" && "開啟後會收到像這樣的通知"}
          {status === "denied" && "通知被瀏覽器封鎖了，請到瀏覽器的網站設定打開"}
          {status === "needs-install" && "iPhone 要先把 Googoocard 加到主畫面，從主畫面打開後才能開啟通知"}
        </p>
      </div>
      <PushPreview title="還沒點名：Bachata 初階" body="19:30–21:00 已經下課，8 人自助簽到了" />
      {status === "off" && (
        <Button size="lg" onClick={enable} disabled={busy} className="w-full">
          開啟通知
        </Button>
      )}
    </section>
  );
};

export const DevicePushOn = ({ status, busy, disable }: WebPush) => {
  if (status !== "on") return null;
  return (
    <div data-in-app="hide" className="flex min-h-12 items-center gap-2.5 text-sm text-ink-2">
      <span className="size-2 rounded-full bg-primary-800" />
      <span className="flex-1">這個裝置會收到通知</span>
      <Button size="sm" variant="ghost" onClick={disable} disabled={busy}>
        關閉
      </Button>
    </div>
  );
};
