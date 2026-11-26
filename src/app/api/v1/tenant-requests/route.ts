import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { tenantRequestSchema } from "@/server/features/admin/admin-schemas";
import { createTenantRequest, listMyTenantRequests } from "@/server/features/admin/admin-service";
import { z } from "zod";

const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);
    await enforceRateLimit("tenant-requests.create", user.id, 5, 3600);
    const parsed = tenantRequestSchema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid tenant request data." } }, { status: 400 });
    return success(await createTenantRequest(user.id, parsed.data), 201);
  } catch (error) { return failure(error, request); }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    const query = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid pagination." } }, { status: 400 });
    return success(await listMyTenantRequests(user.id, query.data.page, query.data.limit));
  } catch (error) { return failure(error, request); }
}
