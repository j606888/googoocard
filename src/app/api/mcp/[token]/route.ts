import { handleMcpPost, methodNotAllowed } from "@/mcp/server";

// AI 助手（MCP）的個人連結：網址本身就是金鑰，貼到 Claude「新增自訂連接器」就能用。
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handleMcpPost(request, (await params).token);
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
