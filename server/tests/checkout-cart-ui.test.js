import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';

test('Successful checkout clears cart before returning the order for COD or payment redirect; failed checkout keeps it',async()=>{
  const originalFetch=globalThis.fetch,originalStorage=globalThis.localStorage;
  globalThis.localStorage={getItem:()=>null};
  const vite=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),appType:'custom',
    plugins:[{name:'capture-checkout-props',enforce:'pre',transform(_code,id){if(id.replaceAll('\\','/').endsWith('/customer/sections/CheckoutSection.jsx'))return 'export default function Section(props){globalThis.__checkoutCartProps=props;return null;}';}}],
    esbuild:{jsx:'automatic'},server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true,include:[]}});
  try{
    const {default:Page}=await vite.ssrLoadModule('/src/components/Pages/CheckoutPage.jsx');
    const {unavailableCartPlantIds}=await vite.ssrLoadModule('/src/utils/customerCart.js');
    const items=[{id:1,productId:1,inventoryType:'succulent',qty:1,price:600}];
    const render=props=>renderToStaticMarkup(createElement(MemoryRouter,null,createElement(Page,props)));
    for(const paymentMethod of ['COD','ONLINE']){
      const calls=[];const saved={id:90,paymentMethod,checkoutUrl:paymentMethod==='ONLINE'?'https://payment.example/checkout':''};
      globalThis.fetch=async()=>Response.json(saved);
      render({cartItems:items,onOrderPlaced:order=>calls.push(order.id)});
      const props=globalThis.__checkoutCartProps;
      const order=await props.onPlaceOrder({paymentMethod,items});
      assert.deepEqual(calls,[90]);assert.equal(order.id,90);
      props.onOrderPlaced(order,{redirectToOrders:false});assert.deepEqual(calls,[90]);
    }
    let cleared=false;
    render({cartItems:items,onOrderPlaced:()=>{cleared=true;}});
    globalThis.fetch=async()=>Response.json({error:'Stock changed'},{status:409});
    await assert.rejects(()=>globalThis.__checkoutCartProps.onPlaceOrder({items}),/Stock changed/);assert.equal(cleared,false);
    globalThis.fetch=async()=>Response.json({});
    await assert.rejects(()=>globalThis.__checkoutCartProps.onPlaceOrder({items}),/check My Orders/);assert.equal(cleared,false);
    const empty=render({cartItems:[]});assert.match(empty,/Your cart is empty/);assert.doesNotMatch(empty,/<form/);
    assert.deepEqual(unavailableCartPlantIds([...items,{id:2,inventoryType:'succulent'},{id:3,inventoryType:'GARDENING_SUPPLY',qty:2}],
      [{id:1,stock:0,status:'Reserved'},{id:3,stock:0}]),[1,2]);
    assert.deepEqual(unavailableCartPlantIds(items,[{id:1,stock:1,status:'Available'}]),[]);
    assert.deepEqual(unavailableCartPlantIds(items,{}),[]);
  }finally{globalThis.fetch=originalFetch;globalThis.localStorage=originalStorage;delete globalThis.__checkoutCartProps;await vite.close();}
});
