// Delivery already performed is not refundable. Cancellation before receipt
// continues to use the full paid total unless receipt is explicitly confirmed.
export function refundLimit(order, shippingRetained = false) {
  const total = Number(order.totalAmount ?? order.total_amount);
  const shipping = Number(order.shippingFee ?? order.shipping_fee ?? 0);
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(shipping) || shipping < 0 || shipping > total) return null;
  return Math.round((total - (shippingRetained ? shipping : 0)) * 100) / 100;
}
