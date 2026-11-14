ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancellation_review JSONB;

-- Retain shipment evidence on pre-existing requests and require explicit admin review.
UPDATE orders SET cancellation_review=jsonb_build_object(
  'stage','Under Review',
  'previousStatus',CASE WHEN tracking_status IN ('In Transit','Out for Delivery') OR driver_accepted_at IS NOT NULL THEN 'Out for Delivery' ELSE 'Preparing' END,
  'previousTrackingStatus',tracking_status,
  'dispatched',tracking_status IN ('In Transit','Out for Delivery') OR driver_accepted_at IS NOT NULL,
  'requestedAt',COALESCE(cancellation_requested_at,NOW()))
WHERE status='Cancellation Requested' AND cancellation_review IS NULL;
