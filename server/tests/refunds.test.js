import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { canRequestRefund, refundDeadline, refundAmount } from '../src/utils/refunds.js';
import {payoutDetails,returnInstructions} from '../src/utils/refundWorkflow.js';

test('Payment details accept GCash, Maya and bank accounts and reject invalid destinations',()=>{
  for(const method of ['GCash','Maya'])assert.equal(payoutDetails({method,accountName:'Test Receiver',accountNumber:'09123456789'}).method,method);
  assert.equal(payoutDetails({method:'Bank',accountName:'Test Receiver',accountNumber:'1234567890',bankName:'Test Bank'}).bankName,'Test Bank');
  for(const value of [{method:'Other'},{method:'GCash',accountName:'Test',accountNumber:'123'},{method:'Bank',accountName:'Test',accountNumber:'12345'}])assert.throws(()=>payoutDetails(value));
  assert.throws(()=>returnInstructions({},new Date()));
});

test('Refund window is exactly 24 elapsed hours, inclusive of deadline, across midnight', () => {
  const order = {status:'Delivered',delivered_at:'2026-11-07T15:00:00+08:00'};
  const start = Date.parse(order.delivered_at);
  assert.equal(refundDeadline(order.delivered_at),'2026-11-08T07:00:00.000Z');
  assert.equal(canRequestRefund(order,start-1),false);
  assert.equal(canRequestRefund(order,start),true);
  assert.equal(canRequestRefund(order,start+86400000),true);
  assert.equal(canRequestRefund(order,start+86400001),false);
  for (const status of ['Pending','Out for Delivery','Cancelled']) assert.equal(canRequestRefund({...order,status},start),false);
  for (const delivered_at of [null,undefined,'invalid']) assert.equal(canRequestRefund({...order,delivered_at},start),false);
});

test('Refund amounts reject overpayment, invalid precision and malformed values', () => {
  assert.equal(refundAmount('99.99','100'),99.99);
  assert.equal(refundAmount('100.00','100'),100);
  for (const value of ['100.01','0','-1','1.001','NaN','Infinity','1e2',null,undefined,'']) assert.equal(refundAmount(value,'100'),null);
});

test('Refund lifecycle, access controls, immutable delivery time and deadline enforcement', {skip:!process.env.INVENTORY_TEST_DATABASE_URL}, async t => {
  const schema = 'refund_test_'+crypto.randomBytes(6).toString('hex');
  process.env.DATABASE_URL = process.env.INVENTORY_TEST_DATABASE_URL;
  process.env.PGOPTIONS = `-c search_path=${schema},public`;
  process.env.JWT_SECRET = 'isolated-refund-test';
  process.env.STORAGE_DRIVER = 'local';
  const {pool} = await import('../src/config/db.js');
  const {default:express} = await import('express');
  const {default:jwt} = await import('jsonwebtoken');
  let server;
  const evidenceFiles=[];
  try {
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await fs.readFile(new URL('../src/db/schema.sql',import.meta.url),'utf8'));
    for (const file of (await fs.readdir(new URL('../src/db/migrations/',import.meta.url))).filter(n=>/^\d+.*\.sql$/.test(n)).sort()) {
      await pool.query(await fs.readFile(new URL('../src/db/migrations/'+file,import.meta.url),'utf8'));
    }
    const app=express(); app.use(express.json()); app.use((await import('../src/routes/orders.js')).default);
    server=app.listen(0,'127.0.0.1'); await new Promise(resolve=>server.once('listening',resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    const {default:sharp}=await import('sharp');
    const proofImage=await sharp({create:{width:20,height:20,channels:3,background:'#559955'}}).png().toBuffer();
    const instructions={recipient:'Belfiore Test Admin',address:'Test farm address, Test City',contact:'09123456789',packaging:'Secure the plant in its pot and pack in a padded box.',shippingResponsibility:'Belfiore pays approved return shipping.',deadline:new Date(Date.now()+3*86400000).toISOString()};
    // Existing order columns are lazily initialized by the application route.
    const initialized=await fetch(base+'/api/admin/orders',{headers:{Authorization:'Bearer '+jwt.sign({role:'admin',userId:1},process.env.JWT_SECRET)}});
    assert.equal(initialized.status,200,await initialized.text());
    async function fixture() {
      const order=(await pool.query(`INSERT INTO orders(customer_name,gmail,payment_method,payment_status,status,total_amount,cod_status) VALUES('Refund Test','owner@example.test','COD','Paid','Delivered',100,'Collected') RETURNING *`)).rows[0];
      const item=(await pool.query("INSERT INTO order_items(order_id,product_name,qty,unit_price,line_total) VALUES($1,'Plant',1,100,100) RETURNING id",[order.id])).rows[0];
      return {...order,item:Number(item.id)};
    }
    async function request(order,{role='customer',email='owner@example.test',body,reason='The item arrived damaged',path='refund',adminEndpoint=role==='admin',photos=[],proof=false}={}) {
      const form=new FormData(); form.set('reason',reason); form.set('itemIds',JSON.stringify([order.item]));
      for (const photo of photos) form.append('photos',new Blob([photo.buffer],{type:photo.type}),photo.name);
      const multipart=proof&&body;
      if(multipart){for(const [key,value]of Object.entries(body))form.set(key,String(value));form.delete('reason');form.delete('itemIds');form.set('proof',new Blob([proofImage],{type:'image/png'}),'receipt.png');}
      if(body&&!adminEndpoint&&path==='refund')path='refund/actions';
      const result=await fetch(`${base}/api/${adminEndpoint?'admin/':''}orders/${order.id}/${path}`,{method:'POST',headers:{Authorization:'Bearer '+jwt.sign({role,email,userId:1},process.env.JWT_SECRET),...(body&&!multipart?{'Content-Type':'application/json'}:{})},body:body&&!multipart?JSON.stringify(body):form});
      return {status:result.status,data:await result.json()};
    }
    async function paymentDetails(order,method='GCash',expectedVersion=0) {
      return request(order,{body:{action:'payout-details',method,accountName:'Test Receiver',accountNumber:'09123456789',...(method==='Bank'?{bankName:'Test Bank'}:{}),confirmed:true,expectedVersion}});
    }
    async function verifyDetails(order,payoutVersion=1) {
      return request(order,{role:'admin',body:{action:'verify-details',payoutVersion,confirmed:true}});
    }
    await t.test('Customer/admin concern messages are private and do not expire with the initial window',async()=>{
      const conversation=await fixture();
      assert.equal((await request(conversation)).status,201);
      assert.equal((await request(conversation,{email:'other@example.test',body:{action:'message',message:'Unauthorized'}})).status,404);
      assert.equal((await request(conversation,{role:'staff',body:{action:'message',message:'Unauthorized'}})).status,403);
      let result=await request(conversation,{body:{action:'message',message:'Please verify the item I received.'}});
      assert.equal(result.status,200);assert.equal(result.data.refund.messages[0].sender,'Customer');
      result=await request(conversation,{role:'admin',body:{action:'message',message:'Please describe the damaged leaves.'}});
      assert.equal(result.status,200);assert.equal(result.data.refund.messages[1].sender,'Admin');
      await pool.query('ALTER TABLE orders DISABLE TRIGGER order_delivery_time');
      await pool.query("UPDATE orders SET delivered_at=NOW()-interval '25 hours' WHERE id=$1",[conversation.id]);
      await pool.query('ALTER TABLE orders ENABLE TRIGGER order_delivery_time');
      result=await request(conversation,{body:{action:'message',message:'The leaves were broken on arrival.'}});
      assert.equal(result.status,200);assert.equal(result.data.refund.messages.length,3);
      assert.equal(result.data.refund.stage,'Under Review');
    });
    await t.test('Return instructions, shipment details, separate receipt and inspection rejection',async()=>{
      const returned=await fixture();await request(returned);
      const approve={action:'approve',amount:100,note:'Return needed to verify wrong item',returnRequired:true};
      assert.equal((await request(returned,{role:'admin',body:approve})).status,400);
      assert.equal((await request(returned,{role:'admin',body:{...approve,returnInstructions:{...instructions,deadline:'2000-01-01'}}})).status,400);
      let result=await request(returned,{role:'admin',body:{...approve,returnInstructions:instructions}});
      assert.equal(result.status,200);assert.equal(result.data.refund.return_instructions.address,instructions.address);
      assert.equal(result.data.refund.stage,'Awaiting Return');
      result=await request(returned,{body:{action:'return-details',details:'Test Courier TRACK-001'}});
      assert.equal(result.status,200);assert.equal(result.data.refund.return_shipment.details,'Test Courier TRACK-001');
      assert.equal((await request(returned,{body:{action:'return-received',note:'Cannot self-confirm'}})).status,403);
      assert.equal((await request(returned,{role:'admin',body:{action:'inspection-approve',amount:100,note:'Skip receiving'}})).status,409);
      result=await request(returned,{role:'admin',body:{action:'return-received',note:'Farm received sealed return box'}});
      assert.equal(result.status,200);assert.ok(result.data.refund.physically_received_at);
      assert.equal(result.data.refund.return_received_at,null);assert.equal(result.data.refund.stage,'Return Received');
      const visible=await fetch(base+'/api/orders/lookup',{method:'POST',headers:{Authorization:'Bearer '+jwt.sign({role:'customer',email:'owner@example.test'},process.env.JWT_SECRET),'Content-Type':'application/json'},body:'{}'});
      assert.equal(visible.status,200);
      const customerOrder=(await visible.json()).find(entry=>entry.id===Number(returned.id));
      assert.equal(customerOrder.refund.stage,'Return Received');assert.ok(customerOrder.refund.physically_received_at);
      assert.equal((await paymentDetails(returned)).status,409);
      assert.equal((await request(returned,{role:'admin',body:{action:'inspection-reject',note:'Item does not match claim'}})).status,400);
      result=await request(returned,{role:'admin',body:{action:'inspection-reject',note:'Item does not match claim',nextSteps:'Contact customer to arrange return delivery of their item.'}});
      assert.equal(result.status,200);assert.equal(result.data.refund.status,'Rejected');
      assert.match(result.data.refund.decision_reason,/arrange return delivery/);assert.equal(result.data.paymentStatus,'Paid');
    });
    await t.test('Late return tracking remains blocked until admin extends the separate deadline',async()=>{
      const late=await fixture();await request(late);
      assert.equal((await request(late,{role:'admin',body:{action:'approve',amount:100,note:'Return for review',returnRequired:true,returnInstructions:instructions}})).status,200);
      await pool.query(`UPDATE order_refunds SET return_instructions=jsonb_set(return_instructions,'{deadline}',to_jsonb((NOW()-interval '1 hour')::text)) WHERE order_id=$1`,[late.id]);
      assert.equal((await request(late,{body:{action:'return-details',details:'Late drop-off schedule'}})).status,409);
      assert.equal((await request(late,{body:{action:'message',message:'Could you extend the return deadline?'}})).status,200);
      assert.equal((await request(late,{role:'admin',body:{action:'update-return-instructions',returnInstructions:instructions}})).status,200);
      assert.equal((await request(late,{body:{action:'return-details',details:'Agreed farm drop-off tomorrow'}})).status,200);
    });
    await t.test('Payment details correction, version checks, failed transfer and mandatory proof',async()=>{
      const bank=await fixture();await request(bank);
      assert.equal((await paymentDetails(bank,'Bank')).status,409);
      assert.equal((await request(bank,{role:'admin',body:{action:'approve',amount:100,note:'Missing item; no return possible',returnRequired:false}})).status,200);
      assert.equal((await paymentDetails(bank,'Bank')).status,200);
      assert.equal((await verifyDetails(bank,0)).status,409);
      assert.equal((await paymentDetails(bank,'Maya',1)).status,200);
      assert.equal((await verifyDetails(bank,1)).status,409);
      assert.equal((await verifyDetails(bank,2)).status,200);
      assert.equal((await paymentDetails(bank,'GCash',2)).status,409);
      assert.equal((await request(bank,{role:'admin',body:{action:'complete',reference:'NO-PROOF',confirmed:true}})).status,400);
      assert.equal((await request(bank,{role:'admin',body:{action:'payment-failed',note:'Transfer failed, confirmed no money was sent'}})).status,200);
      assert.equal((await paymentDetails(bank,'Bank',2)).status,200);
      assert.equal((await verifyDetails(bank,3)).status,200);
      const result=await request(bank,{role:'admin',body:{action:'complete',reference:'TEST-BANK-001',confirmed:true},proof:true});
      assert.equal(result.status,200);assert.equal(result.data.refund.status,'Completed');
      const proofUrl=base+`/api/orders/${bank.id}/refund/proof`;
      for(const [role,email,expected]of [['admin','admin@example.test',200],['customer','owner@example.test',200],['customer','other@example.test',404],['rider','rider@example.test',403],['staff','staff@example.test',403]]) {
        const proof=await fetch(proofUrl,{headers:{Authorization:'Bearer '+jwt.sign({role,email,userId:1},process.env.JWT_SECRET)}});
        assert.equal(proof.status,expected);
        if(expected===200){assert.match(proof.headers.get('content-type'),/image\/jpeg/);assert.equal(proof.headers.get('cache-control'),'no-store');assert.ok((await proof.arrayBuffer()).byteLength>0);}
      }
      assert.equal((await fetch(proofUrl)).status,401);
      const token=crypto.randomBytes(20).toString('hex');
      await pool.query('UPDATE orders SET driver_access_token=$2 WHERE id=$1',[bank.id,token]);
      const driver=await fetch(base+'/api/driver/orders/'+token);
      assert.equal(driver.status,200);assert.equal((await driver.json()).refund,null);
      const saved=(await pool.query('SELECT stage,payout_details,completed_at FROM order_refunds WHERE order_id=$1',[bank.id])).rows[0];
      await pool.query(await fs.readFile(new URL('../src/db/migrations/024_refund_workflow.sql',import.meta.url),'utf8'));
      const migrated=(await pool.query('SELECT stage,payout_details,completed_at FROM order_refunds WHERE order_id=$1',[bank.id])).rows[0];
      assert.deepEqual(migrated,saved);
      const closed=await request(bank,{body:{action:'message',message:'Closed request mutation'}});assert.equal(closed.status,409);
    });
    await t.test('Photo evidence accepts real images and rejects disguised or unsupported files',async()=>{
      const photoOrder=await fixture();
      const invalid={buffer:Buffer.from('not an image'),type:'image/jpeg',name:'fake.jpg'};
      assert.equal((await request(photoOrder,{photos:[invalid]})).status,400);
      assert.equal((await request(photoOrder,{photos:[{...invalid,type:'text/html',name:'fake.html'}]})).status,400);
      const {default:sharp}=await import('sharp');
      const buffer=await sharp({create:{width:20,height:20,channels:3,background:'#559955'}}).png().toBuffer();
      const result=await request(photoOrder,{photos:[{buffer,type:'image/png',name:'evidence.png'}]});
      assert.equal(result.status,201,JSON.stringify(result));
      const urls=result.data.refund.evidence_urls;
      assert.equal(urls.length,1);
      for (const url of urls) {
        assert.match(url,/^\/uploads\/refund-[0-9a-f-]+\.jpg$/);
        const file=new URL('../uploads/'+url.slice('/uploads/'.length),import.meta.url);
        evidenceFiles.push(file);
        assert.equal((await sharp(await fs.readFile(file)).metadata()).format,'jpeg');
      }
    });
    await t.test('Rejection records its explanation and blocks completion or a second decision',async()=>{
      const rejected=await fixture();
      assert.equal((await request(rejected)).status,201);
      const result=await request(rejected,{role:'admin',body:{action:'reject',note:'Evidence does not support this request'}});
      assert.equal(result.status,200,JSON.stringify(result));
      assert.equal(result.data.refund.status,'Rejected');
      assert.equal(result.data.refund.history.length,2);
      assert.equal(result.data.paymentStatus,'Paid');
      assert.equal((await request(rejected,{role:'admin',body:{action:'complete',reference:'INVALID-REF',confirmed:true}})).status,409);
      assert.equal((await request(rejected,{role:'admin',body:{action:'approve',amount:100,note:'Second decision',returnRequired:false}})).status,409);
    });
    await t.test('Unpaid orders cannot have refunds approved',async()=>{
      const unpaid=await fixture();
      await pool.query("UPDATE orders SET payment_status='Unpaid',cod_status='Remittance Pending' WHERE id=$1",[unpaid.id]);
      assert.equal((await request(unpaid)).status,201);
      const result=await request(unpaid,{role:'admin',body:{action:'approve',amount:100,note:'Attempt refund',returnRequired:false}});
      assert.equal(result.status,409);
      assert.match(result.data.error,/Verify actual payment/);
    });
    const order=await fixture();
    await t.test('Concurrent submissions create exactly one refund request',async()=>{
      const concurrent=await fixture();
      const results=await Promise.all([request(concurrent),request(concurrent)]);
      assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
    });
    await t.test('Only owner can submit and duplicate requests are rejected',async()=>{
      assert.equal((await request(order,{email:'someone@example.test'})).status,404);
      assert.equal((await request(order,{role:'staff'})).status,403);
      const result=await request(order); assert.equal(result.status,201,JSON.stringify(result));
      assert.equal(result.data.refund.status,'Under Review');
      assert.equal((await request(order)).status,409);
      const notifications=(await pool.query("SELECT * FROM admin_notifications WHERE event_type='refund_request' AND order_id=$1",[order.id])).rows;
      assert.equal(notifications.length,1);
    });
    await t.test('Delivery timestamp cannot be reset by later updates',async()=>{
      const row=(await pool.query("UPDATE orders SET delivered_at=NOW()+interval '1 day',updated_at=NOW() WHERE id=$1 RETURNING delivered_at",[order.id])).rows[0];
      assert.equal(+row.delivered_at,+order.delivered_at);
    });
    await t.test('Admin review, return inspection, payment confirmation and duplicate completion',async()=>{
      for (const role of ['customer','staff','rider']) assert.equal((await request(order,{role,adminEndpoint:true,body:{action:'approve',amount:50}})).status,403);
      assert.equal((await request(order,{role:'admin',body:{action:'approve',amount:101,note:'Approved',returnRequired:true}})).status,400);
      let result=await request(order,{role:'admin',body:{action:'approve',amount:50,note:'Partial item refund; delivery retained',returnRequired:true,returnInstructions:instructions}});
      assert.equal(result.status,200,JSON.stringify(result));
      assert.equal(result.data.status,'Delivered'); assert.equal(result.data.paymentStatus,'Refund Pending');
      assert.equal((await request(order,{role:'admin',body:{action:'complete',reference:'REF-001',confirmed:true}})).status,409);
      assert.equal((await request(order,{role:'admin',body:{action:'return-received',note:'Item inspected; damaged'}})).status,200);
      assert.equal((await paymentDetails(order)).status,409);
      assert.equal((await request(order,{role:'admin',body:{action:'inspection-approve',amount:50,note:'Inspected; partial refund includes damaged item only'}})).status,200);
      assert.equal((await paymentDetails(order)).status,200);
      assert.equal((await verifyDetails(order)).status,200);
      assert.equal((await request(order,{role:'admin',body:{action:'complete',reference:'REF-001'}})).status,400);
      result=await request(order,{role:'admin',body:{action:'complete',reference:'REF-001',confirmed:true},proof:true});
      assert.equal(result.status,200); assert.equal(result.data.refund.status,'Completed'); assert.equal(result.data.paymentStatus,'Paid');
      assert.equal(result.data.refund.stage,'Refund Successful');assert.equal(result.data.refund.has_payment_proof,true);
      assert.equal(result.data.refund.payment_proof,undefined);
      assert.equal((await pool.query('SELECT refunded_amount FROM orders WHERE id=$1',[order.id])).rows[0].refunded_amount,'50.00');
      const {netOrderAmount}=await import('../src/utils/reports.js');
      assert.equal(Number((await pool.query(`SELECT ${netOrderAmount} AS net FROM orders o WHERE o.id=$1`,[order.id])).rows[0].net),50);
      assert.equal((await request(order,{role:'admin',body:{action:'complete',reference:'REF-001',confirmed:true}})).status,409);
    });
    await t.test('Expired delivery is rejected; an on-time request remains reviewable after expiry',async()=>{
      const pending=await fixture();
      // Temporarily disable only the delivery trigger to construct an old delivered fixture.
      await pool.query('ALTER TABLE orders DISABLE TRIGGER order_delivery_time');
      const expired=await fixture();
      // The on-time request is already stored; aging delivery must not invalidate review.
      await pool.query('ALTER TABLE orders ENABLE TRIGGER order_delivery_time');
      assert.equal((await request(pending)).status,201);
      await pool.query('ALTER TABLE orders DISABLE TRIGGER order_delivery_time');
      await pool.query("UPDATE orders SET delivered_at=NOW()-interval '25 hours' WHERE id IN ($1,$2)",[expired.id,pending.id]);
      await pool.query('ALTER TABLE orders ENABLE TRIGGER order_delivery_time');
      assert.equal((await request(expired)).status,409);
      assert.equal((await request(pending,{role:'admin',body:{action:'approve',amount:100,note:'Full refund including delivery',returnRequired:false}})).status,200);
      assert.equal((await paymentDetails(pending,'Maya')).status,200);
      assert.equal((await verifyDetails(pending)).status,200);
      const result=await request(pending,{role:'admin',body:{action:'complete',reference:'FULL-REF-001',confirmed:true},proof:true});
      assert.equal(result.status,200); assert.equal(result.data.paymentStatus,'Refunded');
    });
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    for (const file of evidenceFiles) await fs.unlink(file).catch(()=>{});
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  }
});
