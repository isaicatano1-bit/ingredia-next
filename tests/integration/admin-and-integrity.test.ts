import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

const connectionString = process.env.INGREDIA_TEST_DATABASE_URL;
const database = connectionString && process.env.INGREDIA_ALLOW_DB_TESTS === "1" ? new URL(connectionString) : null;
const enabled = database && ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)
  && /_test$/i.test(decodeURIComponent(database.pathname));

describe.skipIf(!enabled)("authorization and cross-schema integrity", () => {
  it("bootstraps an admin, enforces decisions and validates catalog links in the approved tenant", async () => {
    const origin = "http://localhost";
    vi.stubEnv("DATABASE_URL", connectionString);
    vi.stubEnv("DIRECT_URL", connectionString);
    vi.stubEnv("TENANT_PROVISIONING_DATABASE_URL", connectionString);
    vi.stubEnv("APP_BASE_URL", origin);
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));

    const { prisma } = await import("@/server/database/prisma");
    const { schemaForTenantId } = await import("@/server/tenancy/tenant-context");
    const applicantId = randomUUID();
    const approvalId = randomUUID();
    const rejectionId = randomUUID();
    const supplierIds = [randomUUID(), randomUUID()];
    const email = `admin-${randomUUID()}@example.invalid`;
    const password = randomBytes(24).toString("hex");
    const schemaName = schemaForTenantId(approvalId);

    try {
      const seed = () => execFileSync(process.execPath, ["prisma/seed.mjs"], {
        env: { ...process.env, ADMIN_SEED_EMAIL: email, ADMIN_SEED_PASSWORD: password },
      });
      seed();
      seed();
      const admin = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(admin.globalRole).toBe("PLATFORM_ADMIN");
      expect(admin.passwordHash).not.toBe(password);
      expect(await prisma.adminAuditEvent.count({ where: { actorUserId: admin.id } })).toBe(1);

      const { POST: register } = await import("@/app/api/v1/auth/register/route");
      const duplicate = await register(new Request(`${origin}/api/v1/auth/register`, {
        method: "POST", headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.toUpperCase(), password }),
      }));
      expect(duplicate.status).toBe(409);
      expect((await duplicate.json()).error.code).toBe("ACCOUNT_EXISTS");

      const { POST: login } = await import("@/app/api/v1/auth/login/route");
      const response = await login(new Request(`${origin}/api/v1/auth/login`, {
        method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
      }));
      expect(response.status).toBe(200);
      const adminCookie = response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
      expect(adminCookie).toContain("ingredia_session=");
      const { GET: me } = await import("@/app/api/v1/auth/me/route");
      const session = await (await me(new Request(`${origin}/api/v1/auth/me`, { headers: { Cookie: adminCookie } }))).json();
      const { workspacePath } = await import("@/features/auth/workspace-path");
      expect(workspacePath(session.data.user)).toBe("/admin");

      await prisma.user.create({ data: { id: applicantId, email: `${applicantId}@example.invalid`, passwordHash: "test-only-fixture" } });
      const requestData = { applicantUserId: applicantId, businessName: "Cafe", businessType: "Restaurant", country: "CO", city: "Bogotá" };
      await prisma.tenantCreationRequest.create({ data: { id: approvalId, ...requestData } });
      const { issueSession, SESSION_COOKIE } = await import("@/server/auth/session");
      const applicantCookie = `${SESSION_COOKIE}=${await issueSession(applicantId)}`;

      const { POST: approve } = await import("@/app/api/v1/admin/tenant-requests/[id]/approve/route");
      const { POST: reject } = await import("@/app/api/v1/admin/tenant-requests/[id]/reject/route");
      const review = (action: string, id: string, cookie: string) => new Request(`${origin}/api/v1/admin/tenant-requests/${id}/${action}`, {
        method: "POST", headers: { origin, Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "The business registration was incomplete." }),
      });
      const context = (id: string) => ({ params: Promise.resolve({ id }) });
      expect((await approve(review("approve", approvalId, applicantCookie), context(approvalId))).status).toBe(403);
      expect((await reject(review("reject", approvalId, applicantCookie), context(approvalId))).status).toBe(403);
      const decisions = await Promise.all([1, 2].map(() => approve(review("approve", approvalId, adminCookie), context(approvalId))));
      expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await prisma.adminAuditEvent.count({ where: { targetId: approvalId, action: "TENANT_REQUEST_APPROVED" } })).toBe(1);
      await prisma.tenantCreationRequest.create({ data: { id: rejectionId, ...requestData } });
      expect((await reject(review("reject", rejectionId, adminCookie), context(rejectionId))).status).toBe(200);
      expect(await prisma.adminAuditEvent.count({ where: { targetId: rejectionId, action: "TENANT_REQUEST_REJECTED" } })).toBe(1);
      expect(await prisma.membership.findUnique({ where: { userId_tenantId: { userId: applicantId, tenantId: approvalId } } })).toMatchObject({ role: "OWNER" });
      const { GET: ingredients } = await import("@/app/api/v1/ingredients/route");
      const listIngredients = (cookie: string) => new Request(`${origin}/api/v1/ingredients`, {
        headers: { Cookie: cookie, "x-tenant-id": approvalId },
      });
      expect((await ingredients(listIngredients(applicantCookie))).status).toBe(200);
      expect((await ingredients(listIngredients(adminCookie))).status).toBe(404);

      const { GET: users } = await import("@/app/api/v1/admin/users/route");
      const search = await users(new Request(`${origin}/api/v1/admin/users?search=admin-`, { headers: { Cookie: adminCookie } }));
      expect(search.status).toBe(200);
      expect((await search.json()).data.data).toEqual(expect.arrayContaining([expect.objectContaining({ id: admin.id })]));

      await prisma.supplierProfile.createMany({ data: supplierIds.map((id) => ({ id, name: "Fixture supplier" })) });
      const own = await prisma.supplierCatalogItem.create({ data: { supplierProfileId: supplierIds[0], sku: "kg", name: "Coffee", baseUnit: "kg", measurementType: "MASS" } });
      const other = await prisma.supplierCatalogItem.create({ data: { supplierProfileId: supplierIds[1], sku: "kg", name: "Coffee", baseUnit: "kg", measurementType: "MASS" } });
      const wrongDimension = await prisma.supplierCatalogItem.create({ data: { supplierProfileId: supplierIds[0], sku: "l", name: "Milk", baseUnit: "l", measurementType: "VOLUME" } });

      const { withTenantClient } = await import("@/server/database/tenant-pool");
      const tenant = { tenantId: approvalId, schemaName, role: "OWNER" as const, name: "Cafe" };
      const { unitId, ingredientId, volumeUnitId } = await withTenantClient(tenant, async (client) => {
        expect((await client.query("SELECT version FROM _tenant_migrations ORDER BY version")).rows).toHaveLength(6);
        const unit = await client.query<{ id: string }>("INSERT INTO units (name, abbreviation, measurement_type) VALUES ('Kilogram', 'kg', 'MASS') RETURNING id");
        const ingredient = await client.query<{ id: string }>("INSERT INTO ingredients (name, purchase_unit_id) VALUES ('Coffee', $1) RETURNING id", [unit.rows[0].id]);
        const volumeUnit = await client.query<{ id: string }>("INSERT INTO units (name, abbreviation, measurement_type) VALUES ('Liter', 'l', 'VOLUME') RETURNING id");
        return { unitId: unit.rows[0].id, ingredientId: ingredient.rows[0].id, volumeUnitId: volumeUnit.rows[0].id };
      });
      const { createSupplier, updateSupplier } = await import("@/server/features/suppliers/supplier-service");
      const { createSupplierIngredient, updateSupplierIngredient } = await import("@/server/features/suppliers/supplier-ingredient-service");
      await expect(createSupplier(tenant, { name: "Missing", globalSupplierId: randomUUID() }, randomUUID())).rejects.toMatchObject({ code: "INVALID_GLOBAL_SUPPLIER" });
      const { supplier } = await createSupplier(tenant, { name: "Coffee company", globalSupplierId: supplierIds[0] }, randomUUID());
      const offer = { supplierId: supplier.id, ingredientId, purchaseUnitId: unitId };
      await expect(createSupplierIngredient(tenant, { ...offer, catalogItemId: randomUUID() })).rejects.toMatchObject({ code: "INVALID_CATALOG_ITEM" });
      await expect(createSupplierIngredient(tenant, { ...offer, catalogItemId: other.id })).rejects.toMatchObject({ code: "INVALID_CATALOG_ITEM" });
      await expect(createSupplierIngredient(tenant, { ...offer, catalogItemId: wrongDimension.id })).rejects.toMatchObject({ code: "INCOMPATIBLE_UNIT" });
      const linked = await createSupplierIngredient(tenant, { ...offer, catalogItemId: own.id });
      expect(linked.catalogItemId).toBe(own.id);
      const { updateIngredient } = await import("@/server/features/ingredients/ingredient-service");
      await expect(updateIngredient(tenant, ingredientId, { purchaseUnitId: volumeUnitId })).rejects.toMatchObject({ code: "INCOMPATIBLE_UNIT" });
      await expect(updateSupplier(tenant, supplier.id, { globalSupplierId: supplierIds[1] })).rejects.toMatchObject({ code: "CATALOG_LINKS_EXIST" });
      expect((await updateSupplierIngredient(tenant, linked.id, { catalogItemId: null })).catalogItemId).toBeNull();
      expect((await updateSupplier(tenant, supplier.id, { globalSupplierId: supplierIds[1] })).globalSupplierId).toBe(supplierIds[1]);

      const rawToken = randomBytes(32).toString("hex");
      await prisma.passwordResetToken.create({ data: {
        userId: applicantId, tokenHash: createHash("sha256").update(rawToken).digest("hex"), expiresAt: new Date(Date.now() + 60_000),
      } });
      const { POST: reset } = await import("@/app/api/v1/auth/reset-password/route");
      const resetRequest = () => new Request(`${origin}/api/v1/auth/reset-password`, {
        method: "POST", headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, password: "a new test password" }),
      });
      const attempts = await Promise.all([reset(resetRequest()), reset(resetRequest())]);
      expect(attempts.map(({ status }) => status).sort()).toEqual([200, 400]);
      expect(await prisma.user.findUnique({ where: { id: applicantId } })).toMatchObject({ sessionVersion: 2 });
    } finally {
      await prisma.adminAuditEvent.deleteMany({ where: { OR: [{ actor: { email } }, { targetId: { in: [approvalId, rejectionId] } }] } });
      await prisma.tenantCreationRequest.deleteMany({ where: { id: { in: [approvalId, rejectionId] } } });
      await prisma.tenantProvisioningRequest.deleteMany({ where: { tenantId: approvalId } });
      await prisma.idempotencyRecord.deleteMany({ where: { tenantId: approvalId } });
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await prisma.tenant.deleteMany({ where: { id: approvalId } });
      await prisma.supplierProfile.deleteMany({ where: { id: { in: supplierIds } } });
      await prisma.user.deleteMany({ where: { OR: [{ email }, { id: applicantId }] } });
      await prisma.$disconnect();
      vi.unstubAllEnvs();
    }
  }, 30_000);
});
