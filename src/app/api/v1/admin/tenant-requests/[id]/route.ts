import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { getTenantRequest } from "@/server/features/admin/admin-service";
import { uuidSchema } from "@/server/features/admin/admin-schemas";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) { try { await requirePlatformAdmin(request); const { id } = await context.params; if (!uuidSchema.safeParse(id).success) return Response.json({ error: { code: "INVALID_ID", message: "Invalid request ID." } }, { status: 400 }); return success(await getTenantRequest(id)); } catch (error) { return failure(error, request); } }
