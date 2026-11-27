import { Client } from "pg";
import { pgConnectionString } from "../src/server/database/pg-connection.mjs";

// Probe the runtime role. These privileges are exercised by auth, provisioning state,
// catalog queries and the tenant business routes, including their row locks.
const publicAccess = {
  users: ["SELECT", "INSERT", "UPDATE"],
  tenants: ["SELECT"],
  memberships: ["SELECT"],
  rate_limit_buckets: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  revoked_sessions: ["SELECT", "INSERT", "DELETE"],
  password_reset_tokens: ["SELECT", "INSERT", "UPDATE"],
  email_verification_tokens: ["SELECT", "INSERT", "UPDATE"],
  tenant_creation_requests: ["SELECT", "INSERT", "UPDATE"],
  admin_audit_events: ["SELECT", "INSERT"],
  supplier_profiles: ["SELECT", "INSERT", "UPDATE"],
  supplier_memberships: ["SELECT", "INSERT"],
  supplier_catalog_items: ["SELECT", "INSERT", "UPDATE"],
  supplier_prices: ["SELECT", "INSERT", "UPDATE"],
  supplier_price_history: ["SELECT", "INSERT"],
  supplier_availabilities: ["SELECT", "INSERT", "UPDATE"],
  supplier_catalog_images: ["SELECT", "INSERT", "DELETE"],
  idempotency_records: ["SELECT", "INSERT", "UPDATE", "DELETE"],
};

const tenantAccess = {
  units: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  ingredients: ["SELECT", "INSERT", "UPDATE"],
  ingredient_conversions: ["SELECT", "INSERT", "DELETE"],
  suppliers: ["SELECT", "INSERT", "UPDATE"],
  supplier_ingredients: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  purchases: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  purchase_lines: ["SELECT", "INSERT", "DELETE"],
  recipes: ["SELECT", "INSERT", "UPDATE"],
  recipe_ingredients: ["SELECT", "INSERT", "DELETE"],
  recipe_cost_snapshots: ["SELECT", "INSERT"],
  menu_items: ["SELECT", "INSERT", "UPDATE"],
};

const requiredAccess = `SELECT n.name AS schema_name, a.table_name, a.privilege
  FROM (SELECT unnest($1::text[]) AS name) AS n
  CROSS JOIN (
    SELECT key AS table_name, jsonb_array_elements_text(value) AS privilege
    FROM jsonb_each($2::jsonb)
  ) AS a
  LEFT JOIN pg_catalog.pg_namespace ns ON ns.nspname=n.name
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=ns.oid AND c.relname=a.table_name AND c.relkind IN ('r','p')
  WHERE NOT COALESCE(has_schema_privilege(ns.oid,'USAGE') AND has_table_privilege(c.oid,a.privilege),false)
  ORDER BY n.name,a.table_name,a.privilege`;

/** @param {string} databaseUrl */
export async function checkRuntimeDatabase(databaseUrl) {
  const client = new Client({
    connectionString: pgConnectionString(databaseUrl), connectionTimeoutMillis: 5000, query_timeout: 5000,
  });
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    const publicProblems = await client.query(requiredAccess, [["public"], JSON.stringify(publicAccess)]);
    if (publicProblems.rowCount) return publicProblems.rows;
    // Exercise the exact account columns used by login and authenticated requests.
    await client.query(`SELECT id,email,password_hash,session_version,email_verified_at,global_role,account_type
      FROM public.users LIMIT 0`);
    const { rows } = await client.query("SELECT schema_name FROM public.tenants");
    if (!rows.length) return [];
    const tenantProblems = await client.query(requiredAccess, [rows.map((row) => row.schema_name), JSON.stringify(tenantAccess)]);
    return tenantProblems.rows;
  } finally {
    await client.end().catch(() => {});
  }
}
