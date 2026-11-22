import OnlinePaymentSummary from './OnlinePaymentSummary';
import ReceivingAccountFields from './ReceivingAccountFields';
import {useEffect,useRef,useState} from 'react';
import {apiRequestRefund,apiReviewRefund,apiRefundAction,apiRefundProof,getImageUrl} from '../api/client';
import RefundMessageImage,{RefundMessageComposer} from './RefundMessageImages';
import {refundLimit} from '../../shared/refundPolicy';

const date=value=>new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})+' PHT';
const inputClass='mt-1 block w-full rounded-lg border border-emerald-200 bg-white p-2';
const buttonClass='rounded-lg bg-emerald-800 px-4 py-2 text-white disabled:opacity-50';
function Field({label,name,area=false,required=true,...props}) {
  return <label className="block">{label}{area?<textarea name={name} required={required} maxLength={1000} className={inputClass} {...props}/>:<input name={name} required={required} className={inputClass} {...props}/>}</label>;
}
function InstructionsForm({value={}}) {
  return <fieldset className="space-y-3 rounded-lg border border-emerald-200 p-3"><legend className="font-semibold">Return instructions</legend>
    <Field name="recipient" label="Recipient / farm representative" defaultValue={value.recipient} maxLength={200}/>
    <Field name="address" label="Complete farm / return address" area defaultValue={value.address}/>
    <Field name="contact" label="Return contact number" defaultValue={value.contact} maxLength={200}/>
    <Field name="packaging" label="Step-by-step packaging instructions" area defaultValue={value.packaging}/>
    <Field name="shippingResponsibility" label="Who pays return shipping and how?" defaultValue={value.shippingResponsibility} maxLength={200}/>
    <Field name="deadline" label="Return deadline (your local time; displayed to customer in PHT)" type="datetime-local"/>
  </fieldset>;
}
function PaymentProof({id,admin}) {
  const [url,setUrl]=useState(''),[error,setError]=useState('');
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  return <div><button type="button" className="underline" onClick={async()=>{try{setError('');if(url){setUrl('');return;}setUrl(URL.createObjectURL(await apiRefundProof(id,admin)));}catch(err){setError(err.message);}}}>{url?'Hide payment proof':'View payment proof'}</button>{error&&<p role="alert">{error}</p>}{url&&<img src={url} alt="Successful refund payment proof" className="mt-3 max-h-80 rounded-lg"/>}</div>;
}

export default function RefundPanel({order,onUpdated,admin=false,chat=false,initialOpen=false,showMessages=true,messagesOnly=false,conversationVisible=true,onConversationRead,conversationRequestKey}) {
  const [open,setOpen]=useState(initialOpen),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [chatTab,setChatTab]=useState('conversation');
  const [needsReturn,setNeedsReturn]=useState(true);
  const refund=order.refund;
  const messageList=useRef(null);
  const lastAdminMessageId=refund?.messages?.filter(message=>message.sender==='Admin').at(-1)?.id;
  useEffect(()=>{if(conversationRequestKey)setChatTab('conversation');},[conversationRequestKey]);
  useEffect(()=>{
    if(admin||!chat||chatTab!=='conversation'||!conversationVisible||!lastAdminMessageId||!onConversationRead)return;
    const read=()=>{if(!document.hidden)Promise.resolve(onConversationRead(lastAdminMessageId)).catch(()=>{});};
    read();window.addEventListener('focus',read);document.addEventListener('visibilitychange',read);
    return()=>{window.removeEventListener('focus',read);document.removeEventListener('visibilitychange',read);};
  },[admin,chat,chatTab,conversationVisible,lastAdminMessageId,onConversationRead]);
  useEffect(()=>{
    if(chat&&chatTab==='conversation'&&messageList.current)messageList.current.scrollTop=messageList.current.scrollHeight;
  },[chat,chatTab,refund?.messages?.length]);
  if(!refund&&(admin||order.status!=='Delivered'))return null;
  const eligible=order.refundDeadline&&Date.now()<=Date.parse(order.refundDeadline);
  const stage=refund?.stage||refund?.status;
  const active=refund&&!['Completed','Rejected'].includes(refund.status);
  const instructions=refund?.return_instructions;
  const payout=refund?.payout_details;
  const cancellation=refund?.request_type==='cancellation';
  const shippingRetained=Boolean(refund?.shipping_fee_retained)||Boolean(order.deliveredAt)||order.status==='Delivered'||!cancellation;
  const maximumRefund=refundLimit(order,shippingRetained);
  const progress=cancellation?[['Pending',admin?'Pending: verify payment, amount and receiving account':'Waiting for refund'],['Refund Processing','Processing: send refund'],['Refund Successful','Refund successful']]:[['Under Review','Concern submitted and verification'],['Awaiting Return','Return approved and instructions'],
    ['Return Received','Return received and inspection'],['Awaiting Payment Details','Inspection approved / awaiting receiving account'],
    ['Payment Details Submitted','Receiving account submitted'],['Refund Processing','Refund processing'],['Refund Successful','Refund successful']];
  const progressStage=cancellation&&['Under Review','Awaiting Payment Details','Payment Details Submitted'].includes(stage)?'Pending':stage;
  const compactCancellation=admin&&cancellation;
  const currentStep=progress.findIndex(([value])=>value===progressStage);

  async function submit(event,messagePhotos=[]) {
    event.preventDefault();
    const element=event.currentTarget,form=new FormData(element);
    const action=event.nativeEvent.submitter?.value||element.dataset.action;
    setBusy(true);setError('');
    try {
      let updated;
      if(action==='request') {
        const ids=form.getAll('items').map(Number);
        if(!ids.length)throw new Error('Select at least one affected item.');
        form.delete('items');form.set('itemIds',JSON.stringify(ids));
        const photos=form.getAll('photos').filter(file=>file.size>0);
        if(photos.length>3||photos.some(file=>file.size>5*1024*1024))throw new Error('Upload up to 3 photos, maximum 5 MB each.');
        form.delete('photos');photos.forEach(file=>form.append('photos',file));
        updated=await apiRequestRefund(order.id,form);
      } else if(action==='message') {
        const text=String(form.get('message')||'').trim();
        if(!text&&!messagePhotos.length)throw new Error('Write a message or attach a picture.');
        if(messagePhotos.length>3||messagePhotos.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024))throw new Error('Attach up to 3 JPG, PNG or WEBP pictures, maximum 5 MB each.');
        form.set('action','message');messagePhotos.forEach(file=>form.append('photos',file));
        const payload=messagePhotos.length?form:{action:'message',message:text};
        updated=await(admin?apiReviewRefund(order.id,payload):apiRefundAction(order.id,payload));
      } else if(action==='complete') {
        form.set('action',action);form.set('confirmed',form.get('confirmed')==='on'?'true':'false');
        const proof=form.get('proof');
        if(!proof?.size||proof.size>5*1024*1024)throw new Error('Upload payment proof up to 5 MB.');
        updated=await apiReviewRefund(order.id,form);
      } else {
        const payload={...Object.fromEntries(form),action,itemReceived:form.get('itemReceived')==='on',confirmed:form.get('confirmed')==='on',paymentVerified:form.get('paymentVerified')==='on',returnRequired:!cancellation&&form.get('returnRequired')==='on'};
        if(action==='approve'||action==='update-return-instructions') {
          payload.returnInstructions=Object.fromEntries(['recipient','address','contact','packaging','shippingResponsibility','deadline'].map(key=>[key,form.get(key)]));
          if(!cancellation&&payload.returnInstructions.deadline)payload.returnInstructions.deadline=new Date(payload.returnInstructions.deadline).toISOString();
        }
        updated=await(admin?apiReviewRefund(order.id,payload):apiRefundAction(order.id,payload));
      }
      onUpdated(updated);setOpen(false);
      if(action==='message')element.reset();
      return true;
    }catch(err){setError(err.message);return false;}finally{setBusy(false);}
  }
  const actionForm=(action,children)=><form data-action={action} onSubmit={submit}><fieldset disabled={busy} className="space-y-3">{children}</fieldset></form>;
  const note=(label='Notes')=><Field name="note" label={label} area minLength={3}/>;
  const amount=()=><div><Field name="amount" label="Refund amount (PHP)" type="number" min="0.01" max={maximumRefund??0} step="0.01" defaultValue={refund?.amount||(cancellation?maximumRefund:'')}/>{!compactCancellation&&<p className="mt-1 text-xs">Maximum refund: PHP {maximumRefund?.toFixed(2)??'Verify order amounts'}. {shippingRetained?'Original shipping fee is excluded because delivery was already received.':'Cancellation before item receipt may include the original shipping fee.'}</p>}</div>;
  const confirm=label=><label className="flex items-start gap-2"><input type="checkbox" name="confirmed" required/>{label}</label>;

  const requestDetails=refund&&<>
      <p>{cancellation?'Cancellation refund opened':'Submitted'}: {date(refund.requested_at)}</p><p className="whitespace-pre-wrap">Concern: {refund.reason}</p>
      {refund.shipping_fee_retained&&<p>Original shipping fee of PHP {Number(order.shippingFee||0).toFixed(2)} is retained and excluded from this refund because delivery was already received.</p>}
      {active&&cancellation&&!admin&&<p role="status" className="rounded-lg bg-emerald-50 p-3">Your cancellation has been recorded. Please wait for the admin to complete your refund. No additional form is required. Your refund reference number will appear here once the refund is confirmed.</p>}
      {cancellation&&admin&&<p className="rounded-lg bg-amber-50 p-3 text-amber-900">This paid order was cancelled. No item return or 24-hour delivery deadline applies. The admin must verify the payment and refundable amount first.</p>}
      <p>{cancellation?'Cancelled items':'Affected items'}: {order.items.filter(item=>refund.item_ids.includes(item.id)).map(item=>item.productName).join(', ')}</p>
      <div className="flex flex-wrap gap-2">{refund.evidence_urls.map((url,index)=><a key={url} href={getImageUrl(url)} target="_blank" rel="noreferrer"><img src={getImageUrl(url)} alt={`Refund evidence ${index+1}`} className="h-20 w-20 rounded-lg object-cover"/></a>)}</div>
      {!cancellation&&<p className="text-xs">Requests submitted on time remain valid for review after the 24-hour window closes.</p>}
      <ol aria-label="Refund progress" className="list-inside list-decimal space-y-1 rounded-lg bg-white p-3">{progress.map(([value,label],index)=>
        <li key={value} aria-current={value===progressStage?'step':undefined} className={value===progressStage?'font-semibold text-emerald-800':'text-slate-600'}>
          {label}{value===progressStage?' - Current stage':currentStep>index?' - Done':''}
          {!refund.return_required&&['Awaiting Return','Return Received'].includes(value)&&currentStep>index?' (return waived)':''}
        </li>)}</ol>
      {refund.decision_reason&&<p className="whitespace-pre-wrap">Admin decision / findings: {refund.decision_reason}</p>}
      {refund.amount&&<p>{refund.return_required&&!refund.return_received_at?'Proposed':'Approved'} refund: PHP {Number(refund.amount).toFixed(2)}</p>}
      {instructions&&<section className="space-y-2 rounded-lg border bg-white p-3"><h4 className="font-semibold">How to return your item</h4><ol className="list-inside list-decimal space-y-2">
        <li className="whitespace-pre-wrap">Prepare and pack: {instructions.packaging}</li><li>Arrange delivery or drop-off with {instructions.recipient}. Contact: {instructions.contact}</li>
        <li className="whitespace-pre-wrap">Return address: {instructions.address}</li><li>Shipping responsibility: {instructions.shippingResponsibility}</li>
        <li>Return deadline: {date(instructions.deadline)}. Message admin if you need help.</li><li>Submit your courier / tracking number or drop-off schedule below. Wait for the admin receipt confirmation.</li>
      </ol></section>}
      {refund.return_shipment&&<p>Return details: {refund.return_shipment.details}</p>}
      {refund.physically_received_at&&<p role="status"><strong>Return received by Belfiore:</strong> {date(refund.physically_received_at)}. {refund.return_received_at?'Inspection approved.':'Awaiting inspection.'}</p>}
  </>;

  return <section className={chat?'flex h-full min-h-0 flex-col gap-3 bg-white p-4 text-sm text-emerald-950':'mt-4 space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm text-emerald-950'}>
    {!chat&&<h3 className="font-semibold">{cancellation?'Cancellation Refund':'Return and refund'}{refund?` - ${cancellation?progressStage:stage}`:''}</h3>}
    {chat&&!messagesOnly&&refund&&<div className="flex shrink-0 gap-2 border-b pb-2" aria-label="Chat sections">{[['conversation','Conversation'],['details',cancellation?'Cancellation refund details':'Return / refund details']].map(([value,label])=><button type="button" key={value} aria-pressed={chatTab===value} onClick={()=>setChatTab(value)} className={`rounded-full px-3 py-2 text-xs font-semibold ${chatTab===value?'bg-emerald-800 text-white':'bg-slate-100 text-slate-600'}`}>{label}</button>)}</div>}
    {error&&<p role="alert" className="text-red-700">{error}</p>}{busy&&<p role="status">Saving...</p>}
    {!refund?<div className={chat?'min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain':''}>
      <p>Submit your concern within 24 hours of confirmed delivery. You can communicate with the admin here after submission. Requests are subject to review.</p>
      {order.refundDeadline?<p>Deadline: <strong>{date(order.refundDeadline)}</strong></p>:<p>Delivery time is unavailable. Please contact Belfiore support.</p>}
      {eligible?!chat&&<button type="button" onClick={()=>setOpen(value=>!value)} className={buttonClass}>{open?'Close form':'Request refund / contact admin'}</button>:order.refundDeadline&&<p>The standard refund request window has closed. Contact Belfiore support for concerns.</p>}
      {open&&eligible&&actionForm('request',<>
        <fieldset><legend className="font-semibold">Affected items</legend>{order.items.map(item=><label key={item.id} className="mt-2 flex gap-2"><input type="checkbox" name="items" value={item.id}/>{item.productName} x {item.qty}</label>)}</fieldset>
        <Field name="reason" label="Concern / reason for return or refund" area minLength={10}/>
        <Field name="photos" label="Supporting photos (up to 3; JPG, PNG or WEBP; 5 MB each)" type="file" accept="image/jpeg,image/png,image/webp" multiple required={false}/>
        <button className={buttonClass}>{chat?'Send concern':'Submit concern'}</button>
      </>)}
    </div>:<>
      {!messagesOnly&&<div style={{display:chat&&chatTab!=='details'?'none':undefined}} className={chat?'min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain':'space-y-4'}>
      {compactCancellation?<details><summary className="cursor-pointer text-xs text-slate-600">Cancellation details</summary><div className="mt-3 space-y-3">{requestDetails}</div></details>:requestDetails}
      {refund.completed_at&&<><p role="status">Refund Successful: PHP {Number(refund.amount).toFixed(2)} - {date(refund.completed_at)} - Reference: {refund.reference}</p>{refund.has_payment_proof&&<PaymentProof id={order.id} admin={admin}/>}</>}

      {admin&&cancellation&&<details><summary className="cursor-pointer text-xs text-slate-600">Original payment details</summary><div className="mt-2"><OnlinePaymentSummary order={order} onUpdated={onUpdated}/></div></details>}
      {payout&&<div className="rounded-lg border bg-white p-3"><h4 className="font-semibold">{compactCancellation?'Refund account':'Submitted receiving account'}</h4><p>{payout.method}{payout.bankName?` - ${payout.bankName}`:''}</p><p>{payout.accountName}</p><p>{payout.accountNumber}</p>{!compactCancellation&&<p className="text-xs">Only the order owner and authorized admin can access these refund details.</p>}</div>}
      {active&&admin&&cancellation&&<div className="space-y-3 rounded-lg border border-emerald-200 bg-white p-3">
        {actionForm('complete-cancellation',<>
          {amount()}<input type="hidden" name="payoutVersion" value={refund.payout_version||0}/>
          <Field name="reference" label="Refund transaction reference number" minLength={3} maxLength={200}/>
          {confirm('I verified the payment and amount, and the refund was sent successfully.')}
          <button disabled={busy} className={buttonClass}>Confirm Refund Sent</button>
        </>)}
      </div>}
      {active&&admin&&!cancellation&&stage==='Under Review'&&actionForm('approve',<>
        {amount()}{cancellation?<label className="flex gap-2"><input name="paymentVerified" type="checkbox" required/>I verified the actual payment and refundable amount for this cancelled order.</label>:<label className="flex gap-2"><input name="returnRequired" type="checkbox" checked={needsReturn} onChange={event=>setNeedsReturn(event.target.checked)}/>Require return before refund (waive for missing items or documented exceptions)</label>}
        {!cancellation&&needsReturn&&<InstructionsForm/>}{note(cancellation?'Payment verification and refund amount explanation':'Decision explanation / reason for return waiver')}
        <button name="action" value="approve" className={buttonClass}>{cancellation?'Approve cancellation refund':'Approve refund / return'}</button>{' '}{!cancellation&&<button name="action" value="reject" formNoValidate className="rounded-lg border border-red-300 px-3 py-2 text-red-800">Reject request</button>}
      </>)}
      {active&&stage==='Awaiting Return'&&<>
        {!admin?instructions&&actionForm('return-details',<><Field name="details" label="Courier and tracking number, or drop-off schedule" area defaultValue={refund.return_shipment?.details}/><button className={buttonClass}>Submit return details</button></>):<>
          {actionForm('return-received',<>{note('Receipt notes')}<button className={buttonClass}>Confirm return received</button></>)}
          <details><summary>Update return instructions / extend deadline</summary>{actionForm('update-return-instructions',<><InstructionsForm value={instructions||{}}/><button className={buttonClass}>Save return instructions</button></>)}</details>
        </>}
      </>}
      {active&&admin&&stage==='Return Received'&&actionForm('inspection-approve',<>
        {amount()}{note('Inspection findings and final refund decision')}<Field name="nextSteps" label="Next steps for returned item (required if rejecting refund)" area required={false}/>
        <button name="action" value="inspection-approve" className={buttonClass}>Approve inspection and refund amount</button>{' '}<button name="action" value="inspection-reject" formNoValidate className="rounded-lg border border-red-300 px-3 py-2">Reject after inspection</button>
      </>)}
      {active&&!cancellation&&['Awaiting Payment Details','Payment Details Submitted'].includes(stage)&&!admin&&actionForm('payout-details',<>
        <h4 className="font-semibold">Refund receiving account</h4><input type="hidden" name="expectedVersion" value={refund.payout_version||0}/>
        <ReceivingAccountFields value={payout||{}}/>{confirm('I checked that these receiving account details are correct.')}<button className={buttonClass}>Submit payment details</button>
      </>)}

      {active&&admin&&!cancellation&&stage==='Awaiting Payment Details'&&<p>Waiting for the customer to submit a receiving account.</p>}
      {active&&admin&&!cancellation&&stage==='Payment Details Submitted'&&actionForm('verify-details',<><input type="hidden" name="payoutVersion" value={refund.payout_version}/>{confirm('I verified the current account name, number and payment method with the customer.')}<button className={buttonClass}>Verify details and begin refund processing</button></>)}
      {active&&!cancellation&&stage==='Refund Processing'&&<><p>Refund Processing. Payment details are locked while the transfer is being verified.</p>{admin&&<>
        {actionForm('complete',<><Field name="reference" label="Successful transaction reference" minLength={3} maxLength={200}/><Field name="proof" label="Payment proof (JPG, PNG or WEBP; up to 5 MB)" type="file" accept="image/jpeg,image/png,image/webp"/>{confirm('I verified that the refund transfer succeeded.')}<button className={buttonClass}>{cancellation?'Confirm Refund Sent':'Confirm refund successful'}</button></>)}
        <details><summary>Transfer failed / needs correction</summary>{actionForm('payment-failed',<>{note('Explain the payment issue and confirm transaction status before retrying')}<button className={buttonClass}>Record issue and reopen payment details</button></>)}</details>
      </>}</>}
      <details><summary className="cursor-pointer">Refund history</summary><ol className="mt-2 space-y-2">{refund.history.map((entry,index)=><li key={index}>{entry.status} - {date(entry.at)}{entry.note&&<p className="whitespace-pre-wrap">{entry.note}</p>}</li>)}</ol></details>
      </div>}
      {showMessages&&<section style={{display:chat&&chatTab!=='conversation'?'none':undefined}} className={chat?'flex min-h-0 flex-1 flex-col gap-3':'space-y-3 border-t border-emerald-200 pt-3'}><h4 className={chat?'sr-only':'font-semibold'}>Communicate with {admin?'customer':'admin'}</h4>
        <ol ref={messageList} aria-label="Concern messages" aria-live="polite" aria-relevant="additions" className={chat?'min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-2':'max-h-72 space-y-3 overflow-y-auto'}>
          {chat&&<li className={`max-w-[88%] rounded-2xl p-3 ${admin?'mr-auto rounded-bl-sm bg-slate-100 text-slate-800':'ml-auto rounded-br-sm bg-emerald-800 text-white'}`}><p className="mb-1 text-xs opacity-80">{admin?'Customer concern':'Your concern'} - {date(refund.requested_at)}</p><p className="whitespace-pre-wrap break-words">{refund.reason}</p></li>}
          {chat&&!(refund.messages||[]).length&&<li className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-600">{admin?'Review the customer concern and reply below.':'Concern submitted. You can add more details below while waiting for the admin to respond.'} Status: {stage}.</li>}
          {(refund.messages||[]).map(message=>{const own=message.sender===(admin?'Admin':'Customer');return <li key={message.id} className={chat?`max-w-[88%] rounded-2xl p-3 ${own?'ml-auto rounded-br-sm bg-emerald-800 text-white':'mr-auto rounded-bl-sm bg-slate-100 text-slate-800'}`:'rounded-lg bg-white p-3'}><p className="mb-1 text-[11px] opacity-75">{message.sender} - {date(message.at)}</p>{message.text&&<p className="whitespace-pre-wrap break-words">{message.text}</p>}{(message.attachments||[]).map(attachment=><RefundMessageImage key={attachment.id} orderId={order.id} attachmentId={attachment.id} admin={admin}/>)}</li>;})}</ol>
        {active&&<RefundMessageComposer onSubmit={submit} busy={busy}/>}
        {!active&&<p className="text-xs text-slate-500">This request is closed. You can still view your conversation and refund details.</p>}
      </section>}
    </>}
  </section>;
}
