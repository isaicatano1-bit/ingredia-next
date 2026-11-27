import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import type { MeasurementType } from "@/features/units/types/unit";
import { Prisma } from "@prisma/client";

const { Decimal } = Prisma;

/**
 * Standard canonical conversion factors relative to the base unit of the measurement type:
 * - MASS base unit: "kg" (Kilogram)
 * - VOLUME base unit: "l" (Liter)
 * - COUNT base unit: "unit" (Single item)
 *
 * Each entry maps recognized abbreviations and canonical names (normalized in lowercase)
 * to its multiplier factor in terms of the base unit.
 * For example, 1 g = 0.001 kg.
 */
const MASS_CONVERSIONS: Record<string, string> = {
  kg: "1",
  kilogram: "1",
  kilograms: "1",
  kilo: "1",
  kilos: "1",
  g: "0.001",
  gram: "0.001",
  grams: "0.001",
  gr: "0.001",
  mg: "0.000001",
  milligram: "0.000001",
  milligrams: "0.000001",
  lb: "0.45359237",
  lbs: "0.45359237",
  pound: "0.45359237",
  pounds: "0.45359237",
  oz: "0.028349523125",
  ounce: "0.028349523125",
  ounces: "0.028349523125",
};

const VOLUME_CONVERSIONS: Record<string, string> = {
  l: "1",
  liter: "1",
  liters: "1",
  litre: "1",
  litres: "1",
  lt: "1",
  ml: "0.001",
  milliliter: "0.001",
  milliliters: "0.001",
  millilitre: "0.001",
  millilitres: "0.001",
  cc: "0.001",
  cl: "0.01",
  centiliter: "0.01",
  centiliters: "0.01",
  dl: "0.1",
  deciliter: "0.1",
  deciliters: "0.1",
  gal: "3.785411784",
  gallon: "3.785411784",
  gallons: "3.785411784",
  "fl oz": "0.0295735295625",
  floz: "0.0295735295625",
};

const COUNT_CONVERSIONS: Record<string, string> = {
  ea: "1",
  each: "1",
  unit: "1",
  units: "1",
  ud: "1",
  uds: "1",
  pc: "1",
  pcs: "1",
  piece: "1",
  pieces: "1",
  portion: "1",
  portions: "1",
  serving: "1",
  servings: "1",
  docena: "12",
  dozen: "12",
  doz: "12",
};

export type UnitReference = {
  id: string;
  name: string;
  abbreviation: string;
  measurementType: MeasurementType;
};

function normalizeToken(token: string): string {
  return token.trim().toLowerCase();
}

export function standardUnitFactor(unit: UnitReference): InstanceType<typeof Decimal> | null {
  const normAbbr = normalizeToken(unit.abbreviation);
  const normName = normalizeToken(unit.name);

  let table: Record<string, string> | null = null;
  if (unit.measurementType === "MASS") table = MASS_CONVERSIONS;
  else if (unit.measurementType === "VOLUME") table = VOLUME_CONVERSIONS;
  else if (unit.measurementType === "COUNT") table = COUNT_CONVERSIONS;

  if (!table) return null;

  const rawFactor = Object.hasOwn(table, normAbbr) ? table[normAbbr]
    : Object.hasOwn(table, normName) ? table[normName] : null;
  if (!rawFactor) return null;
  return new Decimal(rawFactor);
}

/**
 * Converts a numeric quantity from a source unit to a target unit.
 *
 * Rules:
 * 1. Both units must have identical or compatible measurement types.
 * 2. Cross-dimension conversions (e.g. MASS to VOLUME) are rejected without ingredient-specific density.
 * 3. Type "OTHER" has no automatic conversion.
 * 4. Units must be recognized with known conversion factors unless they are the exact same unit.
 *
 * Returns the converted quantity as an exact Decimal.
 */
export type DecimalInput = Prisma.Decimal | number | string;

export function convertQuantity(
  quantity: DecimalInput,
  fromUnit: UnitReference,
  toUnit: UnitReference,
): InstanceType<typeof Decimal> {
  const qty = new Decimal(quantity);
  if (!qty.isFinite() || qty.isNegative()) {
    throw new AppError("Conversion quantity must be finite and non-negative.", 400, "INVALID_QUANTITY");
  }

  // Exact same unit identifier: 1-to-1 conversion
  if (fromUnit.id === toUnit.id) {
    return qty;
  }

  // Dimension validation
  if (fromUnit.measurementType !== toUnit.measurementType) {
    throw new AppError(
      `Cannot convert between incompatible dimensions (${fromUnit.measurementType} to ${toUnit.measurementType}).`,
      422,
      "INCOMPATIBLE_UNITS",
    );
  }

  if (fromUnit.measurementType === "OTHER" || toUnit.measurementType === "OTHER") {
    throw new AppError(
      `Units with measurement type 'OTHER' cannot be converted automatically without an explicit rule.`,
      422,
      "UNAVAILABLE_CONVERSION",
    );
  }

  const fromFactor = standardUnitFactor(fromUnit);
  const toFactor = standardUnitFactor(toUnit);

  if (!fromFactor) {
    throw new AppError(
      `No conversion factor defined for unit '${fromUnit.name}' (${fromUnit.abbreviation}).`,
      422,
      "UNAVAILABLE_CONVERSION",
    );
  }

  if (!toFactor) {
    throw new AppError(
      `No conversion factor defined for unit '${toUnit.name}' (${toUnit.abbreviation}).`,
      422,
      "UNAVAILABLE_CONVERSION",
    );
  }

  // formula: targetQuantity = (quantity * fromFactor) / toFactor
  return qty.mul(fromFactor).div(toFactor);
}
