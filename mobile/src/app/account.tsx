// 帳號：從「教室」頁右上角的頭像進來。登出、條款；刪除帳號刻意放在最底下、跟其他東西隔開
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView } from 'react-native';

import { groupedStyles, Row, Section } from '../components/Grouped';
import { api, ApiError } from '../lib/api';
import { API_URL } from '../lib/config';
import { connectLine, deleteAccount, disconnectLine, refreshStudents, signOut, switchMode, useSession } from '../lib/session';
import { colors } from '../theme';

type Me = { name: string; email: string };

const CONFIRM_TEXT = '我確認要刪除';

export default function AccountScreen() {
  const [me, setMe] = useState<Me | null>(null);
  const { studentToken, students } = useSession();
  const [connecting, setConnecting] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void api<Me>('/api/me').then(setMe).catch(() => {});
      void refreshStudents();
    }, []),
  );

  const connect = async () => {
    if (connecting) return;
    setConnecting(true);
    const error = await connectLine();
    setConnecting(false);
    if (error === 'CANCELED') return;
    if (error === 'TAKEN') return Alert.alert('沒有連結', '這個 LINE 已經連到另一個老師帳號了。');
    if (error) return Alert.alert('沒有連結', error === 'NETWORK' ? '連不上伺服器，請檢查網路。' : '請稍後再試。');
    Alert.alert('連結好了', '之後可以在這裡，或「教室」分頁最上面的教室名稱切換成學生。');
  };

  const confirmDisconnect = () =>
    Alert.alert('解除 LINE 連結', '這個帳號就不能切換成學生，也不能再用 LINE 登入。學生資料和課卡都不受影響。', [
      { text: '取消', style: 'cancel' },
      {
        text: '解除',
        style: 'destructive',
        onPress: () => void disconnectLine().catch(() => Alert.alert('解除失敗', '請稍後再試')),
      },
    ]);

  const confirmSignOut = () =>
    Alert.alert('登出', '登出後這支手機不會再收到通知。', [
      { text: '取消', style: 'cancel' },
      { text: '登出', style: 'destructive', onPress: () => void signOut() },
    ]);

  const confirmDelete = () =>
    Alert.prompt(
      '刪除帳號',
      `刪除後無法復原。你的名稱、Email 與 LINE 綁定都會清除，所有教室都會把你移出；教室裡的學生、課卡與收入紀錄不受影響。\n\n請輸入「${CONFIRM_TEXT}」`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '刪除',
          style: 'destructive',
          onPress: (text?: string) => {
            if (text?.trim() !== CONFIRM_TEXT) {
              Alert.alert('沒有刪除', `要輸入「${CONFIRM_TEXT}」才會刪除。`);
              return;
            }
            deleteAccount().catch((e) => {
              const owned = (e instanceof ApiError && e.status === 409
                ? (e.body as { classrooms?: { name: string }[] } | null)?.classrooms
                : null) ?? null;
              if (owned) {
                Alert.alert(
                  '還不能刪除',
                  `你還是這些教室的擁有者：${owned.map((c) => `「${c.name}」`).join('、')}。請先到「團隊」把教室轉給其他成員，或刪除教室。`,
                  [
                    { text: '好', style: 'cancel' },
                    {
                      text: '前往團隊',
                      onPress: () => router.push({ pathname: '/web', params: { path: '/teams', title: '教室設定' } }),
                    },
                  ],
                );
              } else {
                Alert.alert('刪除失敗', '請稍後再試');
              }
            });
          },
        },
      ],
      'plain-text',
    );

  return (
    <ScrollView style={groupedStyles.root} contentContainerStyle={groupedStyles.content}>
      <Section>
        <Row title={me?.name.trim() || me?.email || ' '} subtitle={me?.name.trim() ? me.email : undefined} />
      </Section>

      {studentToken ? (
        <Section title="我也是學生">
          <Row
            title="切換成學生"
            subtitle={students.map((s) => s.classroom.name).join('、') || '還沒在任何教室登記'}
            onPress={() => void switchMode('student')}
            chevron
          />
          <Row title="解除 LINE 連結" onPress={confirmDisconnect} />
        </Section>
      ) : (
        <Section footer="連結你上課簽到用的 LINE，同一個帳號就能切換老師和學生。之後也可以用這個 LINE 登入。">
          <Row title={connecting ? '連結中…' : '我也是學生，連結 LINE'} onPress={connect} chevron />
        </Section>
      )}

      <Section>
        <Row title="隱私權政策" onPress={() => Linking.openURL(`${API_URL}/privacy`)} chevron />
        <Row title="服務條款" onPress={() => Linking.openURL(`${API_URL}/terms`)} chevron />
      </Section>

      <Section>
        <Row title="登出" onPress={confirmSignOut} tint={colors.danger} />
      </Section>

      <Section footer="刪除後無法復原，所有教室都會把你移出。">
        <Row title="刪除帳號" onPress={confirmDelete} tint={colors.danger} />
      </Section>
    </ScrollView>
  );
}
