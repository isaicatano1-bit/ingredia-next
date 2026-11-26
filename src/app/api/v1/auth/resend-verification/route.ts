import { resendVerificationSchema } from "@/server/auth/schemas/auth";
import { failure, success } from "@/server/api/responses/json";
import { resendVerificationEmail } from "@/server/auth/auth-service";
import { assertSameOrigin, getCookie, readSession, SESSION_COOKIE } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const clientIp = getClientIp(request);
    await enforceRateLimit("resend_verify.ip", clientIp, 10, 3600);

    let userId: string | undefined;
    const token = getCookie(request, SESSION_COOKIE);
    if (token) {
      try {
        userId = await readSession(token);
      } catch {
        // Unauthenticated caller can supply email in body
      }
    }

    let email: string | undefined;
    const bodyText = await request.text();
    if (bodyText) {
      try {
        const body = JSON.parse(bodyText);
        const parsed = resendVerificationSchema.safeParse(body);
        if (parsed.success) {
          email = parsed.data.email;
        }
      } catch {
        // Invalid json ignored if userId is available
      }
    }

    if (!userId && !email) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Email is required to resend verification." } },
        { status: 400 },
      );
    }

    if (email) {
      await enforceRateLimit("resend_verify.email", email, 3, 3600);
    }

    const origin = new URL(request.url).origin;
    const result = await resendVerificationEmail({ userId, email }, origin);

    return success(result);
  } catch (error) {
    return failure(error, request);
  }
}
