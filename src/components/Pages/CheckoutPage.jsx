import { Link, useNavigate } from "react-router-dom";
import { flushSync } from 'react-dom';
import {useEffect,useState} from 'react';
import { apiPlaceOrder,apiProducts } from "../../api/client";
import {unavailableCartPlantIds} from '../../utils/customerCart';
import CheckoutSection from "../../customer/sections/CheckoutSection";

const formatPrice = (value) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP"
  }).format(Number(value) || 0);

export default function CheckoutPage({ cartItems, onOrderPlaced, onRemoveItem }) {
  const navigate = useNavigate();
  const [checking,setChecking]=useState(()=>Boolean(onRemoveItem&&cartItems.length));
  useEffect(()=>{
    let active=true;
    if(!cartItems.length||!onRemoveItem){setChecking(false);return;}
    setChecking(true);
    apiProducts().then(products=>{
      if(active)unavailableCartPlantIds(cartItems,products).forEach(onRemoveItem);
    }).catch(()=>{ /* The authoritative checkout quote still verifies availability. */ })
      .finally(()=>{if(active)setChecking(false);});
    return()=>{active=false;};
  },[cartItems,onRemoveItem]);
  const total = cartItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0);

  async function handlePlaceOrder(payload) {
    const order = await apiPlaceOrder(payload);
    if (!order?.id) throw new Error('Unable to confirm the order. Please check My Orders before retrying.');
    // Commit cart cleanup before an external payment redirect can unload React.
    flushSync(() => onOrderPlaced?.(order));
    return order;
  }

  function handleCheckoutComplete(order, options = {}) {
    if (options.redirectToOrders === false) {
      return;
    }
    navigate("/orders");
  }

  if (!cartItems.length) return <section className="mx-auto max-w-6xl px-6 py-16 text-center">
    <h1 className="text-2xl font-semibold text-emerald-950">Your cart is empty</h1>
    <p className="mt-3 text-sm text-slate-600">Checked-out items are in My Orders. Plants that are no longer available have been removed from your cart.</p>
    <div className="mt-6 flex justify-center gap-3"><Link to="/orders" className="rounded-lg bg-emerald-800 px-4 py-3 text-sm font-semibold text-white">My Orders</Link><Link to="/products" className="rounded-lg border border-emerald-200 px-4 py-3 text-sm font-semibold text-emerald-900">Continue shopping</Link></div>
  </section>;
  if(checking) return <p role="status" className="mx-auto max-w-6xl px-6 py-16 text-center text-sm text-emerald-900">Checking your cart...</p>;

  return (
    <CheckoutSection
      items={cartItems}
      total={total}
      formatPrice={formatPrice}
      onPlaceOrder={handlePlaceOrder}
      onOrderPlaced={handleCheckoutComplete}
    />
  );
}
