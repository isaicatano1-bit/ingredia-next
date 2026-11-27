import type { RecipeAdditionalCosts } from "./recipe";
import type { MeasurementType } from "@/features/units/types/unit";

export type CostingPolicy = "SUPPLIER_OFFER" | "LATEST_CONFIRMED_PURCHASE";

export type RecipeCostingQuery = {
  policy?: CostingPolicy;
  /** Explicit supplier assignment per ingredient ID: { [ingredientId]: supplierId } */
  supplierOverrides?: Record<string, string>;
  /** Optional target gross margin (e.g. 0.35 for 35%) to calculate suggested selling price */
  targetMargin?: number;
  /** Optional proposed selling price to calculate actual gross margin */
  sellingPrice?: number;
  portionSellingPrice?: string;
  portions?: number;
};

type CostingUnit = { id: string; name: string; abbreviation: string; measurementType: MeasurementType };

type PriceSource = {
  supplierId: string;
  supplierName: string;
  catalogItemId?: string | null;
  packageQuantity?: string;
  packageUnit?: string;
  unitPrice: string;
  currencyCode: string;
  purchaseUnit: CostingUnit;
};

export type IngredientCostSource = PriceSource & (
  | { type: "SUPPLIER_OFFER"; offerId: string; supplierProductCode: string | null; catalogUnit?: CostingUnit }
  | { type: "LATEST_CONFIRMED_PURCHASE"; purchaseId: string; purchaseDate: string; purchaseLineId?: string }
);

export type CostingUnavailableReason =
  | "MISSING_PRICE"
  | "AMBIGUOUS_SUPPLIER_OFFERS"
  | "INCOMPATIBLE_UNITS"
  | "UNAVAILABLE_CONVERSION"
  | "CURRENCY_MISMATCH";

export type IngredientCostBreakdown = {
  recipeIngredientId: string;
  ingredientId: string;
  ingredientName: string;
  recipeQuantity: string;
  recipeUnit: CostingUnit;
  hasPrice: boolean;
  unavailableReason?: CostingUnavailableReason;
  unavailableDetails?: string;
  priceSource?: IngredientCostSource;
  convertedQuantity?: string; // Quantity expressed in the purchase/price unit
  normalizedUnitCost?: string;
  effectiveUnitCost?: string;
  consumptionUnit?: { id: string; name: string; abbreviation: string };
  effectiveWastePercent?: string;
  scaledQuantity?: string;
  grossQuantity?: string;
  subtotalCost?: string; // Subtotal for this ingredient line in recipe currency
};

export type RecipeCostingDto = {
  recipeId: string;
  recipeName: string;
  yieldQuantity: string;
  yieldUnit: {
    id: string;
    name: string;
    abbreviation: string;
  };
  policy: CostingPolicy;
  currencyCode: string | null;
  isComplete: boolean; // True if every ingredient has an applicable price and valid conversion
  totalCost: string | null; // Null if any ingredient is missing price or has error
  costPerServing: string | null; // totalCost / yieldQuantity
  suggestedSellingPrice?: {
    targetMargin: string;
    suggestedPrice: string;
    suggestedPricePerServing: string | null;
    suggestedPricePerPortion: string | null;
  } | null;
  actualGrossMargin?: {
    sellingPrice: string;
    margin: string; // Fraction e.g. "0.3500"
    percentage: string; // e.g. "35.00%"
  } | null;
  portionCount: number | null;
  requestedPortions: number | null;
  scaledYieldQuantity: string;
  preparationLossPercent: string;
  ingredientCost: string | null;
  additionalCost: string | null;
  additionalCostsPerBatch: RecipeAdditionalCosts | null;
  costPerPortion: string | null;
  portionProfitability: {
    sellingPrice: string;
    grossProfit: string;
    foodCostPercent: string;
    marginPercent: string;
    projectedBatchProfit: string;
  } | null;
  costBasis: "ESTIMATED_QUOTATION" | "CONFIRMED_PURCHASE";
  unavailableReason?: "COST_CURRENCY_MISMATCH" | "EMPTY_RECIPE";
  ingredients: IngredientCostBreakdown[];
};

