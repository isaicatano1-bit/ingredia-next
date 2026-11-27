import "server-only";
import type { PurchaseCatalogSnapshot, PurchaseLineInput } from "@/features/purchases/types/purchase";

export type {
  Purchase as PurchaseDto, PurchaseUpdate as PurchaseDraftUpdate, PurchaseCatalogSnapshot,
  PurchaseDraftLineInput, PurchaseInput, PurchaseLineInput, PurchaseStatus,
} from "@/features/purchases/types/purchase";

export type ResolvedPurchaseLine = PurchaseLineInput & {
  unitPrice: number | string;
  catalogSnapshot?: PurchaseCatalogSnapshot;
  lineId?: string;
};
