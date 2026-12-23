'use client';

import { Product } from '@/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Plus, Minus } from 'lucide-react';
import { formatDateTime } from '@/lib/labels';
import { isLowStock, formatQuantity } from '@/lib/stock';

interface StockTableProps {
  products: Product[];
  onStockIn: (product: Product) => void;
  onStockOut: (product: Product) => void;
}

export function StockTable({ products, onStockIn, onStockOut }: StockTableProps) {
  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="text-muted-foreground mb-2">Nenhum produto encontrado</p>
        <p className="text-sm text-muted-foreground">
          Cadastre produtos para gerenciar o estoque
        </p>
      </div>
    );
  }

  const getStockStatus = (quantity: number) => {
    if (quantity === 0) return { label: 'Sem estoque', variant: 'destructive' as const };
    if (isLowStock(quantity)) return { label: 'Estoque baixo', variant: 'secondary' as const };
    return { label: 'Em estoque', variant: 'default' as const };
  };

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Produto</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead className="text-center">Estoque atual</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Última atualização</TableHead>
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map((product) => {
            const status = getStockStatus(product.quantity);
            return (
              <TableRow key={product.id}>
                <TableCell>
                  <div>
                    <div className="font-medium">{product.name}</div>
                    {product.category && (
                      <div className="text-sm text-muted-foreground">
                        {product.category.name}
                      </div>
                    )}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-sm">{product.sku}</TableCell>
                <TableCell className="text-center">
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-2xl font-bold">{formatQuantity(product.quantity, product.unit)}</span>
                    {product.unit === 'UN' && <span className="text-sm text-muted-foreground">un.</span>}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(product.updatedAt)}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onStockIn(product)}
                      className="text-green-600 hover:text-green-700 hover:bg-green-50"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Entrada
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onStockOut(product)}
                      disabled={product.quantity === 0}
                      className="text-orange-600 hover:text-orange-700 hover:bg-orange-50"
                    >
                      <Minus className="h-4 w-4 mr-1" />
                      Saída
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
