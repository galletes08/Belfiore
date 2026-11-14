import RefundChatDock from '../RefundChatDock';

export function isReturnRefundOrder(order) {
  return Boolean(order.refund) || order.status==='Delivered'
    || ['Refund Pending','Refunded'].includes(order.paymentStatus)
    || ['Cancellation Requested','Refunded','Returned'].includes(order.status);
}

export default function OrderReturnRefund({order,onUpdated,openRequestKey}) {
  return <RefundChatDock order={order} onUpdated={onUpdated} openRequestKey={openRequestKey}/>;
}
