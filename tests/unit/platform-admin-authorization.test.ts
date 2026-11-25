import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCookie: vi.fn(), readSessionDetails: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCookie: mocks.getCookie, readSessionDetails: mocks.readSessionDetails, SESSION_COOKIE: "ingredia_session" }));
vi.mock("@/server/database/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));

import { requirePlatformAdmin } from "@/server/auth/authorization";

describe("requirePlatformAdmin", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.getCookie.mockReturnValue("signed-session"); mocks.readSessionDetails.mockResolvedValue({ userId: "u1", sessionVersion: 1 }); mocks.findUnique.mockResolvedValue({ id: "u1", email: "user@example.com", sessionVersion: 1, emailVerifiedAt: null, globalRole: "USER" }); });
  it("rejects anonymous requests", async () => {
    mocks.getCookie.mockReturnValue(undefined);
    await expect(requirePlatformAdmin(new Request("https://example.test/api/v1/admin/overview"))).rejects.toMatchObject({ status: 401 });
  });
  it("rejects users with only a normal global role regardless of tenant-like roles", async () => {
    await expect(requirePlatformAdmin(new Request("https://example.test/api/v1/admin/overview"))).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
  it("allows a persisted platform role without requiring a tenant membership", async () => {
    mocks.findUnique.mockResolvedValue({ id: "u1", email: "admin@example.com", sessionVersion: 1, emailVerifiedAt: null, globalRole: "PLATFORM_ADMIN" });
    await expect(requirePlatformAdmin(new Request("https://example.test/api/v1/admin/overview"))).resolves.toMatchObject({ id: "u1", globalRole: "PLATFORM_ADMIN" });
  });
});
