import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { describeAttendanceSubmitError } from "../attendanceSubmitError";
import { useMemo, useState } from "react";
import {
  useGetAttendanceQuery,
  useUpdateAttendanceMutation,
} from "@/store/slices/lessons";
import PeriodAttendanceForm, { type DropInToCharge } from "../PeriodAttendanceForm";
import { useChargeDropIns } from "../useChargeDropIns";

const EditPeriod = () => {
  const { id, periodId } = useParams();
  const [updateAttendance, { isLoading }] = useUpdateAttendanceMutation();
  const { data: attendanceRecords, isLoading: isRecordsLoading } = useGetAttendanceQuery({
    id: Number(id),
    periodId: Number(periodId),
  });
  const defaultSelectedIds = useMemo(
    () => attendanceRecords?.map((record) => record.studentId) || [],
    [attendanceRecords]
  );
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { chargeDropIns, isCharging } = useChargeDropIns({ id: Number(id), periodId: Number(periodId) });

  const handleSubmit = async (
    studentIds: number[],
    leaveStudentIds?: number[],
    cardChoices?: Record<string, number>,
    dropIns?: DropInToCharge[]
  ) => {
    // 整期課可以全員請假（leaveStudentIds 有值 = 這門課有整期學生）。
    if (studentIds.length === 0 && leaveStudentIds === undefined) {
      setError("請至少選一位學生");
      return;
    }

    try {
      await updateAttendance({
        id: Number(id),
        periodId: Number(periodId),
        studentIds,
        leaveStudentIds,
        cardChoices,
      }).unwrap();
    } catch (err) {
      toast.error(`儲存失敗：${describeAttendanceSubmitError(err).message}`);
      return;
    }
    await chargeDropIns(dropIns);
    router.push(`/lessons/${id}/periods/${periodId}/check-success?justSubmitted=1`);
  };

  return (
    <>
      <PeriodAttendanceForm
        defaultSelectedIds={defaultSelectedIds}
        onSubmit={handleSubmit}
        submitLabel="更新點名"
        error={error}
        isLoading={isLoading || isCharging}
        isRecordsLoading={isRecordsLoading}
      />
    </>
  );
};

export default EditPeriod;
