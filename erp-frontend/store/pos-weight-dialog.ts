import { create } from 'zustand';
import type { WeighableProduct } from '@/store/pos-cart';

/** What the weight dialog is weighing; `lineId` set means editing that cart line. */
export interface WeightTarget {
  product: WeighableProduct;
  lineId?: string;
  initialQuantity?: number;
  forceScale?: boolean; // re-weigh a scale line: always starts in scale mode
}

// UI-only: which weighing is being entered. The cart itself stays in pos-cart.
interface POSWeightDialogStore {
  target: WeightTarget | null;
  open: (target: WeightTarget) => void;
  close: () => void;
}

export const usePOSWeightDialog = create<POSWeightDialogStore>()((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
