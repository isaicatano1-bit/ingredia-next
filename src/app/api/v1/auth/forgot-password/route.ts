import { forgotPasswordSchema } from "@/server/auth/schemas/auth";
import { failure, success } from "@/server/api/responses/json";
import { requestPasswordReset } from "@/server/auth/auth-service";
import { assertSameOrigin } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid email format.", details: parsed.error.issues } },
        { status: 400 },
      );
    }

    const clientIp = getClientIp(request);
    await enforceRateLimit("recovery.ip", clientIp, 10, 3600);
    await enforceRateLimit("recovery.email", parsed.data.email, 3, 3600);

    const origin = new URL(request.url).origin;
    const result = await requestPasswordReset(parsed.data.email, origin);

    return success(result);
  } catch (error) {
    return failure(error, request);
  }
}
