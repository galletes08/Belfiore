ALTER TABLE order_refunds ADD COLUMN IF NOT EXISTS request_type TEXT NOT NULL DEFAULT 'return'
  CHECK(request_type IN ('return','cancellation'));

-- The payment status signals an existing refund obligation, not a new payout.
-- Keep every case under manual payment/amount review before collecting an account.
CREATE OR REPLACE FUNCTION ensure_cancelled_order_refund(p orders) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE created_id BIGINT;
BEGIN
  IF p.status <> 'Cancelled' OR p.payment_status <> 'Refund Pending' THEN RETURN FALSE; END IF;
  INSERT INTO order_refunds(order_id,request_type,status,stage,reason,item_ids,return_required,history)
    VALUES(p.id,'cancellation','Under Review','Under Review',
      'Cancelled paid order: '||COALESCE(NULLIF(TRIM(p.cancel_reason),''),'Payment requires refund review'),
      COALESCE((SELECT jsonb_agg(i.id ORDER BY i.id) FROM order_items i WHERE i.order_id=p.id),'[]'::jsonb),FALSE,
      jsonb_build_array(jsonb_build_object('status','Cancellation refund opened','actor','System','at',clock_timestamp(),
        'note','Verify the actual payment and refundable amount. No return or delivery deadline applies.')))
    ON CONFLICT(order_id) DO NOTHING RETURNING id INTO created_id;
  IF created_id IS NULL THEN RETURN FALSE; END IF;
  INSERT INTO admin_notifications(event_key,event_type,order_id,title,message)
    VALUES('cancellation-refund:'||p.id,'refund_request',p.id,'Cancellation Refund',
      'Order ORD-'||LPAD(p.id::text,GREATEST(3,LENGTH(p.id::text)),'0')||' is cancelled with a pending refund. Verify payment and refund amount.')
    ON CONFLICT(event_key) DO NOTHING;
  RETURN TRUE;
END;
$$;
CREATE OR REPLACE FUNCTION capture_cancelled_order_refund() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ensure_cancelled_order_refund(NEW);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cancelled_order_refund ON orders;
CREATE TRIGGER cancelled_order_refund AFTER INSERT OR UPDATE ON orders
  FOR EACH ROW WHEN(NEW.status='Cancelled' AND NEW.payment_status='Refund Pending')
  EXECUTE FUNCTION capture_cancelled_order_refund();

-- Repair existing paid cancellations (including ORD-080) without duplicating cases.
SELECT ensure_cancelled_order_refund(o) FROM orders o
  WHERE o.status='Cancelled' AND o.payment_status='Refund Pending';
