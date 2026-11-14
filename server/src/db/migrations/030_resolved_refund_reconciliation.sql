-- Resolve only the known payment warning after a verified full refund and
-- completed inventory release. Keep unrelated physical-inventory warnings.
CREATE OR REPLACE FUNCTION resolve_refunded_payment_warning() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='Cancelled' AND NEW.payment_status='Refunded'
    AND NEW.inventory_state='released' AND NEW.inventory_restored_at IS NOT NULL
    AND NEW.total_amount>0 AND NEW.refunded_amount>=NEW.total_amount
    AND NEW.inventory_reconciliation_reason='Payment amount mismatch, released reservation, or held harvest batch; manual reconciliation/refund required'
    AND NOT EXISTS(SELECT 1 FROM inventory_reservations r WHERE r.order_id=NEW.id AND r.status='active')
    AND EXISTS(SELECT 1 FROM order_refunds f WHERE f.order_id=NEW.id AND f.status='Completed' AND f.amount>=NEW.total_amount)
  THEN
    UPDATE order_refunds SET history=history || jsonb_build_array(jsonb_build_object(
      'status','Payment reconciliation resolved','actor','System','at',clock_timestamp(),
      'note','Full refund completed and inventory released. Previous warning: '||NEW.inventory_reconciliation_reason))
    WHERE order_id=NEW.id;
    NEW.inventory_reconciliation_reason=NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS resolved_refund_reconciliation ON orders;
CREATE TRIGGER resolved_refund_reconciliation BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION resolve_refunded_payment_warning();

-- Backfill eligible historical orders through the same checks and audit trail.
UPDATE orders SET inventory_reconciliation_reason=inventory_reconciliation_reason
WHERE status='Cancelled' AND payment_status='Refunded' AND inventory_state='released'
  AND inventory_reconciliation_reason='Payment amount mismatch, released reservation, or held harvest batch; manual reconciliation/refund required';
