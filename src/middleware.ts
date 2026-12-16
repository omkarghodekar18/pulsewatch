import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || "pa_session";

const PROTECTED_PREFIXES = ["/markets", "/watchlist", "/alerts", "/settings", "/bot"];
const AUTH_PAGES = ["/login", "/register"];

/**
 * Edge middleware — fast cookie-presence gate for UX (redirect to /login).
 * Real authorization ALWAYS happens server-side: every API route resolves
 * the user from the session and every page verifies via /auth/me.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  // "/" is handled by the client dashboard layout (it redirects to /login when
  // the session is missing) so the app entry always answers 200. Subroutes are
  // gated here for fast UX; real authorization stays server-side.
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected && !hasSessionCookie) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (hasSessionCookie && AUTH_PAGES.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.svg|.*\\.png|.*\\.ico).*)",
  ],
};
