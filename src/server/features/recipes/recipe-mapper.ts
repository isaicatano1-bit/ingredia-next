import "server-only";
import type { RecipeDto } from "./recipe-types";

export type RecipeCostFields = {
  portion_count: number | null; preparation_loss_percent: string; target_margin: string | null;
  cost_currency_code: string | null; labor_cost: string; packaging_cost: string; utilities_cost: string; overhead_cost: string;
};
export type RecipeHeaderRow = RecipeCostFields & {
  category: string | null; image_url: string | null;
  id: string; name: string; description: string | null; yield_quantity: string;
  yield_unit_id: string; yield_unit_name: string; yield_unit_abbreviation: string; created_at: Date;
};
export type RecipeIngredientRow = {
  id: string; ingredient_id: string; ingredient_name: string; quantity: string;
  unit_id: string; unit_name: string; unit_abbreviation: string; preparation_note: string | null; waste_percent: string | null;
};

export function mapAdditionalCosts(row: Partial<RecipeCostFields>) {
  if (!row.cost_currency_code) return null;
  return {
    currencyCode: row.cost_currency_code,
    labor: row.labor_cost ?? "0", packaging: row.packaging_cost ?? "0",
    utilities: row.utilities_cost ?? "0", overhead: row.overhead_cost ?? "0",
  };
}

export function mapRecipe(header: RecipeHeaderRow, ingredients: RecipeIngredientRow[]): RecipeDto {
  return {
    id: header.id,
    name: header.name,
    description: header.description,
    category: header.category,
    imageUrl: header.image_url,
    portionCount: header.portion_count,
    preparationLossPercent: header.preparation_loss_percent,
    targetMargin: header.target_margin,
    additionalCosts: mapAdditionalCosts(header),
    yieldQuantity: Number(header.yield_quantity),
    yieldUnit: { id: header.yield_unit_id, name: header.yield_unit_name, abbreviation: header.yield_unit_abbreviation },
    ingredients: ingredients.map((item) => ({
      id: item.id,
      ingredientId: item.ingredient_id,
      ingredientName: item.ingredient_name,
      quantity: Number(item.quantity),
      unit: { id: item.unit_id, name: item.unit_name, abbreviation: item.unit_abbreviation },
      preparationNote: item.preparation_note,
      wastePercent: item.waste_percent,
    })),
    createdAt: header.created_at.toISOString(),
  };
}
