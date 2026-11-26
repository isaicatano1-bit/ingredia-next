import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { listAdminUsers } from "@/server/features/admin/admin-service";
import { z } from "zod";
const schema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(120).optional(), verified: z.enum(["true", "false"]).optional(), from: z.string().date().optional(), to: z.string().date().optional() });
export async function GET(request: Request) { try { await requirePlatformAdmin(request); const q = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams)); if (!q.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid filters." } }, { status: 400 }); const { page, limit, search, verified, from, to } = q.data; return success(await listAdminUsers(page, limit, search, verified === undefined ? undefined : verified === "true", from ? new Date(from) : undefined, to ? new Date(`${to}T23:59:59.999Z`) : undefined)); } catch (error) { return failure(error, request); } }
