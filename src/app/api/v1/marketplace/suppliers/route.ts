import { failure } from "@/server/api/responses/json";
import { paginationSchema, validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { listMarketplaceSuppliers } from "@/server/features/marketplace/marketplace-service";

export async function GET(request: Request) {
  try {
    await resolveTenant(request);
    const { page, limit } = validate(paginationSchema, Object.fromEntries(new URL(request.url).searchParams));
    return Response.json(await listMarketplaceSuppliers(page, limit));
  } catch (error) { return failure(error, request); }
}
