export function wasDispatched(order) {
  return order.status === 'Out for Delivery' || Boolean(order.driver_accepted_at) ||
    ['In Transit', 'Out for Delivery', 'Delivered'].includes(order.tracking_status);
}

export function canCancelPaidOnlineImmediately(order) {
  return order.payment_method==='ONLINE'&&order.payment_status==='Paid'&&
    ['Pending','Preparing','Cancellation Requested'].includes(order.status)&&
    !order.delivered_at&&!wasDispatched(order)&&!order.cancellation_review?.dispatched&&
    order.cancellation_review?.stage!=='Awaiting Return';
}

export function cancellationDecision(order, body) {
  const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };
  if (order.status !== 'Cancellation Requested') fail('This cancellation request has changed. Refresh the order.');
  const review = order.cancellation_review;
  if (!review?.previousStatus) fail('This older request needs administrator reconciliation before review.');
  if (body.expectedRequestedAt !== review.requestedAt) fail('A newer cancellation request exists. Refresh the order.');
  const note = String(body.note || '').trim();
  if (note.length < 3 || note.length > 1000) fail('Enter a decision explanation (3 to 1000 characters).');
  if (body.action === 'reject' && review.stage === 'Under Review') {
    return { ...review, stage: 'Rejected', note, status: review.previousStatus };
  }
  if (body.action === 'approve' && review.stage === 'Under Review') {
    return { ...review, stage: review.dispatched ? 'Awaiting Return' : 'Approved', note };
  }
  if (body.action === 'return-received' && review.stage === 'Awaiting Return') {
    if (body.deliveryStopped !== true || body.itemsReceived !== true || typeof body.restock !== 'boolean') {
      fail('Confirm delivery stopped, all items received and the inventory inspection result.');
    }
    return { ...review, stage: 'Approved', note, restock: body.restock };
  }
  fail('This action is unavailable at the current cancellation stage.');
}
