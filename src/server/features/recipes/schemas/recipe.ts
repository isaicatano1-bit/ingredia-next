import "server-only";
import { z } from "zod";

const lossPercent = z.number().min(0).max(99.999).multipleOf(0.001);
export const targetMarginSchema = z.number().min(0).max(0.9999).multipleOf(0.0001);
const amount = z.string().regex(/^\d{1,10}(?:\.\d{1,4})?$/);
const optionalAmount = amount.default("0");

const additionalCosts = z.strictObject({
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  labor: optionalAmount,
  packaging: optionalAmount,
  utilities: optionalAmount,
  overhead: optionalAmount,
});

export const recipeInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().min(1).max(80).nullable().optional(),
  imageUrl: z.url({ protocol: /^https$/ }).max(2048).nullable().optional(),
  yieldQuantity: z.number().min(0.0001).max(1_000_000).multipleOf(0.0001),
  yieldUnitId: z.uuid(),
  portionCount: z.number().int().min(1).max(1_000_000).nullable().optional(),
  preparationLossPercent: lossPercent.optional(),
  targetMargin: targetMarginSchema.nullable().optional(),
  additionalCosts: additionalCosts.nullable().optional(),
  ingredients: z.array(z.strictObject({
    ingredientId: z.uuid(),
    quantity: z.number().min(0.0001).max(1_000_000).multipleOf(0.0001),
    unitId: z.uuid(),
    preparationNote: z.string().trim().max(500).optional(),
    wastePercent: lossPercent.nullable().optional(),
  })).min(1).max(200),
});

export const recipePatchSchema = z.strictObject({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0);
