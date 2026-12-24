import { postToApp } from "@/lib/inApp";

/** 存成檔案。App 的 WebView 不會下載 blob：把內容交給 App 開分享面板。 */
export const downloadCsv = (name: string, content: string) => {
  if (postToApp(`app:share-file${JSON.stringify({ name, mime: "text/csv", content })}`)) return;
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};
