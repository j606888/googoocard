"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { AnimatePresence, m, Motion } from "@/components/motion";
import {
  useGetClassroomsQuery,
  useSwitchClassroomMutation,
} from "@/store/slices/classrooms";
import { isInApp } from "@/lib/inApp";

const ClassroomSwitcher = ({
  tone = "default",
}: {
  /** `onPrimary`: sits on the green header of the 今天 page. */
  tone?: "default" | "onPrimary";
} = {}) => {
  const ink = tone === "onPrimary" ? "text-white" : "text-neutral-900";
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [switchClassroom] = useSwitchClassroomMutation();
  const { data } = useGetClassroomsQuery();
  // In the iOS App switching lives on the native 更多 tab (it reloads every
  // tab's WebView), so here the name is shown read-only. Read after mount so
  // the server render and the first client render match.
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(isInApp(navigator.userAgent)), []);

  const currentClassroom = data?.classrooms.find(
    (c) => c.id === data.currentClassroomId
  );
  const otherClassrooms = data?.classrooms.filter(
    (c) => c.id !== data?.currentClassroomId
  );

  const handleSwitch = async (id: number) => {
    await switchClassroom({ id: id.toString() });
    router.push("/today");
    setOpen(false);
  };

  if (!currentClassroom) return null;

  if (inApp) {
    return <span className={`text-xl font-bold truncate ${ink}`}>{currentClassroom.name}</span>;
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-11 cursor-pointer items-center gap-1.5 ${ink}`}
      >
        <span className="text-xl font-bold">{currentClassroom.name}</span>
        {/* Hidden in the App even before the effect above runs, so the name doesn't jump. */}
        <ChevronDown
          data-in-app="hide"
          className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      <Motion>
      <AnimatePresence>
        {open && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setOpen(false)}
            />
            <m.div
              className="absolute left-0 top-full z-50 mt-2 w-60 origin-top-left rounded-2xl border border-neutral-200 bg-white p-2 shadow-[0_12px_40px_-12px_rgba(27,94,74,0.45)]"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.16 }}
            >
              {otherClassrooms && otherClassrooms.length > 0 ? (
                <>
                  <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-neutral-500">
                    切換教室
                  </p>
                  {otherClassrooms.map((classroom) => (
                    <button
                      key={classroom.id}
                      onClick={() => handleSwitch(classroom.id)}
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
                onClick={() => setOpen(false)}
                className="mt-1 flex items-center gap-2 rounded-lg border-t border-neutral-200 px-2 py-2.5 text-sm font-medium text-primary-700 hover:bg-primary-50"
              >
                <Plus className="h-4 w-4" />
                建立新教室
              </Link>
            </m.div>
          </>
        )}
      </AnimatePresence>
      </Motion>
    </div>
  );
};

export default ClassroomSwitcher;
