import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Product, ProductUnit } from '@/types';
import { itemCount, lineSubtotal } from '@/lib/stock';

export interface POSCartItem {
  lineId: string; // one line per weighing; UN products still merge into one line
  productId: string;
  name: string;
  sku: string;
  price: number;
  quantity: number;
  subtotal: number;
  stock: number;
  unit: ProductUnit;
  scaleLabel?: string; // 13-digit label this line came from; the server re-validates it
  weightSource?: WeightSource; // client-only compliance evidence; never sent to the server
}

export type WeightSource = 'scale' | 'manual' | 'label';

/** The product fields the cart needs to build a weighed line. */
export type WeighableProduct = Pick<Product, 'id' | 'name' | 'sku' | 'price' | 'quantity' | 'unit'>;

interface POSCartStore {
  items: POSCartItem[];
  addItem: (product: Product) => void;
  addWeighedLine: (
    product: WeighableProduct,
    quantity: number,
    subtotal?: number,
    scaleLabel?: string,
    weightSource?: WeightSource
  ) => boolean;
  updateWeighedLine: (lineId: string, quantity: number) => void;
  replaceWeight: (lineId: string, quantity: number, source?: 'scale' | 'manual') => void;
  removeItem: (lineId: string) => void;
  updateQuantity: (lineId: string, quantity: number) => void;
  incrementQuantity: (lineId: string) => void;
  decrementQuantity: (lineId: string) => void;
  clearCart: () => void;
}

// Derived values are plain functions of `items`, not store getters: with the React Compiler a
// stable getter call is memoized and never recomputes (the "Cart (0)" bug).
export const cartSubtotal = (items: POSCartItem[]) =>
  Math.round(items.reduce((sum, item) => sum + item.subtotal, 0) * 100) / 100;

// AC28: UN adds its quantity, any other unit adds 1 per line.
export const cartUnitCount = (items: POSCartItem[]) => itemCount(items);

/** Quantity of a product already in the cart, optionally ignoring one line (the one being edited). */
export const reservedQuantity = (items: POSCartItem[], productId: string, exceptLineId?: string) =>
  items.reduce(
    (sum, i) => (i.productId === productId && i.lineId !== exceptLineId ? sum + i.quantity : sum),
    0
  );

export const usePOSCartStore = create<POSCartStore>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: (product: Product) => {
        if (product.unit && product.unit !== 'UN') return; // weighed products go through addWeighedLine
        const { items } = get();
        const existingItem = items.find((item) => item.productId === product.id);
        const price = Number(product.price);
        const stock = Number(product.quantity);

        if (existingItem) {
          // Check stock availability
          if (existingItem.quantity >= stock) {
            return; // Cannot add more than available stock
          }

          set({
            items: items.map((item) =>
              item.lineId === existingItem.lineId
                ? {
                    ...item,
                    quantity: item.quantity + 1,
                    subtotal: lineSubtotal(item.quantity + 1, item.price),
                  }
                : item
            ),
          });
        } else {
          // Add new item
          if (stock <= 0) {
            return; // Cannot add out-of-stock item
          }

          const newItem: POSCartItem = {
            lineId: crypto.randomUUID(),
            productId: product.id,
            name: product.name,
            sku: product.sku,
            price,
            quantity: 1,
            subtotal: price,
            stock,
            unit: 'UN',
          };

          set({ items: [...items, newItem] });
        }
      },

      // Always a new line: two weighings are two packages.
      addWeighedLine: (product, quantity, subtotal, scaleLabel, weightSource) => {
        const { items } = get();
        const stock = Number(product.quantity);
        const price = Number(product.price);
        if (quantity <= 0 || reservedQuantity(items, product.id) + quantity > stock + 1e-9) return false;

        set({
          items: [
            ...items,
            {
              lineId: crypto.randomUUID(),
              productId: product.id,
              name: product.name,
              sku: product.sku,
              price,
              quantity,
              subtotal: subtotal ?? lineSubtotal(quantity, price),
              stock,
              unit: product.unit,
              scaleLabel,
              weightSource: scaleLabel ? 'label' : (weightSource ?? 'manual'),
            },
          ],
        });
        return true;
      },

      // Editing the weight invalidates a scanned label: the line is repriced at the product price.
      updateWeighedLine: (lineId, quantity) => get().replaceWeight(lineId, quantity, 'manual'),

      // A new weighing (scale re-read or typed) replaces the line's weight and its source.
      replaceWeight: (lineId, quantity, source = 'scale') => {
        const { items } = get();
        const item = items.find((i) => i.lineId === lineId);
        if (!item || quantity <= 0) return;
        if (reservedQuantity(items, item.productId, lineId) + quantity > item.stock + 1e-9) return;

        set({
          items: items.map((i) =>
            i.lineId === lineId
              ? { ...i, quantity, subtotal: lineSubtotal(quantity, i.price), scaleLabel: undefined, weightSource: source }
              : i
          ),
        });
      },

      removeItem: (lineId: string) => {
        set({ items: get().items.filter((item) => item.lineId !== lineId) });
      },

      updateQuantity: (lineId: string, quantity: number) => {
        const { items } = get();
        const item = items.find((i) => i.lineId === lineId);

        if (!item) return;

        // Validate quantity
        if (quantity <= 0) {
          get().removeItem(lineId);
          return;
        }

        if (quantity > item.stock) {
          return; // Cannot exceed stock
        }

        set({
          items: items.map((i) =>
            i.lineId === lineId
              ? {
                  ...i,
                  quantity,
                  subtotal: lineSubtotal(quantity, i.price),
                }
              : i
          ),
        });
      },

      incrementQuantity: (lineId: string) => {
        const item = get().items.find((i) => i.lineId === lineId);
        if (item && item.quantity < item.stock) {
          get().updateQuantity(lineId, item.quantity + 1);
        }
      },

      decrementQuantity: (lineId: string) => {
        const item = get().items.find((i) => i.lineId === lineId);
        if (item) {
          get().updateQuantity(lineId, item.quantity - 1);
        }
      },

      clearCart: () => {
        set({ items: [] });
      },
    }),
    {
      name: 'pos-cart-storage',
      version: 1,
      // v0 lines had no lineId/unit: the product id was the line key and every product was UN
      migrate: (persisted) => {
        const state = persisted as { items?: Array<Partial<POSCartItem> & { productId: string }> };
        return {
          ...state,
          items: (state.items ?? []).map((i) => ({
            ...i,
            lineId: i.lineId ?? i.productId,
            unit: i.unit ?? 'UN',
          })),
        };
      },
    }
  )
);
