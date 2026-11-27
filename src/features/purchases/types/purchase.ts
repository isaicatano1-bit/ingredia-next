export type PurchaseStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
export type PurchaseLineInput = { ingredientId: string; quantity: number | string; unitId: string; unitPrice?: number | string; catalogItemId?: string };
export type PurchaseDraftLineInput = PurchaseLineInput & { lineId?: string | null };
export type PurchaseInput = { supplierId: string; purchaseDate: string; invoiceNumber?: string; currencyCode: string; notes?: string; lines: PurchaseLineInput[] };
export type PurchaseUpdate = {
  purchaseDate?: string;
  invoiceNumber?: string | null;
  currencyCode?: string;
  notes?: string | null;
  lines?: PurchaseDraftLineInput[];
};
export type PurchaseCatalogSnapshot = { itemId: string; sku: string; name: string; packageQuantity: string; packageUnit: string; quantityInPurchaseUnit: string };
export type Purchase = {
  id: string; supplier: { id: string; name: string }; purchaseDate: string; invoiceNumber: string | null;
  status: PurchaseStatus; currencyCode: string; notes: string | null;
  lines: Array<{ id: string; ingredientId: string; ingredientName: string; quantity: string; unit: { id: string; name: string; abbreviation: string }; unitPrice: string; lineTotal: string; catalogSnapshot: PurchaseCatalogSnapshot | null }>;
  createdAt: string; updatedAt: string; finalizedAt: string | null;
};
