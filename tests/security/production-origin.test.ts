import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  NODE_ENV: "production",
  APP_BASE_URL: "https://ingredia.example.com",
  JWT_SECRET: "integration-session-test-only-secret-32",
  TRUST_PROXY_IP_HEADER: "0",
}));
vi.mock("@/server/config/env", () => ({ env }));
vi.mock("@/server/database/prisma", () => ({ prisma: {} }));

import { failure } from "@/server/api/responses/json";
import { assertSameOrigin, assertSessionConfiguration, sessionCookie } from "@/server/auth/session";
import { getClientIp } from "@/server/security/client-ip";

describe("production request boundary", () => {
  const internal = (headers: HeadersInit) => new Request("http://127.0.0.1:3000/api/v1/auth/register", {
    method: "POST", headers,
  });

  beforeEach(() => {
    env.NODE_ENV = "production";
    env.APP_BASE_URL = "https://ingredia.example.com";
    env.TRUST_PROXY_IP_HEADER = "0";
    env.JWT_SECRET = "integration-session-test-only-secret-32";
  });
  afterEach(() => vi.restoreAllMocks());

  it("uses the configured HTTPS origin against HTTP upstream requests", () => {
    expect(() => assertSameOrigin(internal({ Origin: env.APP_BASE_URL }))).not.toThrow();
    expect(sessionCookie("test-cookie")).toContain("Secure");
    expect(sessionCookie("test-cookie")).toMatch(/^__Host-ingredia_session=/);
  });

  it.each(["https://\"http://203.0.113.4", "http://ingredia.example.com", "https://ingredia.example.com/path"])(
    "rejects invalid production configuration %s without falling back",
    (value) => {
      env.APP_BASE_URL = value;
      expect(() => assertSameOrigin(internal({ Origin: "http://127.0.0.1:3000" }))).toThrow(
        expect.objectContaining({ status: 503, code: "SECURITY_CONFIGURATION_ERROR" }),
      );
    },
  );

  it.each(["", "too-short", "replace-with-at-least-32-random-characters"])(
    "fails closed for an invalid production session secret",
    (secret) => {
      env.JWT_SECRET = secret;
      expect(() => assertSessionConfiguration()).toThrow(
        expect.objectContaining({ status: 503, code: "SECURITY_CONFIGURATION_ERROR" }),
      );
    },
  );

  it("rejects a missing, null or foreign origin regardless of forwarded headers", () => {
    const logs = vi.spyOn(console, "warn").mockImplementation(() => {});
    const forwarded = { "X-Forwarded-Host": "ingredia.example.com", "X-Forwarded-Proto": "https" };
    for (const headers of [forwarded, { ...forwarded, Origin: "null" }, { ...forwarded, Origin: "https://foreign.example.com" }]) {
      expect(() => assertSameOrigin(internal(headers))).toThrow(expect.objectContaining({ status: 403, code: "CSRF_REJECTED" }));
    }
    expect(JSON.stringify(logs.mock.calls)).not.toContain("foreign.example.com");
  });

  it("allows a configured HTTP origin in development", () => {
    env.NODE_ENV = "development";
    env.APP_BASE_URL = "http://localhost:3000";
    expect(() => assertSameOrigin(internal({ Origin: env.APP_BASE_URL }))).not.toThrow();
  });

  it("uses only a proxy-supplied single IP when proxy trust is explicitly enabled", () => {
    const headers = { "X-Forwarded-For": "10.10.10.10", "X-Real-IP": "2001:db8::10" };
    expect(getClientIp(internal(headers))).toBe("127.0.0.1");
    env.TRUST_PROXY_IP_HEADER = "1";
    expect(getClientIp(internal(headers))).toBe("2001:db8::10");
    expect(getClientIp(internal({ ...headers, "X-Real-IP": "1.2.3.4, 1.2.3.5" }))).toBe("127.0.0.1");
  });

  it("leaves framework prerender control flow out of API error logs", () => {
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    const signal = Object.assign(new Error("prerender"), { digest: "NEXT_PRERENDER_INTERRUPTED" });
    expect(() => failure(signal, internal({}))).toThrow(signal);
    expect(logs).not.toHaveBeenCalled();
  });

  it("returns a correlated dependency error and logs safe fields only", async () => {
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("database-password-secret"), { code: "ECONNREFUSED" });
    const result = failure(error, internal({}));
    const { error: body } = await result.json();
    const event = JSON.parse(String(logs.mock.calls[0][0]));
    expect(result.status).toBe(503);
    expect(body).toMatchObject({ code: "DEPENDENCY_UNAVAILABLE", requestId: event.requestId });
    expect(event).toMatchObject({ routeGroup: "auth", method: "POST", code: "ECONNREFUSED" });
    expect(JSON.stringify(logs.mock.calls)).not.toContain("database-password-secret");
  });
});
