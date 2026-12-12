/**
 * Signed direct upload to Cloudinary (browser side). The server signs the exact
 * folder + transformation for `kind` (src/app/api/upload-signature/route.ts),
 * so the file never passes through our serverless body limit.
 */

export type UploadKind = "avatar" | "poster";

/** Cloudinary free plan: 10MB per image. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export type UploadedImage = { url: string; width: number | null; height: number | null };

export async function uploadToCloudinary(file: File, kind: UploadKind = "avatar"): Promise<UploadedImage> {
  const sigRes = await fetch("/api/upload-signature", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind }),
  });
  if (!sigRes.ok) throw new Error("Failed to get upload signature");
  const { signature, timestamp, apiKey, cloudName, folder, transformation } = await sigRes.json();

  const form = new FormData();
  form.append("file", file);
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("folder", folder);
  form.append("transformation", transformation);

  const upRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: "POST", body: form });
  if (!upRes.ok) throw new Error("Upload failed");
  const data = await upRes.json();
  return {
    url: data.secure_url as string,
    width: typeof data.width === "number" ? data.width : null,
    height: typeof data.height === "number" ? data.height : null,
  };
}
