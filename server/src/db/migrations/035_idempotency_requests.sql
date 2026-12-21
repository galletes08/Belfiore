-- Consolidate the three request-replay tables into one namespaced store.
-- The namespace keeps request keys from different workflows independent.
CREATE TABLE IF NOT EXISTS idempotency_requests (
  id BIGSERIAL PRIMARY KEY,
  namespace TEXT NOT NULL,
  request_key TEXT NOT NULL,
  customer_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
  actor TEXT,
  request_hash TEXT NOT NULL,
  response JSONB,
  order_id BIGINT REFERENCES orders(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE UNIQUE INDEX IF NOT EXISTS idempotency_requests_workflow_key
  ON idempotency_requests(namespace, request_key)
  WHERE customer_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idempotency_requests_customer_key
  ON idempotency_requests(namespace, customer_id, request_key)
  WHERE customer_id IS NOT NULL;

INSERT INTO idempotency_requests(namespace, request_key, actor, request_hash, response, created_at)
SELECT 'inventory', request_key, actor, fingerprint, response, created_at
FROM inventory_product_requests
ON CONFLICT DO NOTHING;

INSERT INTO idempotency_requests(namespace, request_key, customer_id, request_hash, order_id, response, created_at)
SELECT 'checkout', request_key, customer_id, payload_hash, order_id, response, created_at
FROM checkout_requests
ON CONFLICT DO NOTHING;

INSERT INTO idempotency_requests(namespace, request_key, request_hash, response, created_at)
SELECT 'supply_stock', request_key, payload_hash, response, created_at
FROM supply_stock_requests
ON CONFLICT DO NOTHING;

DROP TABLE IF EXISTS inventory_product_requests;
DROP TABLE IF EXISTS checkout_requests;
DROP TABLE IF EXISTS supply_stock_requests;
