import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgotPassword,
  getCurrentUser,
  login,
  logout,
  register,
  resendVerification,
  resetPassword,
  revokeAllSessions,
  selectTenant,
  verifyEmail,
} from "../../src/features/auth/services/auth-api";
import { ApiError, apiRequest } from "../../src/lib/api-client";

describe("api-client and auth-api services", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("apiRequest attaches Content-Type and x-tenant-id headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { success: true } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<{ data: { success: boolean } }>("/api/test", {
      method: "POST",
      tenantId: "test-tenant-123",
      body: JSON.stringify({ ping: "pong" }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/test");
    expect(options.method).toBe("POST");
    expect(options.credentials).toBe("same-origin");
    expect(options.headers.get("Content-Type")).toBe("application/json");
    expect(options.headers.get("x-tenant-id")).toBe("test-tenant-123");
    expect(result).toEqual({ data: { success: true } });
  });

  it("apiRequest throws structured ApiError on non-ok responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
          requestId: "req-123",
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/v1/auth/login", { method: "POST" })).rejects.toThrow(ApiError);
    await expect(apiRequest("/api/v1/auth/login", { method: "POST" })).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
      requestId: "req-123",
    });
  });

  it("login calls /api/v1/auth/login with credentials", async () => {
    const mockUser = { id: "user-1", email: "chef@example.com" };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { user: mockUser } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const data = await login({ email: "chef@example.com", password: "password12345" });
    expect(data).toEqual({ user: mockUser });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "chef@example.com", password: "password12345" }),
      }),
    );
  });

  it("register calls /api/v1/auth/register with credentials", async () => {
    const mockUser = { id: "user-2", email: "newchef@example.com" };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ data: { user: mockUser } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const data = await register({ email: "newchef@example.com", password: "securepassword12" });
    expect(data).toEqual({ user: mockUser });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/register",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "newchef@example.com", password: "securepassword12" }),
      }),
    );
  });

  it("logout calls /api/v1/auth/logout", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
    });
    vi.stubGlobal("fetch", fetchMock);

    await logout();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("getCurrentUser calls /api/v1/auth/me", async () => {
    const mockProfile = {
      user: { id: "u-1", email: "test@example.com" },
      tenants: [{ id: "t-1", name: "Bistrot", role: "OWNER" as const }],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: mockProfile }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const profile = await getCurrentUser();
    expect(profile).toEqual(mockProfile);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/me", expect.anything());
  });

  it("selectTenant calls /api/v1/tenants/switch with tenantId", async () => {
    const mockSelected = { id: "tenant-xyz", name: "La Trattoria", role: "ADMIN" as const };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { tenant: mockSelected } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const tenant = await selectTenant("tenant-xyz");
    expect(tenant).toEqual(mockSelected);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/tenants/switch",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ tenantId: "tenant-xyz" }),
      }),
    );
  });

  it("submits a tenant creation request for administrator review", async () => {
    const request = { businessName: "Trattoria Roma", businessType: "Restaurant", country: "Colombia", city: "Bogota" };
    const mockCreated = { id: "request-id", status: "PENDING" };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ data: mockCreated }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { submitTenantRequest } = await import("../../src/features/auth/services/auth-api");
    const created = await submitTenantRequest(request);
    expect(created).toEqual(mockCreated);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/tenant-requests",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(request),
      }),
    );
  });

  it("forgotPassword calls /api/v1/auth/forgot-password with email", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { message: "Instructions sent." } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await forgotPassword("chef@example.com");
    expect(result).toEqual({ message: "Instructions sent." });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/forgot-password",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "chef@example.com" }),
      }),
    );
  });

  it("resetPassword calls /api/v1/auth/reset-password with token and new password", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { success: true, message: "Reset ok." } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await resetPassword("test-token-123", "new-password-123");
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/reset-password",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "test-token-123", password: "new-password-123" }),
      }),
    );
  });

  it("verifyEmail calls /api/v1/auth/verify-email with token", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { success: true, message: "Verified." } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyEmail("token-xyz");
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/verify-email",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "token-xyz" }),
      }),
    );
  });

  it("resendVerification calls /api/v1/auth/resend-verification", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { message: "Sent." } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await resendVerification("chef@example.com");
    expect(result.message).toBe("Sent.");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/resend-verification",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "chef@example.com" }),
      }),
    );
  });

  it("revokeAllSessions calls /api/v1/auth/revoke-all-sessions", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { success: true, message: "All sessions revoked." } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await revokeAllSessions();
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/revoke-all-sessions",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
