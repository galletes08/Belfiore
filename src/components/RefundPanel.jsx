import {useEffect,useState} from 'react';
import {apiRequestRefund,apiReviewRefund,apiRefundAction,apiRefundProof,getImageUrl} from '../api/client';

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

export default function RefundPanel({order,onUpdated,admin=false}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [needsReturn,setNeedsReturn]=useState(true),[method,setMethod]=useState(order.refund?.payout_details?.method||'GCash');
  const refund=order.refund;
  if(!refund&&(admin||order.status!=='Delivered'))return null;
  const eligible=order.refundDeadline&&Date.now()<=Date.parse(order.refundDeadline);
  const stage=refund?.stage||refund?.status;
  const active=refund&&!['Completed','Rejected'].includes(refund.status);
  const instructions=refund?.return_instructions;
  const payout=refund?.payout_details;
  const progress=[['Under Review','Concern submitted and verification'],['Awaiting Return','Return approved and instructions'],
    ['Return Received','Return received and inspection'],['Awaiting Payment Details','Inspection approved / awaiting receiving account'],
    ['Payment Details Submitted','Receiving account submitted'],['Refund Processing','Refund processing'],['Refund Successful','Refund successful']];
  const currentStep=progress.findIndex(([value])=>value===stage);

  async function submit(event) {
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
      } else if(action==='complete') {
        form.set('action',action);form.set('confirmed',form.get('confirmed')==='on'?'true':'false');
        const proof=form.get('proof');
        if(!proof?.size||proof.size>5*1024*1024)throw new Error('Upload payment proof up to 5 MB.');
        updated=await apiReviewRefund(order.id,form);
      } else {
        const payload={...Object.fromEntries(form),action,confirmed:form.get('confirmed')==='on',returnRequired:form.get('returnRequired')==='on'};
        if(action==='approve'||action==='update-return-instructions') {
          payload.returnInstructions=Object.fromEntries(['recipient','address','contact','packaging','shippingResponsibility','deadline'].map(key=>[key,form.get(key)]));
          if(payload.returnInstructions.deadline)payload.returnInstructions.deadline=new Date(payload.returnInstructions.deadline).toISOString();
        }
        updated=await(admin?apiReviewRefund(order.id,payload):apiRefundAction(order.id,payload));
      }
      onUpdated(updated);setOpen(false);
      if(action==='message')element.reset();
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }
  const actionForm=(action,children)=><form data-action={action} onSubmit={submit}><fieldset disabled={busy} className="space-y-3">{children}</fieldset></form>;
  const note=(label='Notes')=><Field name="note" label={label} area minLength={3}/>;
  const amount=()=><Field name="amount" label="Refund amount (PHP; explain delivery fee treatment in notes)" type="number" min="0.01" max={order.totalAmount} step="0.01" defaultValue={refund?.amount||''}/>;
  const confirm=label=><label className="flex items-start gap-2"><input type="checkbox" name="confirmed" required/>{label}</label>;

  return <section className="mt-4 space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm text-emerald-950">
    <h3 className="font-semibold">Return and refund{refund?` - ${stage}`:''}</h3>
    {error&&<p role="alert" className="text-red-700">{error}</p>}{busy&&<p role="status">Saving...</p>}
    {!refund?<>
      <p>Submit your concern within 24 hours of confirmed delivery. You can communicate with the admin here after submission. Requests are subject to review.</p>
      {order.refundDeadline?<p>Deadline: <strong>{date(order.refundDeadline)}</strong></p>:<p>Delivery time is unavailable. Please contact Belfiore support.</p>}
      {eligible?<button type="button" onClick={()=>setOpen(value=>!value)} className={buttonClass}>{open?'Close form':'Request refund / contact admin'}</button>:order.refundDeadline&&<p>The standard refund request window has closed. Contact Belfiore support for concerns.</p>}
      {open&&eligible&&actionForm('request',<>
        <fieldset><legend className="font-semibold">Affected items</legend>{order.items.map(item=><label key={item.id} className="mt-2 flex gap-2"><input type="checkbox" name="items" value={item.id}/>{item.productName} x {item.qty}</label>)}</fieldset>
        <Field name="reason" label="Concern / reason for return or refund" area minLength={10}/>
        <Field name="photos" label="Supporting photos (up to 3; JPG, PNG or WEBP; 5 MB each)" type="file" accept="image/jpeg,image/png,image/webp" multiple required={false}/>
        <button className={buttonClass}>Submit concern</button>
      </>)}
    </>:<>
      <p>Submitted: {date(refund.requested_at)}</p><p className="whitespace-pre-wrap">Concern: {refund.reason}</p>
      <p>Affected items: {order.items.filter(item=>refund.item_ids.includes(item.id)).map(item=>item.productName).join(', ')}</p>
      <div className="flex flex-wrap gap-2">{refund.evidence_urls.map((url,index)=><a key={url} href={getImageUrl(url)} target="_blank" rel="noreferrer"><img src={getImageUrl(url)} alt={`Refund evidence ${index+1}`} className="h-20 w-20 rounded-lg object-cover"/></a>)}</div>
      <p className="text-xs">Requests submitted on time remain valid for review after the 24-hour window closes.</p>
      <ol aria-label="Refund progress" className="list-inside list-decimal space-y-1 rounded-lg bg-white p-3">{progress.map(([value,label],index)=>
        <li key={value} aria-current={value===stage?'step':undefined} className={value===stage?'font-semibold text-emerald-800':'text-slate-600'}>
          {label}{value===stage?' - Current stage':currentStep>index?' - Done':''}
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
      {refund.completed_at&&<><p role="status">Refund Successful: PHP {Number(refund.amount).toFixed(2)} - {date(refund.completed_at)} - Reference: {refund.reference}</p>{refund.has_payment_proof&&<PaymentProof id={order.id} admin={admin}/>}</>}

      {active&&admin&&stage==='Under Review'&&actionForm('approve',<>
        {amount()}<label className="flex gap-2"><input name="returnRequired" type="checkbox" checked={needsReturn} onChange={event=>setNeedsReturn(event.target.checked)}/>Require return before refund (waive for missing items or documented exceptions)</label>
        {needsReturn&&<InstructionsForm/>}{note('Decision explanation / reason for return waiver')}
        <button name="action" value="approve" className={buttonClass}>Approve refund / return</button>{' '}<button name="action" value="reject" formNoValidate className="rounded-lg border border-red-300 px-3 py-2 text-red-800">Reject request</button>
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
      {active&&['Awaiting Payment Details','Payment Details Submitted'].includes(stage)&&!admin&&actionForm('payout-details',<>
        <h4 className="font-semibold">Refund payment details</h4><p>Provide only the receiving account. Never send PIN, OTP or password.</p><input type="hidden" name="expectedVersion" value={refund.payout_version||0}/>
        <label className="block">Payment method<select name="method" value={method} onChange={event=>setMethod(event.target.value)} className={inputClass}>{['GCash','Maya','Bank'].map(value=><option key={value}>{value}</option>)}</select></label>
        <Field name="accountName" label="Account holder name" autoComplete="off" defaultValue={payout?.accountName} maxLength={120}/><Field name="accountNumber" label={method==='Bank'?'Bank account number':'Mobile number (09xxxxxxxxx)'} inputMode="numeric" autoComplete="off" defaultValue={payout?.accountNumber} maxLength={34}/>
        {method==='Bank'&&<Field name="bankName" label="Bank name" defaultValue={payout?.bankName} maxLength={120}/>}{confirm('I checked that these receiving account details are correct.')}<button className={buttonClass}>Submit payment details</button>
      </>)}
      {payout&&<div className="rounded-lg border bg-white p-3"><h4 className="font-semibold">Submitted receiving account</h4><p>{payout.method}{payout.bankName?` - ${payout.bankName}`:''}</p><p>{payout.accountName}</p><p>{payout.accountNumber}</p><p className="text-xs">Only the order owner and authorized admin can access these refund details.</p></div>}
      {active&&admin&&stage==='Awaiting Payment Details'&&<p>Waiting for the customer to submit a receiving account.</p>}
      {active&&admin&&stage==='Payment Details Submitted'&&actionForm('verify-details',<><input type="hidden" name="payoutVersion" value={refund.payout_version}/>{confirm('I verified the current account name, number and payment method with the customer.')}<button className={buttonClass}>Verify details and begin refund processing</button></>)}
      {active&&stage==='Refund Processing'&&<><p>Refund Processing. Payment details are locked while the transfer is being verified.</p>{admin&&<>
        {actionForm('complete',<><Field name="reference" label="Successful transaction reference" minLength={3} maxLength={200}/><Field name="proof" label="Payment proof (JPG, PNG or WEBP; up to 5 MB)" type="file" accept="image/jpeg,image/png,image/webp"/>{confirm('I verified that the refund transfer succeeded.')}<button className={buttonClass}>Confirm refund successful</button></>)}
        <details><summary>Transfer failed / needs correction</summary>{actionForm('payment-failed',<>{note('Explain the payment issue and confirm transaction status before retrying')}<button className={buttonClass}>Record issue and reopen payment details</button></>)}</details>
      </>}</>}
      <section className="space-y-3 border-t border-emerald-200 pt-3"><h4 className="font-semibold">Communicate with {admin?'customer':'admin'}</h4>
        <ol aria-label="Concern messages" className="max-h-72 space-y-3 overflow-y-auto">{(refund.messages||[]).map(message=><li key={message.id} className="rounded-lg bg-white p-3"><p className="text-xs font-semibold">{message.sender} - {date(message.at)}</p><p className="whitespace-pre-wrap">{message.text}</p></li>)}</ol>
        {active&&actionForm('message',<><Field name="message" label="Message / clarification (never include PIN, OTP or password)" area maxLength={2000}/><button className={buttonClass}>Send message</button></>)}
      </section>
      <details><summary className="cursor-pointer">Refund history</summary><ol className="mt-2 space-y-2">{refund.history.map((entry,index)=><li key={index}>{entry.status} - {date(entry.at)}{entry.note&&<p className="whitespace-pre-wrap">{entry.note}</p>}</li>)}</ol></details>
    </>}
  </section>;
}
