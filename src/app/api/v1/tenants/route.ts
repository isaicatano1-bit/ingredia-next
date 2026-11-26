import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { prisma } from "@/server/database/prisma";
import { assertSameOrigin } from "@/server/auth/session";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    const rows = await prisma.membership.findMany({ where: { userId: user.id }, select: { role: true, tenant: { select: { id: true, name: true, createdAt: true } } }, orderBy: { createdAt: "asc" } });
    return success(rows.map(({ role, tenant }) => ({ ...tenant, role })));
  } catch (error) { return failure(error, request); }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    await authenticate(request);
    return Response.json({ error: { code: "APPROVAL_REQUIRED", message: "Restaurant creation now requires an administrator-approved request. Submit it through /api/v1/tenant-requests." } }, { status: 410 });
  } catch(error) {
    return failure(error, request);
  }
}
