import nextEnv from "@next/env";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseAppOrigin } from "../src/lib/app-origin.mjs";
import { checkRuntimeDatabase } from "./database-readiness.mjs";

process.env.NODE_ENV = "production";
nextEnv.loadEnvConfig(process.cwd(), false);

const [command, expectedOrigin] = process.argv.slice(2);
const origin = parseAppOrigin(process.env.APP_BASE_URL, true);
const expected = expectedOrigin === undefined ? undefined : parseAppOrigin(expectedOrigin, true);
const problems = [];

if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
  problems.push("NODE_TLS_REJECT_UNAUTHORIZED must allow TLS certificate verification.");
}

if (!origin) problems.push("APP_BASE_URL must be a bare HTTPS origin, for example https://ingredia.example.com.");
if (expected === null || (expected && origin?.origin !== expected.origin)) {
  problems.push("The configured APP_BASE_URL does not match the expected public HTTPS origin.");
}
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32 || process.env.JWT_SECRET.startsWith("replace-with-")) {
  problems.push("JWT_SECRET must be a deployment-specific secret of at least 32 characters.");
}
for (const key of ["DATABASE_URL", "DIRECT_URL", "TENANT_PROVISIONING_DATABASE_URL"]) {
  const value = process.env[key];
  if (key === "TENANT_PROVISIONING_DATABASE_URL" && value === undefined) continue;
  try {
    const url = new URL(value ?? "");
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) throw new Error();
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        && (url.searchParams.get("sslmode") !== "require" || url.searchParams.get("sslaccept") !== "strict")) {
      problems.push(`${key} must require verified TLS for a remote server (sslmode=require&sslaccept=strict).`);
    }
  } catch {
    problems.push(`${key} must be a PostgreSQL connection URL.`);
  }
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

if (command === "check") {
  console.log(`Production origin validated: ${origin.origin}`);
  let prisma;
  try {
    const missing = await checkRuntimeDatabase(process.env.DATABASE_URL);
    if (missing.length) {
      for (const { schema_name, table_name, privilege } of missing.slice(0, 12)) {
        console.error(`Runtime access missing: ${schema_name}.${table_name} ${privilege}.`);
      }
      console.error(`Missing ${missing.length} required runtime grants or relations. Check migrations and runtime grants.`);
      process.exitCode = 1;
    } else {
      const { PrismaClient } = await import("@prisma/client");
      prisma = new PrismaClient();
      await prisma.user.findFirst({
        where: { id: "00000000-0000-0000-0000-000000000000" },
        select: { sessionVersion: true, emailVerifiedAt: true, globalRole: true, accountType: true },
      });
      console.log("Runtime database, login schema and application access verified with node-postgres and Prisma.");
    }
  } catch (error) {
    const safeCode = error.code ?? error.errorCode;
    const code = typeof safeCode === "string" && /^[A-Z0-9_]{1,48}$/.test(safeCode) ? ` (${safeCode})` : "";
    console.error(`DATABASE_URL failed the runtime database check${code}. Check connectivity, CA, migrations and grants.`);
    process.exitCode = 1;
  } finally {
    await prisma?.$disconnect().catch(() => {});
  }
  if (process.env.EMAIL_PROVIDER !== "resend" || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn("Production email delivery still requires EMAIL_PROVIDER=resend, RESEND_API_KEY and EMAIL_FROM.");
  }
} else if (command === "status" || command === "deploy") {
  const cli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "migrate", command], { stdio: "inherit" });
  if (result.error) console.error("Prisma CLI could not be started.");
  process.exitCode = result.status ?? 1;
} else {
  console.error("Use check, status or deploy.");
  process.exitCode = 1;
}
