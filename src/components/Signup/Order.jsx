import {createPortal} from 'react-dom';
import {OPERATIONS_EVENT,OPERATIONS_STORAGE_KEY} from '../../utils/operationsSync';
import OrderReturnRefund,{isReturnRefundOrder} from './OrderReturnRefund';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleCheckBig, Clock3, MapPinned, Package, ReceiptText, Search, Truck, X } from 'lucide-react';
import { apiCancelCustomerOrder, apiCustomerOrders, apiLogisticsUpdates, apiVerifyOnlinePayment, clearCustomerToken, getImageUrl } from '../../api/client';
import TrackingMap from '../TrackingMap';
import CancellationPanel from '../CancellationPanel';
import { getStoredOrderIds } from '../../utils/customerOrders';
import AccountSidebar from './AccountSidebar';
import { printInvoice } from '../../utils/invoice';
import { canShowCustomerInvoice } from '../../utils/orderDisplay';
import {orderDisplayStatus} from '../../../shared/orderRefundStatus';

const statusConfig = {
  Pending: { label: 'Pending', badgeClass: 'bg-amber-100 text-amber-800 ring-amber-200' },
  Preparing: { label: 'Preparing', badgeClass: 'bg-sky-100 text-sky-800 ring-sky-200' },
  'Cancellation Requested': { label: 'Cancellation Requested', badgeClass: 'bg-orange-100 text-orange-800 ring-orange-200' },
  'Out for Delivery': { label: 'Out for Delivery', badgeClass: 'bg-violet-100 text-violet-800 ring-violet-200' },
  Delivered: { label: 'Delivered', badgeClass: 'bg-emerald-100 text-emerald-800 ring-emerald-200' },
  Cancelled: { label: 'Cancelled', badgeClass: 'bg-rose-100 text-rose-700 ring-rose-200' },
};



const paymentConfig = {
  Pending: 'bg-amber-100 text-amber-800 ring-amber-200',
  Paid: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  Unpaid: 'bg-stone-100 text-stone-700 ring-stone-200',
  Failed: 'bg-rose-100 text-rose-700 ring-rose-200',
  Refunded: 'bg-orange-100 text-orange-800 ring-orange-200',
  'Refund Pending': 'bg-orange-100 text-orange-800 ring-orange-200',
};

const cancellationReasons = [
  'Changed my mind',
  'Ordered by mistake',
  'Need to change the items or address',
  'Delivery is taking too long',
  'Other',
];

const purchaseTabs = [
  { id: 'all', label: 'All' }, { id: 'to-pay', label: 'To Pay' }, { id: 'to-ship', label: 'To Ship' }, { id: 'to-receive', label: 'To Receive' }, { id: 'completed', label: 'Completed' }, { id: 'refund', label: 'Return / Refund' }, { id: 'cancelled', label: 'Cancelled' },
];
function matchesPurchaseStatus(order, tab) {
  if (tab === 'all') return true;
  const orderStatus = order.status || 'Pending'; const paymentStatus = order.paymentStatus || 'Pending'; const trackingStatus = order.trackingStatus || 'Pending';
  if (tab === 'to-pay') return ['Pending', 'Unpaid', 'Failed'].includes(paymentStatus) && !['Cancelled', 'Cancellation Requested'].includes(orderStatus);
  if (tab === 'to-ship') return ['Pending', 'Preparing'].includes(orderStatus) && ['Paid', 'Pending'].includes(paymentStatus);
  if (tab === 'to-receive') return ['Packed', 'In Transit', 'Out for Delivery'].includes(trackingStatus) || orderStatus === 'Out for Delivery';
  if (tab === 'completed') return orderStatus === 'Delivered';
  if (tab === 'refund') return isReturnRefundOrder(order);
  return orderStatus === 'Cancelled';
}
function formatPhp(amount) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}



function paymentBadgeClass(value) {
  return paymentConfig[value] || 'bg-stone-100 text-stone-700 ring-stone-200';
}



function isLogisticsOrder(order) {
  return order?.deliveryMode === 'logistics';
}

function getOrderCode(order) {
  return order?.orderCode || `ORD-${String(order?.id || 0).padStart(3, '0')}`;
}

function getTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function compareNewestOrders(a, b) {
  const createdDifference = getTimestamp(b.createdAt) - getTimestamp(a.createdAt);
  if (createdDifference !== 0) return createdDifference;
  return (Number(b.id) || 0) - (Number(a.id) || 0);
}

function buildDriverNote(order) {
  if (order.status==='Delivered') return 'Delivery completed. Recorded locations are historical, not live tracking.';
  if (order.status==='Cancelled') return 'Delivery cancelled; live tracking is inactive.';
  if (isLogisticsOrder(order)) {
    return 'This order is tracked through logistics status updates only.';
  }
  if (!order.courierName) return 'Waiting for admin to assign a rider.';
  if (!order.driverAcceptedAt) return `${order.courierName} has been assigned and is waiting to accept the order.`;
  if (!order.driverLatitude || !order.driverLongitude) return `${order.courierName} accepted the order and has not shared a live location yet.`;
  return `${order.courierName} is sharing a live location on the map.`;
}

function resolveItemImage(item) {
  return getImageUrl(item.imageUrl);
}

function createInvoiceNumber(order) {
  const orderDate = new Date(order.createdAt);
  const year = Number.isNaN(orderDate.getTime()) ? new Date().getFullYear() : orderDate.getFullYear();
  return `INV-${year}-${String(order.id).padStart(5, '0')}`;
}

function LogisticsUpdatesPanel({ order, logisticsData }) {
  if (!order.trackingCode) {
    return (
      <div className="rounded-2xl border border-dashed border-[#cbd5c6] bg-white/80 px-4 py-5 text-sm leading-6 text-[#5e6f65]">
        <p className="font-semibold text-[#173d2b]">Waiting for tracking number</p>
        <p className="mt-2">Carrier updates will appear here once the courier tracking code is assigned.</p>
      </div>
    );
  }

  if (logisticsData?.status === 'error') {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-5 text-sm leading-6 text-rose-700">
        {logisticsData.error || 'Carrier updates are not available right now.'}
      </div>
    );
  }

  if (logisticsData?.status === 'success') {
    const updates = Array.isArray(logisticsData.data?.updates) ? logisticsData.data.updates : [];

    if (!updates.length) {
      return (
        <div className="rounded-2xl border border-dashed border-[#cbd5c6] bg-white/80 px-4 py-5 text-sm leading-6 text-[#5e6f65]">
          Awaiting carrier updates for this tracking number.
        </div>
      );
    }

    return (
      <ol className="space-y-3">
        {updates.slice(0, 8).map((update, index) => (
          <li
            key={update.id || `${update.status}-${update.happenedAt}-${index}`}
            className="relative rounded-2xl border border-[#e6ece2] bg-white px-4 py-3 pl-8 shadow-sm"
          >
            <span className="absolute left-4 top-5 h-2.5 w-2.5 rounded-full bg-emerald-600" />
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <p className="text-sm font-semibold text-[#173d2b]">{update.status || 'Carrier update'}</p>
              <p className="text-xs text-[#6c786f]">{formatDate(update.happenedAt)}</p>
            </div>
            {update.description ? <p className="mt-2 text-sm leading-6 text-[#37483f]">{update.description}</p> : null}
            {update.location ? <p className="mt-1 text-xs text-[#6c786f]">{update.location}</p> : null}
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div className="rounded-2xl border border-dashed border-[#cbd5c6] bg-white/80 px-4 py-5 text-sm leading-6 text-[#5e6f65]">
      Loading carrier updates...
    </div>
  );
}

function DetailField({ label, children }) {
  return (
    <div>
      <p className="font-['Montserrat'] text-[0.68rem] font-semibold uppercase tracking-[0.24em] text-[#6c786f]">{label}</p>
      <div className="mt-2 text-sm leading-6 text-[#24372d]">{children}</div>
    </div>
  );
}

function TrackingSummaryCard({ icon, label, value, tone = 'emerald' }) {
  const toneClass = tone === 'sky' ? 'border-sky-100 text-sky-700' : 'border-emerald-100 text-emerald-700';

  return (
    <article className={`rounded-2xl border bg-white p-3 ${toneClass}`}>
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em]">
        {icon}
        {label}
      </p>
      <p className="mt-2 break-words text-sm font-medium leading-6 text-[#173d2b]">{value}</p>
    </article>
  );
}

export default function Order() {
  const location = useLocation();
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [logisticsUpdatesByOrder, setLogisticsUpdatesByOrder] = useState({});
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [orderToCancel, setOrderToCancel] = useState(null);
  const [cancelReason, setCancelReason] = useState(cancellationReasons[0]);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [proofImageUrl, setProofImageUrl] = useState('');
  useEffect(()=>{
    if(!orderToCancel)return;
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=previousOverflow;};
  },[orderToCancel]);

  const orderIds = useMemo(() => getStoredOrderIds(), []);
  const orderedOrders = useMemo(() => [...orders].sort(compareNewestOrders), [orders]);
  const filteredOrders = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return orderedOrders.filter((order) => {
      if (!matchesPurchaseStatus(order, activeTab)) return false;
      if (!query) return true;
      const items = Array.isArray(order.items) ? order.items : [];
      return [getOrderCode(order), order.customerName, ...items.map((item) => item.productName)].filter(Boolean).join(' ').toLowerCase().includes(query);
    });
  }, [activeTab, orderedOrders, searchTerm]);
  const paymongoParams = new URLSearchParams(location.search);
  const paymongoStatus = paymongoParams.get('paymongo');
  const paymongoOrderId = Number(paymongoParams.get('orderId'));
  const [expandedOrder,setExpandedOrder]=useState(()=>{const id=Number(new URLSearchParams(location.search).get('orderId'));return Number.isSafeInteger(id)&&id>0?id:null;});
  const [mapOrder,setMapOrder]=useState(null);
  const [paymentVerification, setPaymentVerification] = useState('idle');
  useEffect(()=>{
    if(new URLSearchParams(location.search).get('refundChat')==='1'){setActiveTab('refund');setSearchTerm('');}
  },[location.search]);

  useEffect(() => {
    if (paymongoStatus !== 'success' || !Number.isInteger(paymongoOrderId) || paymongoOrderId <= 0) {
      return undefined;
    }

    let isMounted = true;
    setPaymentVerification('checking');

    apiVerifyOnlinePayment(paymongoOrderId)
      .then((result) => {
        if (!isMounted) return;
        const isPaid = result.paymentStatus === 'Paid';
        setPaymentVerification(isPaid ? 'paid' : result.paymentStatus === 'Refund Pending' ? 'refund' : 'pending');
        if (isPaid) {
          setOrders((current) =>
            current.map((order) => (order.id === paymongoOrderId ? { ...order, paymentStatus: 'Paid' } : order))
          );
        }
      })
      .catch(() => {
        if (isMounted) setPaymentVerification('error');
      });

    return () => {
      isMounted = false;
    };
  }, [paymongoOrderId, paymongoStatus]);

  useEffect(() => {
    if (paymongoStatus !== 'cancel' || !Number.isInteger(paymongoOrderId) || paymongoOrderId <= 0) return;
    let mounted = true;
    apiCancelCustomerOrder(paymongoOrderId, 'Customer cancelled PayMongo checkout')
      .then(order => { if (mounted) setOrders(current => current.map(item => item.id === order.id ? order : item)); })
      .catch(err => { if (mounted) setError(err.message); });
    return () => { mounted = false; };
  }, [paymongoOrderId, paymongoStatus]);

  useEffect(() => {
    let isMounted = true;

    let loadingOrders=false;
    async function loadOrders() {
      if(loadingOrders)return;
      loadingOrders=true;
      try {
        const data = await apiCustomerOrders(orderIds);
        if (!isMounted) return;
        const nextOrders = Array.isArray(data) ? data : [];
        setOrders(nextOrders);
        setStatus(nextOrders.length ? 'success' : 'empty');
        setError('');
      } catch (err) {
        if (!isMounted) return;
        setStatus('error');
        setError(err.message || 'Failed to load your orders.');
      } finally {loadingOrders=false;}
    }

    loadOrders();
    const intervalId = window.setInterval(loadOrders, 15000);
    const refreshVisible=()=>{if(!document.hidden)loadOrders();};
    const storageChanged=event=>{if(event.key===OPERATIONS_STORAGE_KEY)refreshVisible();};
    window.addEventListener(OPERATIONS_EVENT,refreshVisible);
    window.addEventListener('storage',storageChanged);
    window.addEventListener('focus',refreshVisible);
    document.addEventListener('visibilitychange',refreshVisible);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
      window.removeEventListener(OPERATIONS_EVENT,refreshVisible);
      window.removeEventListener('storage',storageChanged);
      window.removeEventListener('focus',refreshVisible);
      document.removeEventListener('visibilitychange',refreshVisible);
    };
  }, [orderIds]);

  useEffect(() => {
    const logisticsOrders = orders.filter((order) => isLogisticsOrder(order) && order.trackingCode);
    if (!logisticsOrders.length) return undefined;

    let isMounted = true;

    async function loadLogisticsUpdates() {
      const results = await Promise.all(
        logisticsOrders.map(async (order) => {
          try {
            const data = await apiLogisticsUpdates(order.id);
            return [order.id, { status: 'success', data }];
          } catch (err) {
            return [order.id, { status: 'error', error: err.message || 'Failed to load logistics updates.' }];
          }
        })
      );

      if (!isMounted) return;
      setLogisticsUpdatesByOrder((current) => ({
        ...current,
        ...Object.fromEntries(results),
      }));
    }

    loadLogisticsUpdates();
    return () => {
      isMounted = false;
    };
  }, [orders]);

  const handleLogout = () => {
    localStorage.removeItem('isLoggedIn');
    clearCustomerToken();
  };

  const handlePrintInvoice = (order) => {
    if (!canShowCustomerInvoice(order)) return;
    printInvoice({
      invoiceNumber: createInvoiceNumber(order),
      orderId: order.orderCode || `ORD-${String(order.id).padStart(3, '0')}`,
      invoiceDate: order.createdAt ? new Date(order.createdAt) : new Date(0),
      buyerName: order.customerName || 'Valued Customer',
      buyerEmail: order.gmail || 'No email provided',
      buyerPhone: order.mobileNumber || '',
      buyerAddress: order.location || '',
      status: order.status || 'Pending',
      paymentMethod: order.paymentMethod || '',
      paymentStatus: order.paymentStatus || '',
      storeName: 'Belfiore Succulents PH',
      items: order.items,
      shippingFee: order.shippingFee,
      note: 'Thank you for shopping with Belfiore Succulents PH. Please keep this invoice for your records.',
    });
  };

  const handleCancelOrder = async (event) => {
    event.preventDefault();
    if (!orderToCancel) return;

    setCancelling(true);
    setCancelError('');
    try {
      const updatedOrder = await apiCancelCustomerOrder(orderToCancel.id, cancelReason);
      setOrders((current) => current.map((order) => (order.id === updatedOrder.id ? updatedOrder : order)));
      setOrderToCancel(null);
      setCancelReason(cancellationReasons[0]);
    } catch (err) {
      setCancelError(err.message || 'Unable to cancel this order.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f8faf6] font-['Montserrat'] text-[#24372d]">
      <div className="mx-auto grid w-full max-w-[1500px] grid-cols-1 gap-0 px-4 md:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <AccountSidebar onLogout={handleLogout} />

        <main className="min-w-0 space-y-3 py-3 lg:px-5 lg:py-4">
          {paymongoStatus === 'success' ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm leading-6 text-emerald-800">
              {paymentVerification === 'paid'
                ? 'Online payment confirmed. Your payment status is now Paid.'
                : paymentVerification === 'refund'
                  ? 'Payment requires reconciliation because inventory was released, a harvest batch is held, or the paid amount does not match. Contact Belfiore support about the refund.'
                : paymentVerification === 'error'
                  ? 'We could not verify the payment yet. Please refresh in a moment or contact support if the payment was deducted.'
                  : paymentVerification === 'pending'
                    ? 'PayMongo has not confirmed a paid transaction yet. Your payment will remain Pending.'
                    : 'Verifying your completed PayMongo payment...'}
            </div>
          ) : null}
          {paymongoStatus === 'cancel' ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-800">
              PayMongo checkout was cancelled. Unpaid pending orders are cancelled; paid orders go through admin cancellation review. Check the order status below.
            </div>
          ) : null}

          <section className="py-2">
            <div className="max-w-2xl">
              <p className="font-['Montserrat'] text-xs font-semibold uppercase tracking-[0.35em] text-[#5e6f65]">Purchase Center</p>
              <h1 className="mt-1 font-['Playfair_Display'] text-2xl leading-tight text-[#0f4d2e] md:text-4xl">My Purchases</h1>
              <p className="mt-1 text-sm leading-6 text-[#5e6f65] md:text-base">
                Find and sort your purchases by payment, shipping, delivery, and refund status.
              </p>
              <p className="mt-2 text-sm text-[#5e6f65]">For a delivered order, open Return / Refund to submit a concern within 24 hours, message the admin, and track your return and refund.</p>
            </div>
          </section>

          <section className="overflow-hidden rounded-[1.35rem] border border-[#e1e7dc] bg-white shadow-sm">
            <div className="flex overflow-x-auto border-b border-[#e7ece4] px-2">
              {purchaseTabs.map((tab) => <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-medium transition sm:px-5 ${activeTab === tab.id ? 'border-[#f04b2f] text-[#e44227]' : 'border-transparent text-[#405145] hover:text-[#0f4d2e]'}`}>{tab.label}</button>)}
            </div>
            <div className="p-4"><label className="flex items-center gap-3 rounded-xl bg-[#f1f3f0] px-4 py-3 text-sm text-[#405145] focus-within:ring-2 focus-within:ring-[#b9d7c3]"><Search size={20} className="shrink-0 text-[#7b867d]" /><input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search by product name or Order ID" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[#7b867d]" /></label></div>
          </section>
          {status === 'loading' ? (
            <div className="rounded-2xl border border-[#e1e7dc] bg-white p-8 text-sm text-[#5e6f65] shadow-sm">
              Loading your orders...
            </div>
          ) : null}

          {status === 'error' ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm leading-6 text-rose-700">
              {error}
            </div>
          ) : null}

          {status === 'empty' ? (
            <div className="rounded-2xl border border-dashed border-[#c7d0c3] bg-white p-10 text-center shadow-sm">
              <h2 className="font-['Playfair_Display'] text-2xl text-[#0f4d2e]">No tracked orders yet</h2>
              <p className="mt-3 text-sm leading-6 text-[#5e6f65]">Place an order first, then it will appear here with rider tracking.</p>
            </div>
          ) : null}

                    {status === 'success' && filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#c7d0c3] bg-white p-10 text-center shadow-sm"><h2 className="font-['Playfair_Display'] text-2xl text-[#0f4d2e]">No matching purchases</h2><p className="mt-3 text-sm text-[#5e6f65]">Try another status or search term.</p></div>
          ) : null}

          {status === 'success'
            ? filteredOrders.map((order) => {
              const displayStatus=orderDisplayStatus(order);
              const orderStatus=statusConfig[displayStatus]||{label:displayStatus,badgeClass:'bg-orange-100 text-orange-800 ring-orange-200'};

              const paymentStatus = order.paymentStatus || 'Pending';
              const logisticsOnly = isLogisticsOrder(order);
              const logisticsData = logisticsUpdatesByOrder[order.id];
              const orderItems = Array.isArray(order.items) ? order.items : [];
              const customerPosition =
                  !logisticsOnly && order.customerLatitude != null && order.customerLongitude != null
                    ? [order.customerLatitude, order.customerLongitude]
                    : null;
              const driverPosition =
                  !logisticsOnly && order.driverLatitude != null && order.driverLongitude != null
                    ? [order.driverLatitude, order.driverLongitude]
                    : null;

              return (
                <article key={order.id} className="rounded-[1.35rem] border border-[#e1e7dc] bg-white p-3 shadow-sm sm:p-4">
                  <div className="flex flex-col gap-3 border-b border-[#eef2ea] pb-3 xl:flex-row xl:items-start xl:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-['Montserrat'] text-xs font-semibold uppercase tracking-[0.28em] text-[#5e6f65]">{getOrderCode(order)}</p>
                        <span className="rounded-full bg-[#eef2ea] px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-[#405145]">
                          {logisticsOnly ? 'Logistics' : 'Rider delivery'}
                        </span>
                      </div>
                      <h2 className="mt-2 truncate font-['Playfair_Display'] text-2xl leading-tight text-[#0f4d2e]">{order.customerName || 'Valued Customer'}</h2>
                      <p className="mt-2 text-sm text-[#6c786f]">Placed on {formatDate(order.createdAt)}</p>
                    </div>

                    <div className="flex flex-col gap-3 sm:items-end">
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ring-1 ${orderStatus.badgeClass}`}>
                          Order: {orderStatus.label}
                        </span>
                        <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ring-1 ${paymentBadgeClass(paymentStatus)}`}>
                          Payment: {paymentStatus}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                        <div className="sm:text-right">
                          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-[#6c786f]">Total</p>
                          <p className="text-lg font-semibold text-[#173d2b]">{formatPhp(order.totalAmount)}</p>
                        </div>
                        {canShowCustomerInvoice(order) ? <button
                          type="button"
                          onClick={() => handlePrintInvoice(order)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#b9d7c3] bg-white px-3.5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#0f6b45] shadow-sm transition hover:border-[#0f6b45] hover:bg-[#f1faf3]"
                        >
                          <ReceiptText size={15} />
                          Invoice
                        </button> : null}
                        {(['Pending', 'Preparing'].includes(order.status) || order.status === 'Out for Delivery' && order.paymentMethod === 'ONLINE') ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOrderToCancel(order);
                              setCancelReason(cancellationReasons[0]);
                              setCancelError('');
                            }}
                            className="inline-flex items-center justify-center rounded-xl border border-rose-300 bg-white px-3.5 py-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-rose-700 shadow-sm transition hover:bg-rose-50"
                          >
                            Cancel order
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <OrderReturnRefund order={order} openRequestKey={paymongoParams.get('refundChat')==='1'&&Number(paymongoParams.get('orderId'))===order.id?location.key:null} onUpdated={updated=>setOrders(current=>current.map(item=>item.id===updated.id?updated:item))}/>
                  <div className="mt-3 flex min-w-0 items-center gap-3">
                    {orderItems[0] && <><img src={resolveItemImage(orderItems[0])||'/product-placeholder.svg'} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover"/><div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold">{orderItems[0].productName}</p><p className="text-xs text-slate-500">{orderItems.reduce((n,item)=>n+Number(item.qty),0)} items{orderItems.length>1?' across '+orderItems.length+' lines':''}</p></div></>}
                    <button type="button" aria-expanded={expandedOrder===order.id} aria-controls={'purchase-details-'+order.id} onClick={()=>{setExpandedOrder(expandedOrder===order.id?null:order.id);setMapOrder(null);}} className="min-h-11 shrink-0 rounded-lg border border-emerald-200 px-3 text-sm font-semibold text-emerald-900 focus-visible:outline-2">{expandedOrder===order.id?'Hide Details':'View Details'}</button>
                  </div>
                  {(order.cancelReason || ['Refund Pending','Failed','Unpaid'].includes(paymentStatus)||order.codStatus==='Remittance Pending'||order.inventoryReconciliationReason||['Failed','Returned','Delivery Failed','Exception'].includes(order.trackingStatus)) && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{order.cancelReason || order.inventoryReconciliationReason || (['Failed','Returned','Delivery Failed','Exception'].includes(order.trackingStatus)?'Delivery: '+order.trackingStatus:null) || (order.codStatus==='Remittance Pending'?'Courier COD remittance pending; payment remains '+paymentStatus+'.':'Payment: '+paymentStatus+'.')}</p>}
                  {expandedOrder===order.id && <div id={'purchase-details-'+order.id}>
                  <h3 className="mt-3 text-sm font-semibold">Payment Details ? {order.paymentMethod} ? {paymentStatus}</h3>
                  {order.adminConfirmedAt ? (
                    <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
                      <p className="font-semibold">Order confirmed</p>
                      <p className="mt-1">
                        Your order was confirmed by the administrator.
                        {' '}Confirmed {formatDate(order.adminConfirmedAt)}.
                      </p>
                    </div>
                  ) : null}

                  {order.paymentMethod === 'COD' ? (
                    <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
                      <p className="font-semibold">Cash on Delivery · {order.codStatus || 'Awaiting Payment'}</p>
                      <p className="mt-1">
                        {logisticsOnly
                          ? order.codStatus === 'Cancelled'
                            ? 'This COD order was cancelled.'
                            : order.codStatus === 'Remittance Pending'
                            ? 'Your order was delivered and paid to the courier. Belfiore is waiting for the courier remittance; Payment Status remains Unpaid.'
                            : order.codStatus === 'Remitted'
                              ? 'Belfiore received the courier COD remittance. Payment Status is Paid.'
                              : `Pay ${order.courierName || 'the J&T/LBC courier'} when your order is delivered.`
                          : order.codStatus === 'Cancelled'
                            ? 'This COD order was cancelled.'
                            : order.codStatus === 'Collected'
                            ? 'Payment was received by the Belfiore Rider upon delivery.'
                            : 'Pay cash directly to the Belfiore Rider when your order is delivered.'}
                      </p>
                    </div>
                  ) : null}

                  <CancellationPanel order={order} />
                  {order.cancelReason ? (
                    <div className="mt-4 rounded-2xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-900">
                      <span className="font-semibold">Cancellation reason:</span> {order.cancelReason}
                    </div>
                  ) : null}

                  <div className="mt-3 grid gap-3 xl:grid-cols-2">
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-[#e8eee6] bg-[#fbfcf8] p-5">
                        <h3 className="font-['Playfair_Display'] text-xl text-[#0f4d2e]">Delivery Details</h3>
                        <div className="mt-4 grid gap-5 md:grid-cols-2">
                          <DetailField label={logisticsOnly ? 'Courier' : 'Rider'}>
                            <p className="font-semibold">{logisticsOnly ? order.courierName || 'Waiting for courier selection' : order.courierName || 'Waiting for assignment'}</p>
                            <p className="mt-1 text-[#5e6f65]">{logisticsOnly ? order.trackingCode || 'Waiting for tracking number' : order.driverPhone || 'No rider contact yet'}</p>
                          </DetailField>
                          <DetailField label="Latest Update">
                            <p className="font-semibold">{formatDate(order.statusUpdatedAt || order.updatedAt)}</p>
                            <p className="mt-1 text-[#5e6f65]">{buildDriverNote(order)}</p>
                          </DetailField>
                          <div className="md:col-span-2">
                            <DetailField label="Delivery Address">
                              <p>{order.location || 'No address provided'}</p>
                            </DetailField>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-[#e1e7dc] bg-white p-5">
                        <div className="mb-3 flex items-center gap-2">
                          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#e8f3ea] text-[#0f4d2e]">
                            <Package size={16} />
                          </span>
                          <div>
                            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-[#6c786f]">Items</p>
                            <h3 className="font-['Playfair_Display'] text-xl text-[#0f4d2e]">Order Summary</h3>
                          </div>
                        </div>
                        <div className="space-y-3">
                          {orderItems.map((item) => (
                            <div key={item.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#f7f5f0] px-3 py-3 ">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#eef2ea] z-50">
                                  {resolveItemImage(item) ? (
                                    <img src={resolveItemImage(item)} alt={item.productName} className="h-full w-full object-cover" />
                                  ) : null}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-[#173d2b]">{item.productName}</p>
                                  {item.inventoryType === 'succulent' && <p className="font-mono text-xs text-[#6c786f]">{item.productCode}</p>}
                                  {item.variantName&&<p className="text-xs text-slate-600">{item.variantName} | {item.variantSku} | {item.qty} {item.sellingUnit} | {item.piecesPerUnit?`${item.piecesPerUnit} pieces / unit`:`${item.weightKg} kg / bag`}</p>}{item.batchCode && <p className="font-mono text-xs text-[#6c786f]">{item.batchCode}</p>}
                                  <p className="mt-1 text-xs text-[#6c786f]">Qty {item.qty}</p>
                                </div>
                              </div>
                              <p className="shrink-0 text-sm font-semibold text-[#173d2b]">{formatPhp(item.lineTotal)}</p>
                            </div>
                          ))}
                        </div>
                        <div className="mt-4 space-y-2 border-t border-[#eef2ea] pt-4 text-sm">
                          <div className="flex items-center justify-between">
                            <span className="text-[#5e6f65]">Subtotal</span>
                            <span className="font-medium text-[#173d2b]">{formatPhp(order.subtotalAmount ?? order.totalAmount)}</span>
                          </div>
                          <div className="flex items-start justify-between gap-4">
                            <span className="text-[#5e6f65]">Shipping Fee</span>
                            <span className="text-right font-medium text-[#173d2b]">{order.shippingFee == null ? 'Shipping fee to be confirmed' : formatPhp(order.shippingFee)}</span>
                          </div>
                          <div className="flex items-start justify-between gap-4 border-t border-[#eef2ea] pt-3">
                            <span className="text-[#5e6f65]">Total</span>
                            <span className="text-right text-xl font-semibold text-[#0f4d2e]">{order.shippingFee == null ? 'To be confirmed' : formatPhp(order.totalAmount)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[#e1e7dc] bg-[#f7f5f0] p-5">
                      <div className="mb-4 flex items-center gap-2">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-white text-[#0f4d2e] shadow-sm">
                          <MapPinned size={16} />
                        </span>
                        <div>
                          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-[#6c786f]">Tracking</p>
                          <h3 className="font-['Playfair_Display'] text-xl text-[#0f4d2e]">{logisticsOnly ? 'Carrier Updates' : 'Delivery Tracking'}</h3>
                        </div>
                      </div>

                      {!logisticsOnly && <div className="text-sm text-[#5e6f65]">
                        <p>{order.status==='Delivered'?'Delivery completed.':order.status==='Cancelled'?'Delivery cancelled.':order.status==='Out for Delivery'?'Your order is out for delivery.':'Delivery progress: '+orderStatus.label+'.'}</p>
                        {order.status==='Delivered' && <p className="mt-1">Last recorded status update: {formatDate(order.statusUpdatedAt)}</p>}
                        {order.status==='Out for Delivery' && driverPosition ? <><button type="button" aria-expanded={mapOrder===order.id} onClick={()=>setMapOrder(mapOrder===order.id?null:order.id)} className="mt-2 min-h-11 rounded-lg border border-emerald-200 px-3 font-semibold text-emerald-900">{mapOrder===order.id?'Hide Live Map':'View Live Map'}</button>{mapOrder===order.id && <TrackingMap mapHeightClass="h-[280px]" customerPosition={customerPosition} driverPosition={driverPosition} customerLabel="Delivery address" driverLabel="Rider location"/>}</> : order.status==='Out for Delivery' ? <p className="mt-2">Live rider location is currently unavailable.</p> : null}
                        {order.status==='Delivered' && (customerPosition||driverPosition) && <details className="mt-2" onToggle={event=>setMapOrder(event.currentTarget.open?order.id:null)}><summary className="cursor-pointer py-3 font-semibold text-emerald-900">View recorded delivery locations</summary><p className="mb-2 text-xs">Last recorded pins only; no historical route is available here.</p>{mapOrder===order.id && <TrackingMap mapHeightClass="h-[280px]" customerPosition={customerPosition} driverPosition={driverPosition}/>}</details>}
                      </div>}

                      <div className={`${logisticsOnly ? '' : 'mt-4'} grid gap-3 md:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3`}>
                        <TrackingSummaryCard
                          icon={<Truck size={15} />}
                          label={logisticsOnly ? 'Mode' : 'Rider'}
                          value={logisticsOnly ? 'Logistics only' : order.status==='Delivered'?'Delivery completed':order.status==='Cancelled'?'Inactive':order.driverAcceptedAt ? 'Accepted order' : 'Waiting for acceptance'}
                        />
                        <TrackingSummaryCard
                          icon={<Clock3 size={15} />}
                          label={logisticsOnly ? 'Last Sync' : 'Location'}
                          value={formatDate(logisticsOnly ? order.track123LastSyncedAt : order.driverLocationUpdatedAt)}
                          tone="sky"
                        />
                        <TrackingSummaryCard
                          icon={<CircleCheckBig size={15} />}
                          label="Code"
                          value={order.trackingCode || 'Not assigned yet'}
                        />
                      </div>

                      {logisticsOnly ? (
                        <div className="mt-4">
                          <details><summary className="cursor-pointer py-3 text-sm font-semibold text-emerald-900">View Delivery History</summary><LogisticsUpdatesPanel order={order} logisticsData={logisticsData} /></details>
                        </div>
                      ) : null}

                      {order.deliveryProofUrl ? (
                        <button
                          type="button"
                          onClick={() => setProofImageUrl(getImageUrl(order.deliveryProofUrl))}
                          className="mt-4 w-full rounded-xl border border-[#0b7a3c] bg-white px-4 py-3 text-sm font-semibold text-[#0b7a3c] transition hover:bg-[#e8f3ea]"
                        >
                          View Proof of Delivery
                        </button>
                      ) : null}

                    </div>
                  </div>
                  </div>}
                </article>
              );
            })
            : null}
        </main>
      </div>

      {orderToCancel ? createPortal(
        <div className="fixed inset-0 z-[2000] grid place-items-center overflow-hidden bg-black/50 p-4 font-['Montserrat'] text-[#24372d]" role="dialog" aria-modal="true" aria-labelledby="purchase-cancel-title">
          <form onSubmit={handleCancelOrder} className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-6 shadow-2xl">
            <h2 id="purchase-cancel-title" className="font-['Playfair_Display'] text-2xl text-[#0f4d2e]">
              Cancel {getOrderCode(orderToCancel)}?
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#5e6f65]">
              {orderToCancel.status === 'Pending' && orderToCancel.paymentStatus !== 'Paid'
                ? 'The order will be cancelled immediately and its reserved stock will be returned.'
                : orderToCancel.paymentMethod==='ONLINE'&&orderToCancel.paymentStatus==='Paid'&&orderToCancel.status!=='Out for Delivery'&&!orderToCancel.driverAcceptedAt&&!['In Transit','Out for Delivery','Delivered'].includes(orderToCancel.trackingStatus)
                  ? 'Your order will be cancelled and the refund will be pending. Please wait for the admin to confirm your refund.'
                  : 'Your request will be reviewed by the admin. The order will be held; shipped items must be returned and inspected before cancellation and refund review.'}
            </p>

            <label className="mt-5 block">
              <span className="mb-2 block text-sm font-semibold text-[#294b39]">Reason for cancellation</span>
              <select
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                className="w-full rounded-xl border border-[#d7dfd3] bg-white px-3 py-3 text-sm text-[#294b39] outline-none focus:border-[#0b7a3c]"
              >
                {cancellationReasons.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </label>

            {cancelError ? <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{cancelError}</p> : null}

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setOrderToCancel(null)}
                className="rounded-full border border-[#d7dfd3] px-5 py-2.5 text-sm font-semibold text-[#355441]"
              >
                Keep order
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="rounded-full bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {cancelling ? 'Processing...' : 'Confirm cancellation'}
              </button>
            </div>
          </form>
        </div>, document.body
      ) : null}

      {proofImageUrl ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Proof of delivery">
          <div className="relative max-h-[90vh] max-w-3xl rounded-2xl bg-white p-3 shadow-2xl">
            <button
              type="button"
              onClick={() => setProofImageUrl('')}
              aria-label="Close proof of delivery"
              className="absolute right-4 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"
            >
              <X size={18} />
            </button>
            <img src={proofImageUrl} alt="Proof of delivery" className="max-h-[84vh] max-w-full rounded-xl object-contain" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
