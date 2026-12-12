import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ApiError } from "@/lib/apiError";
import { clientIp, hit } from "@/lib/rateLimit";
import { authenticateMcpToken } from "@/service/mcpTokens";
import { SERVER_INSTRUCTIONS, TOOLS, type ToolContext } from "./tools";

/**
 * AI 助手的 MCP 端點（Streamable HTTP，stateless）：每個 POST 是一個 JSON-RPC 訊息（或一批），
 * 直接回 application/json；沒有 session、沒有 SSE。GET／DELETE 回 405（規格允許）。
 * 身分是老師在「教室設定 → AI 助手」產生的個人連結（`Authorization: Bearer` 或網址裡）。
 */

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "googoocard", title: "Googoocard 課表", version: "1.0.0" };

type JsonRpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string } };

const rpcError = (id: JsonRpcRequest["id"], code: number, message: string): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

/** Errors a teacher (via the model) can act on, as one readable line. */
function toolErrorText(err: unknown): string {
  if (err instanceof ZodError) {
    return `參數不對：${err.issues.map((i) => `${i.path.join(".") || "(root)"}：${i.message}`).join("；")}`;
  }
  if (err instanceof ApiError) return err.message;
  console.error("[mcp] tool error", err);
  return "伺服器發生錯誤，請稍後再試";
}

async function handleMessage(ctx: ToolContext, msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNotification ? null : rpcError(msg?.id, -32600, "Invalid Request");
  }
  if (isNotification) return null; // notifications/initialized, cancelled… nothing to do

  switch (msg.method) {
    case "initialize": {
      const requested = String(msg.params?.protocolVersion ?? "");
      return {
        jsonrpc: "2.0",
        id: msg.id!,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id: msg.id!, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id: msg.id!,
        result: {
          tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
            name,
            title,
            description,
            inputSchema,
            annotations: { title, ...annotations },
          })),
        },
      };
    case "tools/call": {
      const name = msg.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${String(name)}`);
      try {
        const result = await tool.run(ctx, msg.params?.arguments ?? {});
        // 寫入被拒（確認碼不符、過期、內容不再有效）時標成錯誤，AI 才不會當成已經改好。
        // 預覽的 ok:false 是正常結果（列出問題給老師看），不算錯誤。
        const failed = tool.name === "apply_schedule_changes" && (result as { ok?: boolean }).ok === false;
        return {
          jsonrpc: "2.0",
          id: msg.id!,
          result: {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            ...(failed ? { isError: true } : {}),
          },
        };
      } catch (err) {
        return {
          jsonrpc: "2.0",
          id: msg.id!,
          result: { content: [{ type: "text", text: toolErrorText(err) }], isError: true },
        };
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function handleMcpPost(request: Request, token: string | null): Promise<Response> {
  const limited = hit(`mcp:${clientIp(request)}`, { limit: 120, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(rpcError(null, -32000, "Too many requests"), {
      status: 429,
      headers: { "Retry-After": String(limited.retryAfter) },
    });
  }

  const auth = await authenticateMcpToken(token);
  if (!auth) {
    return NextResponse.json(rpcError(null, -32001, "這個連結無效或已撤銷，請到 Googoocard「教室設定 → AI 助手」重新產生"), {
      status: 401,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }

  const ctx: ToolContext = { classroomId: auth.classroomId, userId: auth.userId, role: auth.role };
  if (Array.isArray(body)) {
    const responses = (await Promise.all(body.map((m) => handleMessage(ctx, m as JsonRpcRequest)))).filter(
      (r): r is JsonRpcResponse => r !== null
    );
    return responses.length ? NextResponse.json(responses) : new Response(null, { status: 202 });
  }
  const response = await handleMessage(ctx, body as JsonRpcRequest);
  return response ? NextResponse.json(response) : new Response(null, { status: 202 });
}

export const methodNotAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });

export const bearerOf = (request: Request) => request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? null;
