import OnlinePaymentSummary from './OnlinePaymentSummary';
import { useState } from 'react';
import { apiReviewCancellation } from '../api/client';

export default function CancellationPanel({ order, admin = false, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const review = order.cancellationReview;
  if (!review || admin&&order.status==='Cancelled'&&order.refund?.request_type==='cancellation') return null;
  const active = order.status === 'Cancellation Requested';
  const awaitingReturn = review.stage === 'Awaiting Return';
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const action = event.nativeEvent.submitter?.value;
    setBusy(true); setError('');
    try {
      const updated = await apiReviewCancellation(order.id, {
        action, expectedRequestedAt:review.requestedAt, note:form.get('note'),
        deliveryStopped:form.get('deliveryStopped') === 'on', itemsReceived:form.get('itemsReceived') === 'on',
        restock:form.get('restock') === 'yes'
      });
      onUpdated?.(updated);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section className="my-4 space-y-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950">
    <h3 className="font-semibold">Cancellation: {review.stage === 'Approved' ? 'Approved — order cancelled' : review.stage}</h3>
    {active && <p>{awaitingReturn
      ? 'Waiting for delivery to stop and all items to return before final cancellation and refund review.'
      : review.dispatched ? 'Admin is reviewing the request with the rider or courier. Shipment updates are on hold in the system; physical delivery must be stopped with the courier.'
      : 'Order on hold while the admin reviews your cancellation request.'}</p>}
    {active&&!admin&&order.paymentMethod==='ONLINE'&&order.paymentStatus==='Paid'&&<p role="status">Your cancellation request has been submitted. No additional form is required. Please wait for the cancellation decision and refund update.</p>}
    {review.note && <p className="whitespace-pre-wrap">Admin explanation: {review.note}</p>}
    {review.stage === 'Rejected' && <p>Your cancellation was declined. The order will continue.</p>}
    {admin&&active&&order.paymentMethod==='ONLINE'&&<OnlinePaymentSummary order={order} onUpdated={onUpdated}/>}
    {admin && active && <form onSubmit={submit} className="space-y-3">
      <label className="block">Decision / inspection explanation
        <textarea name="note" required minLength={3} maxLength={1000} className="mt-1 block w-full rounded-lg border bg-white p-2" />
      </label>
      {awaitingReturn && <>
        <label className="flex gap-2"><input name="deliveryStopped" type="checkbox" required />I confirmed delivery has stopped with the rider/courier.</label>
        <label className="flex gap-2"><input name="itemsReceived" type="checkbox" required />All items have physically returned and have been inspected.</label>
        <label className="block">Inventory inspection
          <select name="restock" required defaultValue="" className="mt-1 block w-full rounded-lg border bg-white p-2">
            <option value="" disabled>Select inspection result</option>
            <option value="yes">All items sellable — restore stock once</option>
            <option value="no">Keep all out of stock — reconcile damaged / mixed items separately</option>
          </select>
        </label>
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {awaitingReturn
          ? <button disabled={busy} name="action" value="return-received" className="rounded-lg bg-emerald-800 px-3 py-2 text-white">Confirm return and cancel order</button>
          : <><button disabled={busy} name="action" value="approve" className="rounded-lg bg-emerald-800 px-3 py-2 text-white">{review.dispatched ? 'Approve — await returned items' : 'Approve cancellation'}</button>
            <button disabled={busy} name="action" value="reject" className="rounded-lg border border-red-300 px-3 py-2">Reject and resume order</button></>}
      </div>
    </form>}
  </section>;
}
