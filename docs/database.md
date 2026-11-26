# Database and migrations

Ingredia uses Prisma 6.19.3 for shared relational data in PostgreSQL `public`. Restaurant business data is stored in one generated PostgreSQL schema per tenant and accessed with `pg`; dynamic schemas are not modeled as Prisma schemas.

## Entities and relationships

```mermaid
erDiagram
  User ||--o{ Membership : has
  User ||--o{ TenantProvisioningRequest : retries
  Tenant ||--o{ Membership : contains
  Tenant ||--o{ IdempotencyRecord : scopes
  Tenant ||--o| TenantProvisioningRequest : created_by
  User ||--o{ SupplierMembership : "belongs to (supplier)"
  User ||--o{ TenantCreationRequest : "requests"
  User ||--o{ AdminAuditEvent : "reviews"
  Tenant ||--o| TenantCreationRequest : "created by"
  SupplierProfile ||--o{ SupplierMembership : "staffed by"
  SupplierProfile ||--o{ SupplierCatalogItem : "publishes"
  SupplierProfile ||--o{ SupplierRestaurantRelationship : "contracts"
  Tenant ||--o{ SupplierRestaurantRelationship : "partners with"
  SupplierCatalogItem ||--|| SupplierPrice : "has price"
  SupplierCatalogItem ||--o{ SupplierPriceHistory : "price log"
  SupplierCatalogItem ||--o| SupplierAvailability : "stock status"
  Unit ||--o{ Ingredient : purchase_unit
  Unit ||--o{ Recipe : yield_unit
  Unit ||--o{ RecipeIngredient : quantity_unit
  Unit ||--o{ PurchaseLine : purchase_unit
  Supplier ||--o{ SupplierIngredient : offers
  Ingredient ||--o{ SupplierIngredient : supplied_as
  Recipe ||--o{ RecipeIngredient : contains
  Ingredient ||--o{ RecipeIngredient : used_in
  Supplier ||--o{ Purchase : receives
  Purchase ||--o{ PurchaseLine : records
  Ingredient ||--o{ PurchaseLine : purchased_as
  Recipe ||--o{ MenuItem : offered_as
  Recipe ||--o{ PriceProposal : priced_by
```

`User`, `Tenant`, `Membership`, and `IdempotencyRecord` are shared tables. Every entity from `Unit` onward is created inside the tenant schema. No business foreign key crosses tenant schemas.

Migration `0007_global_admin` adds `users.global_role` (`USER` by default, `PLATFORM_ADMIN` only by operator bootstrap), `tenant_creation_requests`, and `admin_audit_events`. Requests have a partial unique constraint allowing at most one `PENDING` or `PROVISIONING` request per applicant. `PROVISIONING` is a recoverable state; retries use the request UUID as the stable tenant ID.

## Applying global migrations

Set `DATABASE_URL` and `DIRECT_URL`, generate the client with `npm run db:generate`, and apply reviewed migrations with `npm run db:migrate` (`prisma migrate deploy`). Create new shared-schema migrations in development with `prisma migrate dev`; never substitute `prisma db push` for migration history. Do not run migrations automatically as part of build or code generation.

`0001_global` creates the original shared tables. `0002_global_integrity` adds the membership role enum, `users.updated_at`, the generated schema-name check, tenant foreign keys for idempotency records, and lookup/check constraints. The original migration is preserved. The 0002 migration deliberately fails if a pre-existing role is outside `OWNER`, `ADMIN`, `MEMBER` or a stored schema name is not generated-format; reconcile those rows before deploying it.

`0003_rate_limits` creates the shared PostgreSQL rate limit bucket table (`public.rate_limit_buckets`).

`0004_revoked_sessions` creates the token blacklist table for immediate session revocation (`public.revoked_sessions`).

Deletion policy: deleting a user removes membership rows and their tenant provisioning request records; deleting a tenant removes memberships but is restricted while idempotency or tenant provisioning records refer to it. Business schema deletion is a separate privileged retention operation and is never triggered by deleting a tenant row. Supplier, ingredient, and recipe rows have `archived_at`; menu items can be unpublished or archived. Unit, purchase, and financial history references use `RESTRICT`, preserving historical records. Membership roles are enforced by a PostgreSQL enum.

## Tenant schema lifecycle

`provisionTenant({ tenantId, name, ownerUserId, idempotencyKey })` is a server-only service. `tenantId` must be minted by trusted server code, validated as a UUID, and never accepted directly from an HTTP request. The service derives `tenant_<32 lowercase hex characters>` from that ID; callers cannot choose a schema name. It inserts the global tenant and OWNER membership, creates only that derived schema, applies all ordered SQL files, and records their SHA-256 checksums in `<tenant>._tenant_migrations` in one transaction. A failure rolls the entire new tenant back. The required key is scoped to the owner in `public.tenant_provisioning_requests`; retrying the same normalized request and tenant ID returns the original tenant, while key reuse with a different request fails. A transaction advisory lock serializes concurrent retries. The record is written in the same transaction, so no committed in-progress provisioning record can be stranded.

For an existing tenant, call `migrateTenantSchema(tenantId)`. It validates the internal UUID, loads that exact tenant's row from `public.tenants`, verifies that the stored schema matches the server-derived name, then applies only that tenant's missing versions transactionally. It serializes work per schema with a PostgreSQL advisory lock. An already-applied migration whose checksum changes causes a clear failure. Keep applied migration files immutable and add a new numbered SQL file for each evolution. If a tenant has untracked/manual schema drift, inspect and reconcile it before migration; do not mark it current by hand without verifying its structure. A separate deployment orchestrator can enumerate trusted tenant IDs and call this operation one tenant at a time.

Both services use `TENANT_PROVISIONING_DATABASE_URL`, falling back to `DIRECT_URL`. This connection must be allowed to create schemas and tables; the regular runtime pool should use a least-privilege pooled connection. Keep credentials in server-only environment variables, never in `NEXT_PUBLIC_*` or committed `.env` files. Restaurant requests are approved through the platform admin workflow, which mints the stable tenant UUID from the request ID and invokes `provisionTenant`. Direct `POST /api/v1/tenants` provisioning is disabled. The runtime tenant data pool receives only a membership-derived context and verifies the schema against that UUID.

The tenant migrations start with `001_ingredients.sql`, extend the domain in `002_restaurant_domain.sql`, and add purchase lifecycle rules in `003_supplier_purchasing_lifecycle.sql`. The second migration promotes legacy ingredient unit strings into tenant-local `units`; recognized names get `MASS`, `VOLUME`, or `COUNT`, and unknown non-empty names are retained as `OTHER`. Do not use `OTHER` for automatic conversion or costing until an explicit compatibility rule exists. Repeated ingredients in one recipe remain allowed because preparation states may differ.

`004_supplier_integration.sql` adds two optional UUID columns to the tenant schema:

- `suppliers.global_supplier_id` — loose reference to `public.supplier_profiles.id`. NULL = manually-entered local vendor (fully valid). Non-null = this local supplier record is linked to a platform SupplierProfile, enabling live catalog data retrieval for procurement workflows.
- `supplier_ingredients.catalog_item_id` — loose reference to `public.supplier_catalog_items.id`. NULL = quote was entered manually by the restaurant owner. Non-null = this offer row is linked to a platform catalog item, allowing the system to surface real-time pricing and availability.

Both columns are nullable and use partial indexes (`WHERE col IS NOT NULL`), preserving full backwards compatibility with existing tenants that contain no platform-linked data. The migration uses `ADD COLUMN IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`, making it safe to replay through `migrateTenantSchema()`. Cross-schema physical foreign keys are intentionally omitted; application-layer validation is performed before writing non-null values.

## Global Supplier Module Migration (`0006_supplier_module.sql`)

Migration `0006_supplier_module` adds the full supplier platform structure to `public`:

- **Four new PostgreSQL enums:** `supplier_role` (`OWNER`, `ADMIN`, `STAFF`), `supplier_availability_status`, `supplier_relationship_status`, `measurement_type` (mirrors the tenant-side TEXT constraint).
- **`supplier_profiles`** — Business entity for a supplier company. Fields: `id`, `name`, `legal_name`, `tax_id`, `contact_email`, `contact_phone`, `address`, `city`, `country_code`, `default_currency_code`, `is_verified`, `archived_at`, timestamps. Indexed on `name` and `is_verified`.
- **`supplier_memberships`** — Role-based access linking `users` to `supplier_profiles`. Fields: `id`, `user_id`, `supplier_profile_id`, `role`, `created_at`. Unique on `(user_id, supplier_profile_id)`. `ON DELETE CASCADE` on both FK sides preserves symmetry with `public.memberships`.
- **`supplier_catalog_items`** — Products published in a supplier's catalog. Unique SKU per supplier. `measurement_type` + `base_unit` define the physical dimension for restaurant unit-compatibility checks.
- **`supplier_prices`** — Current active price per catalog item (1-to-1). Fields: `unit_price NUMERIC(14,4)`, `currency_code`, `package_unit`, `package_quantity`, `minimum_order_quantity`, `lead_time_days`, `effective_from`. Strictly positive unit price enforced by CHECK.
- **`supplier_price_history`** — Immutable audit log of past prices (`valid_from`/`valid_to` interval). `changed_by_user_id` is `SET NULL` on user deletion to preserve the audit trail without breaking referential integrity.
- **`supplier_availabilities`** — Real-time stock status per catalog item (1-to-1). Enum status: `IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`, `DISCONTINUED`.
- **`supplier_restaurant_relationships`** — B2B authorization between a supplier and a restaurant tenant. Status flow: `PENDING → ACTIVE / REJECTED / BLOCKED`. Unique on `(supplier_profile_id, tenant_id)`. Indexed on `tenant_id`, `supplier_profile_id`, `status`. Suppliers can only surface a restaurant as a client when `status = 'ACTIVE'`; restaurant-private data (recipes, costs, margins, purchases) is never exposed through this link.

## Global Auth & Security Migrations (`0005_auth_security.sql`)

Migration `0005_auth_security` extends the global `public` schema with security primitives:
- **`users` table extensions:**
  - `email_verified_at TIMESTAMPTZ NULL`: Marks email confirmation timestamp. Backfilled automatically to `NOW()` for all existing accounts during migration to avoid blocking pre-existing users.
  - `password_changed_at TIMESTAMPTZ NULL`: Records last password modification.
  - `session_version INTEGER NOT NULL DEFAULT 1`: Monotonically incremented to invalidate all active JWTs for a user immediately ($O(1)$ global revocation) without waiting for natural token expiration.
- **`password_reset_tokens` table:**
  - `token_hash VARCHAR(64) PRIMARY KEY`: SHA-256 hash of the cryptographically random token (raw tokens are never persisted).
  - `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`.
  - `expires_at TIMESTAMPTZ NOT NULL`: Enforces 1-hour validity window.
  - `used_at TIMESTAMPTZ NULL`: Enforces single-use semantics.
  - Index `idx_password_reset_tokens_user` on `user_id`.
- **`email_verification_tokens` table:**
  - `token_hash VARCHAR(64) PRIMARY KEY`: SHA-256 hash of the token.
  - `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`.
  - `expires_at TIMESTAMPTZ NOT NULL`: Enforces 24-hour validity window.
  - `used_at TIMESTAMPTZ NULL`: Enforces single-use semantics.
  - Index `idx_email_verification_tokens_user` on `user_id`.

## Multitenant connection pooling and isolation (`withTenantClient`)

The runtime tenant data adapter (`src/server/database/tenant-pool.ts`) provides connection pooling and strict schema isolation:

1. **Identifier validation:** Validates `assertTenantSchema(schemaName)` against `/^tenant_[a-f0-9]{32}$/` and matches it against `schemaForTenantId(tenantId)`.
2. **Transaction boundaries:** Executes `BEGIN` before applying any schema setting.
3. **Transaction-local search path:** Executes `SET LOCAL search_path TO "${schema}", public`. Using `SET LOCAL` guarantees that the search path setting is discarded upon transaction termination (`COMMIT` or `ROLLBACK`). When the client is returned to the `pg` connection pool in `finally`, no lingering tenant search path can contaminate subsequent requests on that physical connection.
4. **Parameterized queries:** All application queries use numbered bind parameters (`$1`, `$2`, ...), eliminating SQL injection vectors.

## Cost, pricing, and deletion assumptions

`SupplierIngredient` is unique for `(supplier_id, ingredient_id)`; a non-null supplier product code is also unique case-insensitively per supplier. It stores the supplier's current quote, purchase unit, optional minimum order quantity, and lead time. Its purchase unit must have the same measurement type as the ingredient's reference unit. Quote edits never update `PurchaseLine` rows.

Purchases start as `DRAFT`. A purchase is created atomically with one or more lines and requires an idempotency key. Only drafts can be edited or deleted. `POST /api/v1/purchases/{id}/confirm` confirms a non-empty draft; the database then records `finalized_at` and rejects later changes to its header or lines. Cancellation remains represented by the existing `CANCELLED` status but is not currently exposed as an endpoint. Purchases snapshot their currency and each line's actual unit price. `line_total` is a stored generated value rounded to four decimal places from quantity × unit price. Purchase and line history is restricted from deletion; supplier quoted prices remain separate and are never used to rewrite historical purchases. Currency codes are uppercase ISO-style three-letter codes, but the schema does not perform FX conversion. Store quantities and unit prices at four decimal places, menu/proposed sale prices at two; the application must apply the tenant currency's rounding policy consistently.

Initial preferred-cost policy: within a currency, the latest confirmed purchase line for an ingredient is eligible only when its purchase unit exactly matches `ingredients.purchase_unit_id`. A supplier quote, draft, or cancelled purchase never affects cost. No preferred-cost or recipe-cost endpoint is published yet: if unit conversion or currency conversion would be required, costing must return a domain validation error until explicit conversion/FX rules are configured. Conversion between same measurement types (for example kg and g) still needs a canonical factor; matching `MASS`/`VOLUME`/`COUNT` alone is not enough to calculate a cost. `OTHER` has no automatic conversion.

Cost per recipe batch is the sum of ingredient cost converted to the recipe line's compatible unit, using historical purchase prices under an explicit costing policy. Cost per yield is batch cost divided by positive `yield_quantity`; portion cost requires a yield unit representing the intended serving. The database cannot validate physical unit compatibility or choose FIFO/weighted-average/latest-purchase costing, so those rules belong in the domain service. `target_margin` is a fraction from 0 inclusive to 1 exclusive; for a margin target `m`, the unrounded proposal is `estimated_cost / (1 - m)`, then rounded to the tenant currency's minor unit. A proposal is historical; approving one does not automatically update any menu item. An authorized application action must explicitly update a linked menu item's current sale price.

The initial menu model requires every menu item to reference a recipe. Independent compositions and products without recipes are intentionally outside this migration.

## Validation

See [purchasing API and lifecycle](./purchasing.md) for supplier offers, purchase endpoints, finalization, cost policy, and unit limitations.

Run `npm run db:generate`, `npm run lint`, and `npm test` for local validation. Database integration tests are opt-in and require a disposable local database whose name ends in `_test`, global migrations already applied, and both `INGREDIA_TEST_DATABASE_URL` and `INGREDIA_ALLOW_DB_TESTS=1`. The suite creates and removes only its generated `tenant_<32 hex>` schemas. It covers provisioning/retry including concurrent retries, schema separation, migration re-application, foreign keys, purchase price history, and idempotency uniqueness.

Pool sizing must account for all application instances and Supabase limits. The runtime adapter uses one process pool and transaction-local search path; tune its connection limit before scaling.

## Stabilization audit

The reviewed SQL creates 19 domain tables in `public` and ten domain tables in each restaurant schema. Each database also has Prisma migration bookkeeping, and each restaurant has its own `_tenant_migrations` ledger. The schemas share the PostgreSQL database and its transaction engine. A restaurant's UUID and stored schema name determine the namespace. [Backend stabilization results](backend-audit.md#stabilization-review--26-november-2026)

### Entity relationships in public

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : holds
    TENANTS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ TENANT_CREATION_REQUESTS : submits
    USERS |o--o{ TENANT_CREATION_REQUESTS : reviews
    TENANTS |o--o| TENANT_CREATION_REQUESTS : originates_from
    USERS ||--o{ TENANT_PROVISIONING_REQUESTS : owns
    TENANTS ||--o| TENANT_PROVISIONING_REQUESTS : provisioned_by
    TENANTS ||--o{ IDEMPOTENCY_RECORDS : scopes
    USERS ||--o{ ADMIN_AUDIT_EVENTS : acts
    USERS ||--o{ REVOKED_SESSIONS : revokes
    USERS ||--o{ PASSWORD_RESET_TOKENS : requests
    USERS ||--o{ EMAIL_VERIFICATION_TOKENS : requests
    USERS ||--o{ SUPPLIER_MEMBERSHIPS : holds
    SUPPLIER_PROFILES ||--o{ SUPPLIER_MEMBERSHIPS : has
    SUPPLIER_PROFILES ||--o{ SUPPLIER_CATALOG_ITEMS : publishes
    SUPPLIER_CATALOG_ITEMS ||--o{ SUPPLIER_CATALOG_IMAGES : has
    SUPPLIER_CATALOG_ITEMS ||--o| SUPPLIER_PRICES : current_price
    SUPPLIER_CATALOG_ITEMS ||--o{ SUPPLIER_PRICE_HISTORY : prior_prices
    USERS |o--o{ SUPPLIER_PRICE_HISTORY : changes
    SUPPLIER_CATALOG_ITEMS ||--o| SUPPLIER_AVAILABILITIES : stock_state
    SUPPLIER_PROFILES ||--o{ SUPPLIER_RESTAURANT_RELATIONSHIPS : has
    TENANTS ||--o{ SUPPLIER_RESTAURANT_RELATIONSHIPS : has
    RATE_LIMIT_BUCKETS {
        string bucket_key PK
        timestamp window_started_at
        int hits
    }
```

The admin audit target is an application-level association through `target_type` and `target_id`. The actor has a foreign key. Session IDs and hashed tokens store security metadata. `global_role` controls platform access, and `account_type` selects the initial workspace. Membership junctions enforce uniqueness for a user and business pair. A partial unique index limits each applicant to one open tenant request. Catalog SKU is unique per supplier, and image position is unique per item. Positions 0–2 enforce a maximum of three images, and each binary value is limited to 2 MiB.

### Entity relationships in each tenant_<uuid>

```mermaid
erDiagram
    UNITS ||--o{ INGREDIENTS : purchase_unit
    SUPPLIERS ||--o{ SUPPLIER_INGREDIENTS : quotes
    INGREDIENTS ||--o{ SUPPLIER_INGREDIENTS : quoted
    UNITS ||--o{ SUPPLIER_INGREDIENTS : quote_unit
    UNITS ||--o{ RECIPES : yield_unit
    RECIPES ||--o{ RECIPE_INGREDIENTS : contains
    INGREDIENTS ||--o{ RECIPE_INGREDIENTS : used_in
    UNITS ||--o{ RECIPE_INGREDIENTS : quantity_unit
    SUPPLIERS ||--o{ PURCHASES : supplies
    PURCHASES ||--o{ PURCHASE_LINES : contains
    INGREDIENTS ||--o{ PURCHASE_LINES : purchased
    UNITS ||--o{ PURCHASE_LINES : quantity_unit
    RECIPES ||--o{ MENU_ITEMS : serves_as
    RECIPES ||--o{ PRICE_PROPOSALS : priced_by
    TENANT_MIGRATION_LEDGER {
        string version PK
        string checksum
        timestamp applied_at
    }
```

The `_tenant_migrations` ledger has no domain foreign keys. Quote identity combines supplier and ingredient, so a restaurant currently keeps one quote per supplier and ingredient. Local FKs preserve unit, ingredient, purchase and recipe history. Business rows such as ingredients, recipes, suppliers and menu items can be archived. Purchase lines belong to a purchase and preserve quantity, unit and unit price. Finalized purchase and line triggers enforce immutability. Line totals are generated with four decimal places.

### Links across schema boundaries

```mermaid
flowchart LR
    subgraph Global["public"]
        T["tenants"]
        SP["supplier_profiles"]
        SCI["supplier_catalog_items"]
    end
    subgraph Restaurant["tenant_<uuid>"]
        S["suppliers"]
        SI["supplier_ingredients"]
        L["_tenant_migrations"]
    end
    T -->|"1 tenant : 1 managed schema"| L
    S -. "0..1 profile per local supplier" .-> SP
    SI -. "0..1 item per local quote" .-> SCI
```

Each global profile or item can be referenced by many tenant-local rows. The write transaction checks that the profile and item are active, the item belongs to the selected profile, and quote and ingredient dimensions match the catalog item. The supplier association can change after dependent quote links are removed. Archived product IDs remain resolvable as historical references and cannot receive new links. Privileged imports and hard deletes require an explicit reconciliation of these UUIDs. There is no cross-schema foreign key to enforce integrity for SQL that bypasses the application.

### Support matrix

| Capability | Database support | Application status |
| --- | --- | --- |
| Users, roles, sessions and account recovery | Complete for current flow | Seed, login, duplicate email and single-use reset exercised |
| Admin requests, tenant provisioning and audit | Complete for current flow | Approve/reject authorization, concurrency and audit verified on PostgreSQL |
| Restaurant membership, units and ingredients | Complete for current flow | API and schema isolation; restaurant dashboard exposes workspace and requests |
| Local suppliers, offers and seller item links | Complete for current link contract | Write API validates ownership and dimension; manual UUID entry via API |
| Purchases, confirmed price history and recipe costing | Complete for current flow | Local pricing, immutable confirmed lines, decimal conversion and costing API |
| Menu items, sale prices and proposals | Partial for complete publication workflow | Tables and FKs exist; approval, publication and revision UI and API remain pending |
| Seller business and catalog | Complete for current flow | Onboarding, product CRUD with archival, private photos, current price and retained price history |
| Seller availability and commercial relationships | Partial | Tables and constraints exist; seller inventory updates and relationship lifecycle are pending |
| Restaurant discovery and cross-seller price comparison | Partial | Catalog, prices and links exist; search, authorized read and normalized per-unit comparison are pending |
| Shared order and receipt workflow, FX conversion | Unsupported | Existing confirmed purchases cover local history; shared orders and FX would need an explicit business design |

### Precision, performance and migrations

Monetary and quantity values use PostgreSQL `NUMERIC` or Prisma Decimal. Seller and costing APIs serialize decimals as strings. Tenant menu prices and proposals use two decimals for sale prices and four for cost. The database validates three-letter currency code format. Costing converts compatible units and rejects mixed currencies for a single total. Live global offer selection and FX are future decisions. Historical purchase prices use the purchase date and deterministic tie-breaking. An archived ingredient stays visible in recipe costing so a recipe total cannot silently omit a line.

New global migration `0009_catalog_lookup` adds the supplier, archive and sort-key index used for catalog paging. Prisma mappings point to the existing SQL names for foreign keys, indexes and unique keys. The applied schemas from `0001` to `0009` produced an empty Prisma schema diff. Prisma diff does not validate PostgreSQL checks, partial indexes or triggers, which are covered separately by SQL inspection and integration tests. Tenant versions `001`–`004` still apply in order. Existing tenant tests replay the migration ledger, upgrade a legacy schema and verify a separate tenant remains untouched.

Tenant queries use a PostgreSQL pool capped at ten connections per application process, with transaction-local schema selection. Rate limiting and provisioning use separate pools. Prisma uses its own connection configuration. The catalog listing now has a supporting index, while global substring searches, offset pagination and the row-by-row detail reads in purchases and recipes still need workload measurements before further indexing or batching. Production pool sizing depends on replica count and the deployment's connection limit.

### Future relationships

Use the existing catalog and relationship tables for supplier discovery and marketplace visibility. A future purchase-line SKU or offer snapshot can retain the item identity observed at purchase time without replacing the current ingredient and price history. Extend `price_proposals` with a menu-item and decision relationship only once the publication workflow is defined. Shared orders and delivery records depend on an agreed commercial process. No new entity was added for these future workflows.
