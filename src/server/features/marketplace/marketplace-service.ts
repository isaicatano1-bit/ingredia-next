import "server-only";
import { Prisma } from "@prisma/client";
import { AppError } from "@/server/api/errors/app-error";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { withTenantClient } from "@/server/database/tenant-pool";
import { findIngredient } from "@/server/features/ingredients/ingredient-repository";
import { convertForIngredient } from "@/server/features/units/ingredient-conversion";
import { convertQuantity } from "@/server/features/units/unit-conversion";
import { findUnitReference } from "@/server/features/units/unit-reference-repository";
import { findSupplierIngredient, insertSupplierIngredient } from "@/server/features/suppliers/supplier-ingredient-repository";
import { mapSupplierIngredient } from "@/server/features/suppliers/supplier-ingredient-mapper";
import { catalogUnit, mapMarketplaceProduct } from "./marketplace-mapper";
import * as repository from "./marketplace-repository";

export async function listMarketplaceProducts(filters: repository.MarketplaceFilters) {
  if ((filters.minPrice || filters.maxPrice) && !filters.currencyCode) {
    throw new AppError("Select a currency for the package price filters.", 422, "CURRENCY_REQUIRED");
  }
  if (filters.minPrice && filters.maxPrice && new Prisma.Decimal(filters.minPrice).gt(filters.maxPrice)) {
    throw new AppError("The minimum price exceeds the maximum price.", 422, "INVALID_PRICE_RANGE");
  }
  const [rows, total] = await repository.listProducts(filters);
  return { data: rows.map(mapMarketplaceProduct), meta: { page: filters.page, limit: filters.limit, total } };
}

export async function listMarketplaceSuppliers(page: number, limit: number) {
  const [data, total] = await repository.listSuppliers(page, limit);
  return { data, meta: { page, limit, total } };
}

export async function getMarketplaceProduct(id: string) {
  const product = await repository.findProduct(id);
  if (!product) throw new AppError("Product not found.", 404, "NOT_FOUND");
  return mapMarketplaceProduct(product);
}

export async function getMarketplaceImage(id: string) {
  const image = await repository.findImage(id);
  if (!image) throw new AppError("Image not found.", 404, "NOT_FOUND");
  return image.data;
}

export async function associateMarketplaceProduct(tenant: AuthorizedTenant, id: string, input: { ingredientId: string; purchaseUnitId?: string }) {
  if (tenant.role === "MEMBER") throw new AppError("You do not have permission for this operation.", 403, "FORBIDDEN");
  const product = await repository.findProduct(id);
  if (!product) throw new AppError("Product not found.", 404, "NOT_FOUND");
  return withTenantClient(tenant, async (client) => {
    const supplierId = await repository.getOrCreateLinkedSupplier(client, product.supplierProfile);
    const existing = await repository.findAssociation(client, supplierId, input.ingredientId);
    const ingredient = await findIngredient(client, input.ingredientId, true);
    if (!ingredient) throw new AppError("Ingredient not found.", 422, "INVALID_INGREDIENT");
    const anchor = await findUnitReference(client, ingredient.consumption_unit_id ?? ingredient.purchase_unit_id);
    const purchase = await findUnitReference(client, input.purchaseUnitId ?? ingredient.purchase_unit_id);
    if (!anchor || !purchase) throw new AppError("Measurement unit not found.", 422, "INVALID_UNIT");
    const item = await repository.lockCatalogOffer(client, id);
    if (!item || item.supplier_id !== product.supplierProfile.id) throw new AppError("Product not found.", 404, "NOT_FOUND");
    convertQuantity(1, catalogUnit(item.base_unit, item.measurement_type), purchase);
    convertForIngredient(1, purchase, anchor, anchor, ingredient.conversions);
    if (existing && existing.catalog_item_id !== item.id) {
      throw new AppError("This supplier already has an offer for the ingredient. Remove it before linking a different product.", 409, "OFFER_EXISTS");
    }
    const offerId = existing?.id ?? await insertSupplierIngredient(client, {
      supplierId, ingredientId: input.ingredientId, purchaseUnitId: purchase.id,
      supplierProductCode: item.sku, catalogItemId: item.id,
    });
    const offer = await findSupplierIngredient(client, offerId);
    if (!offer) throw new Error("Association could not be loaded");
    if (offer.purchase_unit_id !== purchase.id) {
      throw new AppError("The existing association uses a different purchase unit.", 409, "OFFER_EXISTS");
    }
    return mapSupplierIngredient(offer);
  });
}
