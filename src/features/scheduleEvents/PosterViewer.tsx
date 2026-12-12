"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

/**
 * 海報全螢幕看大圖：黑底、圖寬滿版、可以上下捲（長海報）；手機用兩指放大（瀏覽器原生）。
 * Esc、背景、右上角 X 都能關。
 */
export default function PosterViewer({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-50 overflow-y-auto bg-black/90"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="關閉"
        className="fixed right-3 top-3 z-10 grid size-10 cursor-pointer place-items-center rounded-full bg-black/60 text-white"
      >
        <X className="size-5" />
      </button>
      <div className="flex min-h-full items-center justify-center p-3 pt-16">
        {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary already sizes it; next/image adds nothing here */}
        <img src={src} alt={alt} className="h-auto w-full max-w-[720px] rounded-lg" onClick={(e) => e.stopPropagation()} />
      </div>
    </div>
  );
}
