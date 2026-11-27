import type { IngredientCostSource, RecipeCostingDto } from "@/features/recipes/types/recipe-cost";
import type { CatalogProduct } from "@/features/sellers/catalog-types";
import type { MeasurementType } from "@/features/units/types/unit";
import type { Page } from "@/lib/api-client";

export type MarketplaceProduct = CatalogProduct & {
  supplier: { id: string; name: string; countryCode: string };
  measurementType: MeasurementType;
  normalizedPrice: { amount: string; currencyCode: string; unit: string } | null;
};
export type MarketplaceSupplier = MarketplaceProduct["supplier"] & { city: string | null; defaultCurrencyCode: string };
export type CostSnapshot = { id: string; recipeId: string; createdAt: string; result: RecipeCostingDto };
export type IngredientPrice = {
  source: IngredientCostSource;
  normalizedUnitCost: string | null;
  effectiveUnitCost: string | null;
  unavailableReason: string | null;
};
export type IngredientPricing = {
  consumptionUnit: { abbreviation: string };
  quotations: IngredientPrice[];
  history: Page<IngredientPrice>;
};
export type MenuItem = {
  id: string; recipeId: string; recipeName: string; name: string; salePrice: string; currencyCode: string; isPublished: boolean;
  publishedCost: {
    costPerPortion: string | null;
    costBasis: RecipeCostingDto["costBasis"];
    profitability: RecipeCostingDto["portionProfitability"];
  } | null;
};
