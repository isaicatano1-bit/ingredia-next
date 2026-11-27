export type RecipeAdditionalCosts = {
  currencyCode: string; labor: string; packaging: string; utilities: string; overhead: string;
};
export type RecipeInput = {
  category?: string | null; imageUrl?: string | null; portionCount?: number | null;
  preparationLossPercent?: number; targetMargin?: number | null;
  additionalCosts?: RecipeAdditionalCosts | null;
  name: string; description?: string; yieldQuantity: number; yieldUnitId: string;
  ingredients: Array<{ ingredientId: string; quantity: number; unitId: string; preparationNote?: string; wastePercent?: number | null }>;
};
export type Recipe = {
  id: string; name: string; description: string | null; yieldQuantity: number;
  category: string | null; imageUrl: string | null; portionCount: number | null;
  preparationLossPercent: string; targetMargin: string | null; additionalCosts: RecipeAdditionalCosts | null;
  yieldUnit: { id: string; name: string; abbreviation: string };
  ingredients: Array<{ id: string; ingredientId: string; ingredientName: string; quantity: number; unit: { id: string; name: string; abbreviation: string }; preparationNote: string | null; wastePercent: string | null }>;
  createdAt: string;
};
