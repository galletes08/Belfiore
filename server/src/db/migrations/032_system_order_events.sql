CREATE TABLE IF NOT EXISTS system_order_events (
 id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
 event_type TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL,
 description TEXT NOT NULL, status TEXT NOT NULL,
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), amount NUMERIC(10,2)
);
CREATE INDEX IF NOT EXISTS system_order_events_time ON system_order_events(occurred_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS system_order_events_order ON system_order_events(order_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS system_operation_events (
 id BIGSERIAL PRIMARY KEY, service TEXT NOT NULL, order_id BIGINT,
 description TEXT NOT NULL, occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE system_order_events ADD COLUMN IF NOT EXISTS source_key TEXT UNIQUE;
CREATE OR REPLACE FUNCTION capture_system_order_event() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE actor_name TEXT:=COALESCE(NULLIF(current_setting('delivery.actor',true),''),'System');
BEGIN
 IF NEW.cancellation_review->>'requestedAt' IS DISTINCT FROM OLD.cancellation_review->>'requestedAt'
   AND NEW.cancellation_review->>'requestedAt' IS NOT NULL THEN
  INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at,source_key)
  VALUES(NEW.id,'cancellation','Cancellation requested','Customer',COALESCE(NEW.cancel_reason,''),'Under Review',
    (NEW.cancellation_review->>'requestedAt')::timestamptz,'cancel-request-'||NEW.id||'-'||(NEW.cancellation_review->>'requestedAt')) ON CONFLICT(source_key) DO NOTHING;
 END IF;
 IF NEW.cancellation_review->'history' IS DISTINCT FROM OLD.cancellation_review->'history' THEN
  INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at,source_key)
  SELECT NEW.id,'cancellation',h->>'action',COALESCE(h->>'actor','System'),COALESCE(h->>'note',''),h->>'action',
    (h->>'at')::timestamptz,'cancel-decision-'||NEW.id||'-'||(h->>'at')||'-'||(h->>'action')
  FROM jsonb_array_elements(COALESCE(NEW.cancellation_review->'history','[]'::jsonb)) h ON CONFLICT(source_key) DO NOTHING;
 END IF;
 IF OLD.status IS DISTINCT FROM NEW.status THEN
  INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,amount)
  VALUES(NEW.id,'order','Order status changed',actor_name,OLD.status||' → '||NEW.status||COALESCE(' · '||NULLIF(current_setting('delivery.notes',true),''),''),NEW.status,NEW.total_amount);
 END IF;
 IF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
  INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,amount)
  VALUES(NEW.id,'payment','Payment status changed',actor_name,OLD.payment_status||' → '||NEW.payment_status,NEW.payment_status,NEW.refunded_amount);
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS system_order_event ON orders;
CREATE TRIGGER system_order_event AFTER UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION capture_system_order_event();

-- Import only recorded events; never invent prior status changes or actors.
INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at,source_key)
SELECT id,'cancellation','Cancellation requested','Customer',COALESCE(cancel_reason,''),'Under Review',
 (cancellation_review->>'requestedAt')::timestamptz,'cancel-request-'||id||'-'||(cancellation_review->>'requestedAt')
FROM orders WHERE cancellation_review->>'requestedAt' IS NOT NULL ON CONFLICT(source_key) DO NOTHING;
INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at,source_key)
SELECT o.id,'cancellation',h->>'action',COALESCE(h->>'actor','System'),COALESCE(h->>'note',''),h->>'action',
 (h->>'at')::timestamptz,'cancel-decision-'||o.id||'-'||(h->>'at')||'-'||(h->>'action')
FROM orders o CROSS JOIN LATERAL jsonb_array_elements(COALESCE(o.cancellation_review->'history','[]'::jsonb)) h
ON CONFLICT(source_key) DO NOTHING;
