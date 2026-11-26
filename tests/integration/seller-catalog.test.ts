import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

const connectionString = process.env.INGREDIA_TEST_DATABASE_URL;
const database = connectionString && process.env.INGREDIA_ALLOW_DB_TESTS === "1"
  ? new URL(connectionString)
  : null;
const enabled = database && ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)
  && /_test$/i.test(decodeURIComponent(database.pathname));

describe.skipIf(!enabled)("seller onboarding and catalog", () => {
  it("creates one seller on concurrent onboarding and scopes products and photos to its members", async () => {
    const origin = "http://localhost";
    vi.stubEnv("DATABASE_URL", connectionString);
    vi.stubEnv("APP_BASE_URL", origin);
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));

    const { prisma } = await import("@/server/database/prisma");
    const ids = [randomUUID(), randomUUID()];
    try {
      const [seller, guest] = ids;
      await prisma.user.createMany({
        data: ids.map((id) => ({ id, email: `${id}@example.invalid`, passwordHash: "integration-test-fixture" })),
      });
      const { issueSession, SESSION_COOKIE } = await import("@/server/auth/session");
      const [sellerToken, guestToken] = await Promise.all([issueSession(seller), issueSession(guest)]);
      const headers = (token: string) => ({ origin, Cookie: `${SESSION_COOKIE}=${token}` });
      const { POST: onboard } = await import("@/app/api/v1/auth/onboarding/route");
      const body = JSON.stringify({
        accountType: "SELLER", businessName: `Finca ${seller}`, countryCode: "CO", currencyCode: "COP",
      });
      const onboardRequest = () => new Request(`${origin}/api/v1/auth/onboarding`, {
        method: "POST",
        headers: { ...headers(sellerToken), "Content-Type": "application/json" },
        body,
      });
      const responses = await Promise.all([onboard(onboardRequest()), onboard(onboardRequest())]);
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      const memberships = await prisma.supplierMembership.findMany({ where: { userId: seller } });
      expect(memberships).toHaveLength(1);
      expect(memberships[0].role).toBe("OWNER");

      const { POST: create, GET: list } = await import("@/app/api/v1/seller/catalog/route");
      const url = `${origin}/api/v1/seller/catalog?supplierId=${memberships[0].supplierProfileId}`;
      const photo = await sharp({
        create: { width: 8, height: 8, channels: 3, background: "#256934" },
      }).png().toBuffer();
      const form = new FormData();
      for (const [name, value] of Object.entries({ name: "Café", sku: "CAF-01", unit: "kg", price: "38000,50", quantity: "1" })) {
        form.set(name, value);
      }
      form.set("images", new File([new Uint8Array(photo)], "cafe.png", { type: "image/png" }));

      const created = await create(new Request(url, { method: "POST", headers: headers(sellerToken), body: form }));
      expect(created.status).toBe(201);
      const product = (await created.json()).data;
      expect(product.currentPrice).toMatchObject({ unitPrice: "38000.5", currencyCode: "COP" });
      expect(product.images).toHaveLength(1);
      expect((await list(new Request(url, { headers: headers(guestToken) }))).status).toBe(403);

      const { GET: getImage } = await import("@/app/api/v1/seller/catalog/images/[id]/route");
      const id = product.images[0].id;
      const imageUrl = `${origin}/api/v1/seller/catalog/images/${id}`;
      const params = { params: Promise.resolve({ id }) };
      const image = await getImage(new Request(imageUrl, { headers: headers(sellerToken) }), params);
      expect(image.headers.get("Content-Type")).toBe("image/webp");
      expect((await getImage(new Request(imageUrl, { headers: headers(guestToken) }), params)).status).toBe(404);

      const { GET: read, PATCH: edit, DELETE: archive } = await import("@/app/api/v1/seller/catalog/[id]/route");
      const detailUrl = `${origin}/api/v1/seller/catalog/${product.id}?supplierId=${memberships[0].supplierProfileId}`;
      const detail = { params: Promise.resolve({ id: product.id }) };
      expect((await read(new Request(detailUrl, { headers: headers(sellerToken) }), detail)).status).toBe(200);
      expect((await archive(new Request(detailUrl, { method: "DELETE", headers: headers(guestToken) }), detail)).status).toBe(403);
      expect((await edit(new Request(detailUrl, { method: "PATCH", headers: headers(guestToken), body: form }), detail)).status).toBe(403);

      form.delete("unit");
      form.set("price", "41000");
      form.set("images", new File(["invalid png"], "invalid.png", { type: "image/png" }));
      const patch = () => edit(new Request(detailUrl, { method: "PATCH", headers: headers(sellerToken), body: form }), detail);
      expect((await patch()).status).toBe(400);
      expect(await prisma.supplierPriceHistory.count({ where: { catalogItemId: product.id } })).toBe(0);

      form.delete("images");
      for (let index = 0; index < 4; index += 1) {
        form.append("images", new File([new Uint8Array(photo)], `photo-${index}.png`, { type: "image/png" }));
      }
      expect((await patch()).status).toBe(400);
      form.set("images", new File([new Uint8Array(2 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }));
      expect((await patch()).status).toBe(413);
      form.set("images", new File([new Uint8Array(photo)], "new.png", { type: "image/png" }));
      const edited = await patch();
      expect(edited.status).toBe(200);
      const replacementId = (await edited.json()).data.images[0].id;
      expect(replacementId).not.toBe(id);
      const history = await prisma.supplierPriceHistory.findMany({ where: { catalogItemId: product.id } });
      expect(history.map((entry) => entry.unitPrice.toString())).toEqual(["38000.5"]);
      expect(await prisma.supplierCatalogImage.count({ where: { catalogItemId: product.id } })).toBe(1);
      expect((await getImage(new Request(imageUrl, { headers: headers(sellerToken) }), params)).status).toBe(404);
      expect((await archive(new Request(detailUrl, { method: "DELETE", headers: headers(sellerToken) }), detail)).status).toBe(204);
      expect((await read(new Request(detailUrl, { headers: headers(sellerToken) }), detail)).status).toBe(404);
      const archivedPhoto = new Request(`${origin}/api/v1/seller/catalog/images/${replacementId}`, { headers: headers(sellerToken) });
      expect((await getImage(archivedPhoto, { params: Promise.resolve({ id: replacementId }) })).status).toBe(404);
      expect(await prisma.supplierPriceHistory.count({ where: { catalogItemId: product.id } })).toBe(1);
    } finally {
      await prisma.supplierProfile.deleteMany({ where: { memberships: { some: { userId: { in: ids } } } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await prisma.$disconnect();
      vi.unstubAllEnvs();
    }
  });
});
