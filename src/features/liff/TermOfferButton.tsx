"use client";

import { useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import { Button } from "@/components/ui/button";
import { notifyStudentAppChanged } from "@/lib/liffClient";
import { formatMoney } from "@/lib/money";

export type TermOffer = { lessonId: number; lessonName: string; price: number; sessions: number };

/** 開放線上報名的課：學生自己報整期。先報名、上課付錢，收款由老師確認。 */
export default function TermOfferButton({
  idToken,
  studentId,
  offer,
  onEnrolled,
}: {
  idToken: string;
  studentId: number;
  offer: TermOffer;
  onEnrolled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/liff/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ studentId, lessonId: offer.lessonId }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      toast.success("報名好了，上課時付給老師就可以");
      notifyStudentAppChanged();
      setOpen(false);
      onEnrolled();
    } catch (err) {
      console.error("[liff] enroll error", err);
      toast.error("沒有報名成功，請再試一次或問老師");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Button variant="secondary" size="sm" className="h-11 self-start" onClick={() => setOpen(true)}>
        報名整期 ${formatMoney(offer.price)} / {offer.sessions} 堂
      </Button>
      <Drawer
        open={open}
        title="報名整期"
        subtitle={offer.lessonName}
        onClose={() => setOpen(false)}
        onSubmit={submit}
        isLoading={saving}
        submitText="確定報名"
        secondaryText="取消"
      >
        <dl className="divide-y divide-line pb-4 text-[15px]">
          {[
            ["堂數", `${offer.sessions} 堂`],
            ["價錢", `$${formatMoney(offer.price)}`],
            ["付款", "上課時付給老師"],
            ["請假", "可以在課表上按，不退費"],
          ].map(([label, value]) => (
            <div key={label} className="flex min-h-12 items-center justify-between gap-3">
              <dt className="text-ink-2">{label}</dt>
              <dd className="font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </Drawer>
    </>
  );
}
