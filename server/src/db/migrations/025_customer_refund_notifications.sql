CREATE TABLE IF NOT EXISTS customer_refund_notifications (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  message_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS customer_refund_notifications_order ON customer_refund_notifications(order_id,id DESC);
CREATE INDEX IF NOT EXISTS customer_refund_notifications_unread ON customer_refund_notifications(order_id,id) WHERE read_at IS NULL;
