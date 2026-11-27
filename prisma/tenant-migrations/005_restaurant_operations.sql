ALTER TABLE ingredients
  ADD COLUMN category TEXT CHECK (category IS NULL OR length(btrim(category)) BETWEEN 1 AND 80),
  ADD COLUMN consumption_unit_id UUID REFERENCES units(id) ON DELETE RESTRICT,
  ADD COLUMN waste_percent NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (waste_percent >= 0 AND waste_percent < 100);
CREATE INDEX ingredients_consumption_unit_idx ON ingredients (consumption_unit_id) WHERE consumption_unit_id IS NOT NULL;

CREATE TABLE ingredient_conversions (
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  factor NUMERIC(24, 12) NOT NULL CHECK (factor > 0 AND factor < 'Infinity'::numeric),
  PRIMARY KEY (ingredient_id, unit_id)
);
CREATE INDEX ingredient_conversions_unit_idx ON ingredient_conversions (unit_id);

ALTER TABLE recipes
  ADD COLUMN category TEXT CHECK (category IS NULL OR length(btrim(category)) BETWEEN 1 AND 80),
  ADD COLUMN image_url TEXT,
  ADD COLUMN portion_count INTEGER CHECK (portion_count > 0 AND portion_count <= 1000000),
  ADD COLUMN preparation_loss_percent NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (preparation_loss_percent >= 0 AND preparation_loss_percent < 100),
  ADD COLUMN target_margin NUMERIC(5, 4) CHECK (target_margin >= 0 AND target_margin < 1),
  ADD COLUMN cost_currency_code CHAR(3) CHECK (cost_currency_code ~ '^[A-Z]{3}$'),
  ADD COLUMN labor_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (labor_cost >= 0 AND labor_cost < 'Infinity'::numeric),
  ADD COLUMN packaging_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (packaging_cost >= 0 AND packaging_cost < 'Infinity'::numeric),
  ADD COLUMN utilities_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (utilities_cost >= 0 AND utilities_cost < 'Infinity'::numeric),
  ADD COLUMN overhead_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (overhead_cost >= 0 AND overhead_cost < 'Infinity'::numeric),
  ADD CONSTRAINT recipes_cost_currency_required CHECK (
    cost_currency_code IS NOT NULL OR labor_cost + packaging_cost + utilities_cost + overhead_cost = 0
  );

ALTER TABLE recipe_ingredients
  ADD COLUMN waste_percent NUMERIC(6, 3) CHECK (waste_percent >= 0 AND waste_percent < 100);

ALTER TABLE purchase_lines ADD COLUMN catalog_snapshot JSONB,
  ADD CONSTRAINT purchase_lines_catalog_snapshot_check CHECK (
    catalog_snapshot IS NULL OR (
      jsonb_typeof(catalog_snapshot) = 'object'
      AND catalog_snapshot ?& ARRAY['itemId', 'sku', 'name', 'packageQuantity', 'packageUnit', 'quantityInPurchaseUnit']
      AND jsonb_typeof(catalog_snapshot->'itemId') = 'string'
      AND (catalog_snapshot->>'itemId')::uuid IS NOT NULL
      AND jsonb_typeof(catalog_snapshot->'packageQuantity') = 'string'
      AND (catalog_snapshot->>'packageQuantity')::numeric > 0
      AND (catalog_snapshot->>'packageQuantity')::numeric < 'Infinity'::numeric
      AND jsonb_typeof(catalog_snapshot->'quantityInPurchaseUnit') = 'string'
      AND (catalog_snapshot->>'quantityInPurchaseUnit')::numeric > 0
      AND (catalog_snapshot->>'quantityInPurchaseUnit')::numeric < 'Infinity'::numeric
    )
  );

CREATE TABLE recipe_cost_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE RESTRICT,
  result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, id)
);
CREATE INDEX recipe_cost_snapshots_listing_idx ON recipe_cost_snapshots (recipe_id, created_at DESC, id DESC);

CREATE FUNCTION protect_recipe_cost_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  RAISE EXCEPTION 'Recipe cost snapshots are immutable' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER recipe_cost_snapshots_immutable
BEFORE UPDATE OR DELETE ON recipe_cost_snapshots
FOR EACH ROW EXECUTE FUNCTION protect_recipe_cost_snapshot();

ALTER TABLE menu_items ADD COLUMN published_snapshot_id UUID,
  ADD CONSTRAINT menu_items_recipe_snapshot_fkey
    FOREIGN KEY (recipe_id, published_snapshot_id) REFERENCES recipe_cost_snapshots(recipe_id, id) ON DELETE RESTRICT;
CREATE INDEX menu_items_active_listing_idx ON menu_items(name, id) WHERE archived_at IS NULL;

CREATE OR REPLACE FUNCTION enforce_purchase_line_draft() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE purchase_status TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.purchase_id IS DISTINCT FROM OLD.purchase_id THEN
    RAISE EXCEPTION 'Purchase lines cannot be moved between purchases' USING ERRCODE = '23514';
  END IF;
  SELECT status INTO purchase_status FROM purchases
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.purchase_id ELSE NEW.purchase_id END
  FOR UPDATE;
  IF purchase_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Purchase lines can only change while the purchase is a draft' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
