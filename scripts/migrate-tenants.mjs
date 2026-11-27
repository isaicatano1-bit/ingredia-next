import nextEnv from "@next/env";
import { Client } from "pg";
import { pgConnectionString } from "../src/server/database/pg-connection.mjs";
import { getTenantMigrationStatus, migrateExistingTenant } from "../src/server/database/tenant-migrations.mjs";
import { assertTenantId } from "../src/server/tenancy/tenant-identifiers.mjs";

const [, , ...options] = process.argv;
const status = options[0] === "--status";
const args = status ? options.slice(1) : options;
const all = args.length === 1 && args[0] === "--all";
const one = args.length === 2 && args[0] === "--tenant" ? args[1] : undefined;
if (!all && !one) {
  console.error("Usage: npm run db:migrate:tenants -- [--status] (--all | --tenant <uuid>)");
  process.exit(1);
}

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development");
const url = process.env.TENANT_PROVISIONING_DATABASE_URL ?? process.env.DIRECT_URL;
if (!url) {
  console.error("TENANT_PROVISIONING_DATABASE_URL or DIRECT_URL is required.");
  process.exit(1);
}

const client = new Client({ connectionString: pgConnectionString(url), connectionTimeoutMillis: 5000 });
let currentTenant;
try {
  await client.connect();
  const ids = one ? [assertTenantId(one)] : (await client.query("SELECT id FROM public.tenants ORDER BY id")).rows.map((row) => row.id);
  for (const id of ids) {
    currentTenant = id;
    if (status) {
      const pending = await getTenantMigrationStatus(client, id);
      if (pending.length) {
        console.error(`Tenant ${id} is missing: ${pending.join(", ")}.`);
        process.exitCode = 1;
        continue;
      }
    } else {
      await migrateExistingTenant(client, id);
    }
    console.log(`Tenant ${id} is current.`);
  }
  console.log(`${ids.length} tenant schemas checked.`);
} catch (error) {
  const code = typeof error.code === "string" && /^[A-Z0-9_]{1,48}$/.test(error.code) ? ` (${error.code})` : "";
  const detail = code ? "" : `: ${error.message}`;
  console.error(currentTenant ? `Tenant ${currentTenant} could not be checked or migrated${code}${detail}.`
    : `Could not start tenant migration checks${code}.`);
  process.exitCode = 1;
} finally {
  await client.end();
}
