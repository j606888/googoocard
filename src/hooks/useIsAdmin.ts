import { useGetClassroomsQuery } from "@/store/slices/classrooms";
import { isAdminRole } from "@/lib/roles";

/** 我在目前這間教室是不是管理員；還沒載入時是 false。 */
export function useIsAdmin(): boolean {
  const { data } = useGetClassroomsQuery();
  return isAdminRole(data?.classrooms.find((c) => c.id === data.currentClassroomId)?.role);
}

/** 我在目前這間教室的角色（owner／admin／teacher／assistant）；還沒載入時是 undefined。 */
export function useMyRole(): string | undefined {
  const { data } = useGetClassroomsQuery();
  return data?.classrooms.find((c) => c.id === data.currentClassroomId)?.role;
}
