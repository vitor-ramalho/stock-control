/** Single low-stock rule shared by Painel, Estoque and PDV so their counts agree. */
export const LOW_STOCK_THRESHOLD = 10;

export function isLowStock(quantity: number): boolean {
  return quantity > 0 && quantity <= LOW_STOCK_THRESHOLD;
}
