import { z } from "zod";
import { AppError } from "@/server/api/errors/app-error";
import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { archiveProduct, getProduct, requireSellerBusiness, updateProduct } from "@/server/features/sellers/catalog-service";
import { readCatalogUpload } from "@/server/features/sellers/catalog-upload";
import { enforceRateLimit } from "@/server/security/rate-limit";

type Context = { params: Promise<{ id: string }> };
const productLocator = z.object({ id: z.uuid(), supplierId: z.uuid() });

async function locate(request: Request, context: Context) {
  const parsed = productLocator.safeParse({
    id: (await context.params).id,
    supplierId: new URL(request.url).searchParams.get("supplierId"),
  });
  if (!parsed.success) throw new AppError("El negocio o el producto no son válidos.", 400, "VALIDATION_ERROR");
  return parsed.data;
}

export async function GET(request: Request, context: Context) {
  try {
    const user = await authenticate(request);
    const { id, supplierId } = await locate(request, context);
    await requireSellerBusiness(user.id, supplierId);
    return success(await getProduct(id, supplierId));
  } catch (error) {
    return failure(error, request);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);
    const { id, supplierId } = await locate(request, context);
    const business = await requireSellerBusiness(user.id, supplierId, true);
    await enforceRateLimit("seller.catalog.update", user.id, 40, 3600);
    return success(await updateProduct(id, supplierId, user.id, business.defaultCurrencyCode, await readCatalogUpload(request)));
  } catch (error) {
    return failure(error, request);
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);
    const { id, supplierId } = await locate(request, context);
    await requireSellerBusiness(user.id, supplierId, true);
    await enforceRateLimit("seller.catalog.archive", user.id, 40, 3600);
    await archiveProduct(id, supplierId);
    return new Response(null, { status: 204 });
  } catch (error) {
    return failure(error, request);
  }
}
