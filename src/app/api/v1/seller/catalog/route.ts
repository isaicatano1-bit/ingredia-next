import { z } from "zod";
import { AppError } from "@/server/api/errors/app-error";
import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { createProduct, listProducts, requireSellerBusiness } from "@/server/features/sellers/catalog-service";
import { readCatalogUpload } from "@/server/features/sellers/catalog-upload";
import { enforceRateLimit } from "@/server/security/rate-limit";

const querySchema = z.object({
  supplierId: z.uuid(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});

function parseQuery(request: Request) {
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) throw new AppError("El negocio o la página no son válidos.", 400, "VALIDATION_ERROR");
  return parsed.data;
}

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    const { supplierId, page } = parseQuery(request);
    await requireSellerBusiness(user.id, supplierId);

    return success(await listProducts(supplierId, page));
  } catch (error) {
    return failure(error, request);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);
    const { supplierId } = parseQuery(request);
    const business = await requireSellerBusiness(user.id, supplierId, true);
    await enforceRateLimit("seller.catalog.create", user.id, 40, 3600);
    const upload = await readCatalogUpload(request);
    return success(await createProduct(supplierId, business.defaultCurrencyCode, upload), 201);
  } catch (error) {
    return failure(error, request);
  }
}
