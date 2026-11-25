import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { uuidSchema } from "@/server/features/admin/admin-schemas";
import { decideTenantRequest, recordProvisioningFailure } from "@/server/features/admin/admin-service";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) { let id = ""; try { assertSameOrigin(request); const actor = await requirePlatformAdmin(request); const params = await context.params; id = params.id; if (!uuidSchema.safeParse(id).success) return Response.json({ error: { code: "INVALID_ID", message: "Invalid request ID." } }, { status: 400 }); await enforceRateLimit("admin.approve", actor.id, 20, 60); return success(await decideTenantRequest(actor.id, id, "approve")); } catch (error) { if (id) await recordProvisioningFailure(id).catch(() => undefined); return failure(error); } }
