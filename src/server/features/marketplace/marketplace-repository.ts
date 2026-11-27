import "server-only";
import { Prisma } from "@prisma/client";
import type { PoolClient } from "pg";
import { prisma } from "@/server/database/prisma";
import { productSelect } from "@/server/features/sellers/catalog-repository";
import type { UnitReference } from "@/server/features/units/unit-conversion";
import type { z } from "zod";
import type { marketplaceQuerySchema } from "./schemas";

export type MarketplaceFilters = z.output<typeof marketplaceQuerySchema>;
const activeItem = { archivedAt: null, supplierProfile: { archivedAt: null } };
const select = {
  ...productSelect,
  measurementType: true,
  supplierProfile: { select: { id: true, name: true, countryCode: true } },
  availability: { select: { status: true, availableQuantity: true } },
} satisfies Prisma.SupplierCatalogItemSelect;

export type MarketplaceRow = Prisma.SupplierCatalogItemGetPayload<{ select: typeof select }>;

export function listProducts(filters: MarketplaceFilters) {
  const { search, category, supplierId, minPrice, maxPrice, currencyCode, availability, page, limit } = filters;
  const where: Prisma.SupplierCatalogItemWhereInput = {
    ...activeItem,
    ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
    ...(category ? { category: { equals: category, mode: "insensitive" } } : {}),
    ...(supplierId ? { supplierProfileId: supplierId } : {}),
    ...(minPrice || maxPrice || currencyCode ? {
      currentPrice: { currencyCode, unitPrice: { gte: minPrice, lte: maxPrice } },
    } : {}),
    ...(availability ? { availability: availability === "UNKNOWN" ? { is: null } : { status: availability } } : {}),
  };
  return prisma.$transaction([
    prisma.supplierCatalogItem.findMany({ where, select, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }),
    prisma.supplierCatalogItem.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
}

export function findProduct(id: string) {
  return prisma.supplierCatalogItem.findUnique({ where: { ...activeItem, id }, select });
}

export function listSuppliers(page: number, limit: number) {
  const where = { archivedAt: null };
  return prisma.$transaction([
    prisma.supplierProfile.findMany({
      where, select: { id: true, name: true, countryCode: true, city: true, defaultCurrencyCode: true },
      orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit,
    }),
    prisma.supplierProfile.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
}

export function findImage(id: string) {
  return prisma.supplierCatalogImage.findFirst({
    where: { id, catalogItem: activeItem }, select: { data: true },
  });
}

export type CatalogOffer = {
  id: string; supplier_id: string; supplier_name: string; sku: string; name: string; base_unit: string;
  measurement_type: UnitReference["measurementType"]; unit_price: string | null;
  currency_code: string | null; package_unit: string | null; package_quantity: string | null; status: string | null;
};

/** Lock the same product row used by the seller price and archive writes, then load the current terms. */
export async function lockCatalogOffer(client: PoolClient, id: string) {
  const item = await client.query(
    `SELECT i.id FROM public.supplier_catalog_items i
     JOIN public.supplier_profiles s ON s.id=i.supplier_profile_id
     WHERE i.id=$1 AND i.archived_at IS NULL AND s.archived_at IS NULL FOR SHARE OF i,s`, [id],
  );
  if (!item.rowCount) return null;
  const { rows } = await client.query<CatalogOffer>(
    `SELECT i.id,i.sku,i.name,i.base_unit,i.measurement_type,s.id AS supplier_id,s.name AS supplier_name,
        p.unit_price::text,p.currency_code,p.package_unit,p.package_quantity::text,a.status
     FROM public.supplier_catalog_items i JOIN public.supplier_profiles s ON s.id=i.supplier_profile_id
     LEFT JOIN public.supplier_prices p ON p.catalog_item_id=i.id
     LEFT JOIN public.supplier_availabilities a ON a.catalog_item_id=i.id
     WHERE i.id=$1`, [id],
  );
  return rows[0];
}

export async function getOrCreateLinkedSupplier(client: PoolClient, supplier: { id: string; name: string }) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':supplier:' || $1,0))", [supplier.id]);
  const { rows } = await client.query<{ id: string }>(
    "SELECT id FROM suppliers WHERE global_supplier_id=$1 AND archived_at IS NULL ORDER BY created_at,id LIMIT 1 FOR SHARE",
    [supplier.id],
  );
  if (rows[0]) return rows[0].id;
  const { rows: created } = await client.query<{ id: string }>(
    "INSERT INTO suppliers(name,global_supplier_id) VALUES($1,$2) RETURNING id", [supplier.name, supplier.id],
  );
  return created[0].id;
}

export async function findAssociation(client: PoolClient, supplierId: string, ingredientId: string) {
  const { rows } = await client.query<{ id: string; catalog_item_id: string | null }>(
    "SELECT id,catalog_item_id FROM supplier_ingredients WHERE supplier_id=$1 AND ingredient_id=$2 FOR UPDATE",
    [supplierId, ingredientId],
  );
  return rows[0];
}
