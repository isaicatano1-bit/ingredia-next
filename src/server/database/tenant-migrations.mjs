import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { assertTenantId, assertTenantSchema, schemaForTenantId } from "../tenancy/tenant-identifiers.mjs";

async function loadMigrations() {
  const directory = path.join(process.cwd(), "prisma", "tenant-migrations");
  const names = (await readdir(directory)).filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  if (names.length === 0) throw new Error("No tenant SQL migrations were found");
  return Promise.all(names.map(async (name) => {
    const sql = await readFile(path.join(directory, name), "utf8");
    return { version: name.slice(0, -4), sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
}

/** @param {string} schemaName */
export function quoteTenantSchema(schemaName) {
  return `"${assertTenantSchema(schemaName)}"`;
}

/** @param {import("pg").Client} client @param {string} schemaName */
async function pendingMigrations(client, schemaName) {
  const quotedSchema = quoteTenantSchema(schemaName);
  const migrations = await loadMigrations();
  const applied = await client.query(`SELECT version, checksum FROM ${quotedSchema}."_tenant_migrations" ORDER BY version`);
  const appliedByVersion = new Map(applied.rows.map((row) => [row.version, row.checksum.trim()]));
  const known = new Set(migrations.map((migration) => migration.version));
  const unknown = [...appliedByVersion.keys()].filter((version) => !known.has(version));
  if (unknown.length) throw new Error(`Tenant schema has unknown migration versions: ${unknown.join(", ")}`);

  const pending = [];
  for (const migration of migrations) {
    if (!appliedByVersion.has(migration.version)) {
      pending.push(migration);
      continue;
    }
    if (appliedByVersion.get(migration.version) !== migration.checksum) {
      throw new Error(`Tenant migration ${migration.version} was modified after it was applied`);
    }
    if (pending.length) throw new Error(`Tenant migration ${migration.version} was recorded before ${pending[0].version}`);
  }
  return pending;
}

/**
 * Apply the ordered, checksummed migration files inside an open transaction.
 * @param {import("pg").Client} client
 * @param {string} schemaName
 */
export async function applyMigrationsInTransaction(client, schemaName) {
  const quotedSchema = quoteTenantSchema(schemaName);
  await client.query("SET LOCAL lock_timeout = '10s'");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [schemaName]);
  await client.query(`CREATE TABLE IF NOT EXISTS ${quotedSchema}."_tenant_migrations" (
    "version" TEXT PRIMARY KEY,
    "checksum" CHAR(64) NOT NULL,
    "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await client.query(`SET LOCAL search_path TO ${quotedSchema}, public`);
  for (const migration of await pendingMigrations(client, schemaName)) {
    await client.query(migration.sql);
    await client.query(
      `INSERT INTO ${quotedSchema}."_tenant_migrations" (version, checksum) VALUES ($1, $2)`,
      [migration.version, migration.checksum],
    );
  }
}

/** @param {import("pg").Client} client @param {string} tenantIdInput */
async function existingSchema(client, tenantIdInput) {
  const tenantId = assertTenantId(tenantIdInput);
  const schemaName = schemaForTenantId(tenantId);
  const { rows } = await client.query(
    `SELECT t.schema_name, ns.oid IS NOT NULL AS exists
     FROM public.tenants t LEFT JOIN pg_catalog.pg_namespace ns ON ns.nspname=t.schema_name
     WHERE t.id=$1`, [tenantId],
  );
  if (!rows[0]) throw new Error("Tenant does not exist");
  if (rows[0].schema_name !== schemaName) throw new Error("Stored tenant schema does not match its internally derived schema name");
  if (!rows[0].exists) throw new Error(`Tenant schema ${schemaName} does not exist`);
  return schemaName;
}

/** @param {import("pg").Client} client @param {string} tenantId */
export async function migrateExistingTenant(client, tenantId) {
  await client.query("BEGIN");
  try {
    await applyMigrationsInTransaction(client, await existingSchema(client, tenantId));
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** @param {import("pg").Client} client @param {string} tenantId */
export async function getTenantMigrationStatus(client, tenantId) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const schema = await existingSchema(client, tenantId);
    const pending = (await pendingMigrations(client, schema)).map(({ version }) => version);
    await client.query("COMMIT");
    return pending;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
