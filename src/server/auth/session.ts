import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";
import { env } from "@/server/config/env";
import { AppError } from "@/server/api/errors/app-error";
import { prisma } from "@/server/database/prisma";
import { parseAppOrigin } from "@/lib/app-origin.mjs";

export const SESSION_COOKIE = env.NODE_ENV === "production" ? "__Host-ingredia_session" : "ingredia_session";
export const SESSION_SECONDS = 60 * 60;
const issuer = "ingredia";
const audience = "ingredia-api";

export function configuredAppOrigin(): URL | null {
  const production = env.NODE_ENV === "production";
  const origin = parseAppOrigin(env.APP_BASE_URL, production);
  if (!origin && (production || env.APP_BASE_URL !== undefined)) {
    throw new AppError("The application origin is misconfigured.", 503, "SECURITY_CONFIGURATION_ERROR");
  }
  return origin;
}

export function assertSessionConfiguration(): void {
  configuredAppOrigin();
  if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 32
      || (env.NODE_ENV === "production" && env.JWT_SECRET.startsWith("replace-with-"))) {
    throw new AppError("Session configuration is unavailable.", 503, "SECURITY_CONFIGURATION_ERROR");
  }
}

function key(): Uint8Array {
  assertSessionConfiguration();
  return new TextEncoder().encode(env.JWT_SECRET);
}

export async function issueSession(userId: string, sessionVersion = 1, sessionId: string = randomUUID()): Promise<string> {
  return new SignJWT({ sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(key());
}

export async function readSessionDetails(token: string): Promise<{ userId: string; exp: number; jti: string; sessionVersion: number }> {
  let payload: Awaited<ReturnType<typeof jwtVerify>>["payload"];
  const verificationKey = key();
  try {
    ({ payload } = await jwtVerify(token, verificationKey, { issuer, audience, algorithms: ["HS256"] }));
  } catch {
    throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  }
  if (!payload.sub || !payload.jti || !payload.exp) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  const revoked = await prisma.revokedSession.findUnique({ where: { tokenId: payload.jti }, select: { tokenId: true } });
  if (revoked) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  const tokenSv = typeof payload.sv === "number" ? payload.sv : 1;
  return {
    userId: payload.sub,
    exp: payload.exp,
    jti: payload.jti,
    sessionVersion: tokenSv,
  };
}

export async function readSession(token: string): Promise<string> {
  const details = await readSessionDetails(token);
  return details.userId;
}

export function shouldRefreshSession(exp: number): boolean {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const remaining = exp - nowSeconds;
  // If less than 45 minutes remaining of the 60-minute window, refresh it
  return remaining < 2700 && remaining > 0;
}

export function sessionCookie(token: string, production = env.NODE_ENV === "production"): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${production ? "; Secure" : ""}`;
}

export function clearedSessionCookie(production = env.NODE_ENV === "production"): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${production ? "; Secure" : ""}`;
}

export function assertSameOrigin(request: Request): void {
  const expected = configuredAppOrigin() ?? new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin !== expected.origin) {
    if (env.NODE_ENV === "production") {
      console.warn(JSON.stringify({
        event: "api.origin_rejected",
        reason: origin ? "origin_mismatch" : "origin_missing",
        hostMatches: request.headers.get("host") === expected.host,
        forwardedHostMatches: request.headers.get("x-forwarded-host") === expected.host,
        forwardedProtoMatches: request.headers.get("x-forwarded-proto") === expected.protocol.slice(0, -1),
      }));
    }
    throw new AppError("Request origin is not allowed.", 403, "CSRF_REJECTED");
  }
}

export async function revokeSession(token: string): Promise<void> {
  let payload: Awaited<ReturnType<typeof jwtVerify>>["payload"];
  const verificationKey = key();
  try {
    ({ payload } = await jwtVerify(token, verificationKey, { issuer, audience, algorithms: ["HS256"] }));
  } catch {
    return; // Invalid or expired cookies need only be cleared in the browser.
  }
  if (!payload.sub || !payload.jti || !payload.exp) return;
  try {
    await prisma.revokedSession.create({ data: {
        tokenId: payload.jti, userId: payload.sub,
        expiresAt: new Date(Math.max(payload.exp * 1000, Date.now() + SESSION_SECONDS * 1000)),
      } });
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && error.code === "P2002")) throw error;
  }
  if (Math.random() < 0.02) {
    await prisma.revokedSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }
}

export function getCookie(request: Request, name: string): string | undefined {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const part of cookieHeader.split(";")) {
    const [cookieName, ...value] = part.trim().split("=");
    if (cookieName === name) return value.join("=");
  }
  return undefined;
}
