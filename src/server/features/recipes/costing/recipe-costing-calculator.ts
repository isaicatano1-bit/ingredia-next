import "server-only";
import { Prisma } from "@prisma/client";
import { AppError } from "@/server/api/errors/app-error";

const { Decimal } = Prisma;

export type DecimalValue = InstanceType<typeof Decimal>;
export type DecimalInput = Prisma.Decimal | number | string;

export function toDecimal(val: DecimalInput): DecimalValue {
  try {
    const decimal = new Decimal(val);
    if (decimal.isFinite()) return decimal;
  } catch {
    throw new AppError("Invalid decimal value.", 400, "INVALID_DECIMAL");
  }
  throw new AppError("Decimal values must be finite.", 422, "INVALID_DECIMAL");
}

/**
 * Calculates the total cost of an ingredient item given:
 * - quantity: required quantity in the purchase/price unit
 * - unitPrice: unit price per purchase unit
 *
 * Intermediate calculations preserve full Decimal precision.
 * Final monetary line results are formatted to 4 decimal places for ingredients.
 */
export function calculateIngredientLineCost(
  quantity: DecimalInput,
  unitPrice: DecimalInput,
): DecimalValue {
  const q = toDecimal(quantity);
  const p = toDecimal(unitPrice);
  if (q.isNegative() || p.isNegative()) {
    throw new AppError("Quantity and unit price must be non-negative.", 400, "INVALID_AMOUNTS");
  }
  return q.mul(p);
}

/**
 * Calculates suggested selling price based on gross margin:
 * Formula: Selling Price = Total Cost / (1 - Target Gross Margin)
 *
 * Target gross margin must satisfy: 0 <= margin < 1.
 */
export function calculateSuggestedSellingPrice(
  totalCost: DecimalInput,
  targetGrossMargin: DecimalInput,
): DecimalValue {
  const cost = toDecimal(totalCost);
  const margin = toDecimal(targetGrossMargin);

  if (cost.isNegative()) {
    throw new AppError("Total cost cannot be negative.", 400, "INVALID_COST");
  }

  if (margin.isNegative() || margin.gte(1)) {
    throw new AppError(
      "Target gross margin must be greater than or equal to 0 and strictly less than 1 (100%).",
      400,
      "INVALID_TARGET_MARGIN",
    );
  }

  const denominator = new Decimal(1).sub(margin);
  return cost.div(denominator);
}

/**
 * Calculates actual gross margin from selling price and total cost:
 * Formula: Actual Gross Margin = (Selling Price - Total Cost) / Selling Price
 *
 * Selling price must be strictly positive.
 */
export function calculateActualGrossMargin(
  sellingPrice: DecimalInput,
  totalCost: DecimalInput,
): DecimalValue {
  const price = toDecimal(sellingPrice);
  const cost = toDecimal(totalCost);

  if (price.lte(0)) {
    throw new AppError("Selling price must be strictly greater than 0 to compute gross margin.", 400, "INVALID_SELLING_PRICE");
  }
  if (cost.isNegative()) {
    throw new AppError("Total cost cannot be negative.", 400, "INVALID_COST");
  }

  return price.sub(cost).div(price);
}

/**
 * Rounds a monetary Decimal value to the standard minor units of the currency.
 * By default:
 * - standard currencies (USD, EUR, etc.): 2 decimal places.
 * - 4 decimal places for cost evaluation and raw unit rates.
 */
export function formatMoney(val: DecimalValue, decimalPlaces = 2): string {
  return val.toFixed(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function formatCost(val: DecimalValue, decimalPlaces = 4): string {
  return val.toFixed(decimalPlaces, Decimal.ROUND_HALF_UP);
}

/** Round the suggested price up to the next cent so the target margin is met. */
export function formatSuggestedPrice(val: DecimalValue): string {
  return val.toFixed(2, Decimal.ROUND_CEIL);
}
