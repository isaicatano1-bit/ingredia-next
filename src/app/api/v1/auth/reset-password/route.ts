import { resetPasswordSchema } from "@/server/auth/schemas/auth";
import { failure, success } from "@/server/api/responses/json";
import { resetPassword } from "@/server/auth/auth-service";
import { assertSameOrigin, clearedSessionCookie } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid reset parameters.", details: parsed.error.issues } },
        { status: 400 },
      );
    }

    const clientIp = getClientIp(request);
    await enforceRateLimit("reset.ip", clientIp, 10, 3600);

    const result = await resetPassword(parsed.data);

    // Clear current cookie on reset to enforce fresh login with the new password
    const response = success(result);
    response.headers.append("Set-Cookie", clearedSessionCookie());
    return response;
  } catch (error) {
    return failure(error, request);
  }
}
