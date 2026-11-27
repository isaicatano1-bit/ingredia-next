import { beforeEach, describe, expect, it, vi } from "vitest";
import { calculateRecipeCost } from "@/server/features/recipes/costing/recipe-costing-service";
import * as repository from "@/server/features/recipes/costing/recipe-costing-repository";
import type { AuthorizedTenant } from "@/server/auth/authorization";

vi.mock("@/server/database/tenant-pool", () => ({
  withTenantClient: vi.fn(async (_tenant, callback) => callback({ query: vi.fn() })),
}));

vi.mock("@/server/features/recipes/costing/recipe-costing-repository");

const mockTenant: AuthorizedTenant = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  schemaName: "tenant_11111111111141118111111111111111",
  role: "OWNER",
  name: "Test Restaurant",
};

describe("Recipe costing service", () => {
  const baseRecipeData: repository.CostingRecipeData = {
    header: {
      id: "recipe-1",
      name: "Arroz con Pollo",
      description: "Delicioso plato tradicional",
      yield_quantity: "4",
      yield_unit_id: "u-portion",
      yield_unit_name: "Portion",
      yield_unit_abbreviation: "portion",
    },
    ingredients: [
      {
        id: "ri-1",
        ingredient_id: "ing-rice",
        ingredient_name: "Rice",
        quantity: "500", // 500 grams
        unit_id: "u-g",
        unit_name: "Gram",
        unit_abbreviation: "g",
        unit_measurement_type: "MASS",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
      },
      {
        id: "ri-2",
        ingredient_id: "ing-chicken",
        ingredient_name: "Chicken Breast",
        quantity: "1", // 1 kg
        unit_id: "u-kg",
        unit_name: "Kilogram",
        unit_abbreviation: "kg",
        unit_measurement_type: "MASS",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calculates recipe total cost and cost per serving with single active supplier offers", async () => {
    vi.mocked(repository.findRecipeForCosting).mockResolvedValue(baseRecipeData);
    vi.mocked(repository.findSupplierOffersForIngredients).mockResolvedValue([
      {
        id: "off-1",
        supplier_id: "sup-1",
        supplier_name: "Supplier Rice Co",
        ingredient_id: "ing-rice",
        supplier_product_code: "RICE-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "4000.0000", // $4000 per kg -> 500g = $2000
        currency_code: "COP",
      },
      {
        id: "off-2",
        supplier_id: "sup-2",
        supplier_name: "Avícola Central",
        ingredient_id: "ing-chicken",
        supplier_product_code: "CHK-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "16000.0000", // $16000 per kg -> 1kg = $16000
        currency_code: "COP",
      },
    ]);

    const result = await calculateRecipeCost(mockTenant, "recipe-1", {
      targetMargin: 0.4, // 40% margin
      sellingPrice: 40000,
    });

    expect(result.isComplete).toBe(true);
    // Total cost = 2000 + 16000 = 18000.0000
    expect(result.totalCost).toBe("18000.0000");
    // Cost per serving = 18000 / 4 = 4500.0000
    expect(result.costPerServing).toBe("4500.0000");
    expect(result.currencyCode).toBe("COP");

    // Suggested price = 18000 / (1 - 0.4) = 18000 / 0.6 = 30000.00
    expect(result.suggestedSellingPrice?.suggestedPrice).toBe("30000.00");
    // Suggested price per serving = 30000 / 4 = 7500.00
    expect(result.suggestedSellingPrice?.suggestedPricePerServing).toBe("7500.00");

    // Actual margin for 40000 sale price = (40000 - 18000) / 40000 = 22000 / 40000 = 0.55 (55.00%)
    expect(result.actualGrossMargin?.margin).toBe("0.5500");
    expect(result.actualGrossMargin?.percentage).toBe("55.00%");

    // Verify converted quantity and subtotal per line
    const riceLine = result.ingredients.find((i) => i.ingredientId === "ing-rice")!;
    expect(riceLine.hasPrice).toBe(true);
    expect(riceLine.convertedQuantity).toBe("0.5");
    expect(riceLine.subtotalCost).toBe("2000.0000");

    const chickenLine = result.ingredients.find((i) => i.ingredientId === "ing-chicken")!;
    expect(chickenLine.hasPrice).toBe(true);
    expect(chickenLine.convertedQuantity).toBe("1");
    expect(chickenLine.subtotalCost).toBe("16000.0000");
  });

  it("handles missing supplier price gracefully without breaking the calculation", async () => {
    vi.mocked(repository.findRecipeForCosting).mockResolvedValue(baseRecipeData);
    // Only rice has an offer; chicken has none
    vi.mocked(repository.findSupplierOffersForIngredients).mockResolvedValue([
      {
        id: "off-1",
        supplier_id: "sup-1",
        supplier_name: "Supplier Rice Co",
        ingredient_id: "ing-rice",
        supplier_product_code: "RICE-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "4000.0000",
        currency_code: "COP",
      },
    ]);

    const result = await calculateRecipeCost(mockTenant, "recipe-1");

    expect(result.isComplete).toBe(false);
    expect(result.totalCost).toBeNull();
    expect(result.costPerServing).toBeNull();

    const chickenLine = result.ingredients.find((i) => i.ingredientId === "ing-chicken")!;
    expect(chickenLine.hasPrice).toBe(false);
    expect(chickenLine.unavailableReason).toBe("MISSING_PRICE");
  });

  it("handles multiple supplier offers by reporting ambiguity unless supplier is specified", async () => {
    vi.mocked(repository.findRecipeForCosting).mockResolvedValue(baseRecipeData);
    // Two suppliers offer chicken!
    vi.mocked(repository.findSupplierOffersForIngredients).mockResolvedValue([
      {
        id: "off-1",
        supplier_id: "sup-1",
        supplier_name: "Supplier Rice Co",
        ingredient_id: "ing-rice",
        supplier_product_code: "RICE-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "4000.0000",
        currency_code: "COP",
      },
      {
        id: "off-chk-1",
        supplier_id: "sup-chicken-cheap",
        supplier_name: "Cheap Chicken",
        ingredient_id: "ing-chicken",
        supplier_product_code: "CHK-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "14000.0000",
        currency_code: "COP",
      },
      {
        id: "off-chk-2",
        supplier_id: "sup-chicken-quality",
        supplier_name: "Quality Chicken",
        ingredient_id: "ing-chicken",
        supplier_product_code: "CHK-02",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "16000.0000",
        currency_code: "COP",
      },
    ]);

    // Case A: Without override -> Ambiguity detected, does not auto-pick the cheapest!
    const ambiguousResult = await calculateRecipeCost(mockTenant, "recipe-1");
    expect(ambiguousResult.isComplete).toBe(false);
    const chickenAmbiguous = ambiguousResult.ingredients.find((i) => i.ingredientId === "ing-chicken")!;
    expect(chickenAmbiguous.hasPrice).toBe(false);
    expect(chickenAmbiguous.unavailableReason).toBe("AMBIGUOUS_SUPPLIER_OFFERS");

    // Case B: With explicit supplier override -> Deterministic selection
    const resolvedResult = await calculateRecipeCost(mockTenant, "recipe-1", {
      supplierOverrides: { "ing-chicken": "sup-chicken-quality" },
    });
    expect(resolvedResult.isComplete).toBe(true);
    const chickenResolved = resolvedResult.ingredients.find((i) => i.ingredientId === "ing-chicken")!;
    expect(chickenResolved.hasPrice).toBe(true);
    expect(chickenResolved.priceSource?.supplierId).toBe("sup-chicken-quality");
    expect(chickenResolved.subtotalCost).toBe("16000.0000");
  });

  it("detects currency mismatch between ingredients and rejects adding them", async () => {
    vi.mocked(repository.findRecipeForCosting).mockResolvedValue(baseRecipeData);
    vi.mocked(repository.findSupplierOffersForIngredients).mockResolvedValue([
      {
        id: "off-1",
        supplier_id: "sup-1",
        supplier_name: "Supplier Rice Co",
        ingredient_id: "ing-rice",
        supplier_product_code: "RICE-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "1.5000",
        currency_code: "USD",
      },
      {
        id: "off-2",
        supplier_id: "sup-2",
        supplier_name: "Avícola Central",
        ingredient_id: "ing-chicken",
        supplier_product_code: "CHK-01",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        last_known_unit_price: "16000.0000",
        currency_code: "COP", // Different currency!
      },
    ]);

    const result = await calculateRecipeCost(mockTenant, "recipe-1");
    expect(result.isComplete).toBe(false);
    expect(result.totalCost).toBeNull();
    const chickenLine = result.ingredients.find((i) => i.ingredientId === "ing-chicken")!;
    expect(chickenLine.unavailableReason).toBe("CURRENCY_MISMATCH");
  });

  it("supports LATEST_CONFIRMED_PURCHASE policy", async () => {
    vi.mocked(repository.findRecipeForCosting).mockResolvedValue(baseRecipeData);
    vi.mocked(repository.findLatestConfirmedPurchasesForIngredients).mockResolvedValue([
      {
        purchase_id: "pur-1",
        supplier_id: "sup-1",
        supplier_name: "Supplier Rice Co",
        purchase_date: new Date("2026-10-15T10:00:00Z"),
        ingredient_id: "ing-rice",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        unit_price: "3800.0000",
        currency_code: "COP",
      },
      {
        purchase_id: "pur-2",
        supplier_id: "sup-2",
        supplier_name: "Avícola Central",
        purchase_date: new Date("2026-10-20T10:00:00Z"),
        ingredient_id: "ing-chicken",
        purchase_unit_id: "u-kg",
        purchase_unit_name: "Kilogram",
        purchase_unit_abbreviation: "kg",
        purchase_unit_measurement_type: "MASS",
        unit_price: "15500.0000",
        currency_code: "COP",
      },
    ]);

    const result = await calculateRecipeCost(mockTenant, "recipe-1", {
      policy: "LATEST_CONFIRMED_PURCHASE",
    });

    expect(result.isComplete).toBe(true);
    expect(result.policy).toBe("LATEST_CONFIRMED_PURCHASE");
    // Rice: 0.5 * 3800 = 1900. Chicken: 1 * 15500 = 15500. Total = 17400
    expect(result.totalCost).toBe("17400.0000");
    expect(result.costPerServing).toBe("4350.0000");
    expect(result.ingredients[0].priceSource?.type).toBe("LATEST_CONFIRMED_PURCHASE");
  });
});

