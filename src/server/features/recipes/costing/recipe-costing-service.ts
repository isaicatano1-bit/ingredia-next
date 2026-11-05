import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import { withTenantClient } from "@/server/database/tenant-pool";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { convertQuantity, type UnitReference } from "@/server/features/units/unit-conversion";
import {
  calculateActualGrossMargin,
  calculateIngredientLineCost,
  calculateSuggestedSellingPrice,
  formatCost,
  formatMoney,
  toDecimal,
} from "./recipe-costing-calculator";
import * as repository from "./recipe-costing-repository";
import type {
  CostingPolicy,
  IngredientCostBreakdown,
  IngredientCostSource,
  RecipeCostingDto,
  RecipeCostingQuery,
} from "./recipe-costing-types";
import { Prisma } from "@prisma/client";

const { Decimal } = Prisma;

export async function calculateRecipeCost(
  tenant: AuthorizedTenant,
  recipeId: string,
  query: RecipeCostingQuery = {},
): Promise<RecipeCostingDto> {
  const policy: CostingPolicy = query.policy ?? "SUPPLIER_OFFER";
  const supplierOverrides = query.supplierOverrides ?? {};

  return withTenantClient(tenant, async (client) => {
    const recipeData = await repository.findRecipeForCosting(client, recipeId);
    if (!recipeData) {
      throw new AppError("Recipe not found.", 404, "NOT_FOUND");
    }

    const ingredientIds = Array.from(
      new Set(recipeData.ingredients.map((item) => item.ingredient_id)),
    );

    // Fetch candidate prices based on policy
    const [supplierOffers, confirmedPurchases] = await Promise.all([
      policy === "SUPPLIER_OFFER"
        ? repository.findSupplierOffersForIngredients(client, ingredientIds)
        : Promise.resolve([]),
      policy === "LATEST_CONFIRMED_PURCHASE"
        ? repository.findLatestConfirmedPurchasesForIngredients(client, ingredientIds)
        : Promise.resolve([]),
    ]);

    // Group offers by ingredient_id
    const offersByIngredient = new Map<string, repository.RawSupplierOffer[]>();
    for (const offer of supplierOffers) {
      const list = offersByIngredient.get(offer.ingredient_id) ?? [];
      list.push(offer);
      offersByIngredient.set(offer.ingredient_id, list);
    }

    // Map confirmed purchases by ingredient_id
    const purchaseByIngredient = new Map<string, repository.RawConfirmedPurchasePrice>();
    for (const purchase of confirmedPurchases) {
      purchaseByIngredient.set(purchase.ingredient_id, purchase);
    }

    let detectedCurrency: string | null = null;
    let hasCurrencyMismatch = false;
    let allPricesComplete = true;

    let accumulatedCost = new Decimal(0);

    const breakdownList: IngredientCostBreakdown[] = [];

    for (const item of recipeData.ingredients) {
      const recipeUnit: UnitReference = {
        id: item.unit_id,
        name: item.unit_name,
        abbreviation: item.unit_abbreviation,
        measurementType: item.unit_measurement_type,
      };

      const breakdown: IngredientCostBreakdown = {
        recipeIngredientId: item.id,
        ingredientId: item.ingredient_id,
        ingredientName: item.ingredient_name,
        recipeQuantity: item.quantity,
        recipeUnit,
        hasPrice: false,
      };

      // 1. Resolve price source
      let selectedPriceSource: IngredientCostSource | null = null;

      if (policy === "SUPPLIER_OFFER") {
        const candidateOffers = offersByIngredient.get(item.ingredient_id) ?? [];
        const explicitSupplierId = supplierOverrides[item.ingredient_id];

        if (explicitSupplierId) {
          const matched = candidateOffers.find((o) => o.supplier_id === explicitSupplierId);
          if (!matched) {
            breakdown.unavailableReason = "MISSING_PRICE";
            breakdown.unavailableDetails = `No active offer found for specified supplier ID '${explicitSupplierId}'.`;
          } else {
            selectedPriceSource = {
              type: "SUPPLIER_OFFER",
              supplierId: matched.supplier_id,
              supplierName: matched.supplier_name,
              offerId: matched.id,
              supplierProductCode: matched.supplier_product_code,
              unitPrice: matched.last_known_unit_price,
              currencyCode: matched.currency_code,
              purchaseUnit: {
                id: matched.purchase_unit_id,
                name: matched.purchase_unit_name,
                abbreviation: matched.purchase_unit_abbreviation,
                measurementType: matched.purchase_unit_measurement_type,
              },
            };
          }
        } else {
          // No explicit supplier specified
          if (candidateOffers.length === 0) {
            breakdown.unavailableReason = "MISSING_PRICE";
            breakdown.unavailableDetails = "No active supplier offer available for this ingredient.";
          } else if (candidateOffers.length === 1) {
            const single = candidateOffers[0];
            selectedPriceSource = {
              type: "SUPPLIER_OFFER",
              supplierId: single.supplier_id,
              supplierName: single.supplier_name,
              offerId: single.id,
              supplierProductCode: single.supplier_product_code,
              unitPrice: single.last_known_unit_price,
              currencyCode: single.currency_code,
              purchaseUnit: {
                id: single.purchase_unit_id,
                name: single.purchase_unit_name,
                abbreviation: single.purchase_unit_abbreviation,
                measurementType: single.purchase_unit_measurement_type,
              },
            };
          } else {
            // Ambiguity: multiple suppliers offer this ingredient, none specified
            breakdown.unavailableReason = "AMBIGUOUS_SUPPLIER_OFFERS";
            breakdown.unavailableDetails = `Multiple supplier offers found (${candidateOffers.length}). Specify a supplier override to calculate cost without bias.`;
          }
        }
      } else {
        // LATEST_CONFIRMED_PURCHASE policy
        const confirmed = purchaseByIngredient.get(item.ingredient_id);
        if (!confirmed) {
          breakdown.unavailableReason = "MISSING_PRICE";
          breakdown.unavailableDetails = "No confirmed purchase found for this ingredient.";
        } else {
          selectedPriceSource = {
            type: "LATEST_CONFIRMED_PURCHASE",
            supplierId: confirmed.supplier_id,
            supplierName: confirmed.supplier_name,
            purchaseId: confirmed.purchase_id,
            purchaseDate: confirmed.purchase_date.toISOString(),
            unitPrice: confirmed.unit_price,
            currencyCode: confirmed.currency_code,
            purchaseUnit: {
              id: confirmed.purchase_unit_id,
              name: confirmed.purchase_unit_name,
              abbreviation: confirmed.purchase_unit_abbreviation,
              measurementType: confirmed.purchase_unit_measurement_type,
            },
          };
        }
      }

      if (!selectedPriceSource) {
        allPricesComplete = false;
        breakdownList.push(breakdown);
        continue;
      }

      breakdown.priceSource = selectedPriceSource;

      // 2. Currency consistency check
      if (!detectedCurrency) {
        detectedCurrency = selectedPriceSource.currencyCode;
      } else if (detectedCurrency !== selectedPriceSource.currencyCode) {
        hasCurrencyMismatch = true;
        allPricesComplete = false;
        breakdown.unavailableReason = "CURRENCY_MISMATCH";
        breakdown.unavailableDetails = `Offer currency (${selectedPriceSource.currencyCode}) does not match recipe costing currency (${detectedCurrency}).`;
        breakdownList.push(breakdown);
        continue;
      }

      // 3. Unit Conversion
      let convertedQty: InstanceType<typeof Decimal>;
      try {
        convertedQty = convertQuantity(
          item.quantity,
          recipeUnit,
          selectedPriceSource.purchaseUnit,
        );
      } catch (conversionError) {
        allPricesComplete = false;
        if (conversionError instanceof AppError) {
          breakdown.unavailableReason =
            conversionError.code === "INCOMPATIBLE_UNITS"
              ? "INCOMPATIBLE_UNITS"
              : "UNAVAILABLE_CONVERSION";
          breakdown.unavailableDetails = conversionError.message;
        } else {
          breakdown.unavailableReason = "UNAVAILABLE_CONVERSION";
          breakdown.unavailableDetails = "Failed to convert recipe unit to purchase unit.";
        }
        breakdownList.push(breakdown);
        continue;
      }

      breakdown.convertedQuantity = convertedQty.toString();

      // 4. Line Cost Calculation (exact decimal arithmetic)
      const lineCost = calculateIngredientLineCost(convertedQty, selectedPriceSource.unitPrice);
      breakdown.subtotalCost = formatCost(lineCost);
      breakdown.hasPrice = true;

      accumulatedCost = accumulatedCost.add(lineCost);
      breakdownList.push(breakdown);
    }

    const yieldQty = toDecimal(recipeData.header.yield_quantity);

    let totalCost: string | null = null;
    let costPerServing: string | null = null;
    let suggestedSellingPrice: RecipeCostingDto["suggestedSellingPrice"] = null;
    let actualGrossMargin: RecipeCostingDto["actualGrossMargin"] = null;

    if (allPricesComplete && !hasCurrencyMismatch && breakdownList.length > 0) {
      totalCost = formatCost(accumulatedCost);
      const perServing = accumulatedCost.div(yieldQty);
      costPerServing = formatCost(perServing);

      // Target Margin -> Suggested Selling Price
      if (typeof query.targetMargin === "number") {
        const suggestedTotal = calculateSuggestedSellingPrice(accumulatedCost, query.targetMargin);
        const suggestedServing = calculateSuggestedSellingPrice(perServing, query.targetMargin);
        suggestedSellingPrice = {
          targetMargin: toDecimal(query.targetMargin).toFixed(4),
          suggestedPrice: formatMoney(suggestedTotal),
          suggestedPricePerServing: formatMoney(suggestedServing),
        };
      }

      // Selling Price -> Actual Gross Margin
      if (typeof query.sellingPrice === "number") {
        const sellingPriceDecimal = toDecimal(query.sellingPrice);
        const actualMargin = calculateActualGrossMargin(sellingPriceDecimal, accumulatedCost);
        const percent = actualMargin.mul(100).toFixed(2);
        actualGrossMargin = {
          sellingPrice: formatMoney(sellingPriceDecimal),
          margin: actualMargin.toFixed(4),
          percentage: `${percent}%`,
        };
      }
    }

    return {
      recipeId: recipeData.header.id,
      recipeName: recipeData.header.name,
      yieldQuantity: recipeData.header.yield_quantity,
      yieldUnit: {
        id: recipeData.header.yield_unit_id,
        name: recipeData.header.yield_unit_name,
        abbreviation: recipeData.header.yield_unit_abbreviation,
      },
      policy,
      currencyCode: detectedCurrency,
      isComplete: allPricesComplete && !hasCurrencyMismatch,
      totalCost,
      costPerServing,
      suggestedSellingPrice,
      actualGrossMargin,
      ingredients: breakdownList,
    };
  });
}

