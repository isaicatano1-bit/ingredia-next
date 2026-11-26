export type Supplier = { id: string; name: string; contactName?: string; email?: string; phone?: string; globalSupplierId?: string | null; createdAt: string };
export type SupplierInput = { name: string; contactName?: string; email?: string; phone?: string; globalSupplierId?: string | null };
