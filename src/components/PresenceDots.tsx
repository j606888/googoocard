import { cn } from "@/lib/utils";

/**
 * 最近幾堂有沒有來的小圓點（舊→新）：實心＝有來、空心＝沒來。不用紅色——用卡上課的人
 * 想來再來，沒來不是錯（整期學生的曠課另外標）。資料用 `recentPresence()`
 * （src/domains/attendance/rosterInsights.ts）。點名列、學生分頁共用。
 */
const PresenceDots = ({
  presence,
  className,
}: {
  presence: boolean[];
  className?: string;
}) => {
  if (presence.length === 0) return null;
  const came = presence.filter(Boolean).length;
  return (
    <span
      role="img"
      aria-label={`最近 ${presence.length} 堂來了 ${came} 堂`}
      className={cn("flex shrink-0 items-center gap-[3px]", className)}
    >
      {presence.map((attended, index) => (
        <span
          key={index}
          className={cn(
            "size-[7px] rounded-full",
            attended ? "bg-primary-600" : "border-[1.5px] border-neutral-300"
          )}
        />
      ))}
    </span>
  );
};

export default PresenceDots;
