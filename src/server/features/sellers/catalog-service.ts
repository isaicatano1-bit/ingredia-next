import "server-only";
import { catalogUnits } from "@/features/sellers/catalog-config";
import { AppError } from "@/server/api/errors/app-error";
import { prisma } from "@/server/database/prisma";
import { mapProduct } from "./catalog-mapper";
import * as repository from "./catalog-repository";
import type { readCatalogUpload } from "./catalog-upload";

type CatalogUpload = Awaited<ReturnType<typeof readCatalogUpload>>;
const pageSize = 12;

export async function requireSellerBusiness(userId: string, supplierId: string, write = false) {
  const membership = await repository.findSellerMembership(userId, supplierId);
  if (!membership || (write && membership.role === "STAFF")) {
    throw new AppError("Tu cuenta no tiene permiso para esta operación en el catálogo.", 403, "FORBIDDEN");
  }
  return membership.supplierProfile;
}

export async function listProducts(supplierId: string, page: number) {
  const [rows, total] = await repository.listProducts(supplierId, (page - 1) * pageSize, pageSize);
  return { data: rows.map(mapProduct), meta: { page, limit: pageSize, total } };
}

function missingProduct() {
  return new AppError("El producto no está disponible.", 404, "NOT_FOUND");
}

export async function getProduct(id: string, supplierId: string) {
  const product = await repository.findProduct(id, supplierId);
  if (!product) throw missingProduct();
  return mapProduct(product);
}

function productDetails(product: CatalogUpload["product"]) {
  return {
    name: product.name,
    sku: product.sku,
    description: product.description || null,
    category: product.category || null,
    brand: product.brand || null,
  };
}

export async function createProduct(supplierId: string, currencyCode: string, { product, images }: CatalogUpload) {
  const unit = product.unit;
  if (!unit || product.removePhotos) throw new AppError("Selecciona una unidad de medida.", 400, "VALIDATION_ERROR");
  const created = await repository.insertProduct({
    ...productDetails(product),
    supplierProfileId: supplierId,
    baseUnit: unit,
    measurementType: catalogUnits[unit].measurementType,
    currentPrice: { create: { unitPrice: product.price, currencyCode, packageUnit: unit, packageQuantity: product.quantity } },
    images: { create: images },
    availability: { create: { status: product.availability ?? "IN_STOCK" } },
  });
  return mapProduct(created);
}

export async function updateProduct(
  id: string,
  supplierId: string,
  userId: string,
  defaultCurrency: string,
  { product, images }: CatalogUpload,
) {
  if (product.removePhotos && images.length) {
    throw new AppError("Elige entre borrar las fotos o subir sus reemplazos.", 400, "VALIDATION_ERROR");
  }

  return prisma.$transaction(async (tx) => {
    const current = await repository.lockProduct(tx, id, supplierId);
    if (!current) throw missingProduct();
    if (product.unit && product.unit !== current.baseUnit) {
      throw new AppError("La unidad base se conserva para mantener los vínculos y el historial.", 422, "INCOMPATIBLE_UNIT");
    }
    const prior = current.currentPrice;
    if (!prior || !prior.unitPrice.equals(product.price) || !prior.packageQuantity.equals(product.quantity)) {
      const now = new Date(Math.max(Date.now(), (prior?.effectiveFrom.getTime() ?? 0) + 1));
      if (prior) {
        await tx.supplierPriceHistory.create({
          data: {
            catalogItemId: id, changedByUserId: userId, unitPrice: prior.unitPrice, currencyCode: prior.currencyCode,
            packageUnit: prior.packageUnit, packageQuantity: prior.packageQuantity, validFrom: prior.effectiveFrom, validTo: now,
          },
        });
      }
      const price = { unitPrice: product.price, packageQuantity: product.quantity, effectiveFrom: now };
      await tx.supplierPrice.upsert({
        where: { catalogItemId: id },
        update: price,
        create: { ...price, catalogItemId: id, currencyCode: defaultCurrency, packageUnit: current.baseUnit },
      });
    }
    if (product.availability) {
      const status = product.availability;
      await tx.supplierAvailability.upsert({
        where: { catalogItemId: id }, update: { status }, create: { catalogItemId: id, status },
      });
    }
    if (images.length || product.removePhotos) {
      await tx.supplierCatalogImage.deleteMany({ where: { catalogItemId: id } });
      if (images.length) await tx.supplierCatalogImage.createMany({ data: images.map((image) => ({ ...image, catalogItemId: id })) });
    }
    const updated = await tx.supplierCatalogItem.update({
      where: { id }, data: productDetails(product), select: repository.productSelect,
    });
    return mapProduct(updated);
  });
}

export async function archiveProduct(id: string, supplierId: string) {
  const archived = await prisma.supplierCatalogItem.updateMany({
    where: { id, supplierProfileId: supplierId, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  if (!archived.count) throw missingProduct();
}

export async function getCatalogImage(id: string, userId: string) {
  const image = await repository.findCatalogImage(id, userId);
  if (!image) throw new AppError("La foto no está disponible.", 404, "IMAGE_NOT_FOUND");
  return image;
}
