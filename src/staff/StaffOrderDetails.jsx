import {useState} from 'react';
import OrderDetailsDrawer from '../admin/OrderDetailsDrawer';
import StaffOrderActions from './StaffOrderActions';
import StaffOrderStatus from './StaffOrderStatus';

export default function StaffOrderDetails({order,refresh,onError,onClose,initialTab='Overview'}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const reportError=message=>{setError(message);onError?.(message);};
 return <OrderDetailsDrawer order={order} initialTab={initialTab} onClose={onClose} busy={busy} error={error} allowDeliveryHistory={false} overviewContent={
  <>{order.status==='Cancellation Requested'&&<div role="status" className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900"><p className="font-semibold">Customer requested cancellation</p><p className="mt-1">{order.cancelReason||'Cancellation awaiting review.'}</p><p className="mt-2">Order on hold. The administrator must approve or reject this request before fulfillment can continue.</p></div>}<StaffOrderActions key={order.id+':'+order.updated_at} order={order} refresh={refresh} onError={reportError} onBusyChange={setBusy}/></>
 }><StaffOrderStatus key={order.id+':'+order.assignment_version} order={order} refresh={refresh} onError={reportError} onBusyChange={setBusy}/></OrderDetailsDrawer>;
}
