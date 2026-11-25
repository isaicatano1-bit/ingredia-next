import { z } from "zod";

export const tenantRequestSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  legalName: z.string().trim().max(160).optional(),
  businessType: z.string().trim().min(2).max(80),
  country: z.string().trim().min(2).max(80),
  city: z.string().trim().min(1).max(100),
  address: z.string().trim().max(240).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  businessEmail: z.string().trim().email().max(254).optional(),
  description: z.string().trim().max(1000).optional(),
}).strict();

export const rejectionSchema = z.object({ reason: z.string().trim().min(10).max(1000) }).strict();
export const uuidSchema = z.string().uuid();
