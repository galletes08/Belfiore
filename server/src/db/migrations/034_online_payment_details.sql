-- Keep only the payment identity, method and billing contact, never card secrets.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paymongo_payment_details JSONB;
