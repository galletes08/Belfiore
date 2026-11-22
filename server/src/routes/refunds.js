import {createRefundWorkflowRouter} from './refund-workflow.js';
import { Router } from 'express';
import fs from 'node:fs/promises';
import multer from 'multer';
import sharp from 'sharp';
import { pool } from '../config/db.js';
import { verifyRequestToken } from '../utils/auth.js';
import { storeUploadedImage, usesSupabaseStorage } from '../utils/storage.js';
import { randomUUID } from 'node:crypto';
import { canRequestRefund } from '../utils/refunds.js';

let schemaReady;
export function ensureRefundSchema() {
  if (!schemaReady) schemaReady = fs.readFile(new URL('../db/migrations/023_order_refunds.sql', import.meta.url), 'utf8')
    .then(async sql => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(71600401)');
        await client.query(sql);
        await client.query(await fs.readFile(new URL('../db/migrations/024_refund_workflow.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/025_customer_refund_notifications.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/026_refund_message_images.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/027_cancelled_order_refunds.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/029_cancellation_review.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/030_resolved_refund_reconciliation.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/031_refund_shipping_policy.sql',import.meta.url),'utf8'));
        await client.query(await fs.readFile(new URL('../db/migrations/034_online_payment_details.sql',import.meta.url),'utf8'));
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 3, fields: 5 },
  fileFilter: (_req, file, done) => ['image/jpeg','image/png','image/webp'].includes(file.mimetype)
    ? done(null,true) : done(new Error('Only JPG, PNG or WEBP photos are allowed.')) });
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

export function createRefundRouter({ ensureOrders, fetchOrder }) {
  const router = Router();
  const authorize = role => (req, res, next) => {
    try {
      req.refundUser = verifyRequestToken(req);
      if (req.refundUser.role !== role) return res.status(403).json({ error: `${role} access only` });
      next();
    } catch (error) { res.status(error.status || 401).json({ error: error.message }); }
  };

  router.post('/api/orders/:id/refund', authorize('customer'), async (req, res, next) => {
    try {
      req.refundSubmittedAt = (await pool.query('SELECT clock_timestamp() AS now')).rows[0].now;
    } catch { return res.status(503).json({error:'Refund requests are temporarily unavailable. Please retry.'}); }
    upload.array('photos', 3)(req, res, error => error ? res.status(400).json({error: error.message}) : next());
  }, async (req, res) => {
    let client;
    try {
      await ensureOrders();
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) fail('Invalid order id', 400);
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 10 || reason.length > 1000) fail('Provide a reason between 10 and 1000 characters.', 400);
      let itemIds;
      try { itemIds = JSON.parse(req.body.itemIds); } catch { fail('Select the affected items.', 400); }
      if (!Array.isArray(itemIds) || !itemIds.length || itemIds.some(i => !Number.isSafeInteger(i) || i <= 0)) fail('Select the affected items.', 400);
      itemIds = [...new Set(itemIds)];
      // Decode and re-encode uploaded images; MIME headers alone are not trusted.
      const images = await Promise.all((req.files || []).map(async file => ({
        buffer: await sharp(file.buffer, { limitInputPixels: 25000000 }).rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg().toBuffer(),
        mimetype: 'image/jpeg', originalname: 'refund.jpg', filename: `refund-${randomUUID()}.jpg`,
      })));
      client = await pool.connect();
      await client.query('BEGIN');
      const order = (await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!order || !req.refundUser.email || String(order.gmail).toLowerCase() !== req.refundUser.email.toLowerCase()) fail('Order not found', 404);
      if ((await client.query('SELECT id FROM order_refunds WHERE order_id=$1', [id])).rows.length) fail('A refund request already exists for this order.');
      const now = req.refundSubmittedAt;
      if (!canRequestRefund(order, new Date(now).getTime())) fail('Refund requests must be submitted within 24 hours of confirmed delivery. Please contact support.');
      const items = (await client.query('SELECT id FROM order_items WHERE order_id=$1', [id])).rows;
      if (itemIds.some(item => !items.some(row => Number(row.id) === item))) fail('Invalid affected items.', 400);
      const evidence = [];
      for (const image of images) {
        if (!usesSupabaseStorage) await fs.writeFile(new URL(`../../uploads/${image.filename}`, import.meta.url), image.buffer, { flag: 'wx' });
        evidence.push(await storeUploadedImage(image, 'refunds'));
      }
      await client.query(`INSERT INTO order_refunds(order_id,reason,item_ids,evidence_urls,requested_at,history)
        VALUES($1,$2,$3,$4,$5,$6)`, [id, reason, JSON.stringify(itemIds), JSON.stringify(evidence), now,
        JSON.stringify([{status:'Under Review',at:now,actor:'Customer'}])]);
      await client.query(`INSERT INTO admin_notifications(event_key,event_type,order_id,title,message)
        VALUES($1,'refund_request',$2,'Refund Request',$3) ON CONFLICT(event_key) DO NOTHING`,
      [`refund:${id}`, id, `Order ORD-${String(id).padStart(3,'0')} has a refund request awaiting review.`]);
      await client.query('UPDATE orders SET updated_at=NOW() WHERE id=$1', [id]);
      const result = await fetchOrder(id, { queryClient: client });
      await client.query('COMMIT');
      res.status(201).json(result);
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      res.status(error.status || 400).json({ error: error.status ? error.message : 'Unable to submit refund. Check your photos and try again.' });
    } finally { client?.release(); }
  });

  router.use(createRefundWorkflowRouter({ensureOrders,fetchOrder,upload}));
  return router;
}
