import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';

test('Live /orders route mounts the refund section outside collapsed details and includes all refund stages',async()=>{
  const app=await fs.readFile(new URL('../../src/App.jsx',import.meta.url),'utf8');
  assert.match(app,/import\("\.\/components\/Signup\/Order"\)/);
  assert.match(app,/path="\/orders"[^\n]*<Order\s*\//);
  const page=await fs.readFile(new URL('../../src/components/Signup/Order.jsx',import.meta.url),'utf8');
  assert.match(page,/import OrderReturnRefund,\{isReturnRefundOrder\} from '\.\/OrderReturnRefund'/);
  assert.match(page,/tab === 'refund'\) return isReturnRefundOrder\(order\)/);
  assert.ok(page.indexOf('<OrderReturnRefund order={order}')<page.indexOf("{expandedOrder===order.id && <div id={'purchase-details-'"));
  const vite=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),appType:'custom',esbuild:{jsx:'automatic'},server:{middlewareMode:true,watch:null},optimizeDeps:{noDiscovery:true,include:[]}});
  try {
    const {default:Section,isReturnRefundOrder}=await vite.ssrLoadModule('/src/components/Signup/OrderReturnRefund.jsx');
    const order={id:1,status:'Delivered',paymentStatus:'Paid',refundDeadline:new Date(Date.now()+3600000).toISOString(),items:[]};
    assert.match(renderToStaticMarkup(createElement(Section,{order,onUpdated:()=>{}})),/Request refund \/ contact admin/);
    assert.equal(isReturnRefundOrder(order),true);
    for(const status of ['Under Review','Refund Pending','Completed','Rejected'])assert.equal(isReturnRefundOrder({...order,refund:{status}}),true);
    assert.equal(isReturnRefundOrder({status:'Preparing',paymentStatus:'Paid'}),false);
    assert.match(renderToStaticMarkup(createElement(Section,{order:{...order,refundDeadline:null},onUpdated:()=>{}})),/Delivery time is unavailable/);
  }finally{await vite.close();}
});

test('Refund UI separates deadline eligibility, customer tracking and admin review controls', async () => {
  const vite=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),appType:'custom',esbuild:{jsx:'automatic'},server:{middlewareMode:true,watch:null},optimizeDeps:{noDiscovery:true,include:[]}});
  try {
    const {default:Panel}=await vite.ssrLoadModule('/src/components/RefundPanel.jsx');
    const order={id:1,status:'Delivered',totalAmount:100,refundDeadline:new Date(Date.now()+3600000).toISOString(),items:[{id:1,productName:'Aloe'}]};
    const render=(value=order,admin=false)=>renderToStaticMarkup(createElement(Panel,{order:value,admin,onUpdated:()=>{}}));
    assert.match(render(),/Request refund/);
    assert.doesNotMatch(render(),/Approve refund/);
    assert.match(render({...order,refundDeadline:new Date(Date.now()-1).toISOString()}),/window has closed/);
    assert.doesNotMatch(render({...order,refundDeadline:new Date(Date.now()-1).toISOString()}),/>Request refund</);
    assert.match(render({...order,refundDeadline:null}),/Delivery time is unavailable/);
    assert.equal(render({...order,status:'Pending'}),'');
    const refund={status:'Under Review',reason:'Damaged item',requested_at:new Date().toISOString(),item_ids:[1],evidence_urls:[],history:[]};
    const requested={...order,refund,refundDeadline:new Date(Date.now()-1).toISOString()};
    assert.match(render(requested),/remain valid for review/);
    assert.doesNotMatch(render(requested),/Approve refund/);
    assert.match(render(requested,true),/Approve refund/);
    assert.match(render(requested,true),/Reject request/);
    const pending={...requested,refund:{...refund,status:'Refund Pending',stage:'Awaiting Return',amount:50,return_required:true}};
    assert.match(render(pending,true),/Confirm return received/);
    assert.doesNotMatch(render(pending,true),/Confirm refund successful/);
    const received={...pending,refund:{...pending.refund,stage:'Return Received',physically_received_at:new Date().toISOString()}};
    assert.match(render(received),/Return received by Belfiore/);
    assert.match(render(received,true),/Approve inspection and refund amount/);
    assert.doesNotMatch(render(received),/name="accountNumber"/);
    const payout={...received,refund:{...received.refund,stage:'Awaiting Payment Details'}};
    assert.match(render(payout),/name="accountNumber"/);
    assert.match(render(payout),/GCash/);assert.match(render(payout),/Maya/);
    assert.doesNotMatch(render(payout,true),/name="accountNumber"/);
    const processing={...payout,refund:{...payout.refund,stage:'Refund Processing'}};
    assert.match(render(processing,true),/Confirm refund successful/);
    assert.match(render(processing,true),/name="proof"/);
    assert.doesNotMatch(render(processing),/name="accountNumber"/);
    assert.match(render(requested),/Communicate with admin/);
    assert.match(render(requested,true),/Communicate with customer/);
    assert.match(render(processing,true),/aria-current="step"/);
  } finally { await vite.close(); }
});
