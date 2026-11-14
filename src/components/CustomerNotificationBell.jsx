import {useEffect,useId,useRef,useState} from 'react';
import {Bell,X} from 'lucide-react';
import {useNavigate} from 'react-router-dom';
import {apiCustomerRefundNotifications} from '../api/client';
import {CUSTOMER_REFUND_NOTIFICATIONS_EVENT,CUSTOMER_REFUND_NOTIFICATIONS_KEY} from '../utils/customerRefundNotifications';
import {OPERATIONS_EVENT,OPERATIONS_STORAGE_KEY} from '../utils/operationsSync';

export default function CustomerNotificationBell(){
  const [data,setData]=useState({unread:0,notifications:[]}),[open,setOpen]=useState(false),[error,setError]=useState(''),[loaded,setLoaded]=useState(false);
  const root=useRef(null),trigger=useRef(null),id=useId(),navigate=useNavigate();
  useEffect(()=>{
    let active=true,running=false;
    async function refresh(){
      if(document.hidden||running)return;
      running=true;
      try{const next=await apiCustomerRefundNotifications();if(active){setData(next);setError('');setLoaded(true);}}
      catch(err){if(active)setError(err.message);}finally{running=false;}
    }
    refresh();const timer=window.setInterval(refresh,15000);
    const storage=event=>{if([CUSTOMER_REFUND_NOTIFICATIONS_KEY,OPERATIONS_STORAGE_KEY].includes(event.key))refresh();};
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    window.addEventListener(CUSTOMER_REFUND_NOTIFICATIONS_EVENT,refresh);window.addEventListener(OPERATIONS_EVENT,refresh);window.addEventListener('storage',storage);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);window.removeEventListener(CUSTOMER_REFUND_NOTIFICATIONS_EVENT,refresh);window.removeEventListener(OPERATIONS_EVENT,refresh);window.removeEventListener('storage',storage);};
  },[]);
  useEffect(()=>{
    if(!open)return;
    const outside=event=>{if(!root.current?.contains(event.target))setOpen(false);};
    const escape=event=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    root.current?.querySelector('[role="dialog"] button')?.focus();
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);
  return <div ref={root} className="relative">
    <button ref={trigger} type="button" aria-label={`Refund notifications, ${data.unread} unread`} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)} className="relative grid h-11 w-11 place-items-center rounded-full text-[#10213b] hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700"><Bell size={20} aria-hidden="true"/>{data.unread>0&&<span aria-hidden="true" className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{data.unread>99?'99+':data.unread}</span>}</button>
    <span className="sr-only" role="status" aria-live="polite">{data.unread>0?`${data.unread} unread admin replies to your return or refund requests.`:''}</span>
    {open&&<section id={id} role="dialog" aria-label="Refund notifications" className="fixed left-3 right-3 top-28 z-[1100] max-h-[65dvh] overflow-y-auto rounded-2xl border border-emerald-100 bg-white p-3 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
      <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold text-emerald-950">Notifications</h2><button type="button" aria-label="Close notifications" onClick={()=>{setOpen(false);trigger.current?.focus();}} className="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100"><X size={18}/></button></div>
      {error&&<p role="alert" className="p-3 text-sm text-red-700">{error}</p>}
      {!error&&!loaded&&<p className="p-3 text-sm text-slate-500">Loading notifications...</p>}
      {loaded&&!data.notifications.length&&<p className="p-3 text-sm text-slate-500">No admin replies yet.</p>}
      <ol className="space-y-1">{data.notifications.map(notification=><li key={notification.id}><button type="button" onClick={()=>{setOpen(false);navigate(`/orders?orderId=${notification.orderId}&refundChat=1&notificationId=${notification.id}`);}} className={`w-full rounded-xl p-3 text-left text-sm hover:bg-emerald-50 ${notification.readAt?'text-slate-600':'bg-emerald-50/70 text-emerald-950'}`}><p className="font-semibold">{!notification.readAt&&<span className="mr-2 inline-block h-2 w-2 rounded-full bg-red-600" aria-label="Unread"/>}Admin replied to your request</p><p className="mt-1">Order ORD-{String(notification.orderId).padStart(3,'0')}</p><p className="mt-1 text-xs text-slate-500">{new Date(notification.createdAt).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})} PHT</p></button></li>)}</ol>
    </section>}
  </div>;
}
