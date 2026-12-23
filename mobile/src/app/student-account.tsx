// 學生的帳號頁，從學生分頁右上角的頭像進來：切換身分、加上老師帳號、登出
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView } from 'react-native';

import { groupedStyles, Row, Section } from '../components/Grouped';
import { API_URL } from '../lib/config';
import { notificationsAllowed, registerForPush } from '../lib/push';
import { type Classrooms, loadClassrooms, showIdentitySheet } from '../lib/identities';
import { refreshStudents, signOut, switchMode, useSession } from '../lib/session';
import { colors } from '../theme';

export default function StudentAccountScreen() {
  const { token, students } = useSession();
  const [teacher, setTeacher] = useState<Classrooms | null>(null);

  const [notify, setNotify] = useState<boolean | null>(null);

  const enableNotifications = async () => {
    if (!notify) await registerForPush();
    const allowed = await notificationsAllowed();
    // 已經開了要關、或拒絕過（系統不會再問）：都只能到手機的設定改
    if (notify || !allowed) void Linking.openSettings();
    setNotify(allowed);
  };

  useFocusEffect(
    useCallback(() => {
      void notificationsAllowed().then(setNotify);
      void refreshStudents();
      if (token) void loadClassrooms().then(setTeacher).catch(() => {});
    }, [token]),
  );

  const confirmSignOut = () =>
    Alert.alert('登出', token ? '老師和學生身分都會從這支手機登出。' : '之後用 LINE 登入就會接回來。', [
      { text: '取消', style: 'cancel' },
      { text: '登出', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <ScrollView style={groupedStyles.root} contentContainerStyle={groupedStyles.content}>
      {students.length > 0 && (
        <Section title="我是學生">
          {students.map((s) => (
            <Row key={s.id} title={s.classroom.name} subtitle={s.name} />
          ))}
        </Section>
      )}

      {token ? (
        <Section>
          <Row
            title="切換身分"
            subtitle="換回老師、小幫手"
            // 教室清單抓不到（沒網路）就直接切回老師目前的教室
            onPress={() =>
              teacher ? showIdentitySheet({ teacher, students, current: 'student' }) : void switchMode('teacher')
            }
            chevron
          />
        </Section>
      ) : (
        <Section footer="登入一次就會跟你的 LINE 連在一起，之後可以直接切換。">
          <Row title="我也是老師或小幫手" onPress={() => router.push('/add-teacher')} chevron />
        </Section>
      )}

      <Section footer="上課前一小時提醒你，課卡用完時也會通知。">
        <Row
          title="通知"
          subtitle={notify === null ? undefined : notify ? '已開啟' : '還沒開啟'}
          onPress={() => void enableNotifications()}
          chevron
        />
      </Section>

      <Section>
        <Row title="隱私權政策" onPress={() => Linking.openURL(`${API_URL}/privacy`)} chevron />
        <Row title="服務條款" onPress={() => Linking.openURL(`${API_URL}/terms`)} chevron />
      </Section>

      <Section>
        <Row title="登出" onPress={confirmSignOut} tint={colors.danger} />
      </Section>
    </ScrollView>
  );
}
