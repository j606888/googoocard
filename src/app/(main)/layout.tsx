import DesktopSidebar from "@/features/DesktopSidebar";
import BottomNav from "@/features/nav/BottomNav";
import InstallBanner from "@/features/installGuide/InstallBanner";
import GlobalSearch from "@/features/search/GlobalSearch";

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-white">
      <aside className="hidden lg:flex lg:w-64 lg:flex-shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen bg-white border-r border-line">
        <DesktopSidebar />
      </aside>
      <div className="flex flex-col flex-1 min-w-0 pb-24 lg:pb-0" data-in-app="no-bottom-pad">
        <InstallBanner />
        {children}
      </div>
      <BottomNav />
      <GlobalSearch />
    </div>
  );
}
