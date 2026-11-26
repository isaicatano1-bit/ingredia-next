import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { listTenantRequests } from "@/server/features/admin/admin-service";
import { TenantRequestStatus } from "@prisma/client";
import { z } from "zod";
const schema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(120).optional(), status: z.nativeEnum(TenantRequestStatus).optional() });
export async function GET(request: Request) { try { await requirePlatformAdmin(request); const q = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams)); if (!q.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid filters." } }, { status: 400 }); return success(await listTenantRequests(q.data.page, q.data.limit, q.data.status, q.data.search)); } catch (error) { return failure(error, request); } }
