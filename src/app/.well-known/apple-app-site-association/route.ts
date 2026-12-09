import { NextResponse } from "next/server";

// iOS universal links：裝了老師端 App 的手機點邀請連結（/invitations?token=…）會直接開 App
// （mobile/src/app/+native-intent.tsx 接手）。只列邀請連結，其他網址照舊開瀏覽器。
// 要整個關掉就讓這支回 404——Apple 幾天內會更新快取。
const association = {
  applinks: {
    details: [
      {
        appIDs: ["MU75KPDK26.com.googoocard.app"],
        components: [{ "/": "/invitations", "?": { token: "?*" } }],
      },
    ],
  },
};

export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(association);
}
