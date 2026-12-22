import { z } from "zod";
import { SPLIT_BASES, type RevenueSplit } from "@/lib/revenueSplit";

/**
 * API 收每堂分潤（Lesson.revenueSplit）用的 zod schema。只給伺服器用——
 * 畫面讀資料走 `parseRevenueSplit()`（src/lib/revenueSplit.ts），規則相同。
 */
const step = z
  .object({
    label: z.string().trim().min(1).max(20),
    teacherId: z.number().int().positive().nullable().default(null),
    basis: z.enum(SPLIT_BASES),
    num: z.number().int().min(0).max(1000).nullable().default(null),
    den: z.number().int().min(1).max(1000).nullable().default(null),
    amount: z.number().int().min(0).max(10_000_000).nullable().default(null),
  })
  .refine((s) => (s.basis === "fixed" ? s.amount !== null : s.num !== null && s.den !== null && s.num <= s.den), {
    message: "INVALID_SPLIT_STEP",
  });

export const revenueSplitSchema = z.object({
  steps: z.array(step).max(12),
  remainderLabel: z.string().trim().min(1).max(20),
});

// 兩邊的型別要一直對得上：任何一邊改了欄位，這兩行就編譯不過。
export const schemaToType = (v: z.infer<typeof revenueSplitSchema>): RevenueSplit => v;
export const typeToSchema = (v: RevenueSplit): z.infer<typeof revenueSplitSchema> => v;
