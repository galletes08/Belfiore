import {useState} from 'react';
import {apiLoadOnlinePaymentDetails} from '../api/client';

export default function OnlinePaymentSummary({order,onUpdated}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const payment=order.onlinePaymentDetails;
  return <section className="space-y-2 rounded-lg border border-emerald-200 bg-white p-3 text-sm">
    <h4 className="font-semibold">Original online payment for this order</h4>
    <p>Payment reference: {payment?.paymentId||order.paymongoPaymentId||'Not recorded'}</p>
    <p>Payment method: {payment?.method||'Not recorded'}</p>
    <p>Payment billing name: {payment?.billingName||'Not provided'}</p>
    <p>Payment billing contact: {payment?.billingPhone||'Not provided'}</p>
    <p className="text-xs text-slate-600">The billing contact is not a verified receiving account. Confirm the actual refund destination with the customer before sending money.</p>
    <button type="button" disabled={busy} className="underline disabled:opacity-50" onClick={async()=>{
      setBusy(true);setError('');
      try{onUpdated?.(await apiLoadOnlinePaymentDetails(order.id));}catch(err){setError(err.message);}finally{setBusy(false);}
    }}>{busy?'Loading payment details…':'Load original payment details'}</button>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
  </section>;
}
