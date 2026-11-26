CREATE TYPE "public"."account_type" AS ENUM ('SELLER', 'RESTAURANT_OWNER');

ALTER TABLE "public"."users"
  ADD COLUMN "account_type" "public"."account_type";

UPDATE "public"."users" AS u
SET "account_type" = 'RESTAURANT_OWNER'
WHERE EXISTS (SELECT 1 FROM "public"."memberships" AS m WHERE m."user_id" = u."id")
   OR EXISTS (SELECT 1 FROM "public"."tenant_creation_requests" AS r WHERE r."applicant_user_id" = u."id");

UPDATE "public"."users" AS u
SET "account_type" = 'SELLER'
WHERE u."account_type" IS NULL AND EXISTS (
  SELECT 1 FROM "public"."supplier_memberships" AS m
  JOIN "public"."supplier_profiles" AS p ON p."id" = m."supplier_profile_id"
  WHERE m."user_id" = u."id" AND p."archived_at" IS NULL
);

CREATE TABLE "public"."supplier_catalog_images" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "catalog_item_id" UUID NOT NULL,
  "position" SMALLINT NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "supplier_catalog_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_catalog_images_catalog_item_id_fkey"
    FOREIGN KEY ("catalog_item_id") REFERENCES "public"."supplier_catalog_items"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_catalog_images_position_check" CHECK ("position" BETWEEN 0 AND 2),
  CONSTRAINT "supplier_catalog_images_size_check" CHECK (octet_length("data") BETWEEN 1 AND 2097152)
);

CREATE UNIQUE INDEX "supplier_catalog_images_catalog_item_id_position_key"
  ON "public"."supplier_catalog_images" ("catalog_item_id", "position");
