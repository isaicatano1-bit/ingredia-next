import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../../src/proxy";

describe("Next.js Proxy Route Protection", () => {
  it("redirects unauthenticated user accessing /dashboard to /login with callbackUrl", () => {
    const request = new NextRequest("http://localhost:3000/dashboard");
    const response = proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("callbackUrl=%2Fdashboard");
  });

  it("redirects unauthenticated user accessing /recipes to /login", () => {
    const request = new NextRequest("http://localhost:3000/recipes");
    const response = proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("callbackUrl=%2Frecipes");
  });

  it("redirects authenticated user accessing /login to /dashboard", () => {
    const request = new NextRequest("http://localhost:3000/login", {
      headers: {
        cookie: "ingredia_session=valid-jwt-session-token",
      },
    });
    const response = proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/dashboard");
  });

  it("allows authenticated user to access /dashboard without redirect", () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: {
        cookie: "ingredia_session=valid-jwt-session-token",
      },
    });
    const response = proxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("supports production __Host-ingredia_session cookie prefix", () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: {
        cookie: "__Host-ingredia_session=prod-session-token",
      },
    });
    const response = proxy(request);
    expect(response.status).toBe(200);
  });
});
