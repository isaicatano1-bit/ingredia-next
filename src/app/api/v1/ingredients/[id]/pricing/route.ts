import { z } from "zod";
import { success, failure } from "@/server/api/responses/json";
import { paginationSchema, validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { getIngredientPricing } from "@/server/features/ingredients/ingredient-pricing-service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { tenant } = await resolveTenant(request);
    const { page, limit } = validate(paginationSchema, Object.fromEntries(new URL(request.url).searchParams));
    return success(await getIngredientPricing(tenant, validate(z.uuid(), (await params).id), page, limit));
  } catch (error) { return failure(error, request); }
}
