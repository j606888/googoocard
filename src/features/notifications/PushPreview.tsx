import KiwiLogo from "@/components/KiwiLogo";

/** 一則推播在手機上的樣子（範例，不是真的通知）。 */
const PushPreview = ({ title, body }: { title: string; body: string }) => (
  <div className="flex items-start gap-3 rounded-[18px] bg-white p-3.5 text-left shadow-[0_6px_20px_rgba(20,48,42,0.12)]">
    <div className="flex size-[38px] shrink-0 items-center justify-center rounded-[9px] bg-primary-900 text-white">
      <KiwiLogo className="h-[19px] w-6" />
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 text-[15px] font-semibold leading-snug text-ink">{title}</span>
        <span className="shrink-0 text-xs text-ink-3">現在</span>
      </div>
      <span className="text-sm leading-normal text-ink">{body}</span>
    </div>
  </div>
);

export default PushPreview;
