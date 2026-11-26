import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const sessionToken =
    request.cookies.get("__Host-ingredia_session")?.value ||
    request.cookies.get("ingredia_session")?.value;

  const hasSession = Boolean(sessionToken);

  const isAuthPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/forgot-password");

  const isProtectedPage =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin") ||
    pathname === "/bienvenida" ||
    pathname.startsWith("/vendedor") ||
    pathname.startsWith("/ingredients") ||
    pathname.startsWith("/suppliers") ||
    pathname.startsWith("/purchases") ||
    pathname.startsWith("/recipes");

  // Redirect unauthenticated users away from private application pages
  if (isProtectedPage && !hasSession) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Redirect authenticated users away from login/register
  if (isAuthPage && hasSession) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/bienvenida",
    "/vendedor/:path*",
    "/ingredients/:path*",
    "/suppliers/:path*",
    "/purchases/:path*",
    "/recipes/:path*",
    "/login",
    "/register",
    "/forgot-password",
  ],
};
