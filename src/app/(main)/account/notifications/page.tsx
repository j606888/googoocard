"use client";

import { Suspense } from "react";
import Navbar from "@/features/Navbar";
import NotificationSettings from "@/features/notifications/NotificationSettings";

const NotificationsPage = () => {
  return (
    <>
      <Navbar />
      {/* useSearchParams（?type=）要包 Suspense 才能預先產生頁面。 */}
      <Suspense>
        <NotificationSettings />
      </Suspense>
    </>
  );
};

export default NotificationsPage;
