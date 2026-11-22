// Availability comes from the overview DTO, after reservations and allocations.
export function inventoryAvailability(products, type = 'all') {
  const rows = [];
  for (const product of products) {
    if (product.archivedAt || product.soldAt || product.status === 'Sold') continue;
    if (type !== 'all' && product.inventoryType !== type) continue;
    if (product.inventoryType === 'GARDENING_SUPPLY') {
      for (const variant of product.variants || []) {
        if (variant.archived_at || !(Number(variant.available_stock) > 0)) continue;
        rows.push({productId: product.id, name: product.name, tag: variant.name, type: 'Gardening Supplies', quantity: Number(variant.available_stock), unit: variant.selling_unit || 'units'});
      }
      continue;
    }
    if (!(Number(product.stock) > 0)) continue;
    if (product.inventoryType === 'succulent' && product.status !== 'Available') continue;
    const edible = product.inventoryType === 'edible';
    const tag = edible && (!product.tag || product.tag.toLowerCase() === 'aquaponics') ? product.name : product.tag || 'Untagged';
    const existing = type !== 'all' && rows.find(row => row.name === product.name && row.tag === tag && row.type === (edible ? 'Lettuce' : 'Succulent'));
    if (existing) existing.quantity += Number(product.stock);
    else rows.push({productId: product.id, name: product.name, tag, type: edible ? 'Lettuce' : 'Succulent', quantity: Number(product.stock), unit: edible ? 'packs' : 'plants'});
  }
  return rows;
}
