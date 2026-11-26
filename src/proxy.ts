import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function redirect(path: string) {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const sessionToken =
    request.cookies.get("__Host-ingredia_session")?.value ||
    request.cookies.get("ingredia_session")?.value;

  const hasSession = Boolean(sessionToken);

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
    return redirect(`/login?${new URLSearchParams({ callbackUrl: pathname })}`);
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
  ],
};
