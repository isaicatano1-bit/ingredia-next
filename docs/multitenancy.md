# Multitenancy

`public.tenants` maps an opaque UUID to a generated schema name: `tenant_` plus the UUID's 32 lowercase hexadecimal digits. Provisioning accepts only a server-minted internal UUID; clients never provide a schema name.

## Tenant Resolution and Authorization
After cookie authentication, the resolver (`resolveTenant`) reads the selected UUID from `x-tenant-id` (or `tenantId` on collection GETs), checks membership and role against `public.memberships` on every request, and verifies the canonical schema mapping. A tenant ID is only a selector; membership is the authorization proof. The `pg` tenant pool re-derives the schema from the UUID and uses a validated identifier plus transaction-local `search_path`. All SQL values are bound parameters.

## Dynamic Schema Lifecycle
`provisionTenant()` is a server-only service. It accepts only a server-minted UUID, derives a stable internal UUID and schema mapping, and never accepts a schema name. `migrateTenantSchema(tenantId)` remains an operator-controlled deployment operation that verifies the tenant row before applying only that tenant's pending migrations.

Restaurant creation now begins at `POST /api/v1/tenant-requests`; the legacy `POST /api/v1/tenants` route no longer provisions directly. Only a platform admin can approve a request. Approval creates the tenant through `provisionTenant`, which derives the tenant schema from the request UUID and applies the full current tenant migration set (`001`–`004`). Admin APIs read only `public` metadata and never call `withTenantClient`.

The privileged provisioning connection uses `TENANT_PROVISIONING_DATABASE_URL`, falling back to `DIRECT_URL`. Give it schema creation rights; keep the runtime pool least-privileged. Credentials stay server-side and out of `NEXT_PUBLIC_*` variables.

## Connection Pooling and Search Path Isolation
In `src/server/database/tenant-pool.ts`:
- Connection pooling is provided by `pg.Pool` (max 10 clients per application instance).
- Schema names are strictly validated against `/^tenant_[a-f0-9]{32}$/` and must match `schemaForTenantId(tenant.tenantId)`.
- Isolation is achieved via `SET LOCAL search_path TO "${schema}", public` wrapped inside a `BEGIN ... COMMIT / ROLLBACK` block.
- Because `SET LOCAL` is used, the search path is automatically reset to the connection default when the transaction finishes. No pooled connection can leak a tenant's search path to a subsequent query.

Catalog selection writes use the same tenant transaction to validate the global supplier and item. Application archival preserves cross-schema UUIDs for historical records. Database operators must check those UUIDs before hard-deleting global catalog rows or profiles. The global administration role remains separate from the supplier and restaurant membership checks.
