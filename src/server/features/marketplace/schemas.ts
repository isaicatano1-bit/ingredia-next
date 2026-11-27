import { z } from "zod";

import { paginationSchema } from "@/server/api/responses/validation";

export const availabilityStatuses = ["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK", "DISCONTINUED", "UNKNOWN"] as const;
const price = z.string().regex(/^\d{1,10}(?:\.\d{1,4})?$/);
export const marketplaceQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  supplierId: z.uuid().optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  minPrice: price.optional(),
  maxPrice: price.optional(),
  availability: z.enum(availabilityStatuses).optional(),
});

export const associationSchema = z.strictObject({ ingredientId: z.uuid(), purchaseUnitId: z.uuid().optional() });
