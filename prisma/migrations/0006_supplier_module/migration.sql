-- Migration: 0006_supplier_module
-- Purpose: Add global supplier platform entities to the public schema.
--          Supplier identity is centralized in public (not per-schema) because
--          suppliers publish a catalog consumed by MANY restaurant tenants.
-- Safety:  Purely additive. No existing tables are altered or dropped.
--          All new tables are independent; existing tenants are unaffected.

-- -------------------------------------------------------------------------
-- Enums
-- -------------------------------------------------------------------------

CREATE TYPE supplier_role AS ENUM ('OWNER', 'ADMIN', 'STAFF');
CREATE TYPE supplier_availability_status AS ENUM ('IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK', 'DISCONTINUED');
CREATE TYPE supplier_relationship_status AS ENUM ('PENDING', 'ACTIVE', 'REJECTED', 'BLOCKED');
CREATE TYPE measurement_type AS ENUM ('MASS', 'VOLUME', 'COUNT', 'OTHER');

-- -------------------------------------------------------------------------
-- supplier_profiles
-- Business entity representing a supplier company on the platform.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_profiles" (
  "id"                    UUID         NOT NULL DEFAULT gen_random_uuid(),
  "name"                  TEXT         NOT NULL,
  "legal_name"            TEXT,
  "tax_id"                TEXT,
  "contact_email"         TEXT,
  "contact_phone"         TEXT,
  "address"               TEXT,
  "city"                  TEXT,
  "country_code"          CHAR(2)      NOT NULL DEFAULT 'ES',
  "default_currency_code" VARCHAR(3)   NOT NULL DEFAULT 'EUR',
  "is_verified"           BOOLEAN      NOT NULL DEFAULT FALSE,
  "archived_at"           TIMESTAMPTZ,
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_profiles_name_nonempty" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "supplier_profiles_country_code_check" CHECK ("country_code" ~ '^[A-Z]{2}$'),
  CONSTRAINT "supplier_profiles_currency_code_check" CHECK ("default_currency_code" ~ '^[A-Z]{3}$')
);

CREATE INDEX "supplier_profiles_name_idx"        ON "supplier_profiles" ("name");
CREATE INDEX "supplier_profiles_is_verified_idx" ON "supplier_profiles" ("is_verified");

-- -------------------------------------------------------------------------
-- supplier_memberships
-- Role-based access: links Users to SupplierProfiles.
-- Mirrors the public.memberships pattern for restaurant tenants.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_memberships" (
  "id"                  UUID                NOT NULL DEFAULT gen_random_uuid(),
  "user_id"             UUID                NOT NULL,
  "supplier_profile_id" UUID                NOT NULL,
  "role"                supplier_role       NOT NULL DEFAULT 'OWNER',
  "created_at"          TIMESTAMPTZ         NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_memberships_pkey"             PRIMARY KEY ("id"),
  CONSTRAINT "supplier_memberships_user_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_memberships_profile_fkey"
    FOREIGN KEY ("supplier_profile_id") REFERENCES "supplier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_memberships_user_profile_key" UNIQUE ("user_id", "supplier_profile_id")
);

CREATE INDEX "supplier_memberships_profile_idx" ON "supplier_memberships" ("supplier_profile_id");

-- -------------------------------------------------------------------------
-- supplier_catalog_items
-- Products / ingredients a supplier publishes in their catalog.
-- SKU is unique per supplier. measurementType + baseUnit define the physical
-- dimension so restaurant tenants can verify unit compatibility.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_catalog_items" (
  "id"                  UUID             NOT NULL DEFAULT gen_random_uuid(),
  "supplier_profile_id" UUID             NOT NULL,
  "sku"                 TEXT             NOT NULL,
  "name"                TEXT             NOT NULL,
  "description"         TEXT,
  "category"            TEXT,
  "brand"               TEXT,
  "measurement_type"    measurement_type NOT NULL,
  "base_unit"           TEXT             NOT NULL,
  "archived_at"         TIMESTAMPTZ,
  "created_at"          TIMESTAMPTZ      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"          TIMESTAMPTZ      NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_catalog_items_pkey"       PRIMARY KEY ("id"),
  CONSTRAINT "supplier_catalog_items_profile_fkey"
    FOREIGN KEY ("supplier_profile_id") REFERENCES "supplier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_catalog_items_sku_key"    UNIQUE ("supplier_profile_id", "sku"),
  CONSTRAINT "supplier_catalog_items_name_check" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "supplier_catalog_items_sku_check"  CHECK (length(btrim("sku")) > 0),
  CONSTRAINT "supplier_catalog_items_base_unit_check" CHECK (length(btrim("base_unit")) > 0)
);

CREATE INDEX "supplier_catalog_items_profile_idx"          ON "supplier_catalog_items" ("supplier_profile_id");
CREATE INDEX "supplier_catalog_items_name_idx"             ON "supplier_catalog_items" ("name");
CREATE INDEX "supplier_catalog_items_measurement_type_idx" ON "supplier_catalog_items" ("measurement_type");

-- -------------------------------------------------------------------------
-- supplier_prices
-- Current active price per catalog item. 1-to-1 with supplier_catalog_items.
-- Price changes archive the old price to supplier_price_history before updating
-- this record, keeping O(1) current-price lookups.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_prices" (
  "id"                    UUID        NOT NULL DEFAULT gen_random_uuid(),
  "catalog_item_id"       UUID        NOT NULL,
  "unit_price"            NUMERIC(14,4) NOT NULL,
  "currency_code"         VARCHAR(3)  NOT NULL,
  "package_unit"          TEXT        NOT NULL,
  "package_quantity"      NUMERIC(14,4) NOT NULL DEFAULT 1.0000,
  "minimum_order_quantity" NUMERIC(14,4),
  "lead_time_days"        INTEGER,
  "effective_from"        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at"            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_prices_pkey"            PRIMARY KEY ("id"),
  CONSTRAINT "supplier_prices_item_fkey"
    FOREIGN KEY ("catalog_item_id") REFERENCES "supplier_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_prices_item_key"        UNIQUE ("catalog_item_id"),
  CONSTRAINT "supplier_prices_unit_price_check" CHECK ("unit_price" > 0),
  CONSTRAINT "supplier_prices_currency_check"  CHECK ("currency_code" ~ '^[A-Z]{3}$'),
  CONSTRAINT "supplier_prices_package_qty_check" CHECK ("package_quantity" > 0),
  CONSTRAINT "supplier_prices_moq_check"       CHECK ("minimum_order_quantity" IS NULL OR "minimum_order_quantity" > 0),
  CONSTRAINT "supplier_prices_lead_time_check" CHECK ("lead_time_days" IS NULL OR "lead_time_days" >= 0),
  CONSTRAINT "supplier_prices_package_unit_check" CHECK (length(btrim("package_unit")) > 0)
);

CREATE INDEX "supplier_prices_item_idx" ON "supplier_prices" ("catalog_item_id");

-- -------------------------------------------------------------------------
-- supplier_price_history
-- Immutable audit log of past prices. Each row is the price that WAS current
-- during [valid_from, valid_to). changedByUserId is SET NULL on user deletion
-- to retain historical attribution without breaking referential integrity.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_price_history" (
  "id"                UUID        NOT NULL DEFAULT gen_random_uuid(),
  "catalog_item_id"   UUID        NOT NULL,
  "unit_price"        NUMERIC(14,4) NOT NULL,
  "currency_code"     VARCHAR(3)  NOT NULL,
  "package_unit"      TEXT        NOT NULL,
  "package_quantity"  NUMERIC(14,4) NOT NULL,
  "changed_by_user_id" UUID,
  "valid_from"        TIMESTAMPTZ NOT NULL,
  "valid_to"          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at"        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_price_history_pkey"     PRIMARY KEY ("id"),
  CONSTRAINT "supplier_price_history_item_fkey"
    FOREIGN KEY ("catalog_item_id") REFERENCES "supplier_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_price_history_user_fkey"
    FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "supplier_price_history_unit_price_check" CHECK ("unit_price" > 0),
  CONSTRAINT "supplier_price_history_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$'),
  CONSTRAINT "supplier_price_history_package_qty_check" CHECK ("package_quantity" > 0)
);

CREATE INDEX "supplier_price_history_item_valid_from_idx"
  ON "supplier_price_history" ("catalog_item_id", "valid_from");

-- -------------------------------------------------------------------------
-- supplier_availabilities
-- Real-time availability / stock status per catalog item.
-- 1-to-1 with supplier_catalog_items; created when supplier first sets status.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_availabilities" (
  "id"                 UUID                        NOT NULL DEFAULT gen_random_uuid(),
  "catalog_item_id"    UUID                        NOT NULL,
  "status"             supplier_availability_status NOT NULL DEFAULT 'IN_STOCK',
  "available_quantity" NUMERIC(14,4),
  "restock_date"       TIMESTAMPTZ,
  "updated_at"         TIMESTAMPTZ                 NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_availabilities_pkey"      PRIMARY KEY ("id"),
  CONSTRAINT "supplier_availabilities_item_fkey"
    FOREIGN KEY ("catalog_item_id") REFERENCES "supplier_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_availabilities_item_key"  UNIQUE ("catalog_item_id"),
  CONSTRAINT "supplier_availabilities_qty_check" CHECK ("available_quantity" IS NULL OR "available_quantity" >= 0)
);

CREATE INDEX "supplier_availabilities_item_idx"   ON "supplier_availabilities" ("catalog_item_id");
CREATE INDEX "supplier_availabilities_status_idx" ON "supplier_availabilities" ("status");

-- -------------------------------------------------------------------------
-- supplier_restaurant_relationships
-- B2B authorization link between a SupplierProfile and a Tenant (restaurant).
-- Suppliers can only view a restaurant as a client when status = 'ACTIVE'.
-- Restaurants' internal data (recipes, costs, margins) is NEVER exposed here.
-- -------------------------------------------------------------------------

CREATE TABLE "supplier_restaurant_relationships" (
  "id"                  UUID                        NOT NULL DEFAULT gen_random_uuid(),
  "supplier_profile_id" UUID                        NOT NULL,
  "tenant_id"           UUID                        NOT NULL,
  "status"              supplier_relationship_status NOT NULL DEFAULT 'PENDING',
  "payment_terms"       TEXT,
  "discount_pct"        NUMERIC(5,2),
  "notes"               TEXT,
  "created_at"          TIMESTAMPTZ                 NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"          TIMESTAMPTZ                 NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_restaurant_relationships_pkey"
    PRIMARY KEY ("id"),
  CONSTRAINT "supplier_restaurant_relationships_supplier_fkey"
    FOREIGN KEY ("supplier_profile_id") REFERENCES "supplier_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_restaurant_relationships_tenant_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_restaurant_relationships_pair_key"
    UNIQUE ("supplier_profile_id", "tenant_id"),
  CONSTRAINT "supplier_restaurant_relationships_discount_check"
    CHECK ("discount_pct" IS NULL OR ("discount_pct" >= 0 AND "discount_pct" <= 100))
);

CREATE INDEX "supplier_restaurant_relationships_tenant_idx"    ON "supplier_restaurant_relationships" ("tenant_id");
CREATE INDEX "supplier_restaurant_relationships_supplier_idx"  ON "supplier_restaurant_relationships" ("supplier_profile_id");
CREATE INDEX "supplier_restaurant_relationships_status_idx"    ON "supplier_restaurant_relationships" ("status");
