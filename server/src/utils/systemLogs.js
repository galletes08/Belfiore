import fs from 'node:fs/promises';
let ready;
export async function ensureSystemLogs(pool) {
  if (!ready) ready=fs.readFile(new URL('../db/migrations/032_system_order_events.sql',import.meta.url),'utf8').then(async sql=>{
    const c=await pool.connect();
    try {await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(71600401)');await c.query(sql);
      await c.query(await fs.readFile(new URL('../db/migrations/033_order_actor_attribution.sql',import.meta.url),'utf8'));await c.query('COMMIT');}
    catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }).catch(e=>{ready=null;throw e;});
  return ready;
}
export function logFilters(query) {
  const fail=message=>{throw Object.assign(new Error(message),{status:400});};
  const page=Number(query.page??1),limit=Number(query.limit??50);
  if(!Number.isSafeInteger(page)||page<1||page>100000||!Number.isInteger(limit)||limit<1||limit>500)fail('Invalid page or page size');
  const type=String(query.type||'all');
  if(!['all','order','payment','delivery','inventory','account','security','refund','cancellation','system'].includes(type))fail('Invalid activity category');
  const dates=['fromDate','toDate'].map(key=>{
    const value=String(query[key]||'');
    if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))fail('Invalid date');
    return value||null;
  });
  if(dates[0]&&dates[1]&&dates[0]>dates[1])fail('From date must not follow to date');
  const search=String(query.search||'').trim(),actor=String(query.actor||'').trim();
  if(search.length>200||actor.length>100)fail('Search is too long');
  const order=String(query.orderId||'').trim().replace(/^ORD-/i,'');
  if(order&&(!/^\d+$/.test(order)||!Number.isSafeInteger(Number(order))||Number(order)<1))fail('Invalid order ID');
  return {page,limit,values:[type,search,actor,...dates,order?String(Number(order)):null,limit,(page-1)*limit]};
}

export async function recordSystemFailure(db,service,orderId=null) {
  const messages={email:'Email delivery failed; check the email service configuration or retry.',payment:'Online payment verification failed; verify provider availability before retrying.',courier:'Courier synchronization failed; check carrier availability and retry.'};
  if(!messages[service])return;
  const id=Number(orderId);
  try {await db.query('INSERT INTO system_operation_events(service,order_id,description) VALUES($1,$2,$3)',
    [service,Number.isSafeInteger(id)&&id>0?id:null,messages[service]]);}
  catch { /* Failure reporting must not replace the original service error. */ }
}
