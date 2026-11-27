import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/database/prisma";

export const productSelect = {
  id: true,
  name: true,
  sku: true,
  description: true,
  category: true,
  brand: true,
  baseUnit: true,
  currentPrice: {
    select: { unitPrice: true, currencyCode: true, packageQuantity: true, packageUnit: true },
  },
  availability: { select: { status: true } },
  images: { orderBy: { position: "asc" }, select: { id: true } },
} satisfies Prisma.SupplierCatalogItemSelect;

export type ProductRow = Prisma.SupplierCatalogItemGetPayload<{ select: typeof productSelect }>;

export function findSellerMembership(userId: string, supplierId: string) {
  return prisma.supplierMembership.findFirst({
    where: { userId, supplierProfileId: supplierId, supplierProfile: { archivedAt: null } },
    select: { role: true, supplierProfile: { select: { defaultCurrencyCode: true } } },
  });
}

export function listProducts(supplierId: string, skip: number, take: number) {
  const where = { supplierProfileId: supplierId, archivedAt: null };
  return prisma.$transaction([
    prisma.supplierCatalogItem.findMany({
      where, select: productSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
    }),
    prisma.supplierCatalogItem.count({ where }),
  ]);
}

export function findProduct(id: string, supplierId: string) {
  return prisma.supplierCatalogItem.findUnique({
    where: { id, supplierProfileId: supplierId, archivedAt: null },
    select: productSelect,
  });
}

export function insertProduct(data: Prisma.SupplierCatalogItemUncheckedCreateInput) {
  return prisma.supplierCatalogItem.create({ data, select: productSelect });
}

export async function lockProduct(tx: Prisma.TransactionClient, id: string, supplierId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM public.supplier_catalog_items
    WHERE id = ${id}::uuid AND supplier_profile_id = ${supplierId}::uuid AND archived_at IS NULL
    FOR UPDATE
  `;
  if (!rows.length) return null;
  return tx.supplierCatalogItem.findUnique({ where: { id }, include: { currentPrice: true } });
}

export function findCatalogImage(id: string, userId: string) {
  return prisma.supplierCatalogImage.findFirst({
    where: {
      id,
      catalogItem: {
        archivedAt: null,
        supplierProfile: { archivedAt: null, memberships: { some: { userId } } },
      },
    },
    select: { data: true },
  });
}
