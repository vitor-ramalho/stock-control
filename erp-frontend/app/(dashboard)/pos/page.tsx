'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useSearchProducts, searchProducts, productSearchKey, useScaleLabelLookup } from '@/hooks/use-products';
import { usePOSCartStore } from '@/store/pos-cart';
import { useCurrentCashRegister } from '@/hooks/use-cash-register';
import { CheckoutResponse, useScaleLabelConfig } from '@/hooks/use-pos';
import { usePOSWeightDialog } from '@/store/pos-weight-dialog';
import { WeightDialogHost } from '@/components/pos/weight-dialog-host';
import { apiErrorMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/currency';
import { formatQuantity } from '@/lib/stock';
import { ProductSearchBar } from '@/components/pos/product-search-bar';
import { ProductGrid } from '@/components/pos/product-grid';
import { CartPanel } from '@/components/pos/cart-panel';
import { CheckoutDialog } from '@/components/pos/checkout-dialog';
import { ReceiptDialog } from '@/components/pos/receipt-dialog';
import { Store, AlertCircle, Scale } from 'lucide-react';
import { useScaleConnection } from '@/hooks/use-scale-connection';
import { ScaleSettingsDialog } from '@/components/pos/scale-settings-dialog';
import { ScaleStatusChip } from '@/components/pos/scale-status-chip';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';

function POSPage() {
  const [searchQuery, setSearchQuery] = useState('');
  // Remounts the search bar so its local (debounced) text is cleared too.
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isScaleOpen, setIsScaleOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any

  const { data: products = [], isLoading } = useSearchProducts(searchQuery);
  const { data: cashRegister } = useCurrentCashRegister();
  const { items, clearCart, addItem, addWeighedLine } = usePOSCartStore();
  const openWeightDialog = usePOSWeightDialog((s) => s.open);
  const queryClient = useQueryClient();
  const { data: labelConfig } = useScaleLabelConfig();
  const labelLookup = useScaleLabelLookup();

  useScaleConnection();

  const resetSearch = () => {
    setSearchQuery('');
    setSearchResetKey((key) => key + 1);
  };

  // Exactly one match is added (weighed products open the weight dialog). Returns whether it was handled.
  const addBySearch = async (value: string) => {
    try {
      const results = await queryClient.fetchQuery({
        queryKey: productSearchKey(value),
        queryFn: () => searchProducts(value),
      });
      if (results.length !== 1) return false;
      const [product] = results;
      if (product.unit !== 'UN') openWeightDialog({ product });
      else addItem(product);
      return true;
    } catch {
      return false; // the debounced search already surfaces its own empty/error state
    }
  };

  // Enter in the search bar: a scale label (13 digits, leading 2, reading enabled) goes to the server
  // parser; otherwise exactly one match is added (weighed products open the weight dialog).
  const handleSearchSubmit = async (value: string) => {
    if (!value) return;

    if (labelConfig && /^2\d{12}$/.test(value)) {
      try {
        const { product, quantity, subtotal } = await labelLookup.mutateAsync(value);
        if (addWeighedLine(product, quantity, subtotal, value)) {
          toast.success(`${product.name}: ${formatQuantity(quantity, product.unit)} - ${formatCurrency(subtotal)}`);
        } else {
          toast.error('Quantidade inválida na etiqueta');
        }
        resetSearch();
        return;
      } catch (error) {
        const err = error as { response?: { status?: number; data?: { message?: string } } };
        // Unknown PLU: may still be an in-house prefix-2 barcode, so fall through to the normal search.
        if (err.response?.status !== 404) {
          toast.error(apiErrorMessage(error, 'Não foi possível ler a etiqueta'));
          resetSearch();
          return;
        }
        if (await addBySearch(value)) {
          resetSearch();
          return;
        }
        toast.error(apiErrorMessage(error, 'Produto não encontrado'));
        resetSearch();
        return;
      }
    }

    if (await addBySearch(value)) resetSearch();
  };

  const handleCheckout = () => {
    if (items.length === 0) return;
    setIsCheckoutOpen(true);
  };

  const handleCheckoutSuccess = (data: CheckoutResponse) => {
    // Prepare receipt data
    const receipt = {
      saleId: data.saleId,
      receiptNumber: data.receiptNumber,
      subtotal: data.subtotal,
      discount: data.discount,
      tax: data.tax,
      total: data.total,
      change: data.change,
      createdAt: data.createdAt,
      items: items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        price: item.price,
        subtotal: item.subtotal,
      })),
      paymentMethod: data.paymentMethod || 'cash',
      customerName: data.customerName,
    };

    setReceiptData(receipt);
    clearCart();
    setIsCheckoutOpen(false);
    setIsReceiptOpen(true);
  };

  const handleNewSale = () => {
    setReceiptData(null);
    setSearchQuery('');
    setSearchResetKey((key) => key + 1);
  };

  // Check if cash register is open
  if (!cashRegister) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Store className="h-6 w-6" />
            <h1 className="text-3xl font-bold tracking-tight">Ponto de Venda (PDV)</h1>
          </div>
        </div>

        <Alert className="border-orange-200 bg-orange-50">
          <AlertCircle className="h-4 w-4 text-orange-600" />
          <AlertTitle className="text-orange-900">Caixa Fechado</AlertTitle>
          <AlertDescription className="text-orange-700">
            Você precisa abrir o caixa antes de realizar vendas.
          </AlertDescription>
        </Alert>

        <Link href="/cash">
          <Button>
            Ir para Caixa
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col">
      {/* Header */}
      <div className="flex-none pb-4">
        <div className="flex items-center gap-2">
          <Store className="h-6 w-6" />
          <h1 className="text-3xl font-bold tracking-tight">Ponto de Venda (PDV)</h1>
          <div className="ml-auto flex items-center gap-3">
            <ScaleStatusChip onClick={() => setIsScaleOpen(true)} />
            <Button variant="outline" size="sm" onClick={() => setIsScaleOpen(true)}>
              <Scale className="h-4 w-4 mr-2" />
              Balança
            </Button>
          </div>
        </div>
        <p className="text-muted-foreground mt-1">
          Caixa aberto{cashRegister.user?.name ? ` • Operador: ${cashRegister.user.name}` : ''}
        </p>
      </div>

      {/* Main Content - Two Column Layout */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-6 min-h-0">
        {/* Left Column - Products */}
        <div className="flex flex-col min-h-0">
          {/* Search Bar */}
          <div className="flex-none mb-4">
            <ProductSearchBar
              key={searchResetKey}
              value={searchQuery}
              onChange={setSearchQuery}
              onSubmit={handleSearchSubmit}
              placeholder="Buscar produtos por nome, SKU ou escanear código de barras..."
            />
          </div>

          {/* Product Grid - Scrollable */}
          <div className="flex-1 overflow-y-auto">
            <ProductGrid products={products} isLoading={isLoading} />
          </div>
        </div>

        {/* Right Column - Cart */}
        <div className="flex flex-col min-h-0">
          <CartPanel onCheckout={handleCheckout} />
        </div>
      </div>

      {/* Dialogs */}
      <CheckoutDialog
        open={isCheckoutOpen}
        onOpenChange={setIsCheckoutOpen}
        onSuccess={handleCheckoutSuccess}
      />

      <WeightDialogHost />

      {isScaleOpen && <ScaleSettingsDialog onClose={() => setIsScaleOpen(false)} />}

      <ReceiptDialog
        open={isReceiptOpen}
        onOpenChange={setIsReceiptOpen}
        data={receiptData}
        onNewSale={handleNewSale}
      />
    </div>
  );
}

export default withAuth(withModule(POSPage, 'pdv'), ['admin', 'manager', 'cashier']);
