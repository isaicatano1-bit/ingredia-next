import "server-only";
export type SupplierInput = { name: string; contactName?: string; email?: string; phone?: string; globalSupplierId?: string | null };
export type SupplierDto = SupplierInput & { id: string; createdAt: string };
