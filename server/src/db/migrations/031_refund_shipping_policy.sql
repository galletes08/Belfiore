ALTER TABLE order_refunds ADD COLUMN IF NOT EXISTS shipping_fee_retained BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION resolve_refunded_payment_warning() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='Cancelled' AND NEW.payment_status IN ('Paid','Refunded')
    AND NEW.inventory_state='released' AND NEW.inventory_restored_at IS NOT NULL
    AND NEW.total_amount>0
    AND NEW.inventory_reconciliation_reason='Payment amount mismatch, released reservation, or held harvest batch; manual reconciliation/refund required'
    AND NOT EXISTS(SELECT 1 FROM inventory_reservations r WHERE r.order_id=NEW.id AND r.status='active')
    AND EXISTS(SELECT 1 FROM order_refunds f WHERE f.order_id=NEW.id AND f.status='Completed'
      AND f.amount=NEW.refunded_amount AND (
        f.amount>=NEW.total_amount OR (f.shipping_fee_retained AND NEW.shipping_fee IS NOT NULL
          AND NEW.shipping_fee>=0 AND NEW.shipping_fee<NEW.total_amount
          AND f.amount=NEW.total_amount-NEW.shipping_fee)))
  THEN
    UPDATE order_refunds SET history=history || jsonb_build_array(jsonb_build_object(
      'status','Payment reconciliation resolved','actor','System','at',clock_timestamp(),
      'note','Refund obligation completed; any retained delivery fee is recorded separately and inventory is released. Previous warning: '||NEW.inventory_reconciliation_reason))
    WHERE order_id=NEW.id;
    NEW.inventory_reconciliation_reason=NULL;
  END IF;
  RETURN NEW;
END;
$$;

UPDATE orders SET inventory_reconciliation_reason=inventory_reconciliation_reason
WHERE status='Cancelled' AND inventory_state='released'
  AND inventory_reconciliation_reason='Payment amount mismatch, released reservation, or held harvest batch; manual reconciliation/refund required';
