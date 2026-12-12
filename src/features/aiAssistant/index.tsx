"use client";

import { useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import Drawer from "@/components/Drawer";
import Field from "@/components/Field";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  useCreateMcpTokenMutation,
  useGetMcpTokensQuery,
  useRevokeMcpTokenMutation,
  type McpTokenSummary,
} from "@/store/slices/mcpTokens";

const linkOf = (token: string) => `${window.location.origin}/api/mcp/${token}`;

const STEPS = [
  "按下面「產生連結」，複製連結。",
  "打開 Claude（網頁或 App）→ 設定 → 連接器（Connectors）→ 新增自訂連接器（Add custom connector），名稱填「Googoocard」，網址貼上連結。",
  "在 Claude 的對話裡上傳這個月的課表海報，說「幫我把這張課表輸入 Googoocard」。",
  "Claude 會先列出要新增、刪除哪些東西給你看，你說「確認」之後才會寫進課表。",
];

/**
 * 教室設定 → AI 助手：產生／撤銷自己的 MCP 個人連結，附上在 Claude 裡怎麼接。
 * 連結只在產生當下看得到一次（DB 只存 hash）；權限＝這位老師本人在這間教室。
 */
export default function AiAssistant() {
  const { data: tokens, isLoading } = useGetMcpTokensQuery();
  const [createToken, { isLoading: creating }] = useCreateMcpTokenMutation();
  const [revokeToken, { isLoading: revoking }] = useRevokeMcpTokenMutation();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("我的 Claude");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevoking] = useState<McpTokenSummary | null>(null);

  const create = async () => {
    try {
      const result = await createToken({ name: name.trim() || "我的 Claude" }).unwrap();
      setNaming(false);
      setCreated(linkOf(result.token));
      setCopied(false);
    } catch {
      toast.error("產生失敗，請稍後再試");
    }
  };

  const copy = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(created);
    setCopied(true);
    toast.success("已複製連結");
  };

  const revoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeToken(revokeTarget.id).unwrap();
      toast.success("已撤銷，這個連結不能再用了");
      setRevoking(null);
    } catch {
      toast.error("撤銷失敗，請稍後再試");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-6 px-5 pb-10 pt-3 lg:mx-0 lg:px-12 lg:pt-9">
      <div>
        <h1 className="text-[26px] font-semibold text-ink">AI 助手</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-3">
          把 Googoocard 接到 Claude，丟一張課表海報給它，它就幫你把體驗課、練習、Party、停課和上課時段輸入課表。
          每一次寫入前都會先給你看、你確認了才會改。
        </p>
      </div>

      <ol className="flex flex-col gap-3">
        {STEPS.map((step, i) => (
          <li key={i} className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-100 text-[13px] font-semibold text-primary-900">
              {i + 1}
            </span>
            <span className="text-sm leading-relaxed text-ink-2">{step}</span>
          </li>
        ))}
      </ol>

      {created && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary-300 bg-primary-50 p-4">
          <p className="text-sm font-semibold text-ink">你的連結（只會顯示這一次）</p>
          <code className="break-all rounded-lg bg-white px-3 py-2 text-[13px] text-ink">{created}</code>
          <p className="text-[13px] leading-relaxed text-ink-3">
            拿到這個連結的人可以用你的身分改這間教室的課表——不要貼到群組。弄丟了就撤銷、再產生一個。
          </p>
          <Button onClick={copy} className="self-start">
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {copied ? "已複製" : "複製連結"}
          </Button>
        </div>
      )}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-ink">我的連結</h2>
          <Button size="sm" onClick={() => setNaming(true)}>
            <Link2 className="size-4" aria-hidden />
            產生連結
          </Button>
        </div>
        {isLoading ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : !tokens?.length ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-ink-3">
            還沒有連結。
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{t.name}</span>
                  <span className="block text-[13px] tabular-nums text-ink-3">
                    {t.tokenPrefix}… · 建立 {format(new Date(t.createdAt), "yyyy/M/d")}
                    {t.lastUsedAt ? ` · 最近使用 ${format(new Date(t.lastUsedAt), "M/d HH:mm")}` : " · 還沒用過"}
                  </span>
                </span>
                <Button size="sm" variant="text" className="text-danger-700" onClick={() => setRevoking(t)}>
                  撤銷
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Drawer
        title="產生 AI 助手連結"
        open={naming}
        onClose={() => setNaming(false)}
        onSubmit={create}
        submitText="產生連結"
        isLoading={creating}
      >
        <div className="pb-4">
          <Field
            label="名稱"
            hint="（自己認得就好）"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </Drawer>

      <ConfirmDialog
        open={revokeTarget !== null}
        title={`撤銷「${revokeTarget?.name ?? ""}」？`}
        message="用這個連結的 AI 助手會立刻不能再讀、改課表。"
        confirmLabel="撤銷"
        variant="danger"
        isLoading={revoking}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}
