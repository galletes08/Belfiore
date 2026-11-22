import test from 'node:test';
import assert from 'node:assert/strict';
import {onlinePaymentDetails} from '../src/utils/onlinePaymentDetails.js';

test('Original payment summary keeps billing separate from the refund destination and excludes card secrets',()=>{
  const payment={id:'pay_order123',attributes:{status:'paid',source:{type:'gcash',account_number:'unverified'},billing:{name:'Test Customer',phone:'09123456789',email:'private@example.test'},details:{card_number:'secret',cvc:'secret'}}};
  assert.deepEqual(onlinePaymentDetails(payment),{paymentId:'pay_order123',method:'gcash',billingName:'Test Customer',billingPhone:'09123456789'});
  assert.equal(onlinePaymentDetails({...payment,attributes:{...payment.attributes,status:'failed'}}),null);
  assert.equal(onlinePaymentDetails(null),null);
  assert.deepEqual(onlinePaymentDetails({id:'pay_card',attributes:{status:'paid',source:{type:'card'}}}),{paymentId:'pay_card',method:'card',billingName:'',billingPhone:''});
});
