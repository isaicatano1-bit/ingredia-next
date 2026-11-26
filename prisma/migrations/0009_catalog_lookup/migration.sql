CREATE INDEX "supplier_catalog_items_listing_idx"
  ON "public"."supplier_catalog_items" ("supplier_profile_id", "archived_at", "created_at" DESC, "id" DESC);
