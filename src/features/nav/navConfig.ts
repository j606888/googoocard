import {
  Bell,
  BellRing,
  BookOpenText,
  CreditCard,
  GraduationCap,
  Home,
  Users,
  Boxes,
  DollarSign,
  QrCode,
  Bot,
  Music,
  UserCog,
  type LucideIcon,
  MapPin,
  Settings,
} from "lucide-react";

export interface NavLink {
  /** Display label. Identity is `href` — never match on this. */
  name: string;
  icon: LucideIcon;
  href: string;
}

/** Where a signed-in member with a classroom lands: the 今天 page. */
export const HOME_PATH = "/today";

/** Always-visible priority destinations (mobile bottom bar). */
export const PRIMARY_LINKS: NavLink[] = [
  { name: "今天", icon: Home, href: HOME_PATH },
  { name: "課程", icon: BookOpenText, href: "/lessons" },
  { name: "學生", icon: Users, href: "/students" },
  { name: "收入", icon: DollarSign, href: "/income" },
];

/**
 * Other everyday destinations: under the primary ones on desktop, the "More" sheet on mobile.
 * 行事曆 2026-12 併進課程頁的「月曆」（`/lessons?view=month`；`/calendar` 只轉址）。
 */
export const SECONDARY_LINKS: NavLink[] = [
  { name: "課卡", icon: CreditCard, href: "/cards" },
  { name: "老師", icon: GraduationCap, href: "/teachers" },
];

/**
 * 教室設定: set up once, rarely touched. One entry in the nav; the pages keep
 * their own URLs and share a tab bar (`app/(main)/(settings)/layout.tsx`).
 */
export const SETTINGS_LINKS: NavLink[] = [
  { name: "舞種", icon: Music, href: "/dance-styles" },
  { name: "分部", icon: MapPin, href: "/locations" },
  { name: "團隊", icon: Boxes, href: "/teams" },
  { name: "簽到 QR", icon: QrCode, href: "/checkin-qr" },
  { name: "學生提醒", icon: BellRing, href: "/reminders" },
  { name: "AI 助手", icon: Bot, href: "/ai-assistant" },
];

export const SETTINGS_ENTRY = { name: "教室設定", icon: Settings, href: SETTINGS_LINKS[0].href };
export const ACCOUNT_LINK: NavLink = { name: "帳號", icon: UserCog, href: "/account" };
export const NOTIFICATIONS_LINK: NavLink = { name: "通知", icon: Bell, href: "/account/notifications" };

export const isSettingsPath = (pathname: string) =>
  SETTINGS_LINKS.some((link) => pathname.startsWith(link.href));

/**
 * Is this nav entry the current section? A prefix match on its own href, plus the
 * pages that live elsewhere but belong to it: 收款（/payments）是從收入頁進去的，算在「收入」底下
 * （補卡頁 /payments/bind-cards 是從今天頁、鈴鐺進去的，不算）。
 */
export const isNavActive = (link: NavLink, pathname: string) =>
  pathname.startsWith(link.href) || (link.href === "/income" && pathname === "/payments");
