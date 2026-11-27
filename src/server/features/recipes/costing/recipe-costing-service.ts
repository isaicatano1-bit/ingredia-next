import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import { withTenantClient } from "@/server/database/tenant-pool";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { convertForIngredient } from "@/server/features/units/ingredient-conversion";
import { convertQuantity, type UnitReference } from "@/server/features/units/unit-conversion";
import type { PoolClient } from "pg";
import {
  calculateActualGrossMargin,
  calculateIngredientLineCost,
  calculateSuggestedSellingPrice,
  formatCost,
  formatMoney,
  formatSuggestedPrice,
  toDecimal,
} from "./recipe-costing-calculator";
import * as repository from "./recipe-costing-repository";
import type { IngredientCostBreakdown, IngredientCostSource, RecipeCostingDto, RecipeCostingQuery } from "./recipe-costing-types";
import { mapAdditionalCosts } from "../recipe-mapper";

type PriceRow = repository.RawSupplierOffer | repository.RawConfirmedPurchasePrice;

export function describePrice(row: PriceRow): IngredientCostSource {
  const isQuote = "last_known_unit_price" in row;
  const common = {
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    catalogItemId: row.catalog_item_id ?? null,
    packageQuantity: row.package_quantity ?? undefined,
    currencyCode: row.currency_code,
    purchaseUnit: {
      id: row.purchase_unit_id, name: row.purchase_unit_name,
      abbreviation: row.purchase_unit_abbreviation, measurementType: row.purchase_unit_measurement_type,
    },
  };
  if (isQuote) {
    const packageUnit = row.package_unit;
    return {
      ...common, type: "SUPPLIER_OFFER", offerId: row.id,
      supplierProductCode: row.supplier_product_code, unitPrice: row.last_known_unit_price,
      packageUnit,
      catalogUnit: packageUnit && row.catalog_measurement_type ? {
        id: `catalog:${packageUnit}`, name: packageUnit, abbreviation: packageUnit,
        measurementType: row.catalog_measurement_type,
      } : undefined,
    };
  }
  return {
    ...common, type: "LATEST_CONFIRMED_PURCHASE", purchaseId: row.purchase_id, purchaseLineId: row.line_id,
    purchaseDate: row.purchase_date.toISOString(), unitPrice: row.unit_price,
    packageUnit: row.package_quantity ? row.purchase_unit_abbreviation : undefined,
  };
}

function usableFraction(wastePercent: string) {
  return toDecimal(1).sub(toDecimal(wastePercent).div(100));
}

export function normalizePrice(
  source: IngredientCostSource,
  anchor: UnitReference,
  rules: NonNullable<repository.CostingRecipeData["ingredients"][number]["conversions"]>,
  wastePercent: string,
) {
  const packageSize = source.type === "SUPPLIER_OFFER" && source.catalogUnit
    ? convertQuantity(source.packageQuantity ?? "1", source.catalogUnit, source.purchaseUnit)
    : source.packageQuantity ?? "1";
  const quantity = convertForIngredient(packageSize, source.purchaseUnit, anchor, anchor, rules);
  const normalized = toDecimal(source.unitPrice).div(quantity);
  return { normalized, effective: normalized.div(usableFraction(wastePercent)) };
}

export async function calculateRecipeCost(tenant: AuthorizedTenant, recipeId: string, query: RecipeCostingQuery = {}) {
  return withTenantClient(tenant, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return calculateRecipeCostInTransaction(client, recipeId, query);
  });
}

export async function calculateRecipeCostInTransaction(
  client: PoolClient,
  recipeId: string,
  query: RecipeCostingQuery = {},
): Promise<RecipeCostingDto> {
  const policy = query.policy ?? "SUPPLIER_OFFER";
  const recipe = await repository.findRecipeForCosting(client, recipeId);
  if (!recipe) throw new AppError("Recipe not found.", 404, "NOT_FOUND");
  const { header } = recipe;
  const yieldQuantity = toDecimal(header.yield_quantity);
  const portionCount = header.portion_count ?? null;
  if (query.portions && !portionCount) {
    throw new AppError("Define the recipe's portion count before scaling it.", 422, "PORTIONS_REQUIRED");
  }
  const scale = query.portions && portionCount ? toDecimal(query.portions).div(portionCount) : toDecimal(1);
  const preparationLoss = header.preparation_loss_percent ?? "0";
  const ingredientIds = [...new Set(recipe.ingredients.map((item) => item.ingredient_id))];
  const rows = policy === "SUPPLIER_OFFER"
    ? await repository.findSupplierOffersForIngredients(client, ingredientIds)
    : await repository.findLatestConfirmedPurchasesForIngredients(client, ingredientIds);
  const prices = new Map<string, PriceRow[]>();
  for (const row of rows) {
    const candidates = prices.get(row.ingredient_id) ?? [];
    candidates.push(row);
    prices.set(row.ingredient_id, candidates);
  }

  const extras = mapAdditionalCosts(header);
  const extrasBatch = extras
    ? toDecimal(extras.labor).add(extras.packaging).add(extras.utilities).add(extras.overhead)
    : toDecimal(0);
  const extraCost = extrasBatch.mul(scale);
  let currencyCode: string | null = null;
  let foodCost = toDecimal(0);
  let currencyMismatch = false;
  const ingredients: IngredientCostBreakdown[] = [];

  for (const item of recipe.ingredients) {
    const recipeUnit: UnitReference = {
      id: item.unit_id, name: item.unit_name, abbreviation: item.unit_abbreviation, measurementType: item.unit_measurement_type,
    };
    const anchor: UnitReference = item.consumption_unit ?? {
      id: item.purchase_unit_id, name: item.purchase_unit_name,
      abbreviation: item.purchase_unit_abbreviation, measurementType: item.purchase_unit_measurement_type,
    };
    const waste = item.waste_percent ?? "0";
    const quantity = toDecimal(item.quantity).mul(scale);
    const required = quantity.div(usableFraction(preparationLoss));
    const row: IngredientCostBreakdown = {
      recipeIngredientId: item.id, ingredientId: item.ingredient_id, ingredientName: item.ingredient_name,
      recipeQuantity: item.quantity, recipeUnit, hasPrice: false, consumptionUnit: anchor,
      effectiveWastePercent: waste, scaledQuantity: quantity.toString(),
      grossQuantity: required.div(usableFraction(waste)).toString(),
    };
    ingredients.push(row);
    const override = policy === "SUPPLIER_OFFER" ? query.supplierOverrides?.[item.ingredient_id] : undefined;
    const candidates = (prices.get(item.ingredient_id) ?? []).filter((candidate) => !override || candidate.supplier_id === override);
    if (candidates.length !== 1) {
      row.unavailableReason = candidates.length > 1 ? "AMBIGUOUS_SUPPLIER_OFFERS" : "MISSING_PRICE";
      row.unavailableDetails = candidates.length > 1
        ? "Multiple quotations are available. Select a supplier for this ingredient."
        : "No eligible price was found for the selected costing policy.";
      continue;
    }
    const source = describePrice(candidates[0]);
    row.priceSource = source;
    currencyCode ??= source.currencyCode;
    if (currencyCode !== source.currencyCode) {
      currencyMismatch = true;
      row.unavailableReason = "CURRENCY_MISMATCH";
      row.unavailableDetails = `Price currency (${source.currencyCode}) differs from ${currencyCode}.`;
      continue;
    }
    try {
      const rules = item.conversions ?? [];
      const rate = normalizePrice(source, anchor, rules, waste);
      const consumed = convertForIngredient(required, recipeUnit, anchor, anchor, rules);
      const subtotal = calculateIngredientLineCost(consumed, rate.effective);
      row.convertedQuantity = subtotal.div(source.unitPrice).toString();
      row.normalizedUnitCost = rate.normalized.toString();
      row.effectiveUnitCost = rate.effective.toString();
      row.subtotalCost = formatCost(subtotal);
      row.hasPrice = true;
      foodCost = foodCost.add(subtotal);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      row.unavailableReason = error.code === "INCOMPATIBLE_UNITS" ? "INCOMPATIBLE_UNITS" : "UNAVAILABLE_CONVERSION";
      row.unavailableDetails = error.message;
    }
  }

  const extraMismatch = Boolean(extras && !extrasBatch.isZero() && currencyCode && extras.currencyCode !== currencyCode);
  const isComplete = ingredients.length > 0 && ingredients.every((item) => item.hasPrice) && !extraMismatch;
  const total = foodCost.add(extraCost);
  const scaledYield = yieldQuantity.mul(scale);
  const servings = query.portions ?? portionCount;
  const perPortion = servings ? total.div(servings) : null;
  const legacyServing = total.div(scaledYield);
  const target = query.targetMargin ?? header.target_margin;
  const portionPrice = query.portionSellingPrice ? toDecimal(query.portionSellingPrice) : null;
  const batchPrice = query.sellingPrice !== undefined ? toDecimal(query.sellingPrice) : null;
  const actualMargin = isComplete && batchPrice ? calculateActualGrossMargin(batchPrice, total) : null;

  return {
    recipeId: header.id, recipeName: header.name, yieldQuantity: header.yield_quantity,
    yieldUnit: { id: header.yield_unit_id, name: header.yield_unit_name, abbreviation: header.yield_unit_abbreviation },
    policy, costBasis: policy === "SUPPLIER_OFFER" ? "ESTIMATED_QUOTATION" : "CONFIRMED_PURCHASE",
    currencyCode: currencyMismatch || extraMismatch ? null : currencyCode,
    isComplete, totalCost: isComplete ? formatCost(total) : null,
    ingredientCost: isComplete ? formatCost(foodCost) : null, additionalCost: extraMismatch ? null : formatCost(extraCost),
    additionalCostsPerBatch: extras,
    costPerServing: isComplete ? formatCost(legacyServing) : null,
    costPerPortion: isComplete && perPortion ? formatCost(perPortion) : null,
    portionCount,
    requestedPortions: query.portions ?? null, scaledYieldQuantity: scaledYield.toString(), preparationLossPercent: preparationLoss,
    unavailableReason: extraMismatch ? "COST_CURRENCY_MISMATCH" : ingredients.length === 0 ? "EMPTY_RECIPE" : undefined,
    suggestedSellingPrice: isComplete && target !== undefined && target !== null ? {
      targetMargin: toDecimal(target).toFixed(4),
      suggestedPrice: formatMoney(calculateSuggestedSellingPrice(total, target)),
      suggestedPricePerServing: formatMoney(calculateSuggestedSellingPrice(legacyServing, target)),
      suggestedPricePerPortion: perPortion ? formatSuggestedPrice(calculateSuggestedSellingPrice(perPortion, target)) : null,
    } : null,
    actualGrossMargin: actualMargin && batchPrice ? {
      sellingPrice: formatMoney(batchPrice), margin: actualMargin.toFixed(4), percentage: `${actualMargin.mul(100).toFixed(2)}%`,
    } : null,
    portionProfitability: isComplete && portionPrice && perPortion && servings ? {
      sellingPrice: formatMoney(portionPrice),
      grossProfit: formatCost(portionPrice.sub(perPortion)),
      foodCostPercent: foodCost.div(servings).div(portionPrice).mul(100).toFixed(2),
      marginPercent: calculateActualGrossMargin(portionPrice, perPortion).mul(100).toFixed(2),
      projectedBatchProfit: formatCost(portionPrice.mul(servings).sub(total)),
    } : null,
    ingredients,
  };
}
