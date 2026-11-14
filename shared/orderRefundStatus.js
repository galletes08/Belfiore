// Delivery/cancellation history remains intact; show the current refund state prominently.
export function orderDisplayStatus(order){
  const base=order.status||'Pending',refund=order.refund;
  if(!refund)return order.paymentStatus==='Refunded'?'Refunded':base==='Cancelled'&&order.paymentStatus==='Refund Pending'?'Refund Pending':base;
  if(refund.status==='Completed')return Number(order.totalAmount)>0&&Math.round(Number(refund.amount)*100)>=Math.round(Number(order.totalAmount)*100)?'Refunded':'Partially Refunded';
  if(refund.status==='Rejected')return `${base} · Refund Rejected`;
  if(refund.stage==='Awaiting Return'||refund.stage==='Return Received'||refund.stage==='Refund Processing')return refund.stage;
  if(refund.status==='Under Review')return refund.request_type==='cancellation'?'Refund Pending':'Return / Refund Requested';
  return 'Refund Pending';
}
