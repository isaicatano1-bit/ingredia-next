import "server-only";
import type { PoolClient } from "pg";
import type { RecipeCostingDto } from "./recipe-costing-types";

export type SnapshotRow = { id: string; recipe_id: string; result: RecipeCostingDto; created_at: Date };

export async function insertSnapshot(client: PoolClient, id: string, result: RecipeCostingDto) {
  const { rows } = await client.query<SnapshotRow>(
    "INSERT INTO recipe_cost_snapshots(recipe_id,result) VALUES($1,$2) RETURNING *", [id, result],
  );
  return rows[0];
}

export async function listSnapshots(client: PoolClient, id: string, limit: number, offset: number) {
  const { rows } = await client.query<SnapshotRow>(
    `SELECT * FROM recipe_cost_snapshots WHERE recipe_id=$1
     ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`, [id, limit, offset],
  );
  const count = await client.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM recipe_cost_snapshots WHERE recipe_id=$1", [id],
  );
  return { rows, total: count.rows[0].total };
}
