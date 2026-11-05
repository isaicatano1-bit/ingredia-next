import "server-only";
import type { MeasurementType } from "@/server/features/units/unit-repository";

export type CostingPolicy = "SUPPLIER_OFFER" | "LATEST_CONFIRMED_PURCHASE";

export type RecipeCostingQuery = {
  policy?: CostingPolicy;
  /** Explicit supplier assignment per ingredient ID: { [ingredientId]: supplierId } */
  supplierOverrides?: Record<string, string>;
  /** Optional target gross margin (e.g. 0.35 for 35%) to calculate suggested selling price */
  targetMargin?: number;
  /** Optional proposed selling price to calculate actual gross margin */
  sellingPrice?: number;
};

export type IngredientCostSource =
  | {
      type: "SUPPLIER_OFFER";
      supplierId: string;
      supplierName: string;
      offerId: string;
      supplierProductCode: string | null;
      unitPrice: string;
      currencyCode: string;
      purchaseUnit: {
        id: string;
        name: string;
        abbreviation: string;
        measurementType: MeasurementType;
      };
    }
  | {
      type: "LATEST_CONFIRMED_PURCHASE";
      supplierId: string;
      supplierName: string;
      purchaseId: string;
      purchaseDate: string;
      unitPrice: string;
      currencyCode: string;
      purchaseUnit: {
        id: string;
        name: string;
        abbreviation: string;
        measurementType: MeasurementType;
      };
    };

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
  recipeUnit: {
    id: string;
    name: string;
    abbreviation: string;
    measurementType: MeasurementType;
  };
  hasPrice: boolean;
  unavailableReason?: CostingUnavailableReason;
  unavailableDetails?: string;
  priceSource?: IngredientCostSource;
  convertedQuantity?: string; // Quantity expressed in the purchase/price unit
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
  } | null;
  actualGrossMargin?: {
    sellingPrice: string;
    margin: string; // Fraction e.g. "0.3500"
    percentage: string; // e.g. "35.00%"
  } | null;
  ingredients: IngredientCostBreakdown[];
};

