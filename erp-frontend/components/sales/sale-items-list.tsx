'use client';

import { formatCurrency } from '@/lib/currency';
import { formatQuantity } from '@/lib/stock';
import { SaleItem } from '@/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface SaleItemsListProps {
  items: SaleItem[];
}

export function SaleItemsList({ items }: SaleItemsListProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        Nenhum item nesta venda
      </div>
    );
  }

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Produto</TableHead>
            <TableHead className="text-center">Qtd.</TableHead>
            <TableHead className="text-right">Preço unit.</TableHead>
            <TableHead className="text-right">Subtotal</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const quantity = Number(item.quantity);
            const unitPrice = Number(item.unitPrice);
            const subtotal = Number(item.subtotal);

            return (
              <TableRow key={item.id}>
                <TableCell>
                  <div>
                    <div className="font-medium">{item.product?.name || 'Produto desconhecido'}</div>
                    {item.product?.sku && (
                      <div className="text-sm text-muted-foreground">
                        SKU: {item.product.sku}
                      </div>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-center font-medium">
                  {formatQuantity(quantity, item.unit)}
                </TableCell>
                <TableCell className="text-right">
                  {formatCurrency(unitPrice)}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {formatCurrency(subtotal)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
