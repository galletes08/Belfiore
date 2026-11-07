ALTER TABLE order_refunds
  ADD COLUMN IF NOT EXISTS stage TEXT,
  ADD COLUMN IF NOT EXISTS messages JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS return_instructions JSONB,
  ADD COLUMN IF NOT EXISTS return_shipment JSONB,
  ADD COLUMN IF NOT EXISTS physically_received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payout_details JSONB,
  ADD COLUMN IF NOT EXISTS payout_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS verified_payout_version INTEGER,
  ADD COLUMN IF NOT EXISTS payment_proof BYTEA;

-- Preserve existing completed refunds and the legacy combined receipt/inspection event.
UPDATE order_refunds SET stage=CASE
  WHEN status='Completed' THEN 'Refund Successful'
  WHEN status='Rejected' THEN 'Rejected'
  WHEN status='Under Review' THEN 'Under Review'
  WHEN return_required AND return_received_at IS NULL THEN 'Awaiting Return'
  ELSE 'Awaiting Payment Details' END WHERE stage IS NULL;
UPDATE order_refunds SET physically_received_at=return_received_at
  WHERE return_received_at IS NOT NULL AND physically_received_at IS NULL;
ALTER TABLE order_refunds ALTER COLUMN stage SET DEFAULT 'Under Review';
ALTER TABLE order_refunds ALTER COLUMN stage SET NOT NULL;
