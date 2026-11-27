import "server-only";
import type { PoolClient } from "pg";
import { AppError } from "@/server/api/errors/app-error";
import { withTenantClient } from "@/server/database/tenant-pool";
import type { AuthorizedTenant, Role } from "@/server/auth/authorization";
import { convertForIngredient } from "@/server/features/units/ingredient-conversion";
import { convertQuantity } from "@/server/features/units/unit-conversion";
import { findIngredientConsumptionUnit, findIngredientConversions, findUnitReference } from "@/server/features/units/unit-reference-repository";
import { catalogUnit } from "@/server/features/marketplace/marketplace-mapper";
import type { SupplierIngredientInput } from "./supplier-ingredient-types";
import { mapSupplierIngredient } from "./supplier-ingredient-mapper";
import * as repository from "./supplier-ingredient-repository";

const MANAGER_ROLES = new Set<Role>(["OWNER", "ADMIN"]);
function requireManager(tenant: AuthorizedTenant) {
  if (!MANAGER_ROLES.has(tenant.role)) {
    throw new AppError("You do not have permission for this operation.", 403, "FORBIDDEN");
  }
}

async function validateReferences(
  client: PoolClient,
  refs: { global_supplier_id: string | null } | undefined,
  ingredientId: string,
  purchaseUnitId: string,
  itemId?: string | null,
) {
  if (!refs) throw new AppError("Supplier, ingredient, or purchase unit was not found in this tenant.", 422, "INVALID_REFERENCE");
  const purchase = await findUnitReference(client, purchaseUnitId);
  const consumption = await findIngredientConsumptionUnit(client, ingredientId);
  if (!purchase || !consumption) throw new AppError("Measurement unit not found.", 422, "INVALID_UNIT");
  const rules = await findIngredientConversions(client, ingredientId);
  try {
    convertForIngredient(1, purchase, consumption, consumption, rules);
  } catch (error) {
    if (error instanceof AppError && error.code === "INCOMPATIBLE_UNITS") {
      throw new AppError(error.message, 422, "INCOMPATIBLE_UNIT");
    }
    throw error;
  }
  if (itemId) {
    const item = refs.global_supplier_id && await repository.findActiveCatalogItem(client, itemId, refs.global_supplier_id);
    if (!item) throw new AppError("The product is unavailable for this supplier.", 422, "INVALID_CATALOG_ITEM");
    if (item.measurement_type !== purchase.measurementType) {
      throw new AppError("The catalog product must match the offer's unit dimension.", 422, "INCOMPATIBLE_UNIT");
    }
    convertQuantity(1, catalogUnit(item.base_unit, item.measurement_type), purchase);
  }
}

export async function listSupplierIngredients(tenant: AuthorizedTenant, options: { limit: number; offset: number; supplierId?: string; ingredientId?: string }) {
  return withTenantClient(tenant, async (client) => {
    const result = await repository.listSupplierIngredients(client, options);
    return { items: result.rows.map(mapSupplierIngredient), total: result.total };
  });
}

export async function getSupplierIngredient(tenant: AuthorizedTenant, id: string) {
  return withTenantClient(tenant, async (client) => {
    const row = await repository.findSupplierIngredient(client, id);
    if (!row) throw new AppError("Supplier-ingredient relationship not found.", 404, "NOT_FOUND");
    return mapSupplierIngredient(row);
  });
}

export async function createSupplierIngredient(tenant: AuthorizedTenant, input: Required<Pick<SupplierIngredientInput, "supplierId" | "ingredientId" | "purchaseUnitId">> & SupplierIngredientInput) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    const refs = await repository.findSupplierIngredientReferences(client, input.supplierId, input.ingredientId, input.purchaseUnitId);
    await validateReferences(client, refs.rows[0], input.ingredientId, input.purchaseUnitId, input.catalogItemId);
    const id = await repository.insertSupplierIngredient(client, input);
    const row = await repository.findSupplierIngredient(client, id);
    if (!row) throw new Error("Created supplier-ingredient relationship could not be loaded");
    return mapSupplierIngredient(row);
  });
}

export async function updateSupplierIngredient(tenant: AuthorizedTenant, id: string, input: SupplierIngredientInput) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    const current = await repository.findSupplierIngredient(client, id, true);
    if (!current) throw new AppError("Supplier-ingredient relationship not found.", 404, "NOT_FOUND");
    const purchaseUnitId = input.purchaseUnitId ?? current.purchase_unit_id;
    if (input.purchaseUnitId || input.catalogItemId) {
      const refs = await repository.findSupplierIngredientReferences(client, current.supplier_id, current.ingredient_id, purchaseUnitId);
      const itemId = input.catalogItemId === undefined ? current.catalog_item_id : input.catalogItemId;
      await validateReferences(client, refs.rows[0], current.ingredient_id, purchaseUnitId, itemId);
    }
    await repository.updateSupplierIngredient(client, id, { ...input, purchaseUnitId });
    const updated = await repository.findSupplierIngredient(client, id);
    if (!updated) throw new Error("Updated supplier-ingredient relationship could not be loaded");
    return mapSupplierIngredient(updated);
  });
}

export async function deleteSupplierIngredient(tenant: AuthorizedTenant, id: string) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    if (!await repository.deleteSupplierIngredient(client, id)) {
      throw new AppError("Supplier-ingredient relationship not found.", 404, "NOT_FOUND");
    }
  });
}
