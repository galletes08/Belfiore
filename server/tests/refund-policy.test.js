import test from 'node:test';
import assert from 'node:assert/strict';
import {refundLimit} from '../../shared/refundPolicy.js';
test('Received delivery excludes original shipping; pre-receipt cancellation retains the full refund limit',()=>{
  assert.equal(refundLimit({totalAmount:680,shippingFee:80},true),600);
  assert.equal(refundLimit({total_amount:'680.00',shipping_fee:'80.00'},true),600);
  assert.equal(refundLimit({totalAmount:680,shippingFee:80},false),680);
  assert.equal(refundLimit({totalAmount:680,shippingFee:0},true),680);
  assert.equal(refundLimit({totalAmount:680,shippingFee:700},true),null);
});
