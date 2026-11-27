-- Preserve existing rows and ledgers. New writes cannot add non-finite amounts.
ALTER TABLE purchase_lines ADD CONSTRAINT purchase_lines_amounts_finite
  CHECK (quantity < 'Infinity'::numeric AND unit_price < 'Infinity'::numeric) NOT VALID;
ALTER TABLE recipes ADD CONSTRAINT recipes_yield_finite
  CHECK (yield_quantity < 'Infinity'::numeric) NOT VALID;
ALTER TABLE recipe_ingredients ADD CONSTRAINT recipe_ingredients_quantity_finite
  CHECK (quantity < 'Infinity'::numeric) NOT VALID;
ALTER TABLE supplier_ingredients ADD CONSTRAINT supplier_ingredients_price_finite
  CHECK (last_known_unit_price < 'Infinity'::numeric) NOT VALID;
ALTER TABLE menu_items ADD CONSTRAINT menu_items_sale_price_finite
  CHECK (sale_price < 'Infinity'::numeric) NOT VALID;

CREATE OR REPLACE FUNCTION enforce_purchase_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'New purchases must be drafts' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Finalized purchases are immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM purchase_lines WHERE purchase_id=OLD.id) THEN
      RAISE EXCEPTION 'A purchase needs at least one line before confirmation' USING ERRCODE = '23514';
    END IF;
    NEW.finalized_at := COALESCE(NEW.finalized_at, CURRENT_TIMESTAMP);
  ELSE
    NEW.finalized_at := NULL;
  END IF;
  NEW.updated_at := CURRENT_TIMESTAMP;
  RETURN NEW;
END $$;

CREATE TRIGGER purchases_start_as_draft
BEFORE INSERT ON purchases
FOR EACH ROW EXECUTE FUNCTION enforce_purchase_lifecycle();
