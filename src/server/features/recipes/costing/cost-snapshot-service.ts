import "server-only";
import type { PoolClient } from "pg";
import { AppError } from "@/server/api/errors/app-error";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { withTenantClient } from "@/server/database/tenant-pool";
import { createOnce } from "@/server/database/idempotency/create-once";
import { calculateRecipeCostInTransaction } from "./recipe-costing-service";
import type { RecipeCostingQuery } from "./recipe-costing-types";
import { insertSnapshot, listSnapshots } from "./cost-snapshot-repository";
import { mapCostSnapshot } from "./cost-snapshot-mapper";

export async function saveCostSnapshot(client: PoolClient, recipeId: string, query: RecipeCostingQuery, requiredCurrency?: string) {
  const recipe = await client.query("SELECT id FROM recipes WHERE id=$1 AND archived_at IS NULL FOR SHARE", [recipeId]);
  if (!recipe.rowCount) throw new AppError("Recipe not found.", 404, "NOT_FOUND");
  const cost = await calculateRecipeCostInTransaction(client, recipeId, query);
  if (!cost.isComplete) throw new AppError("Resolve the missing or incompatible costs before saving.", 422, "INCOMPLETE_COST", cost);
  if (requiredCurrency && cost.currencyCode !== requiredCurrency) {
    throw new AppError("Menu price and recipe cost must use the same currency.", 422, "CURRENCY_MISMATCH");
  }
  if (requiredCurrency && !cost.costPerPortion) {
    throw new AppError("Define the recipe's portion count before publishing.", 422, "PORTIONS_REQUIRED");
  }
  return mapCostSnapshot(await insertSnapshot(client, recipeId, cost));
}

export function createCostSnapshot(tenant: AuthorizedTenant, recipeId: string, query: RecipeCostingQuery, key: string) {
  if (tenant.role === "MEMBER") throw new AppError("You do not have permission for this operation.", 403, "FORBIDDEN");
  return withTenantClient(tenant, (client) =>
    createOnce(client, tenant.tenantId, "recipes.snapshot.v1", key, { recipeId, query }, async () => {
      return saveCostSnapshot(client, recipeId, query);
    }),
  );
}

export function getCostSnapshots(tenant: AuthorizedTenant, id: string, page: number, limit: number) {
  return withTenantClient(tenant, async (client) => {
    const { rows, total } = await listSnapshots(client, id, limit, (page - 1) * limit);
    return { data: rows.map(mapCostSnapshot), meta: { total, page, limit } };
  });
}
