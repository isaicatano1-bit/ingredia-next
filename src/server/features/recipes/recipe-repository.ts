import "server-only";
import type { PoolClient } from "pg";
import type { RecipeHeaderRow, RecipeIngredientRow } from "./recipe-mapper";
import type { UnitReference } from "@/server/features/units/unit-conversion";
import { findIngredientConsumptionUnit, findIngredientConversions, findUnitReference } from "@/server/features/units/unit-reference-repository";
import type { RecipeInput } from "./recipe-types";

export const RECIPE_COST_FIELDS = `r.portion_count,r.preparation_loss_percent::text,r.target_margin::text,
  r.cost_currency_code,r.labor_cost::text,r.packaging_cost::text,r.utilities_cost::text,r.overhead_cost::text`;
const HEADER_SELECT = `SELECT r.id,r.name,r.description,r.yield_quantity::text,r.yield_unit_id,r.category,r.image_url,${RECIPE_COST_FIELDS},
  u.name AS yield_unit_name,u.abbreviation AS yield_unit_abbreviation,r.created_at
  FROM recipes r JOIN units u ON u.id=r.yield_unit_id`;
const INGREDIENT_SELECT = `SELECT ri.id,ri.ingredient_id,i.name AS ingredient_name,ri.quantity::text,
  ri.unit_id,u.name AS unit_name,u.abbreviation AS unit_abbreviation,ri.preparation_note,ri.waste_percent::text
  FROM recipe_ingredients ri JOIN ingredients i ON i.id=ri.ingredient_id
  JOIN units u ON u.id=ri.unit_id`;

export async function findRecipeReferences(client: PoolClient, input: RecipeInput) {
  const yieldUnit = await findUnitReference(client, input.yieldUnitId);
  const references = [];
  const anchors = new Map<string, UnitReference>();
  for (const ingredientId of [...new Set(input.ingredients.map((item) => item.ingredientId))].sort()) {
    const anchor = await findIngredientConsumptionUnit(client, ingredientId);
    if (anchor) anchors.set(ingredientId, anchor);
  }
  for (const item of input.ingredients) {
    references.push({
      unit: await findUnitReference(client, item.unitId),
      anchor: anchors.get(item.ingredientId),
      rules: await findIngredientConversions(client, item.ingredientId),
      quantity: item.quantity,
    });
  }
  return { yieldUnitFound: Boolean(yieldUnit), references };
}

function recipeValues(input: RecipeInput) {
  return [
    input.name, input.description ?? null, input.yieldQuantity, input.yieldUnitId,
    input.category ?? null, input.imageUrl ?? null, input.portionCount ?? null,
    input.preparationLossPercent ?? 0, input.targetMargin ?? null, input.additionalCosts?.currencyCode ?? null,
    input.additionalCosts?.labor ?? "0", input.additionalCosts?.packaging ?? "0",
    input.additionalCosts?.utilities ?? "0", input.additionalCosts?.overhead ?? "0",
  ];
}

export async function findRecipe(client: PoolClient, id: string, lockForUpdate = false) {
  const header = await client.query<RecipeHeaderRow>(
    `${HEADER_SELECT} WHERE r.id=$1 AND r.archived_at IS NULL${lockForUpdate ? " FOR UPDATE OF r" : ""}`, [id],
  );
  if (!header.rows[0]) return null;
  const ingredients = await client.query<RecipeIngredientRow>(`${INGREDIENT_SELECT} WHERE ri.recipe_id=$1 ORDER BY ri.created_at,ri.id`, [id]);
  return { header: header.rows[0], ingredients: ingredients.rows };
}

export async function insertRecipe(client: PoolClient, input: RecipeInput) {
  const result = await client.query<{ id: string }>(
    `INSERT INTO recipes(name,description,yield_quantity,yield_unit_id,category,image_url,portion_count,
      preparation_loss_percent,target_margin,cost_currency_code,labor_cost,packaging_cost,utilities_cost,overhead_cost)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    recipeValues(input),
  );
  return result.rows[0].id;
}

export async function insertRecipeIngredient(client: PoolClient, recipeId: string, item: RecipeInput["ingredients"][number]) {
  await client.query(
    `INSERT INTO recipe_ingredients(recipe_id,ingredient_id,quantity,unit_id,preparation_note,waste_percent) VALUES($1,$2,$3,$4,$5,$6)`,
    [recipeId,item.ingredientId,item.quantity,item.unitId,item.preparationNote??null,item.wastePercent??null],
  );
}

export async function listRecipeIds(client: PoolClient, limit: number, offset: number, search?: string) {
  const pattern = search ? `%${search}%` : null;
  const [ids, count] = await Promise.all([
    client.query<{ id: string }>("SELECT id FROM recipes WHERE archived_at IS NULL AND ($3::text IS NULL OR name ILIKE $3) ORDER BY name,id LIMIT $1 OFFSET $2", [limit,offset,pattern]),
    client.query<{ total: string }>("SELECT count(*)::text AS total FROM recipes WHERE archived_at IS NULL AND ($1::text IS NULL OR name ILIKE $1)", [pattern]),
  ]);
  return { ids: ids.rows.map((row) => row.id), total: Number(count.rows[0].total) };
}

export async function replaceRecipeHeader(client: PoolClient, id: string, input: RecipeInput) {
  await client.query(
    `UPDATE recipes SET name=$2,description=$3,yield_quantity=$4,yield_unit_id=$5,category=$6,image_url=$7,
      portion_count=$8,preparation_loss_percent=$9,target_margin=$10,cost_currency_code=$11,labor_cost=$12,
      packaging_cost=$13,utilities_cost=$14,overhead_cost=$15,updated_at=now() WHERE id=$1`,
    [id, ...recipeValues(input)],
  );
}

export async function deleteRecipeIngredients(client: PoolClient, id: string) {
  await client.query("DELETE FROM recipe_ingredients WHERE recipe_id=$1", [id]);
}

export async function updateRecipeDetails(client: PoolClient,id: string,input: { name?: string; description?: string | null }) {
  const result = await client.query(
    `UPDATE recipes SET name=COALESCE($2,name),description=CASE WHEN $3 THEN $4 ELSE description END,updated_at=now()
     WHERE id=$1 AND archived_at IS NULL RETURNING id`,
    [id,input.name??null,Object.hasOwn(input,"description"),input.description??null],
  );
  return Boolean(result.rowCount);
}

export async function archiveRecipe(client: PoolClient,id: string) {
  const result = await client.query("UPDATE recipes SET archived_at=now(),updated_at=now() WHERE id=$1 AND archived_at IS NULL", [id]);
  return Boolean(result.rowCount);
}

export async function unpublishRecipeItems(client: PoolClient, recipeId: string) {
  await client.query("UPDATE menu_items SET is_published=false,updated_at=now() WHERE recipe_id=$1 AND is_published", [recipeId]);
}
