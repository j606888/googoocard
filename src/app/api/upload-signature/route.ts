import { NextResponse } from "next/server";
import crypto from "crypto";
import { decodeAuthToken } from "@/lib/auth";

// 上傳圖片時，前端先跟這支 API 要一個 Cloudinary 簽章，
// 再帶著簽章把檔案「直接」上傳到 Cloudinary（避開 serverless body 大小限制）。
// API secret 只留在伺服器端，不外洩。前端共用 src/lib/cloudinaryUpload.ts。

// 每種圖固定的資料夾與轉換——必須與前端送出的 transformation 完全一致，否則簽章驗證會失敗。
const UPLOAD_KINDS = {
  // 頭像：填滿、自動取景、256x256、自動壓縮。
  avatar: { folder: "student-avatars", transformation: "c_fill,g_auto,h_256,w_256,q_auto" },
  // 每月課表海報：不裁切，長邊最多 2000px（手機放大還看得清楚），自動壓縮。
  poster: { folder: "schedule-posters", transformation: "c_limit,h_2000,w_2000,q_auto" },
} as const;

type UploadKind = keyof typeof UPLOAD_KINDS;

export async function POST(request: Request) {
  const { userId } = await decodeAuthToken();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // No body (older clients) = avatar.
  const body = await request.json().catch(() => ({}));
  const kind: UploadKind = body?.kind === "poster" ? "poster" : "avatar";
  const { folder, transformation } = UPLOAD_KINDS[kind];

  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  if (!apiSecret || !apiKey || !cloudName) {
    return NextResponse.json(
      { error: "Cloudinary is not configured" },
      { status: 500 }
    );
  }

  const timestamp = Math.round(Date.now() / 1000);

  // 待簽章參數需依字母排序、以 & 串接，最後接上 api_secret 再做 sha1。
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}&transformation=${transformation}`;
  const signature = crypto
    .createHash("sha1")
    .update(paramsToSign + apiSecret)
    .digest("hex");

  return NextResponse.json({ signature, timestamp, apiKey, cloudName, folder, transformation });
}
