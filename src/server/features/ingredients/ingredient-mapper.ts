import "server-only";
import { Prisma } from "@prisma/client";
import type { Ingredient } from "@/features/ingredients/types/ingredient";

export type IngredientRow = {
  id: string; name: string; purchase_unit_id: string; unit_name: string;
  abbreviation: string; created_at: Date;
  category: string | null; consumption_unit_id: string | null; consumption_unit_name: string;
  consumption_unit_abbreviation: string; waste_percent: string; conversions: Ingredient["conversions"];
};

export function mapIngredient(row: IngredientRow): Ingredient {
  return {
    id: row.id,
    name: row.name,
    purchaseUnitId: row.purchase_unit_id,
    purchaseUnit: { id: row.purchase_unit_id, name: row.unit_name, abbreviation: row.abbreviation },
    category: row.category ?? null,
    consumptionUnit: row.consumption_unit_id
      ? { id: row.consumption_unit_id, name: row.consumption_unit_name, abbreviation: row.consumption_unit_abbreviation }
      : { id: row.purchase_unit_id, name: row.unit_name, abbreviation: row.abbreviation },
    wastePercent: row.waste_percent ?? "0",
    usableYieldPercent: new Prisma.Decimal(100).sub(row.waste_percent ?? 0).toString(),
    conversions: row.conversions ?? [],
    createdAt: row.created_at.toISOString(),
  };
}
