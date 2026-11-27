import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { readIdempotencyKey, validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { publicationSchema } from "@/server/features/menu/menu-schemas";
import { publishMenuItem, unpublishMenuItem } from "@/server/features/menu/menu-service";
import { enforceRateLimit } from "@/server/security/rate-limit";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const { user, tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await enforceRateLimit("menu.publish", `${tenant.tenantId}:${user.id}`, 30);
    const result = await publishMenuItem(tenant, validate(z.uuid(), (await params).id),
      validate(publicationSchema, await request.json()), readIdempotencyKey(request));
    return success(result.data);
  } catch (error) { return failure(error, request); }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const { tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await unpublishMenuItem(tenant, validate(z.uuid(), (await params).id));
    return new Response(null, { status: 204 });
  } catch (error) { return failure(error, request); }
}
