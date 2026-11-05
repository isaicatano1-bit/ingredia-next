import "server-only";
import type { PoolClient } from "pg";
import type { MeasurementType } from "@/server/features/units/unit-repository";

export type CostingRecipeData = {
  header: {
    id: string;
    name: string;
    description: string | null;
    yield_quantity: string;
    yield_unit_id: string;
    yield_unit_name: string;
    yield_unit_abbreviation: string;
  };
  ingredients: Array<{
    id: string;
    ingredient_id: string;
    ingredient_name: string;
    quantity: string;
    unit_id: string;
    unit_name: string;
    unit_abbreviation: string;
    unit_measurement_type: MeasurementType;
    purchase_unit_id: string;
    purchase_unit_name: string;
    purchase_unit_abbreviation: string;
    purchase_unit_measurement_type: MeasurementType;
  }>;
};

export type RawSupplierOffer = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  ingredient_id: string;
  supplier_product_code: string | null;
  purchase_unit_id: string;
  purchase_unit_name: string;
  purchase_unit_abbreviation: string;
  purchase_unit_measurement_type: MeasurementType;
  last_known_unit_price: string;
  currency_code: string;
};

export type RawConfirmedPurchasePrice = {
  purchase_id: string;
  supplier_id: string;
  supplier_name: string;
  purchase_date: Date;
  ingredient_id: string;
  purchase_unit_id: string;
  purchase_unit_name: string;
  purchase_unit_abbreviation: string;
  purchase_unit_measurement_type: MeasurementType;
  unit_price: string;
  currency_code: string;
};

export async function findRecipeForCosting(
  client: PoolClient,
  recipeId: string,
): Promise<CostingRecipeData | null> {
  const headerResult = await client.query<{
    id: string;
    name: string;
    description: string | null;
    yield_quantity: string;
    yield_unit_id: string;
    yield_unit_name: string;
    yield_unit_abbreviation: string;
  }>(
    `SELECT r.id, r.name, r.description, r.yield_quantity::text, r.yield_unit_id,
            u.name AS yield_unit_name, u.abbreviation AS yield_unit_abbreviation
     FROM recipes r
     JOIN units u ON u.id = r.yield_unit_id
     WHERE r.id = $1 AND r.archived_at IS NULL`,
    [recipeId],
  );

  if (!headerResult.rows[0]) return null;

  const ingredientsResult = await client.query<{
    id: string;
    ingredient_id: string;
    ingredient_name: string;
    quantity: string;
    unit_id: string;
    unit_name: string;
    unit_abbreviation: string;
    unit_measurement_type: MeasurementType;
    purchase_unit_id: string;
    purchase_unit_name: string;
    purchase_unit_abbreviation: string;
    purchase_unit_measurement_type: MeasurementType;
  }>(
    `SELECT ri.id, ri.ingredient_id, i.name AS ingredient_name, ri.quantity::text,
            ri.unit_id, ru.name AS unit_name, ru.abbreviation AS unit_abbreviation,
            ru.measurement_type AS unit_measurement_type,
            i.purchase_unit_id, pu.name AS purchase_unit_name, pu.abbreviation AS purchase_unit_abbreviation,
            pu.measurement_type AS purchase_unit_measurement_type
     FROM recipe_ingredients ri
     JOIN ingredients i ON i.id = ri.ingredient_id
     JOIN units ru ON ru.id = ri.unit_id
     JOIN units pu ON pu.id = i.purchase_unit_id
     WHERE ri.recipe_id = $1 AND i.archived_at IS NULL
     ORDER BY ri.created_at, ri.id`,
    [recipeId],
  );

  return {
    header: headerResult.rows[0],
    ingredients: ingredientsResult.rows,
  };
}

/**
 * Returns all active supplier offers for the requested ingredient IDs.
 * Archived suppliers are excluded.
 */
export async function findSupplierOffersForIngredients(
  client: PoolClient,
  ingredientIds: string[],
): Promise<RawSupplierOffer[]> {
  if (ingredientIds.length === 0) return [];
  const result = await client.query<RawSupplierOffer>(
    `SELECT si.id, si.supplier_id, s.name AS supplier_name, si.ingredient_id,
            si.supplier_product_code, si.purchase_unit_id,
            u.name AS purchase_unit_name, u.abbreviation AS purchase_unit_abbreviation,
            u.measurement_type AS purchase_unit_measurement_type,
            si.last_known_unit_price::text, si.currency_code
     FROM supplier_ingredients si
     JOIN suppliers s ON s.id = si.supplier_id
     JOIN units u ON u.id = si.purchase_unit_id
     WHERE si.ingredient_id = ANY($1::uuid[])
       AND s.archived_at IS NULL
       AND si.last_known_unit_price IS NOT NULL
     ORDER BY si.created_at DESC`,
    [ingredientIds],
  );
  return result.rows;
}

/**
 * Returns the most recent confirmed purchase price for each ingredient.
 * Confirmed purchases have finalized_at set and cannot be altered.
 */
export async function findLatestConfirmedPurchasesForIngredients(
  client: PoolClient,
  ingredientIds: string[],
): Promise<RawConfirmedPurchasePrice[]> {
  if (ingredientIds.length === 0) return [];
  const result = await client.query<RawConfirmedPurchasePrice>(
    `SELECT DISTINCT ON (pl.ingredient_id)
            p.id AS purchase_id, p.supplier_id, s.name AS supplier_name,
            p.purchase_date, pl.ingredient_id, pl.unit_id AS purchase_unit_id,
            u.name AS purchase_unit_name, u.abbreviation AS purchase_unit_abbreviation,
            u.measurement_type AS purchase_unit_measurement_type,
            pl.unit_price::text, p.currency_code
     FROM purchase_lines pl
     JOIN purchases p ON p.id = pl.purchase_id
     JOIN suppliers s ON s.id = p.supplier_id
     JOIN units u ON u.id = pl.unit_id
     WHERE pl.ingredient_id = ANY($1::uuid[])
       AND p.status = 'CONFIRMED'
     ORDER BY pl.ingredient_id, p.purchase_date DESC, p.created_at DESC`,
    [ingredientIds],
  );
  return result.rows;
}

