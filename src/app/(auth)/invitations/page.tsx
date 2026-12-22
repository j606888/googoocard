"use client";

import { Suspense, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useGetInviteTokenQuery } from "@/store/slices/memberships";
import { useGetMeQuery } from "@/store/slices/me";
import AuthScaffold from "../AuthScaffold";
import { Button } from "@/components/ui/button";
import { m, Motion } from "@/components/motion";
import Link from "next/link";
import { useGetClassroomsQuery } from "@/store/slices/classrooms";
import { useJoinInviteTokenMutation } from "@/store/slices/memberships";
import { roleLabel } from "@/lib/roles";

function InvitationsContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { data: inviteToken, isLoading: isLoadingInviteToken } =
    useGetInviteTokenQuery({ token }, { skip: !token });
  const { data: user, isLoading: isUserLoading } = useGetMeQuery();
  const { data: classrooms, isLoading: isClassroomsLoading } =
    useGetClassroomsQuery(undefined, { skip: !user });
  const [joinInviteToken, { isLoading: isJoiningInviteToken }] =
    useJoinInviteTokenMutation();
  const [hasJoined, setHasJoined] = useState(false);

  const isLoggedIn = !!user;
  const isValidToken = !!inviteToken;
  const alreadyJoined =
    !hasJoined &&
    classrooms?.classrooms.some(
      (classroom) => classroom.id === inviteToken?.classroomId
    );
  const isLoading =
    isUserLoading ||
    isLoadingInviteToken ||
    isClassroomsLoading ||
    isJoiningInviteToken;

  useEffect(() => {
    if (
      isLoggedIn &&
      isValidToken &&
      !alreadyJoined &&
      !hasJoined &&
      !isLoading
    ) {
      joinInviteToken({ token });
      setHasJoined(true);
    }
  }, [
    isLoggedIn,
    isValidToken,
    alreadyJoined,
    hasJoined,
    joinInviteToken,
    token,
    isLoading,
  ]);

  if (isLoading) {
    return (
      <AuthScaffold title="確認邀請中" subtitle="稍等一下，很快就好">
        <p className="flex items-center text-[15px] text-neutral-600" role="status">
          確認邀請中
          <Motion>
            <span className="inline-flex">
              {Array.from({ length: 3 }).map((_, index) => (
                <m.span
                  key={index}
                  animate={{ opacity: [0, 1, 0] }}
                  transition={{
                    duration: 1.5,
                    repeat: Infinity,
                    delay: index * 0.5,
                  }}
                >
                  .
                </m.span>
              ))}
            </span>
          </Motion>
        </p>
      </AuthScaffold>
    );
  }

  const classroomName = inviteToken?.classroom?.name ?? "";

  if (!isLoggedIn && isValidToken) {
    return (
      <AuthScaffold title="教室邀請" subtitle={`來自「${classroomName}」`}>
        <p className={BODY}>
          只差一步，就能以「{roleLabel(inviteToken?.role ?? "assistant")}」加入{" "}
          <span className="font-bold text-neutral-900">{classroomName}</span>。
        </p>
        <Actions>
          <Button asChild size="lg" className="w-full">
            <Link href={`/signup?token=${token}`}>註冊</Link>
          </Button>
          <Button asChild size="lg" variant="secondary" className="w-full">
            <Link href={`/login?token=${token}`}>登入</Link>
          </Button>
        </Actions>
      </AuthScaffold>
    );
  }

  if (!isLoggedIn && !isValidToken) {
    return (
      <AuthScaffold title="邀請連結失效了">
        <p className={BODY}>
          這個邀請連結已經失效，請教室管理員重新產生一個給你。
          <br />
          也可以直接註冊，開自己的教室。
        </p>
        <Actions>
          <Button asChild size="lg" className="w-full">
            <Link href="/signup">註冊</Link>
          </Button>
          <Button asChild size="lg" variant="secondary" className="w-full">
            <Link href="/login">登入</Link>
          </Button>
        </Actions>
      </AuthScaffold>
    );
  }

  if (alreadyJoined) {
    return (
      <AuthScaffold title="你已經在這間教室了">
        <p className={BODY}>
          你已經是 <span className="font-bold text-neutral-900">{classroomName}</span> 的成員，不用再加入一次。
        </p>
        <Actions>
          <Button asChild size="lg" className="w-full">
            <Link href="/today">回到今天</Link>
          </Button>
        </Actions>
      </AuthScaffold>
    );
  }

  if (isLoggedIn && !isValidToken) {
    return (
      <AuthScaffold title="邀請連結失效了">
        <p className={BODY}>這個邀請連結已經失效，請教室管理員重新產生一個給你。</p>
        <Actions>
          <Button asChild size="lg" className="w-full">
            <Link href="/today">回到今天</Link>
          </Button>
        </Actions>
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold title="加入成功" subtitle={classroomName}>
      <p className={BODY}>
        你已經加入 <span className="font-bold text-neutral-900">{classroomName}</span>，現在就進去看看。
      </p>
      <Actions>
        <Button asChild size="lg" className="w-full">
          <Link href="/today">回到今天</Link>
        </Button>
      </Actions>
    </AuthScaffold>
  );
}

const BODY = "text-[15px] leading-relaxed text-neutral-600";

/** 按鈕跟著表單欄寬（AuthScaffold 最寬 400px），不貼底、不拉滿螢幕。 */
const Actions = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-6 flex flex-col gap-3">{children}</div>
);

function InvitationsPageFallback() {
  return <p>載入中…</p>;
}

export default function InvitationsPage() {
  return (
    <Suspense fallback={<InvitationsPageFallback />}>
      <InvitationsContent />
    </Suspense>
  );
}
