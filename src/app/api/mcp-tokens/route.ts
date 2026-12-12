import { z } from "zod";
import { apiRoute, parseBody } from "@/lib/apiRoute";
import { createMcpToken, listMcpTokens } from "@/service/mcpTokens";

// 教室設定 → AI 助手：自己在這間教室的連結。明碼只在 POST 回一次。
export const GET = apiRoute(async ({ userId, classroomId }) => ({
  tokens: await listMcpTokens(userId, classroomId),
}));

const createSchema = z.object({ name: z.string().trim().min(1, "取個名字").max(40) });

export const POST = apiRoute(async ({ request, userId, classroomId }) => {
  const { name } = await parseBody(request, createSchema);
  return createMcpToken(userId, classroomId, name);
});
