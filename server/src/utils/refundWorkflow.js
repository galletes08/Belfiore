export function workflowError(message,status=400) { throw Object.assign(new Error(message),{status}); }
export function requiredText(value,label,min=3,max=1000) {
  if (typeof value!=='string' || value.trim().length<min || value.trim().length>max) workflowError(`${label} must contain ${min}-${max} characters.`);
  return value.trim();
}
export function returnInstructions(value,now) {
  const result={};
  for(const key of ['recipient','address','contact','packaging','shippingResponsibility']) result[key]=requiredText(value?.[key],key,3,key==='address'||key==='packaging'?1000:200);
  const deadline=new Date(value?.deadline);
  if(!Number.isFinite(+deadline)||+deadline<=+new Date(now)) workflowError('Return deadline must be in the future.');
  result.deadline=deadline.toISOString();
  return result;
}
export function payoutDetails(value) {
  const method=value?.method;
  if(!['GCash','Maya','Bank'].includes(method)) workflowError('Select GCash, Maya or Bank.');
  const accountName=requiredText(value.accountName,'Account name',2,120);
  const accountNumber=requiredText(value.accountNumber,'Account number',5,34).replace(/[ -]/g,'');
  if(method!=='Bank'&&!/^09\d{9}$/.test(accountNumber)) workflowError('Use an 11-digit Philippine mobile number starting with 09.');
  if(method==='Bank'&&!/^\d{5,34}$/.test(accountNumber)) workflowError('Enter a valid bank account number.');
  return {method,accountName,accountNumber,...(method==='Bank'?{bankName:requiredText(value.bankName,'Bank name',2,120)}:{})};
}
