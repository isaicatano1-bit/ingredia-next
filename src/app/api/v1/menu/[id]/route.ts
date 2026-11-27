import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { menuInputSchema } from "@/server/features/menu/menu-schemas";
import { editMenuItem, getMenuItem, unpublishMenuItem } from "@/server/features/menu/menu-service";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await resolveTenant(request);
    return success(await getMenuItem(tenant, validate(z.uuid(), (await params).id)));
  } catch (error) { return failure(error, request); }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const { tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    return success(await editMenuItem(tenant, validate(z.uuid(), (await params).id), validate(menuInputSchema, await request.json())));
  } catch (error) { return failure(error, request); }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const { tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await unpublishMenuItem(tenant, validate(z.uuid(), (await params).id), true);
    return new Response(null, { status: 204 });
  } catch (error) { return failure(error, request); }
}
