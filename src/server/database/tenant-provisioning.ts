import "server-only";
import { createHash } from "node:crypto";
import { Client } from "pg";
import { env } from "@/server/config/env";
import { assertTenantId, schemaForTenantId } from "@/server/tenancy/tenant-context";
import { applyMigrationsInTransaction, migrateExistingTenant, quoteTenantSchema } from "./tenant-migrations.mjs";
import { pgConnectionString } from "./pg-connection.mjs";

function adminConnectionString(): string {
  const connectionString = env.TENANT_PROVISIONING_DATABASE_URL ?? env.DIRECT_URL;
  if (!connectionString) {
    throw new Error("TENANT_PROVISIONING_DATABASE_URL (or DIRECT_URL) is required for tenant migrations");
  }
  return pgConnectionString(connectionString);
}

/** Apply pending migrations to exactly the tenant identified by a validated internal UUID. */
export async function migrateTenantSchema(tenantIdInput: string): Promise<void> {
  const client = new Client({ connectionString: adminConnectionString(), connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await migrateExistingTenant(client, tenantIdInput);
  } finally {
    await client.end();
  }
}

/** Create the global tenant, owner membership, schema and all tenant tables atomically. */
export async function provisionTenant(input: {
  tenantId: string;
  name: string;
  ownerUserId: string;
  idempotencyKey: string;
}): Promise<{ tenantId: string; schemaName: string }> {
  const tenantId = assertTenantId(input.tenantId);
  const schemaName = schemaForTenantId(tenantId);
  const name = input.name.trim();
  if (!name) throw new Error("Tenant name is required");
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 200) {
    throw new Error("A tenant provisioning idempotency key of 1 to 200 characters is required");
  }
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ tenantId, ownerUserId: input.ownerUserId, name }))
    .digest("hex");
  const quotedSchema = quoteTenantSchema(schemaName);
  const client = new Client({ connectionString: adminConnectionString(), connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `${input.ownerUserId}:${idempotencyKey}`,
    ]);
    const prior = await client.query<{ tenant_id: string; schema_name: string; request_hash: string }>(
      `SELECT r.request_hash, t.id AS tenant_id, t.schema_name
       FROM public.tenant_provisioning_requests AS r
       JOIN public.tenants AS t ON t.id = r.tenant_id
       WHERE r.owner_user_id = $1 AND r.key = $2`,
      [input.ownerUserId, idempotencyKey],
    );
    if (prior.rows[0]) {
      if (prior.rows[0].request_hash !== requestHash) {
        throw new Error("Tenant provisioning idempotency key was reused with a different request");
      }
      await client.query("COMMIT");
      return { tenantId: prior.rows[0].tenant_id, schemaName: prior.rows[0].schema_name };
    }

    const tenant = await client.query<{ id: string }>(
      "INSERT INTO public.tenants (id, name, schema_name) VALUES ($1, $2, $3) RETURNING id",
      [tenantId, name, schemaName],
    );
    if (tenant.rows[0]?.id !== tenantId) throw new Error("Tenant record was not created");
    await client.query(
      "INSERT INTO public.memberships (user_id, tenant_id, role) VALUES ($1, $2, 'OWNER')",
      [input.ownerUserId, tenantId],
    );
    await client.query(`CREATE SCHEMA ${quotedSchema}`);
    await client.query(`SET LOCAL search_path TO ${quotedSchema}, public`);
    await applyMigrationsInTransaction(client, schemaName);
    await client.query(
      `INSERT INTO public.tenant_provisioning_requests (owner_user_id, key, request_hash, tenant_id)
       VALUES ($1, $2, $3, $4)`,
      [input.ownerUserId, idempotencyKey, requestHash, tenantId],
    );
    await client.query("COMMIT");
    return { tenantId, schemaName };
  } catch (error) {
    await client.query("ROLLBACK");
    const databaseError = error as { code?: string; constraint?: string };
    if (databaseError.code === "23505" && databaseError.constraint === "tenant_provisioning_requests_owner_key") {
      const prior = await client.query<{ tenant_id: string; schema_name: string; request_hash: string }>(
        `SELECT r.request_hash, t.id AS tenant_id, t.schema_name
         FROM public.tenant_provisioning_requests AS r
         JOIN public.tenants AS t ON t.id = r.tenant_id
         WHERE r.owner_user_id = $1 AND r.key = $2`,
        [input.ownerUserId, idempotencyKey],
      );
      if (prior.rows[0]?.request_hash === requestHash) {
        return { tenantId: prior.rows[0].tenant_id, schemaName: prior.rows[0].schema_name };
      }
      if (prior.rows[0]) {
        throw new Error("Tenant provisioning idempotency key was reused with a different request");
      }
    }
    throw error;
  } finally {
    await client.end();
  }
}

