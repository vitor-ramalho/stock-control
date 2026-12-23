'use client';

import { usePOSWeightDialog } from '@/store/pos-weight-dialog';
import { usePOSCartStore, reservedQuantity } from '@/store/pos-cart';
import { WeightDialog } from './weight-dialog';

/** Mounts the weight dialog for whatever the PDV is currently weighing (grid click, Enter, or editing a line). */
export function WeightDialogHost() {
  const target = usePOSWeightDialog((s) => s.target);
  const closeDialog = usePOSWeightDialog((s) => s.close);
  const items = usePOSCartStore((s) => s.items);
  const addWeighedLine = usePOSCartStore((s) => s.addWeighedLine);
  const updateWeighedLine = usePOSCartStore((s) => s.updateWeighedLine);

  // The dialog unmounts with the target, so focus goes back to the search bar by hand.
  const close = () => {
    closeDialog();
    requestAnimationFrame(() => document.getElementById('pos-search-input')?.focus());
  };

  if (!target) return null;
  const { product, lineId, initialQuantity } = target;
  const available = Math.max(0, Number(product.quantity) - reservedQuantity(items, product.id, lineId));

  return (
    <WeightDialog
      open
      onOpenChange={(open) => !open && close()}
      name={product.name}
      unit={product.unit}
      price={Number(product.price)}
      available={available}
      initialQuantity={initialQuantity}
      onConfirm={(quantity) => {
        if (lineId) updateWeighedLine(lineId, quantity);
        else addWeighedLine(product, quantity);
        close();
      }}
    />
  );
}
