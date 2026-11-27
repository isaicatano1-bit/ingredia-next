import { failure } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { listMarketplaceProducts } from "@/server/features/marketplace/marketplace-service";
import { marketplaceQuerySchema } from "@/server/features/marketplace/schemas";

export async function GET(request: Request) {
  try {
    await resolveTenant(request);
    return Response.json(await listMarketplaceProducts(validate(marketplaceQuerySchema, Object.fromEntries(new URL(request.url).searchParams))));
  } catch (error) { return failure(error, request); }
}
