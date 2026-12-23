// 切換身分的選單：老師端「教室」分頁的標題和學生端的帳號頁共用。
// 老師身分每間教室一項，學生身分也是每間教室一項（同一間可以兩種都有）
import { router } from 'expo-router';
import { ActionSheetIOS, Alert } from 'react-native';

import { api } from './api';
import { refreshStudents, type StudentIdentity, switchClassroom, switchMode } from './session';
import { colors } from '../theme';

export type Classroom = { id: number; name: string; role: string };
export type Classrooms = { classrooms: Classroom[]; currentClassroomId: number | null };

const ROLE_LABEL: Record<string, string> = { owner: '管理員', admin: '管理員', teacher: '老師', assistant: '小幫手' };

export const loadClassrooms = () => api<Classrooms>('/api/classrooms');

export function showIdentitySheet({
  teacher,
  students,
  current,
}: {
  teacher: Classrooms | null;
  students: StudentIdentity[];
  /** 現在的身分；學生端不知道網頁裡選了哪一間，就不標 */
  current: 'teacher' | 'student';
}) {
  const failed = () => Alert.alert('切換失敗', '請稍後再試');
  const items: { label: string; disabled?: boolean; onPress: () => void }[] = [
    ...(teacher?.classrooms ?? []).map((c) => {
      const isCurrent = current === 'teacher' && c.id === teacher?.currentClassroomId;
      const label = students.length > 0 ? `${c.name.trim()} · ${ROLE_LABEL[c.role] ?? '老師'}` : c.name;
      return {
        label: isCurrent ? `${label}（目前）` : label,
        disabled: isCurrent,
        onPress: () => {
          const go = async () => {
            if (c.id !== teacher?.currentClassroomId) await switchClassroom(c.id);
            if (current === 'student') await switchMode('teacher');
          };
          go().catch(failed);
        },
      };
    }),
    ...students.map((s) => ({
      label: `${s.classroom.name.trim()} · 學生`,
      onPress: () => {
        // 本來就在學生端（從帳號頁選另一間教室）：收掉帳號頁，回到分頁
        if (current === 'student' && router.canDismiss()) router.dismissAll();
        void switchMode('student', s.id).catch(failed);
      },
    })),
  ];
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: students.length > 0 && teacher ? '切換身分' : '切換教室',
      options: [...items.map((i) => i.label), '取消'],
      cancelButtonIndex: items.length,
      disabledButtonIndices: items.flatMap((item, i) => (item.disabled ? [i] : [])),
      tintColor: colors.primaryDark,
    },
    (i) => items[i]?.onPress(),
  );
  // 下次打開就是最新的（剛登記、老師剛綁好）
  void refreshStudents();
}
