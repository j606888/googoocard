// 掃門口的簽到 QR（app/scan.tsx）。網頁要的是「掃到什麼」，所以包成一個 promise；關掉回 null
import { router } from 'expo-router';

let resolveScan: ((value: string | null) => void) | null = null;

export function scanQr(): Promise<string | null> {
  resolveScan?.(null);
  return new Promise((resolve) => {
    resolveScan = resolve;
    router.push('/scan');
  });
}

export function finishScan(value: string | null) {
  resolveScan?.(value);
  resolveScan = null;
}
