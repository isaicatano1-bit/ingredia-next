import { z } from "zod";
import { AppError } from "@/server/api/errors/app-error";
import { failure, success } from "@/server/api/responses/json";
import { resolveTenant } from "@/server/auth/authorization";
import { calculateRecipeCost } from "@/server/features/recipes/costing/recipe-costing-service";
import type { CostingPolicy } from "@/server/features/recipes/costing/recipe-costing-types";

type Context = { params: Promise<{ id: string }> };

const querySchema = z.object({
  policy: z.enum(["SUPPLIER_OFFER", "LATEST_CONFIRMED_PURCHASE"]).default("SUPPLIER_OFFER"),
  targetMargin: z.coerce.number().min(0).max(0.9999).optional(),
  sellingPrice: z.coerce.number().positive().optional(),
  supplierOverrides: z.string().optional(), // JSON-encoded string { [ingredientId]: supplierId }
});

async function parseRecipeId(context: Context): Promise<string> {
  const params = await context.params;
  const result = z.string().uuid().safeParse(params.id);
  if (!result.success) throw new AppError("Invalid recipe ID.", 400, "INVALID_ID");
  return result.data;
}

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { tenant } = await resolveTenant(request);
    const recipeId = await parseRecipeId(context);

    const url = new URL(request.url);
    const parsedQuery = querySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsedQuery.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid query parameters.", details: parsedQuery.error.issues } },
        { status: 400 },
      );
    }

    let parsedSupplierOverrides: Record<string, string> | undefined;
    if (parsedQuery.data.supplierOverrides) {
      try {
        const raw = JSON.parse(parsedQuery.data.supplierOverrides);
        if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
          parsedSupplierOverrides = raw as Record<string, string>;
        }
      } catch {
        return Response.json(
          { error: { code: "VALIDATION_ERROR", message: "supplierOverrides must be a valid JSON object." } },
          { status: 400 },
        );
      }
    }

    const costResult = await calculateRecipeCost(tenant, recipeId, {
      policy: parsedQuery.data.policy as CostingPolicy,
      targetMargin: parsedQuery.data.targetMargin,
      sellingPrice: parsedQuery.data.sellingPrice,
      supplierOverrides: parsedSupplierOverrides,
    });

    return success(costResult);
  } catch (error) {
    return failure(error);
  }
}

