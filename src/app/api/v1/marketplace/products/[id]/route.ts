import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { getMarketplaceProduct } from "@/server/features/marketplace/marketplace-service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await resolveTenant(request);
    return success(await getMarketplaceProduct(validate(z.uuid(), (await params).id)));
  } catch (error) { return failure(error, request); }
}
