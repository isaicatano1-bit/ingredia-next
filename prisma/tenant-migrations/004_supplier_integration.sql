-- Migration: 004_supplier_integration
-- Purpose: Connect restaurant tenant data to the global supplier catalog.
--          Adds two optional (nullable) UUID columns:
--
--          suppliers.global_supplier_id
--            → loose reference to public.supplier_profiles.id
--            → NULL = unlinked / manually-entered local vendor (fully valid)
--            → NOT NULL = this local supplier record is linked to a platform SupplierProfile
--              giving the owner access to live catalog data for that supplier.
--
--          supplier_ingredients.catalog_item_id
--            → loose reference to public.supplier_catalog_items.id
--            → NULL = quote was entered manually by the restaurant owner
--            → NOT NULL = this offer row is linked to a platform catalog item,
--              so the system can surface real-time price and availability data.
--
-- Design rationale:
--   Cross-schema FOREIGN KEYs (tenant_<hex> → public) are intentionally avoided:
--     • They would prevent clean DROP SCHEMA CASCADE during test teardown.
--     • They would couple tenant provisioning order to global catalog state.
--     • They would add overhead to every restaurant transaction touching these columns.
--   Referential integrity is enforced at the application layer:
--     • The service validates global_supplier_id against public.supplier_profiles
--       before writing, inside the same connection (search_path includes public).
--     • The service validates catalog_item_id against public.supplier_catalog_items
--       before writing, verifying also that the item belongs to the linked supplier.
--     • Soft-delete (archived_at) on the global side prevents accidental orphans.
--
-- Safety: Purely additive. Uses ADD COLUMN IF NOT EXISTS so the migration is
--         idempotent and safe to replay through migrateTenantSchema().

-- -------------------------------------------------------------------------
-- suppliers: optional link to global SupplierProfile
-- -------------------------------------------------------------------------

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS global_supplier_id UUID;

CREATE INDEX IF NOT EXISTS suppliers_global_supplier_id_idx
  ON suppliers (global_supplier_id)
  WHERE global_supplier_id IS NOT NULL;

-- -------------------------------------------------------------------------
-- supplier_ingredients: optional link to global SupplierCatalogItem
-- -------------------------------------------------------------------------

ALTER TABLE supplier_ingredients
  ADD COLUMN IF NOT EXISTS catalog_item_id UUID;

CREATE INDEX IF NOT EXISTS supplier_ingredients_catalog_item_id_idx
  ON supplier_ingredients (catalog_item_id)
  WHERE catalog_item_id IS NOT NULL;
