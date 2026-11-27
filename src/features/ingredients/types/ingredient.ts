export type Ingredient = {
  id: string;
  name: string;
  purchaseUnitId: string;
  purchaseUnit: { id: string; name: string; abbreviation: string };
  category: string | null;
  consumptionUnit: { id: string; name: string; abbreviation: string };
  wastePercent: string;
  usableYieldPercent: string;
  conversions: { unitId: string; factor: string }[];
  createdAt: string;
};

export type CreateIngredientInput = {
  name: string;
  purchaseUnitId: string;
  category?: string | null;
  consumptionUnitId?: string | null;
  wastePercent?: number;
  conversions?: { unitId: string; factor: string }[];
};
