import { registerSchema } from "@/server/auth/schemas/auth";
import { failure } from "@/server/api/responses/json";
import { register } from "@/server/auth/auth-service";
import { issueSession, sessionCookie, assertSameOrigin, assertSessionConfiguration } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid registration data.", details: parsed.error.issues } },
        { status: 400 },
      );
    }

    const clientIp = getClientIp(request);
    assertSessionConfiguration();
    // Protect against automated mass account creation by IP
    await enforceRateLimit("register.ip", clientIp, 5, 3600);
    // Protect against single-email spam
    await enforceRateLimit("register.email", parsed.data.email, 5, 3600);

    const origin = new URL(request.url).origin;
    const user = await register(parsed.data, origin);
    const token = await issueSession(user.id, user.sessionVersion);

    return Response.json(
      { data: { user: { id: user.id, email: user.email, emailVerifiedAt: user.emailVerifiedAt, createdAt: user.createdAt } } },
      { status: 201, headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error, request);
  }
}
