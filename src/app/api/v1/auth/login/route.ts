import { loginSchema } from "@/server/auth/schemas/auth";
import { failure } from "@/server/api/responses/json";
import { authenticateCredentials } from "@/server/auth/auth-service";
import { issueSession, sessionCookie, assertSameOrigin, assertSessionConfiguration } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid credentials.", details: parsed.error.issues } },
        { status: 400 },
      );
    }

    assertSessionConfiguration();
    const clientIp = getClientIp(request);
    // Rate limit the IP to prevent brute-force spraying
    await enforceRateLimit("login.ip", clientIp, 25, 900);
    // Rate limit the specific IP + Email combination so an attacker cannot lock out an innocent user
    await enforceRateLimit("login.ip_account", `${clientIp}:${parsed.data.email}`, 6, 900);

    const user = await authenticateCredentials(parsed.data);
    const token = await issueSession(user.id, user.sessionVersion);

    return Response.json(
      { data: { user: { id: user.id, email: user.email, emailVerifiedAt: user.emailVerifiedAt, createdAt: user.createdAt } } },
      { headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error, request);
  }
}
