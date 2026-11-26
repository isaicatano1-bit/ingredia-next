# Supplier Module — Database & Architecture

This document describes the platform-level supplier (seller) database design for Ingredia and how it integrates with the existing multitenant restaurant architecture.

New accounts choose their workspace at `/bienvenida`. The seller option creates a supplier profile and its owner membership in the same transaction as the account choice. At `/vendedor`, owners and admins can create, edit and archive products with a price, presentation, and up to three photos. Staff members can browse the catalog. Photos are resized to WebP and stored in PostgreSQL. The image and catalog endpoints check supplier membership on each request.

---

## 1. Design Principles

1. **Supplier identity is global, not per-restaurant.** A supplier company serves many restaurants. Placing supplier data in `public` lets all tenants discover and query the catalog without cross-schema joins or separate schema-per-supplier overhead.
2. **Restaurants remain fully isolated.** Supplier records in `public` never contain restaurant-private data (recipes, internal costs, margins, historical purchase prices). The only bridge from `public` to a tenant schema is an optional UUID reference column, validated at the application layer.
3. **Suppliers and restaurant owners share the same authentication system.** `public.users` is the single identity entity. A `User` may hold memberships in both restaurant tenants (via `public.memberships`) and supplier companies (via `public.supplier_memberships`) simultaneously without any duplication of credentials or identity data.
4. **Physical cross-schema foreign keys are avoided.** Tenant schemas can be dropped (`DROP SCHEMA CASCADE`) independently during test teardown, tenant offboarding, or disaster recovery. Hard FK constraints into tenant schemas from `public` or vice-versa would prevent clean isolation. Application-layer validation enforces referential consistency before writing any cross-schema UUID reference.

---

## 2. Global Schema Entities

All supplier entities reside in the `public` schema and are managed by Prisma.

### `supplier_profiles`
The legal/commercial business entity of a supplier company.

| Column | Type | Notes |
|---|---|---|
| `id` | `UUID PK` | Server-minted, never client-supplied |
| `name` | `TEXT NOT NULL` | Display name, non-empty |
| `legal_name` | `TEXT` | Optional legal entity name |
| `tax_id` | `TEXT` | Optional VAT / tax identifier |
| `contact_email` | `TEXT` | Primary commercial contact |
| `contact_phone` | `TEXT` | Optional |
| `address` | `TEXT` | Optional |
| `city` | `TEXT` | Optional |
| `country_code` | `CHAR(2)` | ISO 3166-1 alpha-2, default `'ES'` |
| `default_currency_code` | `VARCHAR(3)` | ISO 4217, default `'EUR'` |
| `is_verified` | `BOOLEAN` | Platform verification badge |
| `archived_at` | `TIMESTAMPTZ` | Soft-delete |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | Auto-managed |

**Indexes:** `name`, `is_verified`.

---

### `supplier_memberships`
Role-based access control linking `users` → `supplier_profiles`. Mirrors the `memberships` pattern for restaurant tenants.

| Role | Capabilities |
|---|---|
| `OWNER` | Full control: profile, catalog, prices, relationships |
| `ADMIN` | Catalog & pricing management |
| `STAFF` | Read-only catalog access |

**Constraints:** Unique `(user_id, supplier_profile_id)`. Cascade deletes on both User and SupplierProfile.

---

### `supplier_catalog_items`
Products or ingredients a supplier publishes in their catalog. Each item has a unique SKU within that supplier.

| Column | Type | Notes |
|---|---|---|
| `id` | `UUID PK` | |
| `supplier_profile_id` | `UUID FK` | References `supplier_profiles` |
| `sku` | `TEXT NOT NULL` | Unique per supplier (case-sensitive) |
| `name` | `TEXT NOT NULL` | Product display name |
| `description` | `TEXT` | Optional |
| `category` | `TEXT` | Optional product category |
| `brand` | `TEXT` | Optional brand/manufacturer |
| `measurement_type` | `measurement_type ENUM` | `MASS`, `VOLUME`, `COUNT`, `OTHER` |
| `base_unit` | `TEXT NOT NULL` | Canonical unit string (e.g. `kg`, `L`) |
| `archived_at` | `TIMESTAMPTZ` | Soft-delete |

**Use:** Restaurant owners search the catalog to find items matching their local `ingredients.purchase_unit.measurement_type`. The service must verify type compatibility before linking.

**Indexes:** `supplier_profile_id`, `name`, `measurement_type`.

---

### `supplier_prices`
Current active price per catalog item (1-to-1 relationship with `supplier_catalog_items`).

| Column | Type | Notes |
|---|---|---|
| `catalog_item_id` | `UUID UNIQUE FK` | 1-to-1 with catalog item |
| `unit_price` | `NUMERIC(14,4)` | Must be > 0 |
| `currency_code` | `VARCHAR(3)` | ISO 4217 uppercase |
| `package_unit` | `TEXT` | Supplier's packaging unit string |
| `package_quantity` | `NUMERIC(14,4)` | Default 1; must be > 0 |
| `minimum_order_quantity` | `NUMERIC(14,4)` | Optional; must be > 0 if set |
| `lead_time_days` | `INTEGER` | Optional; must be ≥ 0 if set |
| `effective_from` | `TIMESTAMPTZ` | When this price became active |

**When a price changes:** the application archives the current row to `supplier_price_history` before updating this record, maintaining O(1) current-price lookup.

---

### `supplier_price_history`
Immutable audit log of past prices. Each row covers the interval `[valid_from, valid_to)`.

- `changed_by_user_id` is `SET NULL` on user deletion, preserving the audit log without breaking referential integrity.
- Never update or delete rows in this table; only insert.

---

### `supplier_availabilities`
Real-time stock status per catalog item (1-to-1). Created lazily when the supplier first sets availability.

| Status | Meaning |
|---|---|
| `IN_STOCK` | Available for ordering |
| `LOW_STOCK` | Available but limited quantity |
| `OUT_OF_STOCK` | Currently unavailable |
| `DISCONTINUED` | Permanently removed from catalog |

---

### `supplier_restaurant_relationships`
B2B authorization link between a `SupplierProfile` and a restaurant `Tenant`.

**Status lifecycle:**
```
PENDING → ACTIVE
        → REJECTED
ACTIVE  → BLOCKED
```

- Suppliers see a restaurant in their portal **only when status = `ACTIVE`**.
- Restaurant **private data** (recipes, margins, purchase history, internal costs) is **never** accessible to suppliers through this relationship.
- `discount_pct` stores an optional blanket negotiated discount (0–100%).
- `payment_terms` stores optional free-text payment terms negotiated bilaterally.

---

## 3. Tenant Schema Additions (Migration `004_supplier_integration`)

Two nullable columns are added to the existing tenant schema tables:

### `suppliers.global_supplier_id UUID`
Optional loose reference to `public.supplier_profiles.id`.

| Value | Meaning |
|---|---|
| `NULL` | Manually-entered local vendor. Fully valid; most existing suppliers will be NULL. |
| Non-null UUID | This local supplier record is linked to a platform SupplierProfile. |

**Application-layer validation:** before writing a non-null value, the service must verify that the UUID exists in `public.supplier_profiles` and is not archived, within the same connection (search path includes `public`).

### `supplier_ingredients.catalog_item_id UUID`
Optional loose reference to `public.supplier_catalog_items.id`.

| Value | Meaning |
|---|---|
| `NULL` | Quote entered manually by the restaurant owner. |
| Non-null UUID | This offer row is linked to a platform catalog item, enabling live pricing and availability display. |

**Application-layer validation:** before writing a non-null value, the service must verify that:
1. The catalog item exists and is not archived.
2. The catalog item belongs to the supplier linked in `supplier_ingredients.supplier_id` (via `suppliers.global_supplier_id`).
3. The catalog item's `measurement_type` is compatible with the local `ingredient.purchase_unit.measurement_type`.

Both columns use **partial indexes** (`WHERE column IS NOT NULL`) for efficient lookups without overhead on unlinked rows.

---

## 4. Cardinality Summary

| Relationship | Type | Note |
|---|---|---|
| `User` ↔ `Tenant` | M:N via `memberships` | Restaurant access |
| `User` ↔ `SupplierProfile` | M:N via `supplier_memberships` | Supplier access |
| `SupplierProfile` ↔ `SupplierCatalogItem` | 1:N | One supplier, many products |
| `SupplierCatalogItem` ↔ `SupplierPrice` | 1:1 | Current price (O(1) lookup) |
| `SupplierCatalogItem` ↔ `SupplierPriceHistory` | 1:N | Immutable price audit log |
| `SupplierCatalogItem` ↔ `SupplierAvailability` | 1:1 | Optional stock status |
| `SupplierProfile` ↔ `Tenant` | M:N via `supplier_restaurant_relationships` | B2B authorization |
| `suppliers` (tenant) ↔ `SupplierProfile` (global) | N:0..1 loose ref | Via `global_supplier_id` |
| `supplier_ingredients` (tenant) ↔ `SupplierCatalogItem` (global) | N:0..1 loose ref | Via `catalog_item_id` |

---

## 5. Data Privacy Boundaries

Suppliers **can** see:
- Their own `SupplierProfile`, `SupplierCatalogItem`, `SupplierPrice`, `SupplierPriceHistory`, `SupplierAvailability`.
- Which restaurant tenants have an `ACTIVE` relationship with them (tenant name only, via `SupplierRestaurantRelationship`).

Suppliers **cannot** see:
- Restaurant ingredient inventory levels.
- Recipe formulations, yields, or costing data.
- Restaurant purchase history or confirmed purchase prices.
- Internal margin or price proposal data.
- Any other restaurant tenant's data.

---

## 6. Migration Deployment

### New tenants
`provisionTenant()` applies migrations `001` through `004` in order. No action needed.

### Existing tenants
Call `migrateTenantSchema(tenantId)` for each tenant after deploying migration `004_supplier_integration.sql`. The migration uses `ADD COLUMN IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`, so it is safe to replay.

### Global schema
Run `npm run db:migrate` to apply the global supplier module and `0008_seller_onboarding`. The latter adds workspace choices and catalog photos and backfills accounts that already have restaurant memberships, restaurant requests, or active supplier memberships.

Catalog edits keep the base unit, preserve existing photos unless explicitly removed or replaced, and write the previous price to history when price or package quantity changes. A product archive keeps its references and history and excludes it and its images from active reads. Restaurant offer endpoints accept optional `globalSupplierId` and `catalogItemId` fields. A link requires an active profile, an active catalog item owned by that profile, and a matching measurement type.
