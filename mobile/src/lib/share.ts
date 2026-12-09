// 把網頁交過來的文字檔（匯出的 CSV）寫進暫存資料夾，開 iOS 的分享面板（存到檔案、AirDrop、傳 LINE…）
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';

export async function shareTextFile({ name, mime, content }: { name: string; mime: string; content: string }) {
  try {
    // 檔名只留安全的字，免得寫到暫存資料夾外面
    const safeName = name.replace(/[/\\:]/g, '-') || 'export.csv';
    const file = new File(Paths.cache, safeName);
    if (file.exists) file.delete();
    file.create();
    file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType: mime, UTI: mime === 'text/csv' ? 'public.comma-separated-values-text' : undefined });
  } catch {
    Alert.alert('匯出失敗', '請稍後再試');
  }
}
