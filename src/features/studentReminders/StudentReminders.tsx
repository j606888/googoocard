"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import EmptyState from "@/components/EmptyState";
import InfoTip from "@/components/InfoTip";
import Select from "@/components/Select";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsAdmin, useMyRole } from "@/hooks/useIsAdmin";
import { ToggleSwitch } from "@/features/lessons/newLesson/groupedFields";
import {
  useGetReminderOverviewQuery,
  useUpdateReminderSettingsMutation,
  type ReminderRecipient,
  type ReminderSettings,
} from "@/store/slices/classroomReminders";

const COOLDOWN_OPTIONS = [7, 14, 30];
const BEFORE_OPTIONS = [3, 7, 14, 30];

/**
 * 教室設定 → 學生提醒：續卡、課卡到期兩種推播的開關（預設都關）。每一種下面直接列出
 * 「現在會發給誰」，開之前就看得到。有裝 App 的走 App，沒裝的才走 LINE。
 */
export default function StudentReminders() {
  const role = useMyRole();
  const isAdmin = useIsAdmin();
  const { data, isLoading, isError } = useGetReminderOverviewQuery(undefined, { skip: !isAdmin });
  const [update] = useUpdateReminderSettingsMutation();

  const save = async (patch: Partial<ReminderSettings>) => {
    try {
      await update(patch).unwrap();
    } catch {
      toast.error("沒有存成功，請再試一次");
    }
  };

  return (
    <div className="flex w-full flex-col px-5 pb-10 pt-3 lg:max-w-[720px] lg:px-12 lg:pt-9">
      <h1 className="flex items-center gap-1 text-[26px] font-semibold leading-9 text-ink">
        學生提醒
        <InfoTip label="學生提醒說明">
          每天早上 10 點發。學生有裝 App 就發到 App，沒裝才發 LINE（會用到 LINE 官方帳號的免費則數）。
        </InfoTip>
      </h1>

      {role && !isAdmin ? (
        <EmptyState kind="page" pose="side" title="只有管理員可以改學生提醒" />
      ) : isError ? (
        <EmptyState kind="page" pose="confused" title="讀不到設定" description="重新整理再試一次。" />
      ) : isLoading || !data ? (
        <div className="mt-6 flex flex-col gap-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <>
          <Reminder
            title="續卡提醒"
            description="課卡用完、30 天內有來上課的學生，提醒一次可以續卡。"
            checked={data.settings.renewalReminderEnabled}
            onChange={(on) => save({ renewalReminderEnabled: on })}
            recipients={data.renewal}
          >
            <DaysRow
              label="同一位學生最多"
              value={data.settings.reminderCooldownDays}
              options={COOLDOWN_OPTIONS}
              format={(days) => `${days} 天一次`}
              onChange={(days) => save({ reminderCooldownDays: days })}
            />
          </Reminder>

          <Reminder
            title="到期提醒"
            description="課卡快到使用期限、還有堂數的學生，每張卡提醒一次。"
            checked={data.settings.expiryReminderEnabled}
            onChange={(on) => save({ expiryReminderEnabled: on })}
            recipients={data.expiry}
            note={
              data.limitedCards === 0 ? (
                <Link href="/cards" className="flex min-h-12 items-center gap-2 py-2 text-[15px] text-ink-2">
                  <span className="flex-1">目前的課卡都不限期，先到課卡設定使用期限</span>
                  <ChevronRight aria-hidden className="size-4 text-ink-3" />
                </Link>
              ) : undefined
            }
          >
            <DaysRow
              label="什麼時候提醒"
              value={data.settings.expiryReminderDays}
              options={BEFORE_OPTIONS}
              format={(days) => `到期前 ${days} 天`}
              onChange={(days) => save({ expiryReminderDays: days })}
            />
          </Reminder>
        </>
      )}
    </div>
  );
}

const Reminder = ({
  title,
  description,
  checked,
  onChange,
  recipients,
  note,
  children,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  recipients: ReminderRecipient[];
  note?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section className="mt-7">
    <div className="flex items-center gap-4 pb-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-[13px] leading-relaxed text-ink-3">{description}</p>
      </div>
      <ToggleSwitch checked={checked} onChange={onChange} label={title} />
    </div>
    <div className="divide-y divide-line border-y border-line">
      {children}
      {note ?? <Recipients on={checked} recipients={recipients} />}
    </div>
  </section>
);

const DaysRow = ({
  label,
  value,
  options,
  format,
  onChange,
}: {
  label: string;
  value: number;
  options: number[];
  format: (days: number) => string;
  onChange: (days: number) => void;
}) => (
  <div className="flex min-h-12 items-center gap-3 py-1.5">
    <span className="flex-1 text-[15px] text-ink">{label}</span>
    <Select
      size="plain"
      className="w-auto"
      aria-label={label}
      value={String(value)}
      onChange={(next) => onChange(Number(next))}
      options={[...new Set([...options, value])].sort((a, b) => a - b).map((d) => ({ value: String(d), label: format(d) }))}
    />
  </div>
);

/** 名單預設收著，只寫人數。 */
const Recipients = ({ on, recipients }: { on: boolean; recipients: ReminderRecipient[] }) => {
  const [open, setOpen] = useState(false);
  const lineCount = recipients.filter((r) => r.channel === "line").length;
  if (recipients.length === 0) {
    return <p className="flex min-h-12 items-center text-[15px] text-ink-3">現在沒有人要提醒</p>;
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
      >
        <span className="flex-1 text-[15px] text-ink">
          {on ? "下次會提醒" : "現在開的話會提醒"} {recipients.length} 人
        </span>
        {lineCount > 0 && <span className="text-[13px] text-ink-3">用掉 {lineCount} 則 LINE</span>}
        <ChevronRight aria-hidden className={`size-4 text-ink-3 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="pb-2">
          {recipients.map((r) => (
            <li key={r.studentId}>
              <Link
                href={`/students/${r.studentId}`}
                className="-mx-3 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-primary-50"
              >
                <span className="shrink-0 font-medium text-ink">{r.name}</span>
                <span className="min-w-0 flex-1 truncate text-ink-3">{r.detail}</span>
                <span className="shrink-0 text-[13px] text-ink-3">{r.channel === "app" ? "App" : "LINE"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
