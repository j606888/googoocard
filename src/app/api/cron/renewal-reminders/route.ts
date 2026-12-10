import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { cronAuthorized } from "@/lib/cronAuth";
import { collectRenewalCandidates, sendRenewalReminders } from "@/service/renewalReminder";

export const maxDuration = 60;

/**
 * 續卡提醒推播的排程進入點（見 vercel.ts 的 crons）。
 *
 * **GET，不是 POST**：Vercel Cron Jobs 只會對目標路徑發 GET request。
 * Vercel 設了 `CRON_SECRET` 就會自動帶上 `Authorization: Bearer <secret>`。
 *
 * `?dryRun=1` 只回名單、不推播也不寫紀錄——上 production 前先用它確認名單。
 */
export const GET = publicApiRoute(async ({ request }) => {
  if (!cronAuthorized(request)) {
    throw new ApiError(401, "UNAUTHORIZED");
  }

  const now = new Date();
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";

  if (dryRun) {
    const candidates = await collectRenewalCandidates(now);
    console.log(`[cron] renewal-reminders dry run: ${candidates.length} candidate(s)`);
    return { dryRun: true, scanned: candidates.length, candidates };
  }

  const result = await sendRenewalReminders(now);
  console.log(
    `[cron] renewal-reminders: scanned=${result.scanned} sent=${result.sent} failed=${result.failed}`,
  );
  return result;
});
