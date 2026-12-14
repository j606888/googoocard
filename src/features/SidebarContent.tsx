"use client";

import { LogOut, ChevronsUpDown, MoreHorizontal, Plus } from "lucide-react";
import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useGetClassroomsQuery,
  useSwitchClassroomMutation,
} from "@/store/slices/classrooms";
import { useGetMeQuery, useLogoutMutation } from "@/store/slices/me";
import { disableWebPushOnLogout } from "@/hooks/useWebPush";
import Menu from "@/components/Menu";
import KiwiLogo from "@/components/KiwiLogo";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  ACCOUNT_LINK,
  NOTIFICATIONS_LINK,
  PRIMARY_LINKS,
  SECONDARY_LINKS,
  SETTINGS_ENTRY,
  isSettingsPath,
  type NavLink,
} from "./nav/navConfig";
import TodoBell from "./TodoBell";

interface SidebarContentProps {
  onClose?: () => void;
}

const SidebarContent = ({ onClose }: SidebarContentProps) => {
  const [switchClassroomOpen, setSwitchClassroomOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountAnchorRef = useRef<HTMLButtonElement>(null);
  const { data: me } = useGetMeQuery();
  const [switchClassroom] = useSwitchClassroomMutation();
  const pathname = usePathname();
  const router = useRouter();
  const [logout] = useLogoutMutation();
  const { data } = useGetClassroomsQuery();
  const otherClassrooms = data?.classrooms.filter(
    (classroom) => classroom.id !== data.currentClassroomId
  );
  const currentClassroom = data?.classrooms.find(
    (classroom) => classroom.id === data.currentClassroomId
  );

  const handleLogout = async () => {
    await disableWebPushOnLogout();
    await logout();
    router.push("/login");
  };

  const handleSwitchClassroom = async (classroomId: number) => {
    await switchClassroom({ id: classroomId.toString() });
    router.push("/today");
    onClose?.();
    setSwitchClassroomOpen(false);
  };

  const renderLink = (link: NavLink, active = pathname.startsWith(link.href)) => {
    return (
      <Link
        href={link.href}
        key={link.href}
        onClick={onClose}
        className={`flex h-11 items-center gap-3.5 rounded-xl px-3 transition-colors ${
          active
            ? "bg-primary-100 font-semibold text-primary-900"
            : "text-ink-2 hover:bg-band hover:text-ink"
        }`}
      >
        <link.icon className={`h-5 w-5 ${active ? "text-primary-700" : ""}`} />
        <span className="flex-1">{link.name}</span>
      </Link>
    );
  };

  return (
    <>
      <div className="flex h-11 items-center justify-between pl-1.5 pr-0.5">
        <div className="flex items-center gap-2 text-primary-900">
          <KiwiLogo className="h-5 w-[26px]" />
          <span className="text-[13px] font-bold tracking-[0.14em]">GOOGOOCARD</span>
        </div>
        <TodoBell className="shrink-0" />
      </div>
      <div ref={anchorRef} className="mt-3.5">
        <button
          aria-label="切換教室"
          aria-expanded={switchClassroomOpen}
          aria-busy={!data}
          disabled={!data}
          onClick={() => setSwitchClassroomOpen(!switchClassroomOpen)}
          className="relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left text-ink transition-colors hover:bg-band"
        >
          <div className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-900 text-sm font-bold text-white">
            {data ? (
              currentClassroom?.name.slice(0, 1)
            ) : (
              <Skeleton className="h-full w-full rounded-lg" />
            )}
          </div>
          {data ? (
            <span className="relative line-clamp-2 min-w-0 flex-1 text-[15px] font-semibold leading-snug">
              {currentClassroom?.name}
            </span>
          ) : (
            <span className="relative flex h-[22px] min-w-0 flex-1 items-center">
              <Skeleton className="h-4 w-28" />
            </span>
          )}
          <ChevronsUpDown className="relative h-4 w-4 shrink-0 text-ink-3" />
        </button>
      </div>
      <Menu
        open={switchClassroomOpen && !!data}
        anchorEl={anchorRef.current}
        onClose={() => setSwitchClassroomOpen(false)}
        className="w-60 rounded-2xl border border-neutral-200 bg-white p-2 shadow-[0_12px_40px_-12px_rgba(27,94,74,0.45)] z-50 flex flex-col"
      >
        {otherClassrooms && otherClassrooms.length > 0 ? (
          <>
            <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-neutral-500">
              切換教室
            </p>
            {otherClassrooms.map((classroom) => (
              <button
                key={classroom.id}
                onClick={() => handleSwitchClassroom(classroom.id)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-neutral-50"
              >
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary-900 text-sm font-bold text-white">
                  {classroom.name.slice(0, 1)}
                </div>
                <span className="font-medium text-neutral-900">
                  {classroom.name}
                </span>
              </button>
            ))}
          </>
        ) : (
          <p className="px-2 py-2 text-sm text-neutral-500">
            沒有其他教室
          </p>
        )}
        <Link
          href="/onboarding"
          onClick={() => setSwitchClassroomOpen(false)}
          className="mt-1 flex items-center gap-2 rounded-lg border-t border-neutral-200 px-2 py-2.5 text-sm font-medium text-primary-700 hover:bg-primary-50"
        >
          <Plus className="h-4 w-4" />
          建立新教室
        </Link>
      </Menu>
      <nav className="mt-5 flex flex-col gap-0.5">
        {[...PRIMARY_LINKS, ...SECONDARY_LINKS].map((link) => renderLink(link))}
      </nav>
      {/* 教室設定 and the account row sit at the bottom: set up once, rarely visited. */}
      <div className="mt-auto flex flex-col gap-2 pt-4">
        {renderLink(SETTINGS_ENTRY, isSettingsPath(pathname))}
        <div className="flex items-center gap-2.5 px-1 pt-2">
          <div
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-300 font-bold text-primary-900"
          >
            {me?.name.trim().charAt(0).toUpperCase()}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {me ? (
              <>
                <span className="truncate text-sm font-semibold text-neutral-900">{me.name}</span>
                <span className="truncate text-xs text-neutral-500">{me.email}</span>
              </>
            ) : (
              <>
                <Skeleton className="my-0.5 h-3.5 w-20" />
                <Skeleton className="my-0.5 h-3 w-28" />
              </>
            )}
          </div>
          <Button
            ref={accountAnchorRef}
            type="button"
            variant="ghost"
            size="iconSm"
            aria-label="帳號與登出"
            aria-expanded={accountMenuOpen}
            onClick={() => setAccountMenuOpen((open) => !open)}
            className={`text-neutral-600 ${pathname.startsWith(ACCOUNT_LINK.href) ? "bg-primary-100 text-primary-900" : ""}`}
          >
            <MoreHorizontal className="size-5" />
          </Button>
        </div>
      </div>
      <Menu
        open={accountMenuOpen}
        anchorEl={accountAnchorRef.current}
        onClose={() => setAccountMenuOpen(false)}
        placement="top-end"
        className="z-50 flex w-48 flex-col rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-[0_12px_40px_-12px_rgba(27,94,74,0.45)]"
      >
        {[ACCOUNT_LINK, NOTIFICATIONS_LINK].map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={() => {
              setAccountMenuOpen(false);
              onClose?.();
            }}
            className="flex h-11 items-center gap-2.5 rounded-lg px-3 text-sm text-neutral-700 hover:bg-neutral-100"
          >
            <link.icon className="size-4" />
            {link.name}
          </Link>
        ))}
        <button
          type="button"
          onClick={handleLogout}
          className="flex h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-sm text-neutral-700 hover:bg-neutral-100"
        >
          <LogOut className="size-4" />
          登出
        </button>
      </Menu>
    </>
  );
};

export default SidebarContent;
