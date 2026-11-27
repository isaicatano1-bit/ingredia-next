import "server-only";
import type { PoolClient } from "pg";
import type { UnitReference } from "./unit-conversion";
import type { IngredientConversion } from "./ingredient-conversion";

export async function findUnitReference(client: PoolClient, id: string) {
  const result = await client.query<UnitReference>(
    'SELECT id, name, abbreviation, measurement_type AS "measurementType" FROM units WHERE id=$1 FOR SHARE', [id],
  );
  return result.rows[0];
}

export async function findIngredientConversions(client: PoolClient, ingredientId: string) {
  const result = await client.query<IngredientConversion>(
    'SELECT unit_id AS "unitId", factor::text FROM ingredient_conversions WHERE ingredient_id=$1 ORDER BY unit_id',
    [ingredientId],
  );
  return result.rows;
}

export async function findIngredientConsumptionUnit(client: PoolClient, ingredientId: string) {
  const { rows } = await client.query<UnitReference>(
    `SELECT u.id,u.name,u.abbreviation,u.measurement_type AS "measurementType"
     FROM ingredients i JOIN units u ON u.id=COALESCE(i.consumption_unit_id,i.purchase_unit_id)
     WHERE i.id=$1 AND i.archived_at IS NULL FOR SHARE OF i,u`, [ingredientId],
  );
  return rows[0];
}
