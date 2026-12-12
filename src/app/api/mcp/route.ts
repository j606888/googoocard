import { bearerOf, handleMcpPost, methodNotAllowed } from "@/mcp/server";

// AI 助手（MCP）：給會設 header 的客戶端（Claude Code、Claude Desktop 設定檔）— `Authorization: Bearer gct_…`。
// 一般老師用 /api/mcp/<連結>，貼到 Claude 的自訂連接器就好。見 src/mcp/server.ts。
export const POST = (request: Request) => handleMcpPost(request, bearerOf(request));
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
