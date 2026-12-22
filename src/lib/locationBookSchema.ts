import { z } from "zod";
import type { LocationBookConfig } from "@/lib/locationBook";

/** 分部帳設定（Location.book）的 zod schema。只給伺服器用，zod 不進瀏覽器的包。 */
const dateKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

export const locationBookSchema = z.object({
  /** 錢在誰手上：這個人收的才算收入。 */
  ownerUserId: z.number().int().positive(),
  /** 從哪天起算（台北日期，含當天）。 */
  startDate: dateKey,
  /** 晚一點才算進來的課：lessonId → 起算日。沒列的課跟著 startDate。 */
  lessonStarts: z.record(z.string().regex(/^\d+$/), dateKey).default({}),
});

export const parseLocationBook = (value: unknown): LocationBookConfig | null => {
  const parsed = locationBookSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
