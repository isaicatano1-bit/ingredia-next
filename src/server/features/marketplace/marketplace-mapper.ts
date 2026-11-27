import "server-only";
import { Prisma } from "@prisma/client";
import { AppError } from "@/server/api/errors/app-error";
import { mapProduct } from "@/server/features/sellers/catalog-mapper";
import { convertQuantity, type UnitReference } from "@/server/features/units/unit-conversion";
import type { MarketplaceRow } from "./marketplace-repository";

const baseUnits = { MASS: "kg", VOLUME: "l", COUNT: "unit", OTHER: null } as const;

export function catalogUnit(unit: string, measurementType: UnitReference["measurementType"]): UnitReference {
  return { id: `catalog:${unit}`, name: unit, abbreviation: unit, measurementType };
}

export function mapMarketplaceProduct(row: MarketplaceRow) {
  const price = row.currentPrice;
  const canonical = baseUnits[row.measurementType];
  let normalizedPrice: { amount: string; unit: string; currencyCode: string } | null = null;
  if (price && canonical && price.packageQuantity.gt(0)) {
    try {
      const quantity = convertQuantity(price.packageQuantity, catalogUnit(price.packageUnit, row.measurementType), catalogUnit(canonical, row.measurementType));
      normalizedPrice = { amount: new Prisma.Decimal(price.unitPrice).div(quantity).toString(), unit: canonical, currencyCode: price.currencyCode };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }
  return {
    ...mapProduct(row), supplier: row.supplierProfile, measurementType: row.measurementType, normalizedPrice,
    availability: row.availability?.status ?? "UNKNOWN",
    availableQuantity: row.availability?.availableQuantity?.toString() ?? null,
  };
}
