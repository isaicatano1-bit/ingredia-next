import { expect, it, vi } from "vitest";

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Response | Promise<Response>;

const files = import.meta.glob<Record<string, Handler>>("../../src/app/api/v1/**/route.ts");
const id = "00000000-0000-4000-8000-000000000001";
const origin = "http://localhost:3000";
const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

it("checks the authorization boundary of every API method", async () => {
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("JWT_SECRET", "route-inventory-test-secret-long-enough");
  try {
    const cases = await Promise.all(Object.entries(files).map(async ([file, load]) => {
      const path = file.slice(file.indexOf("/api/v1/"), -"/route.ts".length).replace("[id]", id);
      const handlers = await load();
      return Object.entries(handlers).filter(([method]) => methods.has(method)).map(([method, handler]) => ({ method, path, handler }));
    }));
    expect(cases.flat()).toHaveLength(80);
    for (const { method, path, handler } of cases.flat()) {
      const response = await handler(new Request(origin + path, { method }), { params: Promise.resolve({ id }) });
      const expected = method === "GET" ? (path.endsWith("/health") ? 200 : 401) : 403;
      expect(response.status, `${method} ${path}`).toBe(expected);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
