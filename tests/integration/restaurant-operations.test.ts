import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

const connectionString = process.env.INGREDIA_TEST_DATABASE_URL;
const database = connectionString && process.env.INGREDIA_ALLOW_DB_TESTS === "1" ? new URL(connectionString) : null;
const enabled = database && ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)
  && /_test$/i.test(decodeURIComponent(database.pathname));

describe.skipIf(!enabled)("restaurant operations on disposable PostgreSQL", () => {
  it("connects seller catalog, purchase history, costing, and menu while enforcing tenant boundaries", async () => {
    const origin = "http://localhost";
    vi.stubEnv("DATABASE_URL", connectionString);
    vi.stubEnv("TENANT_PROVISIONING_DATABASE_URL", connectionString);
    vi.stubEnv("APP_BASE_URL", origin);
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));

    const { prisma } = await import("@/server/database/prisma");
    const { provisionTenant } = await import("@/server/database/tenant-provisioning");
    const { withTenantClient } = await import("@/server/database/tenant-pool");
    const { schemaForTenantId } = await import("@/server/tenancy/tenant-context");
    const { issueSession, SESSION_COOKIE } = await import("@/server/auth/session");
    const marketplace = await import("@/app/api/v1/marketplace/products/route");
    const marketplaceImage = await import("@/app/api/v1/marketplace/images/[id]/route");
    const associations = await import("@/app/api/v1/marketplace/products/[id]/association/route");
    const sellerProducts = await import("@/app/api/v1/seller/catalog/route");
    const sellerProduct = await import("@/app/api/v1/seller/catalog/[id]/route");
    const ingredients = await import("@/app/api/v1/ingredients/route");
    const prices = await import("@/app/api/v1/ingredients/[id]/pricing/route");
    const quotes = await import("@/app/api/v1/supplier-ingredients/route");
    const units = await import("@/app/api/v1/units/route");
    const purchases = await import("@/app/api/v1/purchases/route");
    const purchase = await import("@/app/api/v1/purchases/[id]/route");
    const confirm = await import("@/app/api/v1/purchases/[id]/confirm/route");
    const recipes = await import("@/app/api/v1/recipes/route");
    const costing = await import("@/app/api/v1/recipes/[id]/cost/route");
    const snapshots = await import("@/app/api/v1/recipes/[id]/cost/snapshots/route");
    const menu = await import("@/app/api/v1/menu/route");
    const menuItem = await import("@/app/api/v1/menu/[id]/route");
    const publication = await import("@/app/api/v1/menu/[id]/publication/route");
    const dashboard = await import("@/app/api/v1/dashboard/route");

    const [seller, owner, otherOwner, member] = Array.from({ length: 4 }, randomUUID);
    const tenantId = randomUUID();
    const otherId = randomUUID();
    const [supplierA, supplierB] = [randomUUID(), randomUUID()];
    const unitContext = (id: string) => ({ params: Promise.resolve({ id }) });

    try {
      await prisma.user.createMany({ data: [seller, owner, otherOwner, member].map((id) => ({
        id, email: `${id}@example.invalid`, passwordHash: "integration-test-fixture",
      })) });
      const tenants = await Promise.all([
        provisionTenant({ tenantId, name: "Restaurant A", ownerUserId: owner, idempotencyKey: "owner-test" }),
        provisionTenant({ tenantId: otherId, name: "Restaurant B", ownerUserId: otherOwner, idempotencyKey: "owner-test" }),
      ]);
      await prisma.membership.create({ data: { userId: member, tenantId, role: "MEMBER" } });
      await prisma.supplierProfile.createMany({ data: [
        { id: supplierA, name: "Supplier A", defaultCurrencyCode: "USD" },
        { id: supplierB, name: "Supplier B", defaultCurrencyCode: "USD" },
      ] });
      await prisma.supplierMembership.createMany({ data: [supplierA, supplierB].map((id) => ({ userId: seller, supplierProfileId: id })) });
      const [sellerToken, ownerToken, otherToken, memberToken] = await Promise.all([seller, owner, otherOwner, member].map((id) => issueSession(id)));

      function request(path: string, method = "GET", body?: unknown, token = ownerToken, active = tenantId, key = randomUUID()) {
        const form = body instanceof FormData;
        return new Request(`${origin}/api/v1${path}`, {
          method, headers: {
            Origin: origin, Cookie: `${SESSION_COOKIE}=${token}`, "x-tenant-id": active, "Idempotency-Key": key,
            ...(form ? {} : { "Content-Type": "application/json" }),
          },
          body: body === undefined ? undefined : form ? body : JSON.stringify(body),
        });
      }

      async function data<T>(response: Response, status = 200): Promise<T> {
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(status);
        return body.data as T;
      }

      async function upload(supplier: string, sku: string, price: string, qty: string, unit: string) {
        const form = new FormData();
        Object.entries({ name: `Coffee ${sku}`, category: "Coffee", sku, price, quantity: qty, unit, availability: "IN_STOCK" }).forEach(
          ([key, value]) => form.set(key, value),
        );
        const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#634829" } }).png().toBuffer();
        form.set("images", new File([new Uint8Array(image)], "coffee.png", { type: "image/png" }));
        return data<{ id: string; images: { id: string }[] }>(await sellerProducts.POST(
          request(`/seller/catalog?supplierId=${supplier}`, "POST", form, sellerToken),
        ), 201);
      }

      const productA = await upload(supplierA, "A", "12", "500", "g");
      const productB = await upload(supplierB, "B", "30", "2", "kg");
      const listing = await data<Array<{ id: string; normalizedPrice: { amount: string; unit: string } }>>(await marketplace.GET(
        request("/marketplace/products?search=coffee&category=Coffee&currencyCode=USD&availability=IN_STOCK&maxPrice=30"),
      ));
      expect(listing.filter((product) => [productA.id, productB.id].includes(product.id)).map((product) => product.normalizedPrice))
        .toMatchObject([{ amount: "24", unit: "kg" }, { amount: "15", unit: "kg" }]);
      const photoId = productA.images[0].id;
      expect((await marketplaceImage.GET(request(`/marketplace/images/${photoId}`), unitContext(photoId))).headers.get("Content-Type")).toBe("image/webp");
      expect((await marketplace.GET(request("/marketplace/products", "GET", undefined, sellerToken))).status).toBe(404);
      expect((await marketplace.GET(request("/marketplace/products", "GET", undefined, otherToken, otherId))).status).toBe(200);

      const kg = await data<{ id: string }>(await units.POST(request("/units", "POST", { name: "Kilogram", abbreviation: "kg", measurementType: "MASS" })), 201);
      const gram = await data<{ id: string }>(await units.POST(request("/units", "POST", { name: "Gram", abbreviation: "g", measurementType: "MASS" })), 201);
      const box = await data<{ id: string }>(await units.POST(request("/units", "POST", { name: "Box", abbreviation: "box", measurementType: "OTHER" })), 201);
      const liter = await data<{ id: string }>(await units.POST(request("/units", "POST", { name: "Liter", abbreviation: "l", measurementType: "VOLUME" })), 201);
      expect((await ingredients.POST(request("/ingredients", "POST", {
        name: "Invalid", purchaseUnitId: kg.id, consumptionUnitId: liter.id,
      }))).status).toBe(422);
      const ingredient = await data<{ id: string; usableYieldPercent: string }>(await ingredients.POST(request("/ingredients", "POST", {
        name: "Coffee", category: "Pantry", purchaseUnitId: kg.id, consumptionUnitId: gram.id, wastePercent: 20,
        conversions: [{ unitId: box.id, factor: "1000" }],
      })), 201);
      expect(ingredient.usableYieldPercent).toBe("80");
      const associationA = unitContext(productA.id);
      const associate = (id: string, token = ownerToken) => request(`/marketplace/products/${id}/association`, "PUT", { ingredientId: ingredient.id }, token);
      expect((await associations.PUT(associate(productA.id, memberToken), associationA)).status).toBe(403);
      const linked = await data<{ id: string; supplierId: string }>(await associations.PUT(associate(productA.id), associationA));
      expect(await data(await associations.PUT(associate(productA.id), associationA))).toMatchObject({ id: linked.id });
      expect((await quotes.POST(request("/supplier-ingredients", "POST", {
        supplierId: linked.supplierId, ingredientId: ingredient.id, purchaseUnitId: kg.id, catalogItemId: productB.id,
      }))).status).toBe(422);
      await data(await associations.PUT(associate(productB.id), unitContext(productB.id)));

      const payload = {
        supplierId: linked.supplierId, purchaseDate: "2026-11-27T14:00:00Z", currencyCode: "USD",
        lines: [{ catalogItemId: productA.id, ingredientId: ingredient.id, unitId: kg.id, quantity: "3" }],
      };
      expect((await purchases.POST(request("/purchases", "POST", {
        ...payload, lines: [{ ...payload.lines[0], catalogItemId: productB.id }],
      }))).status).toBe(422);

      const wrongCurrency = await purchases.POST(request("/purchases", "POST", { ...payload, currencyCode: "EUR" }));
      expect(wrongCurrency.status).toBe(422);
      expect(await wrongCurrency.json()).toMatchObject({ error: { code: "CURRENCY_MISMATCH" } });

      const purchaseKey = randomUUID();
      const original = await data<{ id: string; lines: { id: string; unitPrice: string; lineTotal: string; catalogSnapshot: unknown }[] }>(
        await purchases.POST(request("/purchases", "POST", payload, ownerToken, tenantId, purchaseKey)), 201,
      );
      expect(original.lines[0]).toMatchObject({ unitPrice: "12.0000", lineTotal: "36.0000",
        catalogSnapshot: { itemId: productA.id, packageQuantity: "500.0000", quantityInPurchaseUnit: "0.5" } });

      const otherDraft = await data<typeof original>(await purchases.POST(request("/purchases", "POST", payload)), 201);
      const otherDraftPath = `/purchases/${otherDraft.id}`;
      const otherDraftContext = unitContext(otherDraft.id);

      const recipePayload = {
        name: "Coffee batch", category: "Drinks", yieldQuantity: 1, yieldUnitId: liter.id, portionCount: 2,
        preparationLossPercent: 20, targetMargin: 0.5, additionalCosts: { currencyCode: "USD", labor: "2.5" },
        ingredients: [{ ingredientId: ingredient.id, quantity: 0.2, unitId: box.id }],
      };
      expect((await recipes.POST(request("/recipes", "POST", {
        ...recipePayload, ingredients: [{ ...recipePayload.ingredients[0], unitId: liter.id }],
      }))).status).toBe(422);
      const recipe = await data<{ id: string }>(await recipes.POST(request("/recipes", "POST", recipePayload)), 201);
      const recipeContext = unitContext(recipe.id);
      const costPath = `/recipes/${recipe.id}/cost`;
      const snapshotPath = `${costPath}/snapshots`;
      const actualQuery = "?policy=LATEST_CONFIRMED_PURCHASE&portionSellingPrice=8.00";
      const supplierOverrides = { [ingredient.id]: linked.supplierId };
      const quoteQuery = `?supplierOverrides=${encodeURIComponent(JSON.stringify(supplierOverrides))}`;
      expect(await data(await costing.GET(request(costPath + actualQuery), recipeContext))).toMatchObject({ totalCost: null, isComplete: false });
      expect(await data(await costing.GET(request(costPath), recipeContext))).toMatchObject({ ingredients: [{ unavailableReason: "AMBIGUOUS_SUPPLIER_OFFERS" }] });
      const originalSnapshot = await data<{ id: string }>(await snapshots.POST(
        request(snapshotPath, "POST", { supplierOverrides, portions: 4, portionSellingPrice: "8.00" }), recipeContext,
      ), 201);

      const update = new FormData();
      Object.entries({ name: "Coffee A", sku: "A", category: "Coffee", price: "21", quantity: "700" }).forEach(([key, value]) => update.set(key, value));
      await data(await sellerProduct.PATCH(request(`/seller/catalog/${productA.id}?supplierId=${supplierA}`, "PATCH", update, sellerToken), associationA));
      const added = { ...payload.lines[0], quantity: "1", lineId: null };
      const retained = { ...payload.lines[0], quantity: "2", lineId: otherDraft.lines[0].id };
      const amended = await data<typeof original>(await purchase.PATCH(
        request(otherDraftPath, "PATCH", { lines: [added, retained] }), otherDraftContext,
      ));
      expect(amended.lines).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: retained.lineId, unitPrice: "12.0000", lineTotal: "24.0000",
          catalogSnapshot: expect.objectContaining({ packageQuantity: "500.0000" }) }),
        expect.objectContaining({ unitPrice: "21.0000", lineTotal: "21.0000",
          catalogSnapshot: expect.objectContaining({ packageQuantity: "700.0000" }) }),
      ]));
      expect((await purchase.PATCH(request(otherDraftPath, "PATCH", {
        lines: [{ ...retained, lineId: original.lines[0].id }],
      }), otherDraftContext)).status).toBe(422);
      expect((await purchase.DELETE(request(otherDraftPath, "DELETE"), otherDraftContext)).status).toBe(204);
      expect(await data(await purchases.POST(request("/purchases", "POST", payload, ownerToken, tenantId, purchaseKey)), 201)).toEqual(original);
      const purchaseContext = unitContext(original.id);
      const confirmations = await Promise.all([1, 2].map(() =>
        confirm.POST(request(`/purchases/${original.id}/confirm`, "POST"), purchaseContext)));
      expect(confirmations.map(({ status }) => status).sort()).toEqual([200, 409]);
      const confirmed = confirmations.find(({ status }) => status === 200)!;
      expect(await data(confirmed)).toMatchObject({ status: "CONFIRMED", lines: original.lines });
      expect((await purchase.PATCH(request(`/purchases/${original.id}`, "PATCH", { notes: "changed" }), purchaseContext)).status).toBe(409);

      expect(await data(await costing.GET(request(costPath + actualQuery), recipeContext))).toMatchObject({
        totalCost: "10.0000", ingredientCost: "7.5000", costPerPortion: "5.0000", costBasis: "CONFIRMED_PURCHASE",
        portionProfitability: { grossProfit: "3.0000", foodCostPercent: "46.88", marginPercent: "37.50" },
        ingredients: [{ normalizedUnitCost: "0.024", effectiveUnitCost: "0.03", priceSource: { purchaseId: original.id } }],
      });
      expect(await data(await costing.GET(request(costPath + quoteQuery), recipeContext))).toMatchObject({
        totalCost: "11.8750", costPerPortion: "5.9375", costBasis: "ESTIMATED_QUOTATION",
      });
      const history = await data<Array<{ id: string; result: unknown }>>(await snapshots.GET(request(snapshotPath), recipeContext));
      expect(history.find((item) => item.id === originalSnapshot.id)?.result).toMatchObject({
        totalCost: "20.0000", requestedPortions: 4, scaledYieldQuantity: "2",
        portionProfitability: { projectedBatchProfit: "12.0000" },
      });
      expect(await data(await prices.GET(request(`/ingredients/${ingredient.id}/pricing`), unitContext(ingredient.id)))).toMatchObject({
        history: { data: [{ source: { purchaseId: original.id, unitPrice: "12.0000" } }], meta: { total: 1 } },
      });

      const dish = await data<{ id: string }>(await menu.POST(request("/menu", "POST", {
        recipeId: recipe.id, name: "House coffee", salePrice: "8.00", currencyCode: "USD",
      })), 201);
      const publishPath = `/menu/${dish.id}/publication`;
      const dishContext = unitContext(dish.id);
      expect((await publication.POST(request(publishPath, "POST", {}, memberToken), dishContext)).status).toBe(403);
      const publicationKey = randomUUID();
      const publishRequest = () => request(publishPath, "POST", { policy: "LATEST_CONFIRMED_PURCHASE" }, ownerToken, tenantId, publicationKey);
      const published = await data(await publication.POST(publishRequest(), dishContext));
      expect(published).toMatchObject({ isPublished: true, publishedCost: { costPerPortion: "5.0000", profitability: { grossProfit: "3.0000" } } });
      expect(await data(await publication.POST(publishRequest(), dishContext))).toEqual(published);
      expect(await data(await dashboard.GET(request("/dashboard")))).toMatchObject({
        ingredients: 1, recipes: 1, confirmedPurchases: 1, publishedMenuItems: 1, confirmedSpend: [{ currencyCode: "USD", amount: "36.0000" }],
      });

      expect((await costing.GET(request(costPath, "GET", undefined, sellerToken), recipeContext)).status).toBe(404);
      expect((await costing.GET(request(costPath, "GET", undefined, otherToken, otherId), recipeContext)).status).toBe(404);
      expect((await purchase.GET(request(`/purchases/${original.id}`, "GET", undefined, otherToken, otherId), purchaseContext)).status).toBe(404);
      expect((await menuItem.GET(request(`/menu/${dish.id}`, "GET", undefined, otherToken, otherId), dishContext)).status).toBe(404);
      expect(await data(await menu.GET(request("/menu", "GET", undefined, otherToken, otherId)))).toEqual([]);
      expect((await dashboard.GET(request("/dashboard", "GET", undefined, ownerToken, otherId))).status).toBe(404);
      const draft = await data<{ id: string }>(await purchases.POST(request("/purchases", "POST", payload)), 201);
      await expect(withTenantClient(tenants[0], (client) => client.query(
        "UPDATE purchase_lines SET purchase_id=$1 WHERE id=$2", [draft.id, original.lines[0].id],
      ))).rejects.toMatchObject({ code: "23514" });
      update.set("availability", "OUT_OF_STOCK");
      await data(await sellerProduct.PATCH(request(`/seller/catalog/${productA.id}?supplierId=${supplierA}`, "PATCH", update, sellerToken), associationA));
      expect(await data(await costing.GET(request(costPath + quoteQuery), recipeContext))).toMatchObject({
        isComplete: false, ingredients: [{ unavailableReason: "MISSING_PRICE" }],
      });
      expect((await purchases.POST(request("/purchases", "POST", payload))).status).toBe(422);
      expect(await data(await costing.GET(request(costPath + actualQuery), recipeContext))).toMatchObject({ costPerPortion: "5.0000" });
      await expect(withTenantClient(tenants[0], (client) => client.query(
        "DELETE FROM recipe_cost_snapshots WHERE id=$1", [originalSnapshot.id],
      ))).rejects.toMatchObject({ code: "23514" });
    } finally {
      for (const id of [tenantId, otherId]) {
        await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaForTenantId(id)}" CASCADE`);
        await prisma.idempotencyRecord.deleteMany({ where: { tenantId: id } });
        await prisma.tenantProvisioningRequest.deleteMany({ where: { tenantId: id } });
      }
      await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherId] } } });
      await prisma.supplierProfile.deleteMany({ where: { id: { in: [supplierA, supplierB] } } });
      await prisma.user.deleteMany({ where: { id: { in: [seller, owner, otherOwner, member] } } });
      await prisma.$disconnect();
      vi.unstubAllEnvs();
    }
  }, 20_000);
});
