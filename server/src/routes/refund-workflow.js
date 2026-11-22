import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {pool} from '../config/db.js';
import {verifyRequestToken} from '../utils/auth.js';
import {refundAmount} from '../utils/refunds.js';
import {refundLimit} from '../../../shared/refundPolicy.js';
import {workflowError as fail,requiredText,returnInstructions,payoutDetails} from '../utils/refundWorkflow.js';

export function createRefundWorkflowRouter({ensureOrders,fetchOrder,upload}) {
  const router=Router();
  const auth=roles=>(req,res,next)=>{
    try {
      req.refundUser=verifyRequestToken(req);
      if(!roles.includes(req.refundUser.role)) return res.status(403).json({error:'Refund access denied'});
      res.set('Cache-Control','no-store');next();
    } catch(error) {res.status(error.status||401).json({error:error.message});}
  };
  const owner=(order,user)=>user.role==='admin'||Boolean(user.email&&String(order.gmail).toLowerCase()===user.email.toLowerCase());

  router.get('/api/orders/:id/refund/messages/attachments/:attachmentId',auth(['customer','admin']),async(req,res)=>{
    try {
      await ensureOrders();
      const id=Number(req.params.id),attachmentId=req.params.attachmentId;
      if(!Number.isSafeInteger(id)||id<=0||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attachmentId))fail('Invalid attachment');
      const row=(await pool.query('SELECT o.gmail,a.image_data FROM refund_message_images a JOIN orders o ON o.id=a.order_id WHERE a.order_id=$1 AND a.id=$2',[id,attachmentId])).rows[0];
      if(!row||!owner(row,req.refundUser))fail('Attachment not found',404);
      res.type('image/jpeg').set('X-Content-Type-Options','nosniff').send(row.image_data);
    }catch(error){res.status(error.status||503).json({error:error.status?error.message:'Unable to load attachment.'});}
  });

  router.get('/api/customer/refund-notifications',auth(['customer']),async(req,res)=>{
    try {
      await ensureOrders();
      const email=req.refundUser.email||'';
      const counts=(await pool.query(`SELECT COUNT(*)::int AS unread FROM customer_refund_notifications n JOIN orders o ON o.id=n.order_id WHERE LOWER(o.gmail)=LOWER($1) AND n.read_at IS NULL`,[email])).rows[0];
      const rows=(await pool.query(`SELECT n.id::text,n.order_id::int AS "orderId",n.created_at AS "createdAt",n.read_at AS "readAt" FROM customer_refund_notifications n JOIN orders o ON o.id=n.order_id
        WHERE LOWER(o.gmail)=LOWER($1) ORDER BY (n.read_at IS NULL) DESC,n.id DESC LIMIT 50`,[email])).rows;
      res.json({unread:counts.unread,notifications:rows});
    }catch{res.status(503).json({error:'Unable to load refund notifications.'});}
  });

  router.post('/api/orders/:id/refund/messages/read',auth(['customer']),async(req,res)=>{
    try {
      await ensureOrders();
      const id=Number(req.params.id),messageId=req.body?.messageId;
      if(!Number.isSafeInteger(id)||id<=0||typeof messageId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId))fail('Invalid message');
      const result=await pool.query(`UPDATE customer_refund_notifications n SET read_at=COALESCE(n.read_at,clock_timestamp())
        FROM orders o WHERE n.order_id=o.id AND o.id=$1 AND LOWER(o.gmail)=LOWER($2)
        AND n.id<=(SELECT target.id FROM customer_refund_notifications target WHERE target.order_id=o.id AND target.message_id=$3::uuid)
        RETURNING n.id`,[id,req.refundUser.email||'',messageId]);
      if(!result.rows.length)fail('Message not found',404);
      res.json({ok:true});
    }catch(error){res.status(error.status||503).json({error:error.status?error.message:'Unable to mark messages read.'});}
  });

  router.get('/api/orders/:id/refund/proof',auth(['customer','admin']),async(req,res)=>{
    try {
      await ensureOrders();
      const id=Number(req.params.id);
      if(!Number.isSafeInteger(id)||id<=0)fail('Invalid order id');
      const row=(await pool.query(`SELECT o.gmail,f.payment_proof FROM orders o JOIN order_refunds f ON f.order_id=o.id WHERE o.id=$1`,[id])).rows[0];
      if(!row||!owner(row,req.refundUser)||!row.payment_proof)fail('Payment proof not found',404);
      res.type('image/jpeg').set('X-Content-Type-Options','nosniff').send(row.payment_proof);
    }catch(error){res.status(error.status||500).json({error:error.status?error.message:'Unable to load proof.'});}
  });

  async function update(req,res) {
    let client;
    try {
      await ensureOrders();
      const id=Number(req.params.id);
      if(!Number.isSafeInteger(id)||id<=0)fail('Invalid order id');
      client=await pool.connect();await client.query('BEGIN');
      const order=(await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!order||!owner(order,req.refundUser))fail('Refund not found',404);
      const refund=(await client.query('SELECT * FROM order_refunds WHERE order_id=$1 FOR UPDATE',[id])).rows[0];
      if(!refund)fail('Refund not found',404);
      if(['Completed','Rejected'].includes(refund.status))fail('This refund is already closed.',409);
      const admin=req.refundUser.role==='admin';
      const action=req.body?.action;
      const body=req.body||{};
      const photos=req.files?.photos||[];
      const proofFile=req.files?.proof?.[0];
      if(action==='message'&&proofFile)fail('Use the photos field for chat attachments.');
      if(action!=='message'&&photos.length)fail('Chat photos can only be uploaded with a message.');
      if(action!=='complete'&&proofFile)fail('Payment proof can only be uploaded with refund completion.');
      const at=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
      const actor=admin?`Admin #${req.refundUser.userId||req.refundUser.email}`:'Customer';
      await client.query("SELECT set_config('delivery.actor',$1,true)",[actor]);
      const stage=refund.stage;
      let event,note='';
      const need=(allowed)=>{if(!allowed.includes(stage))fail('This action is not available at the current refund stage.',409);};
      const requireAdmin=()=>{if(!admin)fail('Admin access only',403);};
      const setStage=async(next)=>{event=next;await client.query('UPDATE order_refunds SET stage=$2 WHERE order_id=$1',[id,next]);};
      if(action==='message') {
        if(body.message!==undefined&&typeof body.message!=='string')fail('Invalid message.');
        note=(body.message||'').trim();
        if(note.length>2000||(!note&&!photos.length))fail('Send a message or attach a picture (text up to 2000 characters).');
        if(refund.messages.length>=500)fail('Message limit reached. Please contact support.',409);
        event='Message sent';
        const messageId=randomUUID();
        const attachments=[];
        for(const photo of photos){
          let image;
          try{image=await sharp(photo.buffer,{limitInputPixels:25000000}).rotate().resize({width:1600,withoutEnlargement:true}).jpeg().toBuffer();}
          catch{fail('Upload a valid JPG, PNG or WEBP picture.');}
          const attachmentId=randomUUID();
          await client.query('INSERT INTO refund_message_images(id,order_id,message_id,image_data) VALUES($1,$2,$3,$4)',[attachmentId,id,messageId,image]);
          attachments.push({id:attachmentId});
        }
        await client.query('UPDATE order_refunds SET messages=messages || $2::jsonb WHERE order_id=$1',
          [id,JSON.stringify([{id:messageId,sender:admin?'Admin':'Customer',text:note,at,...(attachments.length?{attachments}:{})}])]);
        if(admin)await client.query('INSERT INTO customer_refund_notifications(order_id,message_id,created_at) VALUES($1,$2,$3)',[id,messageId,at]);
        // Keep conversation text in the thread, rather than duplicating it in audit history.
        note='';
      } else if(action==='return-details') {
        if(admin)fail('Customer access only',403);
        need(['Awaiting Return']);
        const instructions=refund.return_instructions;
        if(!instructions)fail('Ask the administrator for return instructions first.',409);
        if(+at>Date.parse(instructions.deadline))fail('The return deadline has passed. Message the admin to arrange next steps.',409);
        const details=requiredText(body.details,'Courier/tracking or drop-off details',3,1000);
        await client.query('UPDATE order_refunds SET return_shipment=$2 WHERE order_id=$1',[id,{details,at}]);
        event='Return details submitted';
      } else if(action==='payout-details') {
        if(admin)fail('Customer access only',403);
        need(refund.request_type==='cancellation'?['Under Review','Awaiting Payment Details','Payment Details Submitted']:['Awaiting Payment Details','Payment Details Submitted']);
        const details=payoutDetails(body);
        if(body.confirmed!==true)fail('Confirm that your account details are correct.');
        if(Number(body.expectedVersion)!==refund.payout_version)fail('Account details changed. Refresh before saving.',409);
        await client.query('UPDATE order_refunds SET payout_details=$2,payout_version=payout_version+1,verified_payout_version=NULL WHERE order_id=$1',[id,details]);
        if(stage==='Under Review')event='Receiving account submitted';
        else await setStage('Payment Details Submitted');
      } else {
        requireAdmin();
        if(action==='cancellation-account') {
          if(refund.request_type!=='cancellation')fail('This action is only available for cancellation refunds.',409);
          need(['Under Review','Awaiting Payment Details','Payment Details Submitted']);
          if(body.confirmed!==true)fail('Confirm the receiving account with the customer before recording it.');
          if(Number(body.expectedVersion)!==refund.payout_version)fail('Account details changed. Refresh before saving.',409);
          const details=payoutDetails(body);
          await client.query('UPDATE order_refunds SET payout_details=$2,payout_version=payout_version+1,verified_payout_version=NULL WHERE order_id=$1',[id,details]);
          if(stage==='Under Review')event='Receiving account confirmed by admin';
          else await setStage('Payment Details Submitted');
        } else if(action==='complete-cancellation') {
          if(refund.request_type!=='cancellation')fail('This action is only available for cancellation refunds.',409);
          need(['Under Review','Awaiting Payment Details','Payment Details Submitted','Refund Processing']);
          if(order.status!=='Cancelled'||order.payment_status!=='Refund Pending')fail('Refresh this cancellation refund before confirming payment.',409);
          if(Number(body.payoutVersion)!==refund.payout_version)fail('Refund details changed. Refresh before confirming the refund.',409);
          if(body.confirmed!==true)fail('Confirm that payment, amount and successful refund transfer were verified.');
          const shippingRetained=refund.shipping_fee_retained||Boolean(order.delivered_at);
          const limit=refundLimit(order,shippingRetained);
          const amount=limit===null?null:refundAmount(body.amount,limit);
          if(amount===null)fail('Enter a positive refund amount within the refundable total.');
          if(refund.amount&&Number(refund.amount)!==amount)fail('Use the approved refund amount.',409);
          const reference=requiredText(body.reference,'Transaction reference',3,200);
          await client.query(`UPDATE order_refunds SET status='Completed',stage='Refund Successful',amount=$2,reference=$3,
            reviewed_by=COALESCE(reviewed_by,$4),reviewed_at=COALESCE(reviewed_at,$5),completed_by=$4,completed_at=$5,
            verified_payout_version=CASE WHEN payout_details IS NOT NULL THEN payout_version ELSE NULL END,return_required=FALSE,shipping_fee_retained=$6 WHERE order_id=$1`,[id,amount,reference,actor,at,shippingRetained]);
          await client.query("UPDATE orders SET refunded_amount=$2,payment_status=CASE WHEN $2::numeric=total_amount THEN 'Refunded' ELSE 'Paid' END WHERE id=$1",[id,amount]);
          event='Refund Successful';
          note='Admin verified the payment, refund amount and successful refund transfer. Reference: '+reference;
        } else if(action==='approve'||action==='reject') {
          need(['Under Review']);
          const cancellation=refund.request_type==='cancellation';
          note=requiredText(body.note,'Decision explanation');
          if(action==='reject') {
            if(cancellation)fail('This cancelled paid order needs payment reconciliation. Message the customer instead of dismissing the refund obligation.',409);
            await client.query("UPDATE order_refunds SET status='Rejected',decision_reason=$2,reviewed_by=$3,reviewed_at=$4 WHERE order_id=$1",[id,note,actor,at]);
            await setStage('Rejected');
          } else {
            if(cancellation){
              if(order.status!=='Cancelled'||order.payment_status!=='Refund Pending')fail('Refresh this cancellation refund before reviewing payment.',409);
              if(body.paymentVerified!==true)fail('Confirm that you verified the actual payment and refundable amount.');
              if(body.returnRequired!==false)fail('Cancelled orders do not require an item return.');
            }else if(order.payment_status!=='Paid')fail('Verify actual payment collection before approving a refund.',409);
            const shippingRetained=Boolean(order.delivered_at)||order.status==='Delivered'||!cancellation||body.itemReceived===true;
            const limit=refundLimit(order,shippingRetained);
            const amount=limit===null?null:refundAmount(body.amount,limit);
            if(amount===null)fail('Refund amount must be positive and cannot exceed the refundable total. Shipping is excluded after item receipt.');
            await client.query('UPDATE order_refunds SET shipping_fee_retained=$2 WHERE order_id=$1',[id,shippingRetained]);
            if(typeof body.returnRequired!=='boolean')fail('Specify whether a return is required.');
            const instructions=body.returnRequired?returnInstructions(body.returnInstructions,at):null;
            await client.query(`UPDATE order_refunds SET status='Refund Pending',amount=$2,decision_reason=$3,reviewed_by=$4,reviewed_at=$5,return_required=$6,return_instructions=$7 WHERE order_id=$1`,[id,amount,note,actor,at,body.returnRequired,instructions]);
            await client.query("UPDATE orders SET payment_status='Refund Pending' WHERE id=$1",[id]);
            await setStage(body.returnRequired?'Awaiting Return':cancellation&&refund.payout_details?'Payment Details Submitted':'Awaiting Payment Details');
          }
        } else if(action==='update-return-instructions') {
          need(['Awaiting Return']);
          const instructions=returnInstructions(body.returnInstructions,at);
          await client.query('UPDATE order_refunds SET return_instructions=$2 WHERE order_id=$1',[id,instructions]);
          event='Return instructions updated';
        } else if(action==='return-received') {
          need(['Awaiting Return']);
          note=requiredText(body.note,'Receipt notes');
          await client.query('UPDATE order_refunds SET physically_received_at=$2 WHERE order_id=$1',[id,at]);
          await setStage('Return Received');
        } else if(action==='inspection-approve'||action==='inspection-reject') {
          need(['Return Received']);
          note=requiredText(body.note,'Inspection findings');
          if(action==='inspection-reject') {
            note+=' Next steps for the returned item: '+requiredText(body.nextSteps,'Returned item next steps');
            await client.query("UPDATE order_refunds SET status='Rejected',decision_reason=$2 WHERE order_id=$1",[id,note]);
            await client.query("UPDATE orders SET payment_status='Paid' WHERE id=$1",[id]);
            await setStage('Rejected');
          } else {
            const limit=refundLimit(order,refund.shipping_fee_retained||Boolean(order.delivered_at)||order.status==='Delivered');
            const amount=limit===null?null:refundAmount(body.amount,limit);
            if(amount===null)fail('Enter a valid final refund amount.');
            await client.query('UPDATE order_refunds SET return_received_at=$2,amount=$3,decision_reason=$4 WHERE order_id=$1',[id,at,amount,note]);
            await setStage('Awaiting Payment Details');
          }
        } else if(action==='verify-details') {
          need(['Payment Details Submitted']);
          if(!refund.payout_details||Number(body.payoutVersion)!==refund.payout_version||body.confirmed!==true)fail('Review and confirm the current customer payment details.',409);
          await client.query('UPDATE order_refunds SET verified_payout_version=payout_version WHERE order_id=$1',[id]);
          await setStage('Refund Processing');
        } else if(action==='payment-failed') {
          need(['Refund Processing']);
          note=requiredText(body.note,'Payment issue and verification notes');
          await client.query('UPDATE order_refunds SET verified_payout_version=NULL WHERE order_id=$1',[id]);
          await setStage('Payment Details Submitted');
        } else if(action==='complete') {
          need(['Refund Processing']);
          if(!refund.payout_details||refund.verified_payout_version!==refund.payout_version)fail('Verify the customer payment details first.',409);
          const reference=requiredText(body.reference,'Transaction reference',3,200);
          if(body.confirmed!==true&&body.confirmed!=='true')fail('Confirm successful refund payment.');
          if(!proofFile)fail('Upload proof of the successful refund payment.');
          let proof;
          try {proof=await sharp(proofFile.buffer,{limitInputPixels:25000000}).rotate().resize({width:1600,withoutEnlargement:true}).jpeg().toBuffer();}
          catch{fail('Upload a valid payment proof image.');}
          await client.query("UPDATE order_refunds SET status='Completed',reference=$2,completed_by=$3,completed_at=$4,payment_proof=$5 WHERE order_id=$1",[id,reference,actor,at,proof]);
          await client.query("UPDATE orders SET refunded_amount=$2,payment_status=CASE WHEN $2::numeric=total_amount THEN 'Refunded' ELSE 'Paid' END WHERE id=$1",[id,refund.amount]);
          await setStage('Refund Successful');
        } else fail('Invalid refund action');
      }
      await client.query('UPDATE order_refunds SET history=history || $2::jsonb WHERE order_id=$1',[id,JSON.stringify([{status:event,actor,at,note}])]);
      await client.query('UPDATE orders SET updated_at=NOW() WHERE id=$1',[id]);
      if(!admin)await client.query(`INSERT INTO admin_notifications(event_key,event_type,order_id,title,message) VALUES($1,'refund_update',$2,'Refund Update',$3)`,
        [randomUUID(),id,`Order ORD-${String(id).padStart(3,'0')}: ${event}.`]);
      const result=await fetchOrder(id,{queryClient:client,includeDriverAccessToken:admin});
      await client.query('COMMIT');res.json(result);
    }catch(error){
      if(client)await client.query('ROLLBACK').catch(()=>{});
      res.status(error.status||500).json({error:error.status?error.message:'Unable to update refund. Please retry.'});
    }finally{client?.release();}
  }
  const attachmentsUpload=(req,res,next)=>upload.fields([{name:'photos',maxCount:3},{name:'proof',maxCount:1}])(req,res,error=>error?res.status(400).json({error:error.message}):next());
  router.post('/api/orders/:id/refund/actions',auth(['customer']),attachmentsUpload,update);
  router.post('/api/admin/orders/:id/refund',auth(['admin']),(req,res,next)=>{
    attachmentsUpload(req,res,next);
  },update);
  return router;
}
