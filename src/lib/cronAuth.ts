import crypto from "crypto";

/**
 * Constant-time compare of the `Authorization: Bearer <CRON_SECRET>` header
 * (Vercel Schedules／Cron Jobs 會自動帶上).
 *
 * `CRON_SECRET` is read **inside** the call, not at module scope: a
 * module-scope read would force a placeholder into CI's env just to build
 * (see the `JWT_SECRET` note in .github/workflows/ci.yml).
 *
 * Unset secret → refuse. `/api` is public in src/middleware.ts, so this check is
 * the only thing standing between the internet and a batch of pushes.
 */
export function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) {
    console.warn("[cron] CRON_SECRET not set; refusing");
    return false;
  }
  const a = Buffer.from(request.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
