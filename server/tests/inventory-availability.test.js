import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryAvailability} from '../../src/utils/inventoryAvailability.js';

test('Availability excludes unsellable records and keeps supply selling units', () => {
  const products = [
    {id:1,name:'Aloe',inventoryType:'succulent',tag:'Green',stock:1,status:'Available'},
    {id:2,name:'Aloe',inventoryType:'succulent',tag:'Green',stock:1,status:'Available'},
    {id:3,name:'Sold Aloe',inventoryType:'succulent',stock:1,status:'Sold'},
    {id:4,name:'Archived',inventoryType:'edible',stock:5,archivedAt:'2026-01-01'},
    {id:5,name:'Romaine',inventoryType:'edible',tag:'aquaponics',stock:3,status:'Low Stock'},
    {id:6,name:'Soil',inventoryType:'GARDENING_SUPPLY',variants:[
      {name:'1 kg',available_stock:4,selling_unit:'bags'},
      {name:'Old',available_stock:2,archived_at:'2026-01-01'},
      {name:'Empty',available_stock:0},
    ]},
  ];
  assert.equal(inventoryAvailability(products,'succulent')[0].quantity,2);
  assert.deepEqual(inventoryAvailability(products,'edible').map(row=>[row.tag,row.quantity,row.unit]),[['Romaine',3,'packs']]);
  const all=inventoryAvailability(products);
  assert.equal(all.length,4);
  assert.deepEqual([all[3].quantity,all[3].unit],[4,'bags']);
  assert.deepEqual(inventoryAvailability([]),[]);
});
