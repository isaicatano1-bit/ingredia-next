import { z } from "zod";
import { salePriceSchema, snapshotInputSchema } from "@/server/features/recipes/costing/recipe-costing-schemas";

export const menuInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  recipeId: z.uuid(),
  salePrice: salePriceSchema,
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
});
export const publicationSchema = z.strictObject({
  policy: snapshotInputSchema.shape.policy,
  supplierOverrides: snapshotInputSchema.shape.supplierOverrides,
});
export type MenuInput = z.output<typeof menuInputSchema>;
export type Publication = z.output<typeof publicationSchema>;
