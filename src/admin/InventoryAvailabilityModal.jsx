import {Leaf, Package, Sprout} from 'lucide-react';
import Modal from './InventoryModal';
import {inventoryAvailability} from '../utils/inventoryAvailability';

export default function InventoryAvailabilityModal({products, type, onClose}) {
  const rows = inventoryAvailability(products, type);
  const lettuce = type === 'edible';
  const all = type === 'all';
  const title = all ? 'All Available Products' : lettuce ? 'Available Lettuce Packs' : 'Available Succulents';
  const Icon = all ? Package : lettuce ? Leaf : Sprout;
  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  const colors = {white: 'bg-white border-slate-300', green: 'bg-green-600 border-green-700', red: 'bg-red-600 border-red-700', pink: 'bg-pink-400 border-pink-500'};
  return <Modal title={title} onClose={onClose}>
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-900">
      <Icon size={28} aria-hidden="true"/>
      <p className="text-xl font-bold">{all ? `${new Set(rows.map(row => row.productId)).size} products with available stock` : `${total} ${lettuce ? 'packs' : 'plants'} available`}</p>
      {lettuce && <span className="text-sm font-medium sm:ml-auto">400 g per pack</span>}
    </div>
    <div className="max-h-[50dvh] overflow-auto rounded-xl border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700"><tr>
          <th scope="col" className="px-4 py-3">{lettuce ? 'Lettuce / Variety' : all ? 'Product' : 'Succulent'}</th>
          {all && <th scope="col" className="px-4 py-3">Type</th>}
          <th scope="col" className="px-4 py-3">Tag / {all ? 'Variant' : 'Variety'}</th>
          <th scope="col" className="px-4 py-3">Available</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-200">{rows.map((row, index) => <tr key={index}>
          <td className="px-4 py-3 font-medium">{row.name}</td>
          {all && <td className="px-4 py-3">{row.type}</td>}
          <td className="px-4 py-3"><span className="inline-flex items-center gap-2">{colors[row.tag.toLowerCase()] && <span aria-hidden="true" className={`h-5 w-5 shrink-0 rounded-md border ${colors[row.tag.toLowerCase()]}`}/>} {row.tag}</span></td>
          <td className="whitespace-nowrap px-4 py-3 font-bold text-emerald-800">{row.quantity} {row.quantity === 1 && ['plants', 'packs'].includes(row.unit) ? row.unit.slice(0, -1) : row.unit}</td>
        </tr>)}{!rows.length && <tr><td colSpan={all ? 4 : 3} className="p-8 text-center text-slate-500">No available stock right now.</td></tr>}</tbody>
      </table>
    </div>
    <div className="mt-5 flex justify-end"><button type="button" onClick={onClose} className="rounded-xl bg-emerald-800 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">Close</button></div>
  </Modal>;
}
