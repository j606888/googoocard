import { apiRoute, parseId } from "@/lib/apiRoute";
import { revokeMcpToken } from "@/service/mcpTokens";

export const DELETE = apiRoute<{ id: string }>(async ({ params, userId, classroomId }) => {
  await revokeMcpToken(parseId(params.id), userId, classroomId);
  return { success: true };
});
