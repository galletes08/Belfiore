export const CUSTOMER_REFUND_NOTIFICATIONS_EVENT='belfiore-refund-notifications-changed';
export const CUSTOMER_REFUND_NOTIFICATIONS_KEY='belfiore-refund-notifications-version';
export function notifyCustomerRefundNotificationsChanged(){
  if(typeof window==='undefined')return;
  try{window.localStorage.setItem(CUSTOMER_REFUND_NOTIFICATIONS_KEY,String(Date.now()));}catch{/* Focus/polling still refreshes. */}
  window.dispatchEvent(new Event(CUSTOMER_REFUND_NOTIFICATIONS_EVENT));
}
