import nextEnv from "@next/env";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseAppOrigin } from "../src/lib/app-origin.mjs";

process.env.NODE_ENV = "production";
nextEnv.loadEnvConfig(process.cwd(), false);

const [command, expectedOrigin] = process.argv.slice(2);
const origin = parseAppOrigin(process.env.APP_BASE_URL, true);
const expected = expectedOrigin === undefined ? undefined : parseAppOrigin(expectedOrigin, true);
const problems = [];

if (!origin) problems.push("APP_BASE_URL must be a bare HTTPS origin, for example https://ingredia.example.com.");
if (expected === null || (expected && origin?.origin !== expected.origin)) {
  problems.push("The configured APP_BASE_URL does not match the expected public HTTPS origin.");
}
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.startsWith("replace-with-")) {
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
