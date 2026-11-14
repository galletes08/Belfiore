import { Router } from 'express';
import { pool } from '../config/db.js';
import { verifyRequestToken } from '../utils/auth.js';
import {ensureSystemLogs,logFilters} from '../utils/systemLogs.js';
import {ensureRefundSchema} from './refunds.js';

const router = Router();

router.get('/api/admin/logs', async (req, res) => {
  try {
    const authUser = verifyRequestToken(req);
    if (authUser.role !== 'admin') return res.status(403).json({ error: 'Admin access only' });

    const filters=logFilters(req.query);
    await ensureRefundSchema();
    await ensureSystemLogs(pool);
    const result = await pool.query(`
      WITH events AS (
        SELECT 'operation-'||s.id AS event_id,'system' AS event_type,'Operation failed' AS action,
          CASE WHEN s.order_id IS NULL THEN 'Service' ELSE 'Order' END AS entity,
          COALESCE(s.order_id::text,s.service) AS entity_id,s.service AS actor,s.description,'Failed' AS status,s.occurred_at,NULL::float AS amount
        FROM system_operation_events s
        UNION ALL
        SELECT 'auth-'||s.id AS event_id,'security' AS event_type,s.action,'Authentication' AS entity,
          COALESCE(s.user_id::text,'Unknown') AS entity_id,COALESCE((SELECT INITCAP(u.role) FROM users u WHERE u.id=s.actor_user_id)||' #'||s.actor_user_id::text,s.role,'Unknown') AS actor,
          s.action||CASE WHEN s.action='Order Status Updated' THEN ' - '||COALESCE(s.details->>'reason','') ELSE '' END||CASE WHEN s.details?'verificationReference' THEN ' · Verification reference: '||(s.details->>'verificationReference') ELSE '' END AS description,COALESCE(s.details->>'result','Recorded') AS status,s.created_at AS occurred_at,NULL::float AS amount
        FROM auth_security_events s
        UNION ALL
        SELECT
          'order-created-' || o.id AS event_id,
          'order' AS event_type,
          'Order placed' AS action,
          'Order' AS entity,
          o.id::text AS entity_id,
          COALESCE(NULLIF(o.customer_name, ''), 'Customer') AS actor,
          'Order #' || o.id || ' was placed by ' || COALESCE(NULLIF(o.customer_name, ''), 'a customer') AS description,
          'Placed' AS status,
          o.created_at AS occurred_at,
          o.total_amount::float AS amount
        FROM orders o

        UNION ALL

        SELECT 'order-event-'||e.id,e.event_type,e.action,'Order',e.order_id::text,
          e.actor,e.description,e.status,e.occurred_at,e.amount::float FROM system_order_events e

        UNION ALL
        SELECT 'refund-'||f.id||'-'||h.ordinality,'refund',h.value->>'status','Order',f.order_id::text,
          COALESCE(h.value->>'actor','System'),
          COALESCE(h.value->>'note','') || CASE WHEN f.shipping_fee_retained THEN ' · Original shipping fee retained' ELSE '' END,
          h.value->>'status',(h.value->>'at')::timestamptz,
          CASE WHEN h.value->>'status'='Refund Successful' THEN f.amount::float ELSE NULL::float END
        FROM order_refunds f CROSS JOIN LATERAL jsonb_array_elements(f.history) WITH ORDINALITY h(value,ordinality)

        UNION ALL

        SELECT
          'payment-' || o.id || '-' || EXTRACT(EPOCH FROM o.paymongo_paid_at),
          'payment', 'Payment received', 'Order', o.id::text,
          COALESCE(NULLIF(o.customer_name, ''), 'Customer'),
          'Payment received for order #' || o.id || ' via ' || COALESCE(o.payment_method, 'payment gateway'),
          'Verified payment', o.paymongo_paid_at, o.total_amount::float
        FROM orders o
        WHERE o.paymongo_paid_at IS NOT NULL

        UNION ALL

        SELECT
          'tracking-' || o.id || '-' || EXTRACT(EPOCH FROM o.track123_last_synced_at),
          'delivery', 'Tracking synchronized', 'Order', o.id::text,
          'Track123', 'Tracking for order #' || o.id || ' synchronized with ' || COALESCE(o.tracking_status, 'carrier'),
          o.tracking_status, o.track123_last_synced_at, NULL::float
        FROM orders o
        WHERE o.track123_last_synced_at IS NOT NULL

        UNION ALL

        SELECT
          'assignment-' || a.id,
          'delivery', 'Rider assigned', 'Order', a.order_id::text,
          'System (assigning actor not recorded)',
          'Rider ' || COALESCE(NULLIF(TRIM(r.first_name || ' ' || r.last_name), ''), '#' || a.rider_id) || ' assigned to order #' || a.order_id,
          a.status, a.assigned_at, o.total_amount::float
        FROM order_rider_assignments a
        LEFT JOIN riders r ON r.id = a.rider_id
        LEFT JOIN orders o ON o.id = a.order_id

        UNION ALL

        SELECT
          'rider-location-' || rl.id,
          'delivery', 'Rider location updated', 'Order', COALESCE(rl.order_id, 0)::text,
          COALESCE(NULLIF(TRIM(r.first_name || ' ' || r.last_name), ''), 'Rider'),
          'Live location received from ' || COALESCE(NULLIF(TRIM(r.first_name || ' ' || r.last_name), ''), 'rider'),
          'Live', rl.recorded_at, NULL::float
        FROM rider_locations rl
        LEFT JOIN riders r ON r.id = rl.rider_id

        UNION ALL

        SELECT
          'customer-' || u.id || '-' || EXTRACT(EPOCH FROM u.created_at),
          'account', 'Customer registered', 'Customer', u.id::text,
          COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email),
          'Customer account created for ' || u.email,
          u.status, u.created_at, NULL::float
        FROM users u
        WHERE u.role = 'customer'

        UNION ALL

        SELECT
          'inventory-' || m.id,
          'inventory', m.action, 'Product', m.product_id::text,
          m.actor, m.product_code || ' ' || m.product_name || ': ' || m.reason,
          m.new_status, m.created_at, NULL::float
        FROM inventory_movements m
        UNION ALL
        SELECT 'customer-admin-'||a.id,'account',a.action,'Customer',a.customer_id::text,
          a.actor,a.reason,a.new_status,a.created_at,NULL::float FROM customer_account_activity a
      ), filtered AS (
        SELECT * FROM events WHERE occurred_at IS NOT NULL
          AND ($1='all' OR event_type=$1)
          AND ($2='' OR position(lower($2) in lower(concat_ws(' ',action,entity,entity_id,actor,description,status)))>0)
          AND ($3='' OR position(lower($3) in lower(actor))>0)
          AND ($4::date IS NULL OR occurred_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Manila'))
          AND ($5::date IS NULL OR occurred_at < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila'))
          AND ($6::text IS NULL OR (entity='Order' AND entity_id=$6))
      ), paged AS (SELECT * FROM filtered ORDER BY occurred_at DESC,event_id DESC LIMIT $7 OFFSET $8)
      SELECT COALESCE((SELECT jsonb_agg(to_jsonb(paged) ORDER BY occurred_at DESC,event_id DESC) FROM paged),'[]'::jsonb) AS logs,
        (SELECT COUNT(*)::int FROM filtered) AS total,
        COALESCE((SELECT jsonb_object_agg(event_type,n) FROM (SELECT event_type,COUNT(*)::int AS n FROM filtered GROUP BY event_type) counts),'{}'::jsonb) AS counts
    `, filters.values);

    res.json({ generatedAt: new Date().toISOString(), ...result.rows[0],page:filters.page,limit:filters.limit });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Failed to load system logs' });
  }
});

export default router;
