// Billing contact information is not proof of ownership of a receiving wallet.
// Never copy billing.phone into refund payout_details automatically.
export function onlinePaymentDetails(payment) {
  const attributes=payment?.attributes;
  if(attributes?.status!=='paid'||typeof payment.id!=='string')return null;
  const text=value=>typeof value==='string'?value.trim().slice(0,200):'';
  return {
    paymentId:payment.id,
    method:text(attributes.source?.type),
    billingName:text(attributes.billing?.name),
    billingPhone:text(attributes.billing?.phone),
  };
}
