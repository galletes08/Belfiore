import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {MessageCircle,Minus,X} from 'lucide-react';
import RefundPanel from './RefundPanel';
import {apiReadRefundMessages} from '../api/client';

const chatEvent='belfiore-refund-chat-open';
const formatDate=value=>new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})+' PHT';

export default function RefundChatDock({order,onUpdated,openRequestKey}) {
  const [open,setOpen]=useState(false),[minimized,setMinimized]=useState(false);
  const trigger=useRef(null),panel=useRef(null),bubble=useRef(null),titleId=useId();
  const refund=order.refund;
  const readId=useRef(null);
  const markRead=useCallback(async messageId=>{
    if(readId.current===messageId)return;
    await apiReadRefundMessages(order.id,messageId);readId.current=messageId;
  },[order.id]);
  const eligible=order.refundDeadline&&Date.now()<=Date.parse(order.refundDeadline);
  useEffect(()=>{
    const otherOpened=event=>{if(event.detail!==order.id){setOpen(false);setMinimized(false);}};
    window.addEventListener(chatEvent,otherOpened);
    return()=>window.removeEventListener(chatEvent,otherOpened);
  },[order.id]);
  useEffect(()=>{
    if(open&&minimized)bubble.current?.focus();
    else if(open)panel.current?.querySelector('textarea,input,button')?.focus();
  },[open,minimized]);
  useEffect(()=>{
    if(openRequestKey&&refund){window.dispatchEvent(new CustomEvent(chatEvent,{detail:order.id}));setOpen(true);setMinimized(false);}
  },[openRequestKey,Boolean(refund),order.id]);
  if(!refund&&order.status!=='Delivered')return null;
  function show() {
    window.dispatchEvent(new CustomEvent(chatEvent,{detail:order.id}));
    setOpen(true);setMinimized(false);
  }
  function close() {setOpen(false);setMinimized(false);trigger.current?.focus();}
  const canOpen=Boolean(refund||eligible);
  return <section className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm text-emerald-950">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Return and refund</h3>
      {refund?<p className="mt-1 text-xs text-emerald-700">{refund.stage||refund.status} · Chat with Belfiore support{refund.unread_admin_messages>0&&<span role="status" className="ml-2 inline-block rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{refund.unread_admin_messages} unread {refund.unread_admin_messages===1?'reply':'replies'}</span>}</p>:<p className="mt-1 text-xs text-slate-600">Submit a concern within 24 hours of confirmed delivery.</p>}
    </div>{canOpen&&<button ref={trigger} type="button" onClick={show} aria-haspopup="dialog" aria-expanded={open&&!minimized} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-800 px-4 py-2 font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><MessageCircle size={18} aria-hidden="true"/>{refund?'Chat with admin / view return':'Request refund / contact admin'}</button>}</div>
    {!refund&&(order.refundDeadline?<p className="mt-2 text-xs">Deadline: {formatDate(order.refundDeadline)}{!eligible&&' — The standard refund request window has closed. Contact Belfiore support for concerns.'}</p>:<p className="mt-2 text-xs">Delivery time is unavailable. Please contact Belfiore support.</p>)}
    {open&&typeof document!=='undefined'&&createPortal(
      <>
      {minimized&&<div className="fixed bottom-6 right-5 z-[1200]" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}}}>
        <button ref={bubble} type="button" onClick={()=>setMinimized(false)} aria-label={`Restore Belfiore support chat${refund?.unread_admin_messages>0?`, ${refund.unread_admin_messages} unread replies`:''}`} aria-haspopup="dialog" title="Belfiore Support — click to restore chat" className="relative grid h-16 w-16 place-items-center rounded-full border-4 border-white bg-emerald-800 text-white shadow-xl transition hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
          <MessageCircle size={30} aria-hidden="true"/>
          {refund?.unread_admin_messages>0&&<span aria-hidden="true" className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full bg-red-600 px-1 text-xs font-bold text-white ring-2 ring-white">{refund.unread_admin_messages>99?'99+':refund.unread_admin_messages}</span>}
        </button>
        <button type="button" onClick={close} aria-label="Close minimized refund chat" className="absolute -left-2 -top-2 grid h-7 w-7 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700"><X size={14} aria-hidden="true"/></button>
      </div>}
      <aside role="dialog" aria-modal="false" aria-labelledby={titleId} style={{display:minimized?'none':undefined}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}}}
        className="fixed bottom-0 right-0 z-[1200] flex h-[min(650px,85dvh)] w-full max-w-full flex-col overflow-hidden rounded-t-2xl border border-emerald-200 bg-white text-slate-800 shadow-2xl sm:bottom-4 sm:right-5 sm:w-[390px] sm:rounded-2xl">
        <header className="flex shrink-0 items-center gap-3 bg-emerald-900 px-4 py-3 text-white">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/15"><MessageCircle size={22} aria-hidden="true"/></span>
          <button type="button" onClick={()=>setMinimized(value=>!value)} className="min-w-0 flex-1 text-left" aria-label={minimized?'Restore refund chat':'Minimize refund chat'}><h2 id={titleId} className="text-sm font-semibold">Belfiore Support</h2><p className="truncate text-xs text-emerald-100">{order.orderCode||`ORD-${String(order.id).padStart(3,'0')}`} · {refund?.stage||'Return / refund concern'}</p></button>
          <button type="button" onClick={()=>setMinimized(value=>!value)} aria-label={minimized?'Expand chat':'Minimize chat'} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/15"><Minus size={18}/></button>
          <button type="button" onClick={close} aria-label="Close refund chat" className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/15"><X size={18}/></button>
        </header>
        <div ref={panel} style={{display:minimized?'none':undefined}} className="min-h-0 flex-1"><RefundPanel order={order} onUpdated={onUpdated} chat initialOpen conversationVisible={!minimized} onConversationRead={markRead} conversationRequestKey={openRequestKey}/></div>
      </aside>
      </>,document.body)}
  </section>;
}
