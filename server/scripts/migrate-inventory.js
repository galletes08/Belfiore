import fs from 'node:fs/promises';
import { pool } from '../src/config/db.js';

const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(71600401)');
  await client.query('CREATE TABLE IF NOT EXISTS inventory_schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  for (const name of ['001_inventory', '002_product_uploads', '003_adjustment_notes', '004_harvest_batches', '005_order_item_tag', '006_order_notifications', '007_manual_delivery_history', '008_courier_tracking_cache', '009_customer_account_activity', '010_customer_profile_addresses','011_staff_auth_security','012_auth_email_settings','013_rider_username_recovery','014_rider_management','015_rider_security_lock','016_admin_auth_security','017_checkout_receipts','018_customer_verification','019_gardening_supplies','020_lettuce_quantity','021_operations_staff','022_staff_profile_photo','023_order_refunds']) {
    const existing = await client.query('SELECT name FROM inventory_schema_migrations WHERE name = $1', [name]);
    if (!existing.rows.length) {
      await client.query(await fs.readFile(new URL(`../src/db/migrations/${name}.sql`, import.meta.url), 'utf8'));
      await client.query('INSERT INTO inventory_schema_migrations(name) VALUES ($1)', [name]);
    }
  }
  const refundWorkflowApplied=await client.query("SELECT name FROM inventory_schema_migrations WHERE name='024_refund_workflow'");
  if (!refundWorkflowApplied.rows.length) {
    await client.query(await fs.readFile(new URL('../src/db/migrations/024_refund_workflow.sql',import.meta.url),'utf8'));
    await client.query("INSERT INTO inventory_schema_migrations(name) VALUES('024_refund_workflow')");
  }
  const customerNotificationsApplied=await client.query("SELECT name FROM inventory_schema_migrations WHERE name='025_customer_refund_notifications'");
  if(!customerNotificationsApplied.rows.length){
    await client.query(await fs.readFile(new URL('../src/db/migrations/025_customer_refund_notifications.sql',import.meta.url),'utf8'));
    await client.query("INSERT INTO inventory_schema_migrations(name) VALUES('025_customer_refund_notifications')");
  }
  const messageImagesApplied=await client.query("SELECT name FROM inventory_schema_migrations WHERE name='026_refund_message_images'");
  if(!messageImagesApplied.rows.length){
    await client.query(await fs.readFile(new URL('../src/db/migrations/026_refund_message_images.sql',import.meta.url),'utf8'));
    await client.query("INSERT INTO inventory_schema_migrations(name) VALUES('026_refund_message_images')");
  }
  const cancellationRefundsApplied=await client.query("SELECT name FROM inventory_schema_migrations WHERE name='027_cancelled_order_refunds'");
  if(!cancellationRefundsApplied.rows.length){
    await client.query(await fs.readFile(new URL('../src/db/migrations/027_cancelled_order_refunds.sql',import.meta.url),'utf8'));
    await client.query("INSERT INTO inventory_schema_migrations(name) VALUES('027_cancelled_order_refunds')");
  }
  await client.query(await fs.readFile(new URL('../src/db/migrations/028_customer_registration_phone.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/029_cancellation_review.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/030_resolved_refund_reconciliation.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/031_refund_shipping_policy.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/032_system_order_events.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/033_order_actor_attribution.sql',import.meta.url),'utf8'));
  await client.query(await fs.readFile(new URL('../src/db/migrations/034_online_payment_details.sql',import.meta.url),'utf8'));
  const idempotencyRequestsApplied=await client.query("SELECT name FROM inventory_schema_migrations WHERE name='035_idempotency_requests'");
  if(!idempotencyRequestsApplied.rows.length){
    await client.query(await fs.readFile(new URL('../src/db/migrations/035_idempotency_requests.sql',import.meta.url),'utf8'));
    await client.query("INSERT INTO inventory_schema_migrations(name) VALUES('035_idempotency_requests')");
  }
  await client.query('COMMIT');
  console.log('Inventory migration ready. Existing prices and quantities preserved.');
} catch (error) {
  await client.query('ROLLBACK');
  console.error(error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
