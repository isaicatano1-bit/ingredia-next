import "server-only";
import type { PoolClient } from "pg";
import type { RecipeCostingDto } from "@/server/features/recipes/costing/recipe-costing-types";
import type { MenuInput } from "./menu-schemas";

export type MenuRow = {
  id: string; recipe_id: string; recipe_name: string; name: string; sale_price: string; currency_code: string;
  is_published: boolean; published_snapshot_id: string | null; updated_at: Date; published_cost: RecipeCostingDto | null;
};
const SELECT = `SELECT m.id,m.recipe_id,r.name AS recipe_name,m.name,m.sale_price::text,m.currency_code,
  m.is_published,m.published_snapshot_id,m.updated_at,s.result AS published_cost
  FROM menu_items m JOIN recipes r ON r.id=m.recipe_id
  LEFT JOIN recipe_cost_snapshots s ON s.id=m.published_snapshot_id`;

export async function findMenuItem(client: PoolClient, id: string, lock = false) {
  const { rows } = await client.query<MenuRow>(
    `${SELECT} WHERE m.id=$1 AND m.archived_at IS NULL${lock ? " FOR UPDATE OF m" : ""}`, [id],
  );
  return rows[0];
}

export async function listMenuItems(client: PoolClient, limit: number, offset: number) {
  const { rows } = await client.query<MenuRow>(
    `${SELECT} WHERE m.archived_at IS NULL ORDER BY m.name,m.id LIMIT $1 OFFSET $2`, [limit, offset],
  );
  const count = await client.query<{ total: number }>("SELECT count(*)::int AS total FROM menu_items WHERE archived_at IS NULL");
  return { rows, total: count.rows[0].total };
}

export async function lockActiveRecipe(client: PoolClient, id: string) {
  const { rowCount } = await client.query("SELECT id FROM recipes WHERE id=$1 AND archived_at IS NULL FOR SHARE", [id]);
  return Boolean(rowCount);
}

export async function insertMenuItem(client: PoolClient, input: MenuInput) {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO menu_items(recipe_id,name,sale_price,currency_code) VALUES($1,$2,$3,$4) RETURNING id",
    [input.recipeId, input.name, input.salePrice, input.currencyCode],
  );
  return rows[0].id;
}

export async function updateMenuItem(client: PoolClient, id: string, input: MenuInput) {
  const { rowCount } = await client.query(
    `UPDATE menu_items SET recipe_id=$2,name=$3,sale_price=$4,currency_code=$5,updated_at=now(),
      is_published=is_published AND recipe_id=$2 AND sale_price=$4 AND currency_code=$5,
      published_snapshot_id=CASE WHEN recipe_id=$2 AND sale_price=$4 AND currency_code=$5 THEN published_snapshot_id END
     WHERE id=$1 AND archived_at IS NULL`, [id, input.recipeId, input.name, input.salePrice, input.currencyCode],
  );
  return Boolean(rowCount);
}

export async function publishMenuItem(client: PoolClient, id: string, snapshotId: string) {
  await client.query(
    "UPDATE menu_items SET is_published=true,published_snapshot_id=$2,updated_at=now() WHERE id=$1", [id, snapshotId],
  );
}

export async function unpublishMenuItem(client: PoolClient, id: string, archive: boolean) {
  const { rowCount } = await client.query(
    `UPDATE menu_items SET is_published=false,archived_at=CASE WHEN $2 THEN now() ELSE archived_at END,updated_at=now()
     WHERE id=$1 AND archived_at IS NULL`, [id, archive],
  );
  return Boolean(rowCount);
}
