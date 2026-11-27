import type { MenuRow } from "./menu-repository";

export function mapMenuItem(row: MenuRow) {
  return {
    id: row.id, recipeId: row.recipe_id, recipeName: row.recipe_name, name: row.name,
    salePrice: row.sale_price, currencyCode: row.currency_code, isPublished: row.is_published,
    publishedSnapshotId: row.published_snapshot_id, updatedAt: row.updated_at.toISOString(),
    publishedCost: row.published_cost ? {
      costPerPortion: row.published_cost.costPerPortion, costBasis: row.published_cost.costBasis,
      profitability: row.published_cost.portionProfitability,
    } : null,
  };
}
