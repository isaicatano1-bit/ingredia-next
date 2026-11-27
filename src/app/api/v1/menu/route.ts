import { failure, success } from "@/server/api/responses/json";
import { paginationSchema, readIdempotencyKey, validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { menuInputSchema } from "@/server/features/menu/menu-schemas";
import { createMenuItem, listMenu } from "@/server/features/menu/menu-service";
import { enforceRateLimit } from "@/server/security/rate-limit";

export async function GET(request: Request) {
  try {
    const { tenant } = await resolveTenant(request);
    const { page, limit } = validate(paginationSchema, Object.fromEntries(new URL(request.url).searchParams));
    return Response.json(await listMenu(tenant, page, limit));
  } catch (error) { return failure(error, request); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { user, tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await enforceRateLimit("menu.create", `${tenant.tenantId}:${user.id}`, 30);
    const result = await createMenuItem(tenant, validate(menuInputSchema, await request.json()), readIdempotencyKey(request));
    return success(result.data, 201);
  } catch (error) { return failure(error, request); }
}
