import { failure, success } from "@/server/api/responses/json";
import { requirePlatformAdmin } from "@/server/auth/authorization";
import { getAdminOverview } from "@/server/features/admin/admin-service";
export async function GET(request: Request) { try { await requirePlatformAdmin(request); return success(await getAdminOverview()); } catch (error) { return failure(error, request); } }
