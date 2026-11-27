import "server-only";
import { Pool, type PoolClient } from "pg";
import { env } from "@/server/config/env";
import { assertTenantSchema, schemaForTenantId, type TenantContext } from "@/server/tenancy/tenant-context";
import { pgConnectionString } from "./pg-connection.mjs";

let pool: Pool | undefined;

function getPool(): Pool {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required for tenant data access");
  pool ??= new Pool({ connectionString: pgConnectionString(env.DATABASE_URL), max: 10, connectionTimeoutMillis: 5000 });
  return pool;
}

export async function withTenantClient<T>(
  tenant: TenantContext,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const schema = assertTenantSchema(tenant.schemaName);
  if (schemaForTenantId(tenant.tenantId) !== schema) throw new Error("Tenant schema does not match its internal tenant identifier");
  const client = await getPool().connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    // Schema names cannot be SQL values. Validate the server-derived identifier and quote it.
    await client.query(`SET LOCAL search_path TO "${schema}", public`);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
