import { verifyEmailSchema } from "@/server/auth/schemas/auth";
import { failure, success } from "@/server/api/responses/json";
import { verifyEmail } from "@/server/auth/auth-service";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/client-ip";
import { assertSameOrigin } from "@/server/auth/session";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = verifyEmailSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid verification token.", details: parsed.error.issues } },
        { status: 400 },
      );
    }

    const clientIp = getClientIp(request);
    await enforceRateLimit("verify.ip", clientIp, 15, 3600);

    const result = await verifyEmail(parsed.data.token);
    return success(result);
  } catch (error) {
    return failure(error, request);
  }
}
