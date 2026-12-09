import { NextResponse, NextRequest } from 'next/server'
 
// This function can be marked `async` if using `await` inside
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isPublic =
    pathname === "/" ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/liff') ||
    pathname.startsWith('/signup') ||
    pathname.startsWith('/invitations') ||
    pathname.startsWith('/checkin/') ||
    pathname.startsWith('/checkin-display/') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/images') ||
    pathname.startsWith('/icons/') ||
    pathname === '/favicon.ico' ||
    pathname.startsWith('/icon.svg') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/public-students') ||
    pathname === '/privacy' ||
    pathname === '/terms'

  const token = req.cookies.get('auth_token');

  if (!isPublic && !token) {
    const signupUrl = new URL("/signup", req.url);
    signupUrl.searchParams.set("redirect", pathname);
    signupUrl.searchParams.set("token", req.nextUrl.searchParams.get("token") || "");
    return NextResponse.redirect(signupUrl);
  }

  return NextResponse.next()
}
