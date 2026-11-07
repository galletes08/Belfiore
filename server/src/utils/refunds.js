export const REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;

export function refundDeadline(deliveredAt) {
  if (!deliveredAt) return null;
  const time = new Date(deliveredAt).getTime();
  return Number.isFinite(time) ? new Date(time + REFUND_WINDOW_MS).toISOString() : null;
}

export function canRequestRefund(order, now = Date.now()) {
  const deadline = refundDeadline(order.delivered_at);
  return order.status === 'Delivered' && deadline !== null
    && now >= new Date(order.delivered_at).getTime() && now <= new Date(deadline).getTime();
}

export function refundAmount(value, total) {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(value))) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= Math.round(Number(total) * 100) ? cents / 100 : null;
}
