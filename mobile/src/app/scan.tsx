// 掃門口的簽到 QR。從學生的簽到頁打開（lib/scanner.ts），掃到就回去
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '../components/Text';
import { finishScan } from '../lib/scanner';
import { colors } from '../theme';

export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void requestPermission();
  }, [permission, requestPermission]);

  // 按 ✕、往下滑關掉都算沒掃到
  useEffect(() => () => finishScan(null), []);

  const onScanned = (value: string) => {
    if (done.current) return;
    done.current = true;
    finishScan(value);
    router.back();
  };

  return (
    <View style={styles.root}>
      {permission?.granted && (
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => onScanned(data)}
        />
      )}
      <View style={styles.overlay} pointerEvents="box-none">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="關閉"
          hitSlop={8}
          style={[styles.close, { top: insets.top + 8 }]}
        >
          <X color="#fff" size={24} />
        </Pressable>
        {permission && !permission.granted && !permission.canAskAgain ? (
          <View style={styles.message}>
            <Text style={styles.text}>要用相機才能掃 QR Code</Text>
            <Pressable onPress={() => void Linking.openSettings()} style={styles.button}>
              <Text style={styles.buttonText}>打開設定</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.frame} pointerEvents="none" />
            <Text style={styles.text}>對準教室門口的簽到 QR Code</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 },
  close: {
    position: 'absolute',
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  frame: { width: 240, height: 240, borderRadius: 28, borderWidth: 3, borderColor: '#fff' },
  message: { alignItems: 'center', gap: 16 },
  text: { color: '#fff', fontSize: 17, fontWeight: '600', textAlign: 'center' },
  button: { height: 48, paddingHorizontal: 24, borderRadius: 14, justifyContent: 'center', backgroundColor: '#fff' },
  buttonText: { fontSize: 16, fontWeight: '600', color: colors.primaryDeep },
});
