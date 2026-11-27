import "server-only";
import { z } from "zod";

export const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  purchaseUnitId: z.string().uuid(),
  category: z.string().trim().min(1).max(80).nullable().optional(),
  consumptionUnitId: z.uuid().nullable().optional(),
  wastePercent: z.number().min(0).max(99.999).multipleOf(0.001).optional(),
  conversions: z.array(z.strictObject({
    unitId: z.uuid(),
    factor: z.string().regex(/^\d{1,12}(?:\.\d{1,12})?$/).refine((factor) => Number(factor) > 0),
  })).max(30).refine((rules) => new Set(rules.map((rule) => rule.unitId)).size === rules.length).optional(),
}).strict();

export const patchIngredientSchema = createIngredientSchema.partial().refine((value) => Object.keys(value).length > 0);
export const ingredientIdSchema = z.string().uuid();
