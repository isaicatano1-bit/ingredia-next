import { describe, expect, it } from "vitest";
import { rejectionSchema, tenantRequestSchema } from "@/server/features/admin/admin-schemas";

describe("tenant request validation", () => {
  it("accepts the minimum business profile without secrets or tenant identifiers", () => {
    expect(tenantRequestSchema.safeParse({ businessName: "Cafe Uno", businessType: "Cafe", country: "Colombia", city: "Bogota" }).success).toBe(true);
  });
  it("rejects incomplete and client-controlled fields", () => {
    expect(tenantRequestSchema.safeParse({ businessName: "A", businessType: "Cafe", country: "CO", city: "Bogota" }).success).toBe(false);
    expect(tenantRequestSchema.safeParse({ businessName: "Cafe Uno", businessType: "Cafe", country: "Colombia", city: "Bogota", globalRole: "PLATFORM_ADMIN" }).success).toBe(false);
    expect(tenantRequestSchema.safeParse({ businessName: "Cafe Uno", businessType: "Cafe", country: "Colombia", city: "Bogota", schemaName: "public" }).success).toBe(false);
  });
});

describe("rejection reason", () => {
  it("requires a meaningful reason", () => {
    expect(rejectionSchema.safeParse({ reason: "No" }).success).toBe(false);
    expect(rejectionSchema.safeParse({ reason: "Please provide a valid business address." }).success).toBe(true);
  });
});
