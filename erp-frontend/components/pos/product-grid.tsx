'use client';

import { formatCurrency } from '@/lib/currency';
import { Product } from '@/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Package, AlertTriangle, Plus } from 'lucide-react';
import { usePOSCartStore, reservedQuantity } from '@/store/pos-cart';
import { isLowStock, formatQuantity, unitPriceSuffix } from '@/lib/stock';
import { usePOSWeightDialog } from '@/store/pos-weight-dialog';

// Columns follow the space actually left beside the 400px cart, so cards stay >= 160px (badges/prices never clip)
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(min(160px,100%),1fr))] gap-4';

interface ProductGridProps {
  products: Product[];
  isLoading?: boolean;
}

export function ProductGrid({ products, isLoading }: ProductGridProps) {
  const addItem = usePOSCartStore((state) => state.addItem);
  const cartItems = usePOSCartStore((state) => state.items);
  const openWeightDialog = usePOSWeightDialog((state) => state.open);

  if (isLoading) {
    return (
      <div className={GRID_CLASS}>
        {[...Array(8)].map((_, i) => (
          <Card key={i} className="animate-pulse">
            <CardContent className="p-4">
              <div className="aspect-square bg-muted rounded-lg mb-3" />
              <div className="h-4 bg-muted rounded mb-2" />
              <div className="h-3 bg-muted rounded w-2/3" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <Package className="h-16 w-16 text-muted-foreground mb-4" />
        <p className="text-lg font-medium text-muted-foreground mb-2">Nenhum produto encontrado</p>
        <p className="text-sm text-muted-foreground">
          Ajuste a busca ou cadastre produtos
        </p>
      </div>
    );
  }

  return (
    <div className={GRID_CLASS}>
      {products.map((product) => {
        const price = Number(product.price);
        const stock = Number(product.quantity);
        const lowStock = isLowStock(stock);
        const isOutOfStock = stock <= 0;
        // non-UN products sell past zero stock (the weight dialog warns); UN is blocked
        const blocked = isOutOfStock && product.unit === 'UN';
        // weighed products can have several lines: sum them
        const cartQuantity = reservedQuantity(cartItems, product.id);
        const inCart = cartQuantity > 0;

        return (
          <Card
            key={product.id}
            className={`group cursor-pointer transition-all hover:shadow-md ${
              blocked ? 'opacity-50' : ''
            } ${inCart ? 'ring-2 ring-primary' : ''}`}
            onClick={() =>
              !blocked &&
              (product.unit !== 'UN' ? openWeightDialog({ product }) : addItem(product))
            }
          >
            <CardContent className="p-4">
              {/* Product Image Placeholder */}
              <div className="aspect-square bg-gradient-to-br from-neutral-100 to-neutral-200 rounded-lg mb-3 flex items-center justify-center relative overflow-hidden">
                <Package className="h-12 w-12 text-neutral-400" />

                {/* One wrapping row so the cart and stock badges never overlap on narrow cards */}
                <div className="absolute inset-x-2 top-2 flex flex-wrap items-start justify-between gap-1">
                  {inCart && (
                    <Badge variant="default" className="text-xs">
                      No carrinho: {formatQuantity(cartQuantity, product.unit)}
                    </Badge>
                  )}

                  {/* Stock Badge */}
                  <div className="ml-auto">
                    {isOutOfStock ? (
                      <Badge variant="destructive" className="text-xs">
                        Esgotado
                      </Badge>
                    ) : lowStock ? (
                      <Badge variant="secondary" className="text-xs bg-yellow-500 text-white">
                        <AlertTriangle className="h-3 w-3 mr-1" />
                        Baixo
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">
                        {formatQuantity(stock, product.unit)}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Add Button Overlay */}
                {!blocked && (
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Button size="sm" variant="secondary">
                      <Plus className="h-4 w-4 mr-2" />
                      Adicionar
                    </Button>
                  </div>
                )}
              </div>

              {/* Product Info */}
              <div className="space-y-1">
                <h3 className="font-semibold text-sm line-clamp-2 min-h-[2.5rem]">
                  {product.name}
                </h3>
                <p className="text-xs text-muted-foreground">{product.sku}</p>
                <div className="pt-1">
                  <span className="text-lg font-bold text-green-600">
                    {formatCurrency(price)}{unitPriceSuffix(product.unit)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
