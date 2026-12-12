import prisma from "@/lib/prisma";
import { badRequest } from "@/lib/apiError";

/**
 * 每月課表海報（一間教室一個月一張）。圖由老師簽章直傳 Cloudinary（kind "poster"），
 * 這裡只存網址——而且只收自己 cloud 的 schedule-posters 資料夾，學生點開的圖不會是
 * 隨便一個外部網址。
 */

export type SchedulePosterPayload = { month: string; imageUrl: string; width: number | null; height: number | null };

const select = { month: true, imageUrl: true, width: true, height: true } as const;

export function isOwnPosterUrl(url: string, cloudName = process.env.CLOUDINARY_CLOUD_NAME): boolean {
  if (!cloudName) return false;
  return (
    url.startsWith(`https://res.cloudinary.com/${cloudName}/image/upload/`) &&
    url.includes("/schedule-posters/") &&
    !/[\s"'<>]/.test(url)
  );
}

export async function getSchedulePoster(classroomId: number, month: string): Promise<SchedulePosterPayload | null> {
  return prisma.schedulePoster.findUnique({ where: { classroomId_month: { classroomId, month } }, select });
}

export async function setSchedulePoster(
  classroomId: number,
  month: string,
  input: { imageUrl: string; width?: number | null; height?: number | null }
): Promise<SchedulePosterPayload> {
  if (!isOwnPosterUrl(input.imageUrl)) throw badRequest("INVALID_POSTER_URL", "海報要用上傳的圖");
  const data = { imageUrl: input.imageUrl, width: input.width ?? null, height: input.height ?? null };
  return prisma.schedulePoster.upsert({
    where: { classroomId_month: { classroomId, month } },
    create: { classroomId, month, ...data },
    update: data,
    select,
  });
}

/** Only the row — the image stays on Cloudinary (cheap, and an old link keeps working). */
export async function deleteSchedulePoster(classroomId: number, month: string) {
  await prisma.schedulePoster.deleteMany({ where: { classroomId, month } });
}
