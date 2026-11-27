import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";

const positiveDecimal = z.union([
  z.number().positive().max(9_999_999_999.9999).multipleOf(0.0001),
  z.string().regex(/^\d{1,10}(?:\.\d{1,4})?$/).refine((amount) => Number(amount) > 0),
]);
const fields = { ingredientId: z.uuid(), quantity: positiveDecimal, unitId: z.uuid() };
const manualLine = z.strictObject({ ...fields, unitPrice: positiveDecimal });
const catalogLine = z.strictObject({ ...fields, catalogItemId: z.uuid(), unitPrice: positiveDecimal.optional() });
const reference = { lineId: z.uuid().nullable().optional() };
const fitsLineTotal = (line: { quantity: number | string; unitPrice?: number | string }) =>
  line.unitPrice === undefined || validLineTotal(line.quantity, line.unitPrice);
const lineTotalIssue = { message: "Quantity multiplied by unit price exceeds the supported line total.", path: ["unitPrice"] };

const createLineSchema = z.union([manualLine, catalogLine]).refine(fitsLineTotal, lineTotalIssue);
const updateLineSchema = z.union([manualLine.extend(reference), catalogLine.extend(reference)]).refine(fitsLineTotal, lineTotalIssue);

export function validLineTotal(quantity: number | string, unitPrice: number | string) {
  return new Prisma.Decimal(quantity).mul(unitPrice).toDecimalPlaces(4).lte("99999999999999.9999");
}

export const purchaseDraftSchema = z.strictObject({
  supplierId: z.uuid(),
  purchaseDate: z.string().datetime({ offset: true }),
  invoiceNumber: z.string().trim().min(1).max(160).optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().trim().max(4000).optional(),
  lines: z.array(createLineSchema).min(1).max(200),
});

export const purchasePatchSchema = z.strictObject({
  purchaseDate: z.string().datetime({ offset: true }).optional(),
  invoiceNumber: z.string().trim().min(1).max(160).nullable().optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  lines: z.array(updateLineSchema).min(1).max(200).optional(),
}).refine((value) => Object.keys(value).length > 0);

export const purchaseIdSchema = z.uuid();
