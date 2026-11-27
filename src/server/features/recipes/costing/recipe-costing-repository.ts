import "server-only";
import type { PoolClient } from "pg";
import type { MeasurementType } from "@/server/features/units/unit-repository";

import type { IngredientConversion } from "@/server/features/units/ingredient-conversion";
import type { UnitReference } from "@/server/features/units/unit-conversion";
import type { RecipeCostFields } from "../recipe-mapper";
import { RECIPE_COST_FIELDS } from "../recipe-repository";

export type CostingRecipeData = {
  header: Partial<RecipeCostFields> & {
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
    consumption_unit?: UnitReference;
    conversions?: IngredientConversion[];
    waste_percent?: string;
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
  catalog_item_id?: string | null;
  package_quantity?: string;
  package_unit?: string;
  catalog_measurement_type?: MeasurementType;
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
  line_id?: string;
  catalog_item_id?: string | null;
  package_quantity?: string;
};

export async function findRecipeForCosting(
  client: PoolClient,
  recipeId: string,
): Promise<CostingRecipeData | null> {
  const headerResult = await client.query<CostingRecipeData["header"]>(
    `SELECT r.id, r.name, r.description, r.yield_quantity::text, r.yield_unit_id, ${RECIPE_COST_FIELDS},
            u.name AS yield_unit_name, u.abbreviation AS yield_unit_abbreviation
     FROM recipes r
     JOIN units u ON u.id = r.yield_unit_id
     WHERE r.id = $1 AND r.archived_at IS NULL`,
    [recipeId],
  );

  if (!headerResult.rows[0]) return null;

  const ingredientsResult = await client.query<CostingRecipeData["ingredients"][number]>(
    `SELECT ri.id, ri.ingredient_id, i.name AS ingredient_name, ri.quantity::text,
            ri.unit_id, ru.name AS unit_name, ru.abbreviation AS unit_abbreviation,
            ru.measurement_type AS unit_measurement_type,
            i.purchase_unit_id, pu.name AS purchase_unit_name, pu.abbreviation AS purchase_unit_abbreviation,
            pu.measurement_type AS purchase_unit_measurement_type,
            jsonb_build_object('id',cu.id,'name',cu.name,'abbreviation',cu.abbreviation,'measurementType',cu.measurement_type) AS consumption_unit,
            COALESCE(ri.waste_percent,i.waste_percent)::text AS waste_percent,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('unitId', c.unit_id, 'factor', c.factor::text))
              FROM ingredient_conversions c WHERE c.ingredient_id=i.id),'[]'::jsonb) AS conversions
     FROM recipe_ingredients ri
     JOIN ingredients i ON i.id = ri.ingredient_id
     JOIN units ru ON ru.id = ri.unit_id
     JOIN units pu ON pu.id = i.purchase_unit_id
     JOIN units cu ON cu.id = COALESCE(i.consumption_unit_id,i.purchase_unit_id)
     WHERE ri.recipe_id = $1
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
            CASE WHEN si.catalog_item_id IS NULL THEN si.last_known_unit_price ELSE sp.unit_price END::text AS last_known_unit_price,
            CASE WHEN si.catalog_item_id IS NULL THEN si.currency_code ELSE sp.currency_code END AS currency_code,
            si.catalog_item_id, sp.package_quantity::text, sp.package_unit, item.measurement_type AS catalog_measurement_type
     FROM supplier_ingredients si
     JOIN suppliers s ON s.id = si.supplier_id
     JOIN units u ON u.id = si.purchase_unit_id
     LEFT JOIN public.supplier_catalog_items item ON item.id=si.catalog_item_id
       AND item.supplier_profile_id=s.global_supplier_id AND item.archived_at IS NULL
     LEFT JOIN public.supplier_profiles profile ON profile.id=item.supplier_profile_id AND profile.archived_at IS NULL
     LEFT JOIN public.supplier_prices sp ON sp.catalog_item_id=item.id AND profile.id IS NOT NULL
     LEFT JOIN public.supplier_availabilities availability ON availability.catalog_item_id=item.id
     WHERE si.ingredient_id = ANY($1::uuid[])
       AND s.archived_at IS NULL
       AND ((si.catalog_item_id IS NULL AND si.last_known_unit_price IS NOT NULL)
         OR (sp.unit_price > 0 AND sp.unit_price < 'Infinity'::numeric
           AND sp.package_quantity > 0 AND sp.package_quantity < 'Infinity'::numeric
           AND COALESCE(availability.status::text,'UNKNOWN') NOT IN ('OUT_OF_STOCK','DISCONTINUED')))
     ORDER BY si.created_at DESC,si.id`,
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
    `SELECT DISTINCT ON (pl.ingredient_id) ${CONFIRMED_PRICE_FIELDS}
     WHERE pl.ingredient_id = ANY($1::uuid[]) AND p.status = 'CONFIRMED'
     ORDER BY pl.ingredient_id, p.purchase_date DESC, p.created_at DESC, p.id DESC, pl.id DESC`,
    [ingredientIds],
  );
  return result.rows;
}

const CONFIRMED_PRICE_FIELDS = `p.id AS purchase_id, p.supplier_id, s.name AS supplier_name,
            p.purchase_date, pl.id AS line_id, pl.catalog_snapshot->>'itemId' AS catalog_item_id,
            pl.catalog_snapshot->>'quantityInPurchaseUnit' AS package_quantity, pl.ingredient_id, pl.unit_id AS purchase_unit_id,
            u.name AS purchase_unit_name, u.abbreviation AS purchase_unit_abbreviation,
            u.measurement_type AS purchase_unit_measurement_type,
            pl.unit_price::text, p.currency_code
     FROM purchase_lines pl
     JOIN purchases p ON p.id = pl.purchase_id
     JOIN suppliers s ON s.id = p.supplier_id
     JOIN units u ON u.id = pl.unit_id`;

export async function listConfirmedIngredientPrices(client: PoolClient, id: string, limit: number, offset: number) {
  const { rows } = await client.query<RawConfirmedPurchasePrice>(
    `SELECT ${CONFIRMED_PRICE_FIELDS} WHERE pl.ingredient_id=$1 AND p.status='CONFIRMED'
     ORDER BY p.purchase_date DESC,p.created_at DESC,p.id DESC,pl.id DESC LIMIT $2 OFFSET $3`, [id, limit, offset],
  );
  const count = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM purchase_lines pl JOIN purchases p ON p.id=pl.purchase_id
     WHERE pl.ingredient_id=$1 AND p.status='CONFIRMED'`, [id],
  );
  return { rows, total: count.rows[0].total };
}
