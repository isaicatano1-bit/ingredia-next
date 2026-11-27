import { expect, it } from "vitest";
import { pgConnectionString } from "@/server/database/pg-connection.mjs";

it("verifies the database server with the CA configured for Prisma", () => {
  const url = new URL(pgConnectionString("postgresql://user:fixture@db.example.net/db?sslmode=require&sslaccept=strict&sslcert=%2Ftmp%2Fprovider-ca.pem"));
  expect(url.searchParams.get("sslmode")).toBe("verify-full");
  expect(url.searchParams.get("sslrootcert")).toBe("/tmp/provider-ca.pem");
  expect(url.searchParams.has("sslcert")).toBe(false);
});

it("preserves a development loopback connection", () => {
  const local = "postgresql://localhost/ingredia_test";
  expect(pgConnectionString(local)).toBe(local);
});
