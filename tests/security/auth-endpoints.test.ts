import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fakePrisma = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  membership: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  passwordResetToken: {
    create: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
  },
  emailVerificationToken: {
    create: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
  },
  revokedSession: {
    findUnique: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  $transaction: vi.fn((calls: Promise<unknown>[]) => Promise.all(calls)),
}));

vi.mock("@/server/database/prisma", () => ({ prisma: fakePrisma }));
vi.mock("@/server/security/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(undefined),
}));

describe("Authentication API Endpoints and Security", () => {
  const secret = "unit-test-signing-secret-which-is-long-enough-32-chars";

  beforeAll(() => {
    process.env.JWT_SECRET = secret;
    process.env.APP_BASE_URL = "http://localhost:3000";
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("POST /api/v1/auth/login", () => {
    it("accepts passwords shorter than 12 characters if they match stored credentials", async () => {
      const { POST } = await import("@/app/api/v1/auth/login/route");
      const { hashPassword } = await import("@/server/security/password");

      const hashedPassword = await hashPassword("short6");
      fakePrisma.user.findUnique.mockResolvedValue({
        id: "user-uuid-1",
        email: "chef@example.com",
        passwordHash: hashedPassword,
        sessionVersion: 1,
        emailVerifiedAt: new Date(),
        createdAt: new Date(),
      });

      const request = new Request("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "CHEF@example.com", password: "short6" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(200);

      const json = await response.json();
      expect(json.data.user.email).toBe("chef@example.com");
      expect(response.headers.get("Set-Cookie")).toContain("ingredia_session=");
    });

    it.each(["P2022", "42P01", "DEPTH_ZERO_SELF_SIGNED_CERT"])(
      "reports a dependency failure for %s without disclosing the database error",
      async (code) => {
        const { POST } = await import("@/app/api/v1/auth/login/route");
        const { enforceRateLimit } = await import("@/server/security/rate-limit");
        const problem = Object.assign(new Error("driver detail must stay private"), { code });
        if (code === "P2022") fakePrisma.user.findUnique.mockRejectedValueOnce(problem);
        else vi.mocked(enforceRateLimit).mockRejectedValueOnce(problem);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
          const response = await POST(new Request("http://localhost:3000/api/v1/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
            body: JSON.stringify({ email: "chef@example.com", password: "test-password" }),
          }));
          expect(response.status).toBe(503);
          const body = await response.json();
          expect(body.error).toMatchObject({ code: "DEPENDENCY_UNAVAILABLE", requestId: expect.any(String) });
          expect(JSON.stringify(body)).not.toContain("driver detail");
          expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ code, routeGroup: "auth", requestId: body.error.requestId });
        } finally {
          log.mockRestore();
        }
      },
    );

    it("rejects invalid password with generic 401 INVALID_CREDENTIALS", async () => {
      const { POST } = await import("@/app/api/v1/auth/login/route");
      const { hashPassword } = await import("@/server/security/password");

      fakePrisma.user.findUnique.mockResolvedValue({
        id: "user-uuid-1",
        email: "chef@example.com",
        passwordHash: await hashPassword("correct-password-12"),
        sessionVersion: 1,
        emailVerifiedAt: null,
        createdAt: new Date(),
      });

      const request = new Request("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "chef@example.com", password: "wrong-password" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(401);
      const json = await response.json();
      expect(json.error.code).toBe("INVALID_CREDENTIALS");
    });

    it("returns 401 without revealing whether the email exists (timing mitigation)", async () => {
      const { POST } = await import("@/app/api/v1/auth/login/route");

      fakePrisma.user.findUnique.mockResolvedValue(null);

      const request = new Request("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "nonexistent@example.com", password: "some-password" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(401);
      const json = await response.json();
      expect(json.error.code).toBe("INVALID_CREDENTIALS");
    });
  });

  describe("POST /api/v1/auth/register", () => {
    it("enforces minimum 12 characters for registration", async () => {
      const { POST } = await import("@/app/api/v1/auth/register/route");

      const request = new Request("http://localhost:3000/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "new@example.com", password: "short" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error.code).toBe("VALIDATION_ERROR");
    });

    it("enforces bcrypt 72-byte UTF-8 limit", async () => {
      const { POST } = await import("@/app/api/v1/auth/register/route");

      const longPassword = "a".repeat(73);
      const request = new Request("http://localhost:3000/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "new@example.com", password: longPassword }),
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error.code).toBe("VALIDATION_ERROR");
    });

    it("handles duplicate email by returning 409 ACCOUNT_EXISTS", async () => {
      const { POST } = await import("@/app/api/v1/auth/register/route");

      fakePrisma.user.create.mockRejectedValue({ code: "P2002" });

      const request = new Request("http://localhost:3000/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "duplicate@example.com", password: "valid-password-12" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(409);
      const json = await response.json();
      expect(json.error.code).toBe("ACCOUNT_EXISTS");
    });
  });

  describe("Password Recovery & Reset (P1)", () => {
    it("returns generic 200 on forgot-password whether user exists or not", async () => {
      const { POST } = await import("@/app/api/v1/auth/forgot-password/route");

      fakePrisma.user.findUnique.mockResolvedValue(null);

      const request = new Request("http://localhost:3000/api/v1/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "anyone@example.com" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(json.data.message).toContain("If an account with that email exists");
    });

    it("rejects password reset with invalid or expired token", async () => {
      const { POST } = await import("@/app/api/v1/auth/reset-password/route");

      fakePrisma.passwordResetToken.findFirst.mockResolvedValue(null);

      const request = new Request("http://localhost:3000/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({
          token: "0123456789abcdef0123456789abcdef",
          password: "new-secure-password-12",
        }),
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error.code).toBe("INVALID_TOKEN");
    });

    it("resets password, marks token as used, and increments sessionVersion", async () => {
      const { POST } = await import("@/app/api/v1/auth/reset-password/route");

      fakePrisma.passwordResetToken.findFirst.mockResolvedValue({
        id: "token-id-1",
        userId: "user-id-1",
        usedAt: null,
        expiresAt: new Date(Date.now() + 60000),
      });
      fakePrisma.user.update.mockResolvedValue({});
      fakePrisma.passwordResetToken.update.mockResolvedValue({});

      const request = new Request("http://localhost:3000/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({
          token: "0123456789abcdef0123456789abcdef",
          password: "new-secure-password-12",
        }),
      });

      const response = await POST(request);
      expect(response.status).toBe(200);

      // Verify user update incremented sessionVersion
      expect(fakePrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-id-1" },
          data: expect.objectContaining({
            sessionVersion: { increment: 1 },
          }),
        }),
      );

      // Verify token was marked as used
      expect(fakePrisma.passwordResetToken.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "token-id-1", usedAt: null, expiresAt: { gt: expect.any(Date) } },
          data: expect.objectContaining({
            usedAt: expect.any(Date),
          }),
        }),
      );
    });
  });

  describe("Email Verification (P1)", () => {
    it("verifies email with valid single-use token", async () => {
      const { POST } = await import("@/app/api/v1/auth/verify-email/route");

      fakePrisma.emailVerificationToken.findFirst.mockResolvedValue({
        id: "email-token-1",
        userId: "user-id-1",
        usedAt: null,
        expiresAt: new Date(Date.now() + 60000),
      });

      const request = new Request("http://localhost:3000/api/v1/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ token: "0123456789abcdef0123456789abcdef" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(200);

      expect(fakePrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-id-1" },
          data: expect.objectContaining({ emailVerifiedAt: expect.any(Date) }),
        }),
      );
    });

    it("rejects already used or expired verification token", async () => {
      const { POST } = await import("@/app/api/v1/auth/verify-email/route");

      fakePrisma.emailVerificationToken.findFirst.mockResolvedValue(null);

      const request = new Request("http://localhost:3000/api/v1/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ token: "0123456789abcdef0123456789abcdef" }),
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json.error.code).toBe("INVALID_TOKEN");
    });
  });

  describe("Session Management and Revocation (P2)", () => {
    it("POST /api/v1/auth/revoke-all-sessions increments sessionVersion to invalidate all sessions", async () => {
      const { POST } = await import("@/app/api/v1/auth/revoke-all-sessions/route");
      const { issueSession } = await import("@/server/auth/session");

      const token = await issueSession("user-id-1", 1);
      fakePrisma.user.findUnique.mockResolvedValue({
        id: "user-id-1",
        email: "chef@example.com",
        sessionVersion: 1,
        emailVerifiedAt: null,
      });

      const request = new Request("http://localhost:3000/api/v1/auth/revoke-all-sessions", {
        method: "POST",
        headers: {
          Origin: "http://localhost:3000",
          cookie: `ingredia_session=${token}`,
        },
      });

      const response = await POST(request);
      expect(response.status).toBe(200);

      expect(fakePrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-id-1" },
          data: { sessionVersion: { increment: 1 } },
        }),
      );
    });
  });
});
