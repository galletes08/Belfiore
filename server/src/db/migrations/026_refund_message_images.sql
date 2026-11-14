CREATE TABLE IF NOT EXISTS refund_message_images (
  id UUID PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  message_id UUID NOT NULL,
  image_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS refund_message_images_order ON refund_message_images(order_id,message_id);
