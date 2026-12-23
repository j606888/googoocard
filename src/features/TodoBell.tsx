import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Bell, ChevronRight } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import CardSerial from "@/components/CardSerial";
import SegmentedTabs from "@/components/SegmentedTabs";
import StatusTag from "@/components/StatusTag";
import { Button } from "@/components/ui/button";
import { useGetTodosQuery, type Todos, type TodoScope, type TodoStudent } from "@/store/slices/todos";
import { useGetClassroomsQuery } from "@/store/slices/classrooms";
import { isAdminRole } from "@/lib/roles";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";
import {
  useConfirmLineSelfClaimMutation,
  useUnbindStudentLineMutation,
} from "@/store/slices/students";
import { formatMoney } from "@/lib/money";
import { dropInLabel } from "@/lib/dropInOptions";
import { RENEWAL_EVENT, RENEWAL_STUDENTS_HREF, studentDetailHref } from "@/lib/studentNav";
import ConfirmPaymentDrawer, { type ConfirmPaymentTarget } from "@/features/students/ConfirmPaymentDrawer";
import { AvatarImg } from "@/components/StudentAvatar";

const BIND_CARDS_HREF = "/payments/bind-cards";

/** 未付款超過這麼多天就標紅。 */
const UNPAID_OVERDUE_DAYS = 7;

type Tab = "urgent" | "reminders";

const OPEN_EVENT = "googoocard:open-todos";

/**
 * Open the 待處理 popover from elsewhere on the page (the 今天 page's summary
 * row). Several bells can be mounted at once (sidebar + mobile header); only the
 * one that is actually on screen answers. Returns false when none did — inside
 * the iOS App the bell is hidden, and the caller hands over to the native list.
 */
export const openTodoBell = (detail: { scope?: TodoScope; tab?: Tab } = {}): boolean => {
  const event = new CustomEvent(OPEN_EVENT, { cancelable: true, detail });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

/**
 * 「待處理」（src/service/todos.ts），跟 App 的待處理分頁與推播 badge 同一份資料。
 * 分兩頁：
 *  - 要處理：點名沒課卡、未付款（課卡／單堂／整期）——紅色數字只算這兩類；未付的就地「確認收款」，
 *    沒課卡的去補卡頁（/payments/bind-cards），上面兩格點下去是補卡頁、收款頁（/payments）
 *  - 提醒：已經沒卡（近 7 天有來）、體驗後還沒買卡、可能重複、LINE 自助認領——只顯示灰點
 * 範圍：「我的課」（我教的＋我當小幫手的）或「全教室」，誰都能切；管理員預設全教室，
 * 老師與小幫手預設我的課。鈴鐺上的數字跟著目前的範圍。
 */
const TodoBell = ({
  className = "ml-auto",
  tone = "default",
}: {
  className?: string;
  /** `onPrimary`: sits on the green mobile app-bar (SubNavbar). */
  tone?: "default" | "onPrimary";
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("urgent");
  // 對話框掛在 Popover 外面：Popover 一被點到外面就會關掉，掛在裡面會連對話框一起卸載。
  const [payTarget, setPayTarget] = useState<ConfirmPaymentTarget | null>(null);
  const { data: classrooms } = useGetClassroomsQuery();
  const role = classrooms?.classrooms.find((c) => c.id === classrooms.currentClassroomId)?.role;
  // 沒動過切換就照角色；role 還沒載入時先不查，免得先抓全教室再換成我的課。
  const [pickedScope, setPickedScope] = useState<TodoScope | null>(null);
  const scope: TodoScope = pickedScope ?? (isAdminRole(role) ? "all" : "mine");
  const { data: todos, isLoading: todosLoading } = useGetTodosQuery(scope, {
    refetchOnFocus: true,
    skip: !role,
  });
  const isLoading = todosLoading || !role;

  // 加到主畫面的網站：圖示上的數字跟著「要處理」（推播來時 public/sw.js 也會設）。
  const urgentCount = todos?.urgentCount;
  useEffect(() => {
    if (urgentCount === undefined || !("setAppBadge" in navigator)) return;
    navigator.setAppBadge(urgentCount).catch(() => {});
  }, [urgentCount]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const hasUrgent = (urgentCount ?? 0) > 0;
  const hasReminders = (todos?.reminderCount ?? 0) > 0;
  useEffect(() => {
    const onOpen = (event: Event) => {
      // offsetParent is null while the bell is display:none (the other breakpoint's copy).
      if (!triggerRef.current?.offsetParent) return;
      event.preventDefault();
      const detail = (event as CustomEvent<{ scope?: TodoScope; tab?: Tab }>).detail ?? {};
      if (detail.scope) setPickedScope(detail.scope);
      setTab(detail.tab ?? (hasUrgent || !hasReminders ? "urgent" : "reminders"));
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [hasUrgent, hasReminders]);

  // 載入中先佔位，免得鈴鐺晚一拍才跳出來。
  if (isLoading) {
    return (
      <Skeleton
        data-in-app="hide"
        className={`${className} size-11 rounded-xl ${
          tone === "onPrimary" ? "bg-white/20" : ""
        }`}
      />
    );
  }

  if (!todos) return null;

  const handleOpenChange = (next: boolean) => {
    // 每次打開都從「要處理」開始；沒有要處理的才直接看提醒。
    if (next) setTab(todos.urgentCount > 0 || todos.reminderCount === 0 ? "urgent" : "reminders");
    setOpen(next);
  };
  const close = () => setOpen(false);

  const label =
    todos.urgentCount > 0
      ? `${todos.urgentCount} 件要處理`
      : todos.reminderCount > 0
        ? `${todos.reminderCount} 件提醒`
        : "待處理";

  return (
    <>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger
          ref={triggerRef}
          data-in-app="hide"
          className={`${className} size-11 rounded-xl flex items-center justify-center cursor-pointer ${
            tone === "onPrimary" ? "hover:bg-white/15" : "hover:bg-neutral-100"
          }`}
          aria-label={label}
          title={label}
        >
          <div className="flex items-center gap-2 relative">
            <Bell className={`w-6 h-6 ${tone === "onPrimary" ? "text-white" : "text-neutral-700"}`} />
            {todos.urgentCount > 0 ? (
              <span
                className={`absolute -right-2.5 -top-2 bg-danger-600 text-white text-[10px] font-semibold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center ring-2 ${
                  tone === "onPrimary" ? "ring-primary-900" : "ring-white"
                }`}
              >
                {todos.urgentCount}
              </span>
            ) : (
              todos.reminderCount > 0 && (
                <span
                  className={`absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ${
                    tone === "onPrimary" ? "bg-white ring-primary-900" : "bg-neutral-500 ring-white"
                  }`}
                />
              )
            )}
          </div>
        </PopoverTrigger>
        <PopoverContent className="mr-3 mt-2 w-[min(24rem,calc(100vw-1.5rem))] p-0">
          <div className="flex flex-col max-h-[min(560px,calc(100dvh-6rem))]">
            <div className="flex items-center justify-between px-4 pt-3">
              <h2 className="text-[15px] font-semibold text-neutral-900">待處理</h2>
              <div role="group" aria-label="待處理範圍" className="flex gap-3 text-[13px]">
                {SCOPE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={scope === option.value}
                    onClick={() => setPickedScope(option.value)}
                    className={`min-h-8 cursor-pointer ${
                      scope === option.value
                        ? "font-semibold text-primary-900"
                        : "text-neutral-500 hover:text-neutral-800"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-3 pt-1 pb-2">
              <SegmentedTabs
                ariaLabel="待處理分類"
                fill
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: "urgent",
                    label: (
                      <span className="flex items-center justify-center gap-1.5">
                        要處理
                        {todos.urgentCount > 0 && <CountPill tone="danger">{todos.urgentCount}</CountPill>}
                      </span>
                    ),
                  },
                  {
                    value: "reminders",
                    label: (
                      <span className="flex items-center justify-center gap-1.5">
                        提醒
                        {todos.reminderCount > 0 && <CountPill tone="neutral">{todos.reminderCount}</CountPill>}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
            <div className="flex flex-col overflow-y-auto pb-2">
              {tab === "urgent" ? (
                <UrgentTab
                  todos={todos}
                  onNavigate={close}
                  onShowReminders={() => setTab("reminders")}
                  onPay={(target) => {
                    close();
                    setPayTarget(target);
                  }}
                />
              ) : (
                <RemindersTab todos={todos} onNavigate={close} />
              )}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <ConfirmPaymentDrawer target={payTarget} onClose={() => setPayTarget(null)} />
    </>
  );
};

const SCOPE_OPTIONS: { value: TodoScope; label: string }[] = [
  { value: "mine", label: "我的課" },
  { value: "all", label: "全教室" },
];

const UrgentTab = ({
  todos,
  onNavigate,
  onShowReminders,
  onPay,
}: {
  todos: Todos;
  onNavigate: () => void;
  onShowReminders: () => void;
  onPay: (target: ConfirmPaymentTarget) => void;
}) => {
  // 舊版 API（App 還沒更新時）沒有 unpaidDropIns。
  const unpaidDropIns = todos.unpaidDropIns ?? [];
  const unpaidEnrollments = todos.unpaidEnrollments ?? [];
  const unpaidTotal =
    todos.unpaidCards.reduce((sum, item) => sum + item.finalPrice, 0) +
    unpaidDropIns.reduce((sum, item) => sum + item.amount, 0) +
    unpaidEnrollments.reduce((sum, item) => sum + item.price, 0);
  const otherReminders =
    todos.trialFollowUps.length + todos.possibleDuplicates.length + (todos.lineSelfClaims?.length ?? 0);

  return (
    <>
      {todos.urgentCount === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-neutral-500">要處理的都處理完了</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 px-3 pb-2">
          <SummaryTile
            href={BIND_CARDS_HREF}
            onNavigate={onNavigate}
            tone="danger"
            title="點名沒課卡"
            value={todos.unboundAttendance.length}
            unit="位"
            hint="這幾堂沒扣到"
          />
          <SummaryTile
            href="/payments"
            onNavigate={onNavigate}
            tone="warning"
            title="未付款"
            value={todos.unpaidCards.length + unpaidDropIns.length + unpaidEnrollments.length}
            unit="筆"
            hint={`共 NT$${formatMoney(unpaidTotal)} 待收`}
          />
        </div>
      )}

      <TodoSection title="點名沒課卡" count={todos.unboundAttendance.length} dot="bg-danger-600">
        {todos.unboundAttendance.map((item) => (
          <TodoRow
            key={`unbound-${item.id}`}
            href={`/lessons/${item.lessonId}/periods/${item.lessonPeriodId}/check-success`}
            student={item.student}
            onNavigate={onNavigate}
            subtitle={
              <span className="block truncate">
                {formatDate(item.lessonPeriodStartTime)} {item.lessonName}
                {item.source === "STUDENT" && "（自助簽到）"}
              </span>
            }
            action={
              <Button asChild size="sm">
                <Link href={BIND_CARDS_HREF} onClick={onNavigate}>
                  補卡
                </Link>
              </Button>
            }
          />
        ))}
      </TodoSection>

      <TodoSection title="買卡未付款" count={todos.unpaidCards.length} dot="bg-warning-600">
        {todos.unpaidCards.map((item) => {
          const days = daysSince(item.createdAt);
          return (
            <TodoRow
              key={`unpaid-${item.id}`}
              href={studentDetailHref(item.student.id)}
              student={item.student}
              onNavigate={onNavigate}
              tag={
                <StatusTag tone={days > UNPAID_OVERDUE_DAYS ? "danger" : "neutral"}>
                  未付 {days} 天
                </StatusTag>
              }
              subtitle={
                <>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{item.cardName}</span>
                    <CardSerial serialNumber={item.serialNumber} />
                  </span>
                  {item.usedSessions > 0 && (
                    <span className="block text-xs">已用 {item.usedSessions} / {item.totalSessions} 堂</span>
                  )}
                </>
              }
              action={
                <div className="flex flex-col items-end gap-1">
                  <span className="text-sm font-semibold text-neutral-900">
                    ${formatMoney(item.finalPrice)}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      onPay({
                        studentId: item.student.id,
                        studentCardId: item.id,
                        studentName: item.student.name,
                        cardName: item.cardName,
                        serialNumber: item.serialNumber,
                        finalPrice: item.finalPrice,
                      })
                    }
                  >
                    確認收款
                  </Button>
                </div>
              }
            />
          );
        })}
      </TodoSection>

      <TodoSection title="單堂未付" count={unpaidDropIns.length} dot="bg-warning-600">
        {unpaidDropIns.map((item) => (
          <TodoRow
            key={`dropin-${item.id}`}
            href={`/lessons/${item.lessonId}/periods/${item.lessonPeriodId}/check-success`}
            student={item.student}
            onNavigate={onNavigate}
            subtitle={
              <span className="block truncate">
                {formatDate(item.lessonPeriodStartTime)} {item.lessonName}
                {item.optionName && ` · ${item.optionName}`}
              </span>
            }
            action={
              <div className="flex flex-col items-end gap-1">
                <span className="text-sm font-semibold text-neutral-900">${formatMoney(item.amount)}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onPay({
                      studentId: item.student.id,
                      studentCardId: 0,
                      dropInChargeId: item.id,
                      studentName: item.student.name,
                      cardName: dropInLabel(item.optionName),
                      detail: `${formatShortDate(item.lessonPeriodStartTime)} ${item.lessonName}`,
                      finalPrice: item.amount,
                    })
                  }
                >
                  確認收款
                </Button>
              </div>
            }
          />
        ))}
      </TodoSection>

      <TodoSection title="整期未付" count={unpaidEnrollments.length} dot="bg-warning-600">
        {unpaidEnrollments.map((item) => (
          <TodoRow
            key={`enrollment-${item.id}`}
            href={`/lessons/${item.lessonId}`}
            student={item.student}
            onNavigate={onNavigate}
            subtitle={
              <span className="block truncate">
                {item.lessonName} · 整期 {item.sessions} 堂
              </span>
            }
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onPay({
                    studentId: item.student.id,
                    studentCardId: 0,
                    enrollmentId: item.id,
                    studentName: item.student.name,
                    cardName: `${item.lessonName} 整期`,
                    finalPrice: item.price,
                  })
                }
              >
                收 ${formatMoney(item.price)}
              </Button>
            }
          />
        ))}
      </TodoSection>

      {todos.reminderCount > 0 && (
        <button
          type="button"
          onClick={onShowReminders}
          className="mx-3 mt-2 flex items-center gap-3 rounded-xl bg-neutral-100 px-3.5 py-3 text-left hover:bg-neutral-200/70 cursor-pointer"
        >
          <span className="flex flex-1 flex-col">
            <span className="text-sm font-semibold text-neutral-900">
              還有 {todos.reminderCount} 件提醒
            </span>
            <span className="text-xs text-neutral-600">
              {[
                todos.needsRenewal.length > 0 && `已經沒卡 ${todos.needsRenewal.length}`,
                otherReminders > 0 && `其他 ${otherReminders}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <ChevronRight className="size-4 text-neutral-500" />
        </button>
      )}
    </>
  );
};

const RemindersTab = ({ todos, onNavigate }: { todos: Todos; onNavigate: () => void }) => (
  <>
    {todos.reminderCount === 0 && (
      <p className="px-4 py-6 text-center text-sm text-neutral-500">目前沒有提醒</p>
    )}

    <TodoSection
      title="LINE 自助認領"
      hint="學生掃門口 QR 選了自己，確認是本人"
      count={todos.lineSelfClaims?.length ?? 0}
    >
      {(todos.lineSelfClaims ?? []).map((item) => (
        <SelfClaimRow key={`claim-${item.student.id}`} item={item} onNavigate={onNavigate} />
      ))}
    </TodoSection>

    <TodoSection
      title="已經沒卡"
      hint="近 7 天有來上課，手上沒有能用的課卡"
      count={todos.needsRenewal.length}
    >
      {todos.needsRenewal.map((item) => (
        <TodoRow
          key={`renewal-${item.student.id}`}
          href={studentDetailHref(item.student.id)}
          student={item.student}
          onNavigate={onNavigate}
          subtitle={`課卡已用完 · 上次上課 ${formatDate(item.lastAttendedAt)}`}
          action={
            item.lastRemindedAt ? (
              <StatusTag tone="positive">LINE 已提醒 {formatShortDate(item.lastRemindedAt)}</StatusTag>
            ) : !item.lineBound ? (
              <StatusTag tone="neutral">未綁 LINE</StatusTag>
            ) : null
          }
        />
      ))}
    </TodoSection>

    <TodoSection
      title="體驗後還沒買卡"
      hint="上完體驗課 14 天內"
      count={todos.trialFollowUps.length}
    >
      {todos.trialFollowUps.map((item) => (
        <TodoRow
          key={`trial-${item.student.id}`}
          href={studentDetailHref(item.student.id)}
          student={item.student}
          onNavigate={onNavigate}
          subtitle={
            <span className="block truncate">
              {formatDate(item.trialAt)} 體驗 {item.lessonName}
            </span>
          }
        />
      ))}
    </TodoSection>

    <TodoSection title="可能重複" hint="同名學員，確認後合併" count={todos.possibleDuplicates.length}>
      {todos.possibleDuplicates.map((group) => {
        // Newest is usually the one that registered itself at the door;
        // open it with the oldest preselected as the merge target.
        const newest = group.students[group.students.length - 1];
        const oldest = group.students[0];
        return (
          <TodoRow
            key={`dup-${newest.id}`}
            href={`${studentDetailHref(newest.id)}?mergeInto=${oldest.id}`}
            student={newest}
            onNavigate={onNavigate}
            subtitle={`${group.students.length} 位同名 · 可能是同一人，確認後合併`}
          />
        );
      })}
    </TodoSection>

    {todos.inactiveRenewalCount > 0 && (
      <Link
        href={RENEWAL_STUDENTS_HREF}
        onClick={(event) => {
          // 人已經在學生名單：不換頁（名單不會重新載入），直接請它套條件。
          if (window.location.pathname === "/students") {
            event.preventDefault();
            window.dispatchEvent(new Event(RENEWAL_EVENT));
          }
          onNavigate();
        }}
        className="mx-3 mt-2 flex items-center gap-3 rounded-xl bg-neutral-100 px-3.5 py-3 hover:bg-neutral-200/70"
      >
        <span className="flex flex-1 flex-col">
          <span className="text-sm font-semibold text-neutral-900">
            久未上課 {todos.inactiveRenewalCount} 位
          </span>
          <span className="text-xs text-neutral-600">課卡用完、超過 7 天沒來；到學生名單看是誰</span>
        </span>
        <ChevronRight className="size-4 text-neutral-500" />
      </Link>
    )}
  </>
);

const SelfClaimRow = ({
  item,
  onNavigate,
}: {
  item: NonNullable<Todos["lineSelfClaims"]>[number];
  onNavigate: () => void;
}) => {
  const [confirm, { isLoading: confirming }] = useConfirmLineSelfClaimMutation();
  const [unbind, { isLoading: unbinding }] = useUnbindStudentLineMutation();
  const handleUnbind = () =>
    unbind({ id: item.student.id })
      .unwrap()
      .then(
        () => toast.success(`已解除 ${item.student.name} 的 LINE 綁定；認錯人的那堂請到點名取消勾選`),
        () => toast.error("解除失敗，請稍後再試")
      );
  return (
    <TodoRow
      href={studentDetailHref(item.student.id)}
      student={item.student}
      onNavigate={onNavigate}
      subtitle={
        <span className="block truncate">
          {formatShortDate(item.claimedAt)} 認領
          {item.lineDisplayName ? ` · LINE「${item.lineDisplayName}」` : ""}
        </span>
      }
      action={
        <div className="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-danger-700"
            disabled={confirming}
            isLoading={unbinding}
            onClick={handleUnbind}
          >
            解除
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-8 px-2.5 text-xs"
            disabled={unbinding}
            isLoading={confirming}
            onClick={() => confirm({ id: item.student.id }).unwrap().catch(() => toast.error("操作失敗，請稍後再試"))}
          >
            沒問題
          </Button>
        </div>
      }
    />
  );
};

const daysSince = (iso: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

const formatShortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

const CountPill = ({ tone, children }: { tone: "danger" | "neutral"; children: ReactNode }) => (
  <span
    className={`min-w-5 h-5 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center ${
      tone === "danger" ? "bg-danger-600 text-white" : "bg-neutral-200 text-neutral-700"
    }`}
  >
    {children}
  </span>
);

const SummaryTile = ({
  href,
  onNavigate,
  tone,
  title,
  value,
  unit,
  hint,
}: {
  /** 整格點下去：補卡頁／收款頁。 */
  href: string;
  onNavigate: () => void;
  tone: "danger" | "warning";
  title: string;
  value: number;
  unit: string;
  hint: string;
}) => (
  <Link
    href={href}
    onClick={onNavigate}
    className={`flex flex-col gap-0.5 rounded-xl border p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300 ${
      tone === "danger"
        ? "bg-danger-50 border-danger-200 text-danger-700 hover:bg-danger-100"
        : "bg-warning-100 border-warning-300 text-warning-950 hover:bg-warning-200"
    }`}
  >
    <span className="flex items-center justify-between text-[13px] font-medium">
      {title}
      <ChevronRight aria-hidden="true" className="size-4" />
    </span>
    <span className="text-2xl font-bold leading-tight">
      {value}
      <span className="ml-0.5 text-[13px] font-medium">{unit}</span>
    </span>
    <span className="text-xs">{hint}</span>
  </Link>
);

const TodoSection = ({
  title,
  hint,
  count,
  dot,
  children,
}: {
  title: string;
  hint?: string;
  count: number;
  /** 要處理那兩類的色點 */
  dot?: string;
  children: ReactNode;
}) => {
  if (count === 0) return null;
  return (
    <section className="flex flex-col">
      <div className="px-4 pt-3 pb-1">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-neutral-600">
          {dot && <span className={`size-2 rounded-full ${dot}`} />}
          {title}（{count}）
        </h3>
        {hint && <p className="text-xs text-neutral-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
};

const TodoRow = ({
  href,
  student,
  subtitle,
  tag,
  action,
  onNavigate,
}: {
  href: string;
  student: TodoStudent;
  subtitle: ReactNode;
  /** 名字旁的小標籤（未付 N 天） */
  tag?: ReactNode;
  /** 右側：就地操作的按鈕或狀態 */
  action?: ReactNode;
  onNavigate: () => void;
}) => (
  <div className="flex gap-3 items-center px-4 py-2 hover:bg-neutral-50">
    <Link href={href} onClick={onNavigate} className="flex flex-1 min-w-0 gap-3 items-center">
      <AvatarImg
        src={student.avatarUrl}
        alt=""
        className="w-9 h-9 rounded-full object-cover shrink-0"
      />
      <div className="flex flex-col flex-1 min-w-0">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-semibold text-neutral-900 truncate">{student.name}</span>
          {tag}
        </span>
        <span className="text-[13px] text-neutral-600 min-w-0">{subtitle}</span>
      </div>
    </Link>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export default TodoBell;
