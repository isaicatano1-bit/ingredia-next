import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import { convertQuantity, type DecimalInput, type UnitReference } from "./unit-conversion";
import type { Prisma } from "@prisma/client";

export type IngredientConversion = { unitId: string; factor: string };

/** Rules express how many consumption units one unit represents. */
export function convertForIngredient(
  quantity: DecimalInput,
  from: UnitReference,
  to: UnitReference,
  consumptionUnit: UnitReference,
  conversions: IngredientConversion[],
): Prisma.Decimal {
  if (from.id === to.id || conversions.length === 0) return convertQuantity(quantity, from, to);
  const fromRule = conversions.find((rule) => rule.unitId === from.id);
  const toRule = conversions.find((rule) => rule.unitId === to.id);
  if (!fromRule && !toRule) {
    try {
      return convertQuantity(quantity, from, to);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }
  const consumed = fromRule
    ? convertQuantity(quantity, from, from).mul(fromRule.factor)
    : convertQuantity(quantity, from, consumptionUnit);
  return toRule ? consumed.div(toRule.factor) : convertQuantity(consumed, consumptionUnit, to);
}
