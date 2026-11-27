import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { AppError } from "@/server/api/errors/app-error";

export async function createOnce<T>(
  client: PoolClient, tenantId: string, operation: string, key: string | undefined, input: unknown,
  create: () => Promise<T>,
): Promise<{ data: T; replayed: boolean }> {
  if (!key) return { data: await create(), replayed: false };

  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`${tenantId}:${operation}:${key}`]);
  const { rows } = await client.query<{ request_hash: string; response_body: T | null }>(
    `SELECT request_hash,response_body FROM public.idempotency_records
     WHERE tenant_id=$1 AND operation=$2 AND key=$3 AND expires_at > now() FOR UPDATE`,
    [tenantId, operation, key],
  );
  if (rows[0]) {
    if (rows[0].request_hash !== hash) {
      throw new AppError("Idempotency key was already used with a different request.", 409, "IDEMPOTENCY_CONFLICT");
    }
    if (rows[0].response_body !== null) return { data: rows[0].response_body, replayed: true };
    throw new AppError("A request with this key is still processing.", 409, "IDEMPOTENCY_IN_PROGRESS");
  }

  // Reserve the key before the callback. The database rolls back both writes on failure.
  await client.query(
    `INSERT INTO public.idempotency_records(tenant_id,operation,key,request_hash,expires_at)
     VALUES($1,$2,$3,$4,now()+interval '24 hours')
     ON CONFLICT(tenant_id,operation,key) DO UPDATE SET request_hash=EXCLUDED.request_hash,
       expires_at=EXCLUDED.expires_at,response_status=NULL,response_body=NULL`, [tenantId, operation, key, hash],
  );
  const data = await create();
  await client.query(
    `UPDATE public.idempotency_records SET response_status=201,response_body=$4
     WHERE tenant_id=$1 AND operation=$2 AND key=$3`, [tenantId, operation, key, JSON.stringify(data)],
  );
  return { data, replayed: false };
}
