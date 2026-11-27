import "server-only";
import { AppError } from "@/server/api/errors/app-error";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";

const routeGroups = new Set([
  "admin", "auth", "dashboard", "health", "ingredients", "marketplace", "menu", "purchases", "recipes", "seller",
  "supplier-ingredients", "suppliers", "tenant-requests", "tenants", "units",
]);
const networkErrors = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID",
]);
const unavailable = new Set(["P1000", "P1001", "P1002", "P1010", "P1011", "P1017", "P2024", "57P03", "53300", "42501"]);
const schemaErrors = new Set(["P2021", "P2022", "42P01", "42703", "3F000"]);

export function success<T>(data: T, status = 200): Response {
  return Response.json({ data }, { status });
}

export function failure(error: unknown, request?: Request): Response {
  // Request data access can interrupt a Cache Components prerender.
  unstable_rethrow(error);
  if (error instanceof SyntaxError) {
    return Response.json({ error: { code: "MALFORMED_JSON", message: "Request body must be valid JSON." } }, { status: 400 });
  }
  if (error instanceof AppError) {
    const headers = new Headers();
    if (error.status === 429 && typeof error.details === "object" && error.details && "retryAfter" in error.details) {
      headers.set("Retry-After", String((error.details as { retryAfter: number }).retryAfter));
    }
    return Response.json(
      { error: { code: error.code, message: error.message, ...(error.details && error.status !== 429 ? { details: error.details } : {}) } },
      { status: error.status, headers },
    );
  }

  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    if (code === "P2002" || code === "23505") return Response.json({ error: { code: "CONFLICT", message: "A record with these values already exists." } }, { status: 409 });
    if (code === "P2025") return Response.json({ error: { code: "NOT_FOUND", message: "The requested record was not found." } }, { status: 404 });
    if (code === "23503") return Response.json({ error: { code: "CONSTRAINT_CONFLICT", message: "The record is referenced by other data and cannot be deleted." } }, { status: 409 });
    if (code === "23514" || code === "22P02" || code === "22003") return Response.json({ error: { code: "INVALID_DATA", message: "The request violates a data constraint." } }, { status: 422 });
  }
  const requestId = randomUUID();
  const errorCode = typeof error === "object" && error !== null
    ? ("code" in error ? error.code : "errorCode" in error ? error.errorCode : undefined)
    : undefined;
  const code = typeof errorCode === "string" && (/^(?:P\d{4}|[0-9][A-Z0-9]{4})$/.test(errorCode) || networkErrors.has(errorCode))
    ? errorCode
    : undefined;
  const group = request ? new URL(request.url).pathname.split("/")[3] : undefined;
  const schemaUnavailable = code && schemaErrors.has(code);
  const dependencyUnavailable = schemaUnavailable || (code && (unavailable.has(code) || networkErrors.has(code) || code.startsWith("08")));
  console.error(JSON.stringify({
    event: "api.unhandled_error", requestId, code,
    method: request?.method,
    routeGroup: group && routeGroups.has(group) ? group : undefined,
    category: schemaUnavailable ? "database_schema_unavailable" : dependencyUnavailable ? "dependency_unavailable" : "unexpected",
  }));
  return Response.json(
    { error: dependencyUnavailable
      ? { code: "DEPENDENCY_UNAVAILABLE", message: "A required service is temporarily unavailable.", requestId }
      : { code: "INTERNAL_ERROR", message: "An unexpected error occurred.", requestId } },
    { status: dependencyUnavailable ? 503 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
