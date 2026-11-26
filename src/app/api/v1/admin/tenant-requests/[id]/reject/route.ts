import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { rejectionSchema, uuidSchema } from "@/server/features/admin/admin-schemas";
import { decideTenantRequest } from "@/server/features/admin/admin-service";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) { try { assertSameOrigin(request); const actor = await requirePlatformAdmin(request); const { id } = await context.params; if (!uuidSchema.safeParse(id).success) return Response.json({ error: { code: "INVALID_ID", message: "Invalid request ID." } }, { status: 400 }); await enforceRateLimit("admin.reject", actor.id, 30, 60); const parsed = rejectionSchema.safeParse(await request.json()); if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "A rejection reason of at least 10 characters is required." } }, { status: 400 }); return success(await decideTenantRequest(actor.id, id, "reject", parsed.data.reason)); } catch (error) { return failure(error, request); } }
