import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import {MemoryRouter} from 'react-router-dom';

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

test('Cancellation review UI explains holds, return confirmation and rejection without exposing admin controls to customers',async()=>{
  const vite=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),appType:'custom',esbuild:{jsx:'automatic'},server:{middlewareMode:true,watch:null},optimizeDeps:{noDiscovery:true,include:[]}});
  try {
    const {default:Panel}=await vite.ssrLoadModule('/src/components/CancellationPanel.jsx');
    const order={id:1,status:'Cancellation Requested',cancellationReview:{stage:'Under Review',dispatched:false}};
    const render=(value,admin=false)=>renderToStaticMarkup(createElement(Panel,{order:value,admin}));
    assert.match(render(order),/Order on hold/);assert.doesNotMatch(render(order),/<form/);
    assert.match(render(order,true),/Approve cancellation/);assert.match(render(order,true),/Reject and resume order/);
    const returning={...order,cancellationReview:{stage:'Awaiting Return',dispatched:true}};
    const html=render(returning,true);
    assert.match(html,/All items have physically returned/);assert.match(html,/Keep all out of stock/);
    assert.doesNotMatch(html,/Reject and resume order/);
    assert.match(render({...order,status:'Preparing',cancellationReview:{stage:'Rejected',note:'Courier could not stop delivery'}}),/Courier could not stop delivery/);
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
    const startChat=renderToStaticMarkup(createElement(Panel,{order,onUpdated:()=>{},chat:true,initialOpen:true}));
    assert.match(startChat,/data-action="request"/);
    assert.match(startChat,/Send concern/);
    assert.doesNotMatch(startChat,/>Request refund \/ contact admin</);
    const conversation=renderToStaticMarkup(createElement(Panel,{order:{...requested,refund:{...refund,messages:[{id:'test-reply',sender:'Admin',text:'Please describe the issue.',at:new Date().toISOString()}]}},onUpdated:()=>{},chat:true,initialOpen:true}));
    assert.match(conversation,/Conversation/);
    assert.match(conversation,/Return \/ refund details/);
    assert.match(conversation,/Please describe the issue/);
    assert.match(conversation,/aria-live="polite"/);
    assert.match(conversation,/data-action="message"/);
    const {default:Dock}=await vite.ssrLoadModule('/src/components/RefundChatDock.jsx');
    const launcher=renderToStaticMarkup(createElement(Dock,{order,onUpdated:()=>{}}));
    assert.match(launcher,/aria-haspopup="dialog"/);
    assert.match(launcher,/aria-expanded="false"/);
    assert.doesNotMatch(launcher,/data-action="request"/);
    const reopen=renderToStaticMarkup(createElement(Dock,{order:requested,onUpdated:()=>{}}));
    assert.match(reopen,/Chat with admin \/ view return/);
    const unread=renderToStaticMarkup(createElement(Dock,{order:{...requested,refund:{...refund,unread_admin_messages:2}},onUpdated:()=>{}}));
    assert.match(unread,/2 unread replies/);
    const {default:Bell}=await vite.ssrLoadModule('/src/components/CustomerNotificationBell.jsx');
    const bell=renderToStaticMarkup(createElement(MemoryRouter,null,createElement(Bell)));
    assert.match(bell,/Refund notifications, 0 unread/);assert.match(bell,/aria-haspopup="dialog"/);
    const navbar=await fs.readFile(new URL('../../src/components/Navbar.jsx',import.meta.url),'utf8');
    assert.match(navbar,/isLoggedIn&&<CustomerNotificationBell/);
    const {default:Drawer}=await vite.ssrLoadModule('/src/admin/OrderDetailsDrawer.jsx');
    const adminOverview=createElement(Panel,{admin:true,showMessages:false,order:requested,onUpdated:()=>{}});
    const adminMessages=createElement(Panel,{admin:true,chat:true,messagesOnly:true,order:requested,onUpdated:()=>{}});
    const overviewHtml=renderToStaticMarkup(adminOverview),messageHtml=renderToStaticMarkup(adminMessages);
    assert.match(overviewHtml,/Approve refund/);assert.doesNotMatch(overviewHtml,/data-action="message"/);
    assert.match(messageHtml,/Customer concern/);assert.match(messageHtml,/data-action="message"/);
    assert.match(messageHtml,/Add pictures/);assert.match(messageHtml,/image\/jpeg,image\/png,image\/webp/);
    assert.match(conversation,/Add pictures/);
    assert.doesNotMatch(messageHtml,/data-action="approve"/);assert.doesNotMatch(messageHtml,/aria-label="Chat sections"/);
    const cancelled={...requested,status:'Cancelled',deliveredAt:null,refundDeadline:null,refund:{...refund,request_type:'cancellation'}};
    for(const stage of ['Under Review','Awaiting Payment Details','Payment Details Submitted','Refund Processing']){
      const waiting=renderToStaticMarkup(createElement(Panel,{order:{...cancelled,refund:{...cancelled.refund,stage}},onUpdated:()=>{}}));
      assert.match(waiting,/No additional form is required/);
      assert.doesNotMatch(waiting,/data-action="payout-details"/);
      assert.doesNotMatch(waiting,/name="accountNumber"/);
      assert.doesNotMatch(waiting,/Submit payment details/);
    }
    const cancellationAdmin=renderToStaticMarkup(createElement(Panel,{admin:true,order:cancelled,onUpdated:()=>{}}));
    assert.match(cancellationAdmin,/name="reference"/);assert.match(cancellationAdmin,/Confirm Refund Sent/);
    assert.doesNotMatch(cancellationAdmin,/No confirmed receiving account|Record confirmed receiving account|Save confirmed account|name="accountNumber"/);
    assert.doesNotMatch(cancellationAdmin,/disabled=""[^>]*>Confirm Refund Sent/);
    assert.doesNotMatch(cancellationAdmin,/Approve cancellation refund/);
    assert.doesNotMatch(cancellationAdmin,/name="proof"/);
    const account={method:'GCash',accountName:'Test Customer',accountNumber:'09123456789'};
    const ready={...cancelled,onlinePaymentDetails:{paymentId:'pay_original',method:'gcash',billingName:'Test Customer',billingPhone:'09999999999'},refund:{...cancelled.refund,payout_details:account,payout_version:2}};
    const readyHtml=renderToStaticMarkup(createElement(Panel,{admin:true,order:ready,onUpdated:()=>{}}));
    assert.match(readyHtml,/09123456789/);assert.match(readyHtml,/pay_original/);
    assert.match(readyHtml,/billing contact is not a verified receiving account/);
    assert.doesNotMatch(readyHtml,/disabled=""[^>]*>Confirm Refund Sent/);
    const completed={...ready,refund:{...ready.refund,status:'Completed',stage:'Refund Successful',amount:100,reference:'REFUND-MANUAL-123',completed_at:new Date().toISOString()}};
    const customerHtml=renderToStaticMarkup(createElement(Panel,{order:completed,onUpdated:()=>{}}));
    assert.match(customerHtml,/REFUND-MANUAL-123/);
    assert.doesNotMatch(customerHtml,/Load original payment details/);
    assert.doesNotMatch(cancellationAdmin,/name="returnRequired"/);assert.doesNotMatch(cancellationAdmin,/Reject request/);
    assert.match(renderToStaticMarkup(createElement(Dock,{order:cancelled,onUpdated:()=>{}})),/Chat with admin \/ view return/);
    const drawer=renderToStaticMarkup(createElement(Drawer,{order:requested,onClose:()=>{},initialTab:'Messages',overviewContent:adminOverview,messagesContent:adminMessages}));
    assert.match(drawer,/id="order-tab-Messages"[^>]*aria-selected="true"/);
    assert.match(drawer,/id="order-panel-Messages"/);
    const withoutMessages=renderToStaticMarkup(createElement(Drawer,{order:requested,onClose:()=>{}}));
    assert.doesNotMatch(withoutMessages,/id="order-tab-Messages"/);
  } finally { await vite.close(); }
});
