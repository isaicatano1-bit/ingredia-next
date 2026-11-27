import "server-only";
import type { CatalogProduct } from "@/features/sellers/catalog-types";
import type { ProductRow } from "./catalog-repository";

export function mapProduct({ currentPrice, availability, ...product }: ProductRow): CatalogProduct {
  return {
    ...product,
    availability: availability?.status ?? "UNKNOWN",
    currentPrice: currentPrice && {
      ...currentPrice,
      unitPrice: currentPrice.unitPrice.toString(),
      packageQuantity: currentPrice.packageQuantity.toString(),
    },
  };
}
