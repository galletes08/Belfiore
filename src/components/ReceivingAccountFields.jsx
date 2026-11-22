import {useState} from 'react';

export default function ReceivingAccountFields({value={}}) {
  const [method,setMethod]=useState(value.method||'GCash');
  const fieldClass='mt-1 block w-full rounded-lg border border-emerald-200 bg-white p-2';
  return <>
    <p className="text-sm">Provide only your receiving account. Never send PIN, OTP or password.</p>
    <label className="block">Payment method<select name="method" value={method} onChange={event=>setMethod(event.target.value)} className={fieldClass}>{['GCash','Maya','Bank'].map(option=><option key={option}>{option}</option>)}</select></label>
    <label className="block">Account holder name<input name="accountName" required autoComplete="off" defaultValue={value.accountName} minLength={2} maxLength={120} className={fieldClass}/></label>
    <label className="block">{method==='Bank'?'Bank account number':'Mobile number (09xxxxxxxxx)'}<input key={method} name="accountNumber" required inputMode="numeric" autoComplete="off" defaultValue={value.accountNumber} pattern={method==='Bank'?'[0-9]{5,34}':'09[0-9]{9}'} maxLength={method==='Bank'?34:11} className={fieldClass}/></label>
    {method==='Bank'&&<label className="block">Bank name<input name="bankName" required defaultValue={value.bankName} minLength={2} maxLength={120} className={fieldClass}/></label>}
  </>;
}
