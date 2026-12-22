// 組學生詳情連結，可選帶上來源頁（按返回時會回到此頁）
export function studentDetailHref(studentId: number, from?: string | null) {
  const base = `/students/${studentId}`;
  return from ? `${base}?from=${encodeURIComponent(from)}` : base;
}

// 解析返回目標；只接受站內路徑，否則 fallback 學生列表
export function resolveBackHref(from: string | null | undefined) {
  return from && from.startsWith("/") ? from : "/students";
}

/** 學生名單帶這個參數進來，就只看「已經沒卡」的人（鈴鐺「久未上課」從這裡進）。 */
export const RENEWAL_PARAM = "renewal";
export const RENEWAL_STUDENTS_HREF = `/students?${RENEWAL_PARAM}=1`;
/** 人已經在學生名單上時不會重新載入頁面，改發這個事件請名單套上同一個條件。 */
export const RENEWAL_EVENT = "googoocard:students-renewal";
