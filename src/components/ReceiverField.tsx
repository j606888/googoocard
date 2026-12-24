"use client";

import { useId } from "react";
import Select from "./Select";
import SegmentedTabs from "./SegmentedTabs";
import { FieldLabel } from "./Field";
import { useGetMeQuery } from "@/store/slices/me";
import { useGetMembershipsQuery } from "@/store/slices/memberships";

/** 成員不多就一排按鈕直接點；再多才收進下拉。 */
const BUTTONS_MAX = 3;

/** 選「錢在誰手上」要的東西：可以選誰、目前是誰（沒選過 = 自己）。 */
export const useReceivers = () => {
  const { data: me } = useGetMeQuery();
  const { data: memberships } = useGetMembershipsQuery();
  return {
    myId: me?.id ?? null,
    options: (memberships ?? []).map((m) => ({
      value: m.userId,
      label: m.userId === me?.id ? `我（${m.user.name}）` : m.user.name,
    })),
  };
};

/**
 * 「錢在誰手上」（收款人）。每個當場收錢的表單都放這一個；`value` null = 自己。
 * 教室只有一個人時不顯示——沒有別人可以選。
 */
export default function ReceiverField({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (userId: number) => void;
}) {
  const id = useId();
  const { myId, options } = useReceivers();
  if (options.length <= 1) return null;
  const current = value ?? myId;
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel htmlFor={options.length > BUTTONS_MAX ? id : undefined}>錢在誰手上</FieldLabel>
      {options.length <= BUTTONS_MAX ? (
        <SegmentedTabs
          ariaLabel="錢在誰手上"
          options={options.map((o) => ({ value: String(o.value), label: o.label }))}
          value={String(current ?? "")}
          onChange={(next) => onChange(Number(next))}
          fill
        />
      ) : (
        <Select id={id} value={current ?? undefined} onChange={onChange} options={options} />
      )}
    </div>
  );
}
