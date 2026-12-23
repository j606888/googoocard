// 學生的一個分頁：網站的 /liff/*（lib/studentWeb.ts）。深綠頁首是網頁畫的，上面的安全區補同一個顏色
import * as Linking from 'expo-linking';
import { router, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { API_URL } from '../lib/config';
import { scanQr } from '../lib/scanner';
import { useSession } from '../lib/session';
import {
  STUDENT_TABS,
  type StudentTabPath,
  injectStudent,
  onStudentChanged,
  studentChanged,
  studentRouteOf,
} from '../lib/studentWeb';
import { INJECT_BEFORE_LOAD, USER_AGENT_SUFFIX, isSameSite, pathOf } from '../lib/web';
import { colors } from '../theme';
import { Text } from './Text';

export function StudentWebScreen({ path }: { path: StudentTabPath }) {
  const { studentToken, studentPick, epoch } = useSession();
  const [reset, setReset] = useState(0);
  const [dialog, setDialog] = useState(false);
  const webRef = useRef<WebView>(null);
  const navigation = useNavigation();
  const reload = () => setReset((n) => n + 1);

  // 再點一次目前的分頁：重新載入（簽到完、買完卡之後回到一開始）
  useEffect(
    () =>
      (navigation as unknown as { addListener: (type: string, cb: () => void) => () => void }).addListener(
        'tabPress',
        () => {
          if (navigation.isFocused()) reload();
        },
      ),
    [navigation],
  );

  // 別的分頁簽到、買卡、換教室了
  useEffect(
    () =>
      onStudentChanged((from) => {
        if (from !== path) reload();
      }),
    [path],
  );

  if (!studentToken) return null;

  const onMessage = (data: string) => {
    if (data === 'app:student-account') return router.push('/student-account');
    if (data === 'app:student-changed') return studentChanged(path);
    // 「關閉」（LINE 裡會關掉視窗）：回到簽到，這一頁也回到一開始
    if (data === 'app:back') {
      reload();
      return router.navigate('/student');
    }
    if (data === 'app:scan') {
      void scanQr().then((value) =>
        webRef.current?.injectJavaScript(`window.__gcScanResult && window.__gcScanResult(${JSON.stringify(value)}); true;`),
      );
      return;
    }
    if (data.startsWith('app:state')) {
      try {
        setDialog((JSON.parse(data.slice('app:state'.length)) as { dialog: boolean }).dialog);
      } catch {
        // 格式不對就當沒收到
      }
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <WebView
        ref={webRef}
        key={`${epoch}:${reset}`}
        source={{ uri: `${API_URL}${path}` }}
        applicationNameForUserAgent={USER_AGENT_SUFFIX}
        injectedJavaScriptBeforeContentLoaded={injectStudent(studentToken, studentPick) + INJECT_BEFORE_LOAD}
        onNavigationStateChange={(nav) => {
          // 網頁裡連到別的分頁（簽到頁的「看課表」）：切過去，這一頁回到自己的首頁
          const pathname = pathOf(nav.url).split(/[?#]/)[0];
          const tab = STUDENT_TABS.find((t) => t === pathname);
          if (!tab || tab === path) return;
          reload();
          router.navigate(studentRouteOf(tab));
        }}
        onShouldStartLoadWithRequest={(req) => {
          if (isSameSite(req.url) || req.url === 'about:blank') return true;
          // LINE 聊天室、地圖…交給系統開
          void Linking.openURL(req.url).catch(() => {});
          return false;
        }}
        onMessage={(e) => onMessage(e.nativeEvent.data)}
        pullToRefreshEnabled={!dialog}
        startInLoadingState
        renderLoading={() => (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
        renderError={() => (
          <View style={styles.center}>
            <Text style={styles.errorText}>連不上網路</Text>
            <Pressable onPress={reload} style={styles.button}>
              <Text style={styles.buttonText}>再試一次</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/student-account')} hitSlop={12}>
              <Text style={styles.link}>帳號</Text>
            </Pressable>
          </View>
        )}
        style={styles.web}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primaryDeep },
  web: { flex: 1, backgroundColor: colors.bg },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: colors.bg,
  },
  errorText: { fontSize: 17, fontWeight: '600', color: colors.text },
  button: {
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 14,
    justifyContent: 'center',
    backgroundColor: colors.primaryDeep,
  },
  buttonText: { fontSize: 16, fontWeight: '600', color: '#fff' },
  link: { fontSize: 15, fontWeight: '600', color: colors.primaryDeep },
});
