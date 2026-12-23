import { Search } from "lucide-react";
import { useClassroomGuard } from "@/hooks/useClassroomGuard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ClassroomSwitcher from "./nav/ClassroomSwitcher";
import { openGlobalSearch } from "./search/GlobalSearch";
import TodoBell from "./TodoBell";

/**
 * `actions`: icon buttons for this page, shown left of the bell (the lessons
 * list puts its own search there). Pages without any get the 全站搜尋 magnifier.
 */
const Navbar = ({ actions }: { actions?: React.ReactNode } = {}) => {
  const { isLoading } = useClassroomGuard();

  // Mobile only. On desktop the sidebar carries the classroom switcher and the
  // bell, so the bar would be an empty strip — but the component stays mounted
  // there for the login / onboarding redirect above.
  if (isLoading) return (
    <div data-in-app="navbar" className="lg:hidden w-full h-15 bg-white border-b border-neutral-200 flex items-center px-5 gap-3 sticky top-0 z-10">
      {/* Same shape as ClassroomSwitcher: name (text-xl) + chevron. */}
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-6 w-32" />
        <div className="h-5 w-5" />
      </div>
      <TodoBell />
    </div>
  )

  return (
    <div data-in-app="navbar" className="lg:hidden w-full h-15 bg-white border-b border-neutral-200 flex items-center px-5 gap-3 sticky top-0 z-10">
      <ClassroomSwitcher />
      <div className="ml-auto flex items-center">
        {actions ?? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="搜尋學生、課程、卡號"
            onClick={openGlobalSearch}
            className="text-neutral-700"
          >
            <Search className="size-5.5" />
          </Button>
        )}
        <TodoBell className="" />
      </div>
    </div>
  );
};

export default Navbar;
