import { redirect } from "next/navigation";

// 行事曆 2026-12 併進課程頁的「月曆」。舊網址（書籤、App「教室」分頁的連結）轉過去。
export default function CalendarPage() {
  redirect("/lessons?view=month");
}
