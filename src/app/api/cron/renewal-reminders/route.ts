import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { cronAuthorized } from "@/lib/cronAuth";
import { scanRenewalCandidates, sendRenewalReminders } from "@/service/renewalReminder";

export const maxDuration = 60;

/**
 * 續卡提醒推播的排程進入點，vercel.json 的 schedules 每天台北 10:00 打一次。
 *
 * **GET，不是 POST**：path 型排程只會對目標路徑發 GET request。
 * Vercel 設了 `CRON_SECRET` 就會自動帶上 `Authorization: Bearer <secret>`。
 *
 * `?dryRun=1` 只回名單、不推播也不寫紀錄——開一間教室或改判定前先用它確認名單。
 * 回 `candidates`（會推的）和 `inactive`（卡用完但太久沒來、這輪不推的）。
 * `?dryRun=1&classroomIds=3,8` 看還沒加進 `RENEWAL_REMINDER_CLASSROOM_IDS` 的教室
 * 「開了會推給誰」；`classroomIds` 只在 dryRun 有效，實跑永遠只看環境變數。
 */
export const GET = publicApiRoute(async ({ request }) => {
  if (!cronAuthorized(request)) {
    throw new ApiError(401, "UNAUTHORIZED");
  }

  const now = new Date();
  const params = new URL(request.url).searchParams;
  const dryRun = params.get("dryRun") === "1";

  if (dryRun) {
    const override = params.get("classroomIds");
    const classroomIds = override
      ?.split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const { candidates, inactive } = await scanRenewalCandidates(now, override === null ? {} : { classroomIds });
    console.log(`[cron] renewal-reminders dry run: ${candidates.length} candidate(s), ${inactive.length} inactive`);
    return { dryRun: true, scanned: candidates.length, candidates, inactive };
  }

  const result = await sendRenewalReminders(now);
  console.log(
    `[cron] renewal-reminders: scanned=${result.scanned} sent=${result.sent} failed=${result.failed} viaApp=${result.viaApp}`,
  );
  return result;
});
