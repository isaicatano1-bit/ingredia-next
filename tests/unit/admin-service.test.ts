import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
  auditCreate: vi.fn(), transaction: vi.fn(), provisionTenant: vi.fn(),
}));
vi.mock("@/server/database/prisma", () => ({ prisma: {
  tenantCreationRequest: { findUnique: mocks.findUnique, findUniqueOrThrow: mocks.findUniqueOrThrow, update: mocks.update, updateMany: mocks.updateMany },
  adminAuditEvent: { create: mocks.auditCreate }, $transaction: mocks.transaction,
} }));
vi.mock("@/server/database/tenant-provisioning", () => ({ provisionTenant: mocks.provisionTenant }));

import { decideTenantRequest } from "@/server/features/admin/admin-service";

const pending = { id: "123e4567-e89b-12d3-a456-426614174000", applicantUserId: "applicant", businessName: "Cafe Uno", status: "PENDING" };
const tx = { tenantCreationRequest: { updateMany: mocks.updateMany, update: mocks.update, findUniqueOrThrow: mocks.findUniqueOrThrow }, adminAuditEvent: { create: mocks.auditCreate } };

describe("tenant request decisions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUnique.mockResolvedValue(pending);
    mocks.findUniqueOrThrow.mockResolvedValue({ ...pending, status: "PROVISIONING" });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.provisionTenant.mockResolvedValue({ tenantId: pending.id, schemaName: "tenant_123e4567e89b12d3a456426614174000" });
    mocks.update.mockResolvedValue({ ...pending, status: "APPROVED", tenantId: pending.id, tenant: { id: pending.id, name: pending.businessName } });
    mocks.auditCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (value: typeof tx) => unknown) => callback(tx));
  });
  it("prevents an applicant from reviewing their own request", async () => {
    await expect(decideTenantRequest("applicant", pending.id, "approve")).rejects.toMatchObject({ status: 403 });
    expect(mocks.provisionTenant).not.toHaveBeenCalled();
  });
  it("provisions exactly the request tenant and records approval", async () => {
    const result = await decideTenantRequest("admin", pending.id, "approve");
    expect(mocks.provisionTenant).toHaveBeenCalledWith({ tenantId: pending.id, name: "Cafe Uno", ownerUserId: "applicant", idempotencyKey: `tenant-request:${pending.id}` });
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: pending.id, status: "PROVISIONING" }, data: expect.objectContaining({ status: "APPROVED", tenantId: pending.id }) }));
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "TENANT_REQUEST_APPROVED" }) }));
    expect("tenant" in result ? result.tenant.id : undefined).toBe(pending.id);
  });
  it("leaves a failed provisioning attempt unapproved so it can be retried", async () => {
    mocks.provisionTenant.mockRejectedValue(new Error("provisioning unavailable"));
    await expect(decideTenantRequest("admin", pending.id, "approve")).rejects.toThrow("provisioning unavailable");
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
  it("rejects only pending requests", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    await expect(decideTenantRequest("admin", pending.id, "reject", "Insufficient business details.")).rejects.toMatchObject({ code: "REQUEST_NOT_PENDING" });
  });
  it("does not provision a request that already has a final decision", async () => {
    mocks.findUnique.mockResolvedValue({ ...pending, status: "APPROVED" });
    await expect(decideTenantRequest("admin", pending.id, "approve")).rejects.toMatchObject({ code: "REQUEST_NOT_PENDING" });
    expect(mocks.provisionTenant).not.toHaveBeenCalled();
  });
});
