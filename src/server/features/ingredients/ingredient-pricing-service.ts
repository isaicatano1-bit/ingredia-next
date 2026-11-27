import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { withTenantClient } from "@/server/database/tenant-pool";
import {
  findSupplierOffersForIngredients, listConfirmedIngredientPrices,
} from "@/server/features/recipes/costing/recipe-costing-repository";
import { describePrice, normalizePrice } from "@/server/features/recipes/costing/recipe-costing-service";
import { findUnitReference } from "@/server/features/units/unit-reference-repository";
import { findIngredient } from "./ingredient-repository";

export function getIngredientPricing(tenant: AuthorizedTenant, id: string, page: number, limit: number) {
  return withTenantClient(tenant, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const ingredient = await findIngredient(client, id);
    if (!ingredient) throw new AppError("Ingredient not found.", 404, "NOT_FOUND");
    const anchor = await findUnitReference(client, ingredient.consumption_unit_id ?? ingredient.purchase_unit_id);
    if (!anchor) throw new Error("Ingredient consumption unit could not be loaded");
    const offers = await findSupplierOffersForIngredients(client, [id]);
    const history = await listConfirmedIngredientPrices(client, id, limit, (page - 1) * limit);
    const toPrice = (row: Parameters<typeof describePrice>[0]) => {
      const source = describePrice(row);
      try {
        const cost = normalizePrice(source, anchor, ingredient.conversions, ingredient.waste_percent);
        return { source, normalizedUnitCost: cost.normalized.toString(), effectiveUnitCost: cost.effective.toString(), unavailableReason: null };
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return { source, normalizedUnitCost: null, effectiveUnitCost: null, unavailableReason: error.code };
      }
    };
    return {
      consumptionUnit: anchor,
      quotations: offers.map(toPrice),
      history: { data: history.rows.map(toPrice), meta: { total: history.total, limit, page } },
    };
  });
}
