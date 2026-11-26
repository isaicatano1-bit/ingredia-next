import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { revokeAllSessions } from "@/server/auth/auth-service";
import { assertSameOrigin, clearedSessionCookie } from "@/server/auth/session";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);

    await revokeAllSessions(user.id);

    const response = success({
      success: true,
      message: "All active sessions have been revoked. Please log in again.",
    });
    response.headers.append("Set-Cookie", clearedSessionCookie());
    return response;
  } catch (error) {
    return failure(error, request);
  }
}
