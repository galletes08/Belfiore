import {inventoryError} from './inventory.js';
export async function acceptOrder(c,orderId){
 const result=await c.query(`UPDATE orders SET status='Preparing',tracking_status='Preparing',admin_confirmed_at=COALESCE(admin_confirmed_at,NOW()),status_updated_at=NOW(),updated_at=NOW()
 WHERE id=$1 AND status='Pending' AND (payment_method<>'ONLINE' OR payment_status='Paid') AND harvest_order_sellable(id)
 RETURNING id`,[orderId]);
 if(!result.rowCount){const exists=(await c.query('SELECT id FROM orders WHERE id=$1',[orderId])).rowCount;throw inventoryError(exists?'Only Pending orders with approved payment and valid inventory can be accepted.':'Order not found',exists?409:404);}
 return result.rows[0];
}
