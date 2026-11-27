import type { SnapshotRow } from "./cost-snapshot-repository";

export function mapCostSnapshot(row: SnapshotRow) {
  return { id: row.id, recipeId: row.recipe_id, createdAt: row.created_at.toISOString(), result: row.result };
}
