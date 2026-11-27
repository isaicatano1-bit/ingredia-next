import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { prisma } from "@/server/database/prisma";
import { getCookie, issueSession, readSessionDetails, sessionCookie, shouldRefreshSession, SESSION_COOKIE } from "@/server/auth/session";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    const [memberships, supplierMemberships] = await Promise.all([
      prisma.membership.findMany({
        where: { userId: user.id },
        select: { role: true, tenant: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.supplierMembership.findMany({
        where: { userId: user.id, supplierProfile: { archivedAt: null } },
        select: { role: true, supplierProfile: { select: { id: true, name: true, defaultCurrencyCode: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const response = success({
      user: {
        id: user.id,
        email: user.email,
        emailVerifiedAt: user.emailVerifiedAt,
        globalRole: user.globalRole,
        accountType: user.accountType,
        sellerBusinesses: supplierMemberships.map(({ role, supplierProfile }) => ({ ...supplierProfile, role })),
      },
      tenants: memberships.map(({ role, tenant }) => ({ ...tenant, role })),
    });
    response.headers.set("Cache-Control", "private, no-store");

    // Sliding session: refresh session token if approaching expiration
    const token = getCookie(request, SESSION_COOKIE);
    if (token) {
      try {
        const details = await readSessionDetails(token);
        if (shouldRefreshSession(details.exp)) {
          const freshToken = await issueSession(user.id, user.sessionVersion, details.jti);
          response.headers.append("Set-Cookie", sessionCookie(freshToken));
        }
      } catch {
        // Ignored; current valid session continues
      }
    }

    return response;
  } catch (error) {
    return failure(error, request);
  }
}
