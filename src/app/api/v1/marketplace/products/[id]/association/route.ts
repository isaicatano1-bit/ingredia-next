import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { associateMarketplaceProduct } from "@/server/features/marketplace/marketplace-service";
import { associationSchema } from "@/server/features/marketplace/schemas";
import { enforceRateLimit } from "@/server/security/rate-limit";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const { user, tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await enforceRateLimit("marketplace.associate", `${tenant.tenantId}:${user.id}`, 30);
    return success(await associateMarketplaceProduct(tenant, validate(z.uuid(), (await params).id), validate(associationSchema, await request.json())));
  } catch (error) { return failure(error, request); }
}
