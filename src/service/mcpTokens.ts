import crypto from "crypto";
import prisma from "@/lib/prisma";
import { findMembership } from "@/lib/authz";
import { notFound } from "@/lib/apiError";

/**
 * AI 助手（MCP）的個人連結。明碼 `gct_<43 字>` 只在建立時回一次，DB 只存 sha256。
 * 驗證時每次重查 membership——跟 decodeAuthToken 一樣，被移出教室或教室刪掉就立刻失效。
 */

const PREFIX = "gct_";
const TOKEN_PATTERN = /^gct_[A-Za-z0-9_-]{43}$/;
/** Don't write lastUsedAt on every call — once per this window is enough to show「最近使用」. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const hashMcpToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export type McpTokenSummary = {
  id: number;
  name: string;
  tokenPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
};

const summarySelect = { id: true, name: true, tokenPrefix: true, createdAt: true, lastUsedAt: true } as const;

export async function createMcpToken(userId: number, classroomId: number, name: string) {
  const token = PREFIX + crypto.randomBytes(32).toString("base64url");
  const row = await prisma.mcpToken.create({
    data: { userId, classroomId, name, tokenHash: hashMcpToken(token), tokenPrefix: token.slice(0, 8) },
    select: summarySelect,
  });
  return { ...row, token };
}

/** The caller's own live links in this classroom. */
export function listMcpTokens(userId: number, classroomId: number): Promise<McpTokenSummary[]> {
  return prisma.mcpToken.findMany({
    where: { userId, classroomId, revokedAt: null },
    select: summarySelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function revokeMcpToken(id: number, userId: number, classroomId: number) {
  const { count } = await prisma.mcpToken.updateMany({
    where: { id, userId, classroomId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) throw notFound("Connection");
}

export type McpAuth = { tokenId: number; userId: number; classroomId: number; role: string };

/** null = unknown, revoked, or no longer a member of that classroom. */
export async function authenticateMcpToken(token: string | null | undefined): Promise<McpAuth | null> {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const row = await prisma.mcpToken.findUnique({ where: { tokenHash: hashMcpToken(token) } });
  if (!row || row.revokedAt) return null;
  const membership = await findMembership(row.userId, row.classroomId);
  if (!membership) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.mcpToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  }
  return { tokenId: row.id, userId: row.userId, classroomId: row.classroomId, role: membership.role };
}
