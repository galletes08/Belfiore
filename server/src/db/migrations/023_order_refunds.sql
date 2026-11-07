ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(10,2) NOT NULL DEFAULT 0;

-- Capture the first confirmed delivery across rider, admin and courier updates.
-- Historical orders without a reliable delivery timestamp require support review.
CREATE OR REPLACE FUNCTION preserve_order_delivery_time() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.delivered_at := CASE WHEN NEW.status = 'Delivered' THEN clock_timestamp() ELSE NULL END;
  ELSE
    NEW.delivered_at := OLD.delivered_at;
    IF OLD.status IS DISTINCT FROM 'Delivered' AND NEW.status = 'Delivered' AND OLD.delivered_at IS NULL THEN
      NEW.delivered_at := clock_timestamp();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS order_delivery_time ON orders;
CREATE TRIGGER order_delivery_time BEFORE INSERT OR UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION preserve_order_delivery_time();

CREATE TABLE IF NOT EXISTS order_refunds (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL UNIQUE REFERENCES orders(id),
  status TEXT NOT NULL DEFAULT 'Under Review' CHECK (status IN ('Under Review','Rejected','Refund Pending','Completed')),
  reason TEXT NOT NULL,
  item_ids JSONB NOT NULL,
  evidence_urls JSONB NOT NULL DEFAULT '[]',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  amount NUMERIC(10,2) CHECK (amount > 0),
  decision_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  return_required BOOLEAN NOT NULL DEFAULT FALSE,
  return_received_at TIMESTAMPTZ,
  reference TEXT,
  completed_by TEXT,
  completed_at TIMESTAMPTZ,
  history JSONB NOT NULL DEFAULT '[]'
);
