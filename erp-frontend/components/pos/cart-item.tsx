'use client';

import { formatCurrency } from '@/lib/currency';
import { POSCartItem } from '@/store/pos-cart';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Minus, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatQuantity, unitPriceSuffix } from '@/lib/stock';

interface CartItemComponentProps {
  item: POSCartItem;
  onIncrement: () => void;
  onDecrement: () => void;
  onUpdateQuantity: (quantity: number) => void;
  onRemove: () => void;
  onEditWeight: () => void;
  onReweigh: () => void;
}

export function CartItemComponent({
  item,
  onIncrement,
  onDecrement,
  onUpdateQuantity,
  onRemove,
  onEditWeight,
  onReweigh,
}: CartItemComponentProps) {
  const handleQuantityChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value) || 1;
    if (value > 0 && value <= item.stock) {
      onUpdateQuantity(value);
    }
  };

  const canIncrement = item.quantity < item.stock;
  const weighed = item.unit !== 'UN';
  const fromScale = item.weightSource === 'scale';

  return (
    <div
      className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg"
      tabIndex={fromScale ? 0 : undefined}
      onKeyDown={(e) => {
        if (fromScale && e.key === 'F2') {
          e.preventDefault();
          onReweigh();
        }
      }}
    >
      {/* Product Info */}
      <div className="flex-1 min-w-0">
        <h4 className="font-medium text-sm line-clamp-1">{item.name}</h4>
        <p className="text-xs text-muted-foreground">{item.sku}</p>
        <p className="text-sm font-semibold text-green-600 mt-1">
          {weighed
            ? `${formatQuantity(item.quantity, item.unit)} × ${formatCurrency(item.price)}${unitPriceSuffix(item.unit)}`
            : `${formatCurrency(item.price)} × ${item.quantity}`}
        </p>
      </div>

      {/* Quantity Controls: weighed lines are edited through the weight dialog */}
      {fromScale ? (
        // read-only: the weight changes only by weighing again (F2 / Repesar)
        <div className="flex items-center gap-1">
          <span className="text-sm font-medium px-2">{formatQuantity(item.quantity, item.unit)} · balança</span>
          <Button
            size="icon"
            variant="outline"
            className="h-8 w-8"
            onClick={onReweigh}
            aria-label={`Repesar ${item.name} (F2)`}
            title="Repesar (F2)"
          >
            <RefreshCw className="h-3 w-3" />
          </Button>
        </div>
      ) : item.scaleLabel ? (
        // scanned label: read-only, rescan to change
        <span className="text-sm font-medium px-2">{formatQuantity(item.quantity, item.unit)}</span>
      ) : weighed ? (
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          onClick={onEditWeight}
          aria-label={`Editar quantidade de ${item.name}`}
        >
          {formatQuantity(item.quantity, item.unit)}
        </Button>
      ) : (
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="outline"
            className="h-8 w-8"
            onClick={onDecrement}
            disabled={item.quantity <= 1}
            aria-label={`Diminuir quantidade de ${item.name}`}
          >
            <Minus className="h-3 w-3" />
          </Button>
        
          <Input
            type="number"
            min="1"
            max={item.stock}
            value={item.quantity}
            onChange={handleQuantityChange}
            aria-label={`Quantidade de ${item.name}`}
            className="w-14 h-8 text-center px-1"
          />
        
          <Button
            size="icon"
            variant="outline"
            className="h-8 w-8"
            onClick={onIncrement}
            disabled={!canIncrement}
            aria-label={`Aumentar quantidade de ${item.name}`}
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Subtotal & Remove */}
      <div className="flex flex-col items-end gap-1">
        <span className="font-bold text-sm">
          {formatCurrency(item.subtotal)}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="h-6 w-6 text-destructive hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remover ${item.name} do carrinho`}
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
}
