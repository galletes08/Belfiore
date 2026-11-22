import test from 'node:test';
import assert from 'node:assert/strict';
import {wasDispatched,cancellationDecision,canCancelPaidOnlineImmediately} from '../src/utils/cancellation.js';

const order={status:'Cancellation Requested',cancellation_review:{stage:'Under Review',previousStatus:'Preparing',previousTrackingStatus:'Packed',requestedAt:'request-1',dispatched:false}};
const body={action:'approve',note:'Reviewed with warehouse',expectedRequestedAt:'request-1'};
test('Cancellation review preserves prior state and requires shipment return before approval',()=>{
  assert.equal(cancellationDecision(order,body).stage,'Approved');
  const shipped={...order,cancellation_review:{...order.cancellation_review,dispatched:true,previousStatus:'Out for Delivery'}};
  const approved=cancellationDecision(shipped,body);
  assert.equal(approved.stage,'Awaiting Return');
  const waiting={...shipped,cancellation_review:approved};
  assert.throws(()=>cancellationDecision(waiting,{...body,action:'return-received'}));
  const received=cancellationDecision(waiting,{...body,action:'return-received',itemsReceived:true,deliveryStopped:true,restock:false});
  assert.equal(received.stage,'Approved');assert.equal(received.restock,false);
  assert.equal(cancellationDecision(shipped,{...body,action:'reject'}).status,'Out for Delivery');
  assert.throws(()=>cancellationDecision(waiting,{...body,action:'reject'}));
});
test('Stale or closed cancellation actions cannot change the order',()=>{
  for(const value of [{...order,status:'Cancelled'},{...order,cancellation_review:null}])assert.throws(()=>cancellationDecision(value,body));
  assert.throws(()=>cancellationDecision(order,{...body,expectedRequestedAt:'older-request'}));
  assert.throws(()=>cancellationDecision(order,{...body,note:''}));
  for(const value of [{status:'Out for Delivery'},{driver_accepted_at:'2026-11-14'},{tracking_status:'In Transit'}])assert.equal(wasDispatched(value),true);
  assert.equal(wasDispatched({status:'Preparing',tracking_status:'Packed'}),false);
});

test('Only unshipped paid online orders bypass cancellation review',()=>{
  const paid={payment_method:'ONLINE',payment_status:'Paid',status:'Pending'};
  for(const status of ['Pending','Preparing','Cancellation Requested'])assert.equal(canCancelPaidOnlineImmediately({...paid,status}),true);
  for(const override of [{payment_method:'COD'},{payment_status:'Pending'},{status:'Delivered'},{status:'Cancelled'},{status:'Out for Delivery'},{driver_accepted_at:'2026-11-21'},{tracking_status:'In Transit'},{delivered_at:'2026-11-21'},{cancellation_review:{dispatched:true}},{cancellation_review:{stage:'Awaiting Return'}}])assert.equal(canCancelPaidOnlineImmediately({...paid,...override}),false);
});
