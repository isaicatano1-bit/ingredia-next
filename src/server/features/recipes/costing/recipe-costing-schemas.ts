import { z } from "zod";

export const salePriceSchema = z.string()
  .regex(/^\d{1,12}(?:\.\d{1,2})?$/)
  .refine((amount) => Number(amount) > 0, "Enter a positive selling price.");

const costingSchema = z.strictObject({
  policy: z.enum(["SUPPLIER_OFFER", "LATEST_CONFIRMED_PURCHASE"]).optional(),
  supplierOverrides: z.record(z.uuid(), z.uuid()).refine((values) => Object.keys(values).length <= 200).optional(),
  targetMargin: z.number().min(0).max(0.9999).optional(),
  sellingPrice: z.number().positive().max(999_999_999_999.99).optional(),
  portionSellingPrice: salePriceSchema.optional(),
  portions: z.number().int().min(1).max(1_000_000).optional(),
});

export const snapshotInputSchema = costingSchema;

const decimal = z.string().regex(/^\d+(?:\.\d+)?$/).max(24).transform(Number);
export const costQuerySchema = costingSchema.extend({
  targetMargin: decimal.pipe(costingSchema.shape.targetMargin.unwrap()).optional(),
  sellingPrice: decimal.pipe(costingSchema.shape.sellingPrice.unwrap()).optional(),
  portions: z.coerce.number().pipe(costingSchema.shape.portions.unwrap()).optional(),
  supplierOverrides: z.string().max(17_000).transform((value, context): unknown => {
    try { return JSON.parse(value); } catch {
      context.addIssue({ code: "custom", message: "Expected a JSON object with ingredient and supplier IDs." });
      return z.NEVER;
    }
  }).pipe(costingSchema.shape.supplierOverrides.unwrap()).optional(),
  tenantId: z.uuid().optional(),
});
