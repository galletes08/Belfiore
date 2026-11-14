import test from 'node:test';
import assert from 'node:assert/strict';
import {logFilters,recordSystemFailure} from '../src/utils/systemLogs.js';
test('Log filters validate dates, categories, pagination and formatted order IDs',()=>{
  const f=logFilters({page:'2',limit:'50',orderId:'ORD-084',fromDate:'2026-11-01',toDate:'2026-11-14',type:'refund'});
  assert.equal(f.values[5],'84');assert.equal(f.values[7],50);
  for(const q of [{page:0},{limit:501},{type:'invalid'},{orderId:'84 OR true'},{fromDate:'2026-02-30'},{fromDate:'2026-11-15',toDate:'2026-11-14'}])assert.throws(()=>logFilters(q));
});
test('Service failure logging uses only safe descriptions and never masks the original error',async()=>{
  let values;
  await recordSystemFailure({query:async(_sql,v)=>{values=v;}},'email');
  assert.deepEqual(values,['email',null,'Email delivery failed; check the email service configuration or retry.']);
  await assert.doesNotReject(recordSystemFailure({query:async()=>{throw new Error('Database unavailable');}},'courier',84));
});
