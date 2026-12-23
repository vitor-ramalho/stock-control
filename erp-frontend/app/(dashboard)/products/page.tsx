'use client';

import { useState } from 'react';
import { useRestrictedProps } from '@/hooks/use-plan';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useProducts, useCreateProduct, useUpdateProduct, useDeleteProduct } from '@/hooks/use-products';
import { useCategories } from '@/hooks/use-categories';
import { useScaleLabelConfig } from '@/hooks/use-pos';
import { useModules } from '@/hooks/use-modules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency } from '@/lib/currency';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Pencil, Trash2, Scale } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState, EmptyState } from '@/components/ui/states';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Product } from '@/types';
import { formatQuantity, parseQuantity, unitPriceSuffix } from '@/lib/stock';
import { ScaleLabelSettingsDialog } from '@/components/products/scale-label-settings-dialog';
import { ProductFormFields, ProductFormValues, maxPlu } from '@/components/products/product-form-fields';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';

const productSchema = z
  .object({
    name: z.string().min(1, 'Nome é obrigatório'),
    sku: z.string().min(1, 'SKU é obrigatório'),
    barcode: z.string().optional(),
    description: z.string().optional(),
    price: z.number().min(0, 'Preço deve ser positivo'),
    cost: z.number().min(0, 'Custo deve ser positivo'),
    quantity: z.string(),
    unit: z.enum(['UN', 'KG', 'L', 'M']),
    scaleCode: z
      .string()
      .regex(/^\d{0,6}$/, 'Use apenas números (até 6 dígitos)')
      .refine((v) => v === '' || Number(v) >= 1, 'Código deve ser maior que zero')
      .optional(),
    categoryId: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    const q = parseQuantity(v.quantity, v.unit, true);
    if (q.error !== undefined) ctx.addIssue({ code: 'custom', path: ['quantity'], message: q.error });
  });

function ProductsPage() {
  const restrictedProps = useRestrictedProps();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isScaleOpen, setIsScaleOpen] = useState(false);

  const { data: products, isLoading, error } = useProducts();
  const { data: categories } = useCategories();
  const { data: labelConfig } = useScaleLabelConfig();
  const { isEnabled } = useModules();
  const createMutation = useCreateProduct();
  const updateMutation = useUpdateProduct();
  const deleteMutation = useDeleteProduct();

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      description: '',
      price: 0,
      cost: 0,
      quantity: '0',
      unit: 'UN',
      scaleCode: '',
      categoryId: '',
    },
  });

  const onSubmit = async (formData: ProductFormValues) => {
    // schema already validated the text; this only converts it
    const quantity = parseQuantity(formData.quantity, formData.unit, true).value ?? 0;
    // backend validates categoryId as UUID, so "no category" must be omitted, not ''
    const data = {
      ...formData,
      quantity,
      scaleCode: formData.scaleCode ? Number(formData.scaleCode) : null,
      categoryId: formData.categoryId || undefined,
    };
    const max = maxPlu(labelConfig);
    if (max !== null && data.scaleCode !== null && data.scaleCode > max) {
      form.setError('scaleCode', { message: `Código acima do limite da etiqueta (máx. ${max})` });
      return;
    }
    try {
      if (editingProduct) {
        await updateMutation.mutateAsync({ id: editingProduct.id, data });
        setEditingProduct(null);
      } else {
        await createMutation.mutateAsync(data);
        setIsCreateOpen(false);
      }
      form.reset();
    } catch (error) {
      // the hook already toasts (except 409): a duplicate PLU is shown only on its field
      const err = error as { response?: { status?: number; data?: { message?: string } } };
      if (err.response?.status === 409) {
        form.setError('scaleCode', { message: err.response.data?.message ?? 'Código de balança já usado' });
      }
    }
  };

  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    form.reset({
      name: product.name,
      sku: product.sku,
      barcode: product.barcode || '',
      description: product.description || '',
      price: Number(product.price),
      cost: Number(product.cost),
      quantity: String(product.quantity).replace('.', ','),
      unit: product.unit,
      scaleCode: product.scaleCode ? String(product.scaleCode) : '',
      categoryId: product.categoryId || '',
    });
  };

  const handleDelete = async () => {
    if (deletingId) {
      await deleteMutation.mutateAsync(deletingId);
      setDeletingId(null);
    }
  };

  if (isLoading) return <PageLoading />;
  if (error) return <ErrorState message="Falha ao carregar produtos" />;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Produtos</h1>
          <p className="text-muted-foreground">Gerencie seu catálogo de produtos</p>
        </div>
        <div className="flex gap-2">
        {isEnabled('pdv') && (
          <Button variant="outline" onClick={() => setIsScaleOpen(true)}>
            <Scale className="mr-2 h-4 w-4" />Etiqueta de balança
          </Button>
        )}
        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button {...restrictedProps}><Plus className="mr-2 h-4 w-4" />Adicionar Produto</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>Criar Produto</DialogTitle>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nome</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="sku"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>SKU</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <ProductFormFields form={form} />
                  <FormField
                    control={form.control}
                    name="categoryId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Categoria</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione a categoria" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {categories?.map((cat) => (
                              <SelectItem key={cat.id} value={cat.id}>
                                {cat.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="barcode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Código de Barras (Opcional)</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Descrição (Opcional)</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Criando...' : 'Criar Produto'}
                </Button>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <ScaleLabelSettingsDialog open={isScaleOpen} onOpenChange={setIsScaleOpen} />

      <Card>
        <CardHeader>
          <CardTitle>Todos os Produtos</CardTitle>
        </CardHeader>
        <CardContent>
          {!products || products.length === 0 ? (
            <EmptyState
              title="Nenhum produto"
              description="Crie seu primeiro produto para começar"
              action={
                <Button onClick={() => setIsCreateOpen(true)} {...restrictedProps}>
                  <Plus className="mr-2 h-4 w-4" />
                  Adicionar Produto
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Preço</TableHead>
                  <TableHead>Estoque</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="font-medium">{product.name}</TableCell>
                    <TableCell>{product.sku}</TableCell>
                    <TableCell>
                      {formatCurrency(product.price)}{unitPriceSuffix(product.unit)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={product.quantity > 10 ? 'default' : 'destructive'}>
                        {formatQuantity(product.quantity, product.unit)}
                      </Badge>
                      {product.scaleCode != null && (
                        <Badge variant="outline" className="ml-2">
                          Balança {String(product.scaleCode).padStart(4, '0')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{product.category?.name || '-'}</TableCell>
                    <TableCell>
                      <Badge variant={product.isActive ? 'default' : 'secondary'}>
                        {product.isActive ? 'Ativo' : 'Inativo'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <Button variant="ghost" size="sm" onClick={() => handleEdit(product)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setDeletingId(product.id)}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog - Same form as create */}
      <Dialog open={!!editingProduct} onOpenChange={() => setEditingProduct(null)}>
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Editar Produto</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              {/* Same fields as create form */}
              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem><FormLabel>Nome</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="sku" render={({ field }) => (
                  <FormItem><FormLabel>SKU</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <ProductFormFields form={form} />
                <FormField control={form.control} name="categoryId" render={({ field }) => (
                  <FormItem><FormLabel>Categoria</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Selecione a categoria" /></SelectTrigger></FormControl>
                    <SelectContent>
                      {categories?.map((cat) => (<SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>))}
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
              </div>
              <Button type="submit" className="w-full" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Atualizando...' : 'Atualizar Produto'}
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deletingId}
        onOpenChange={() => setDeletingId(null)}
        onConfirm={handleDelete}
        title="Excluir Produto"
        description="Tem certeza que deseja excluir este produto? Esta ação não pode ser desfeita."
        confirmText="Excluir"
        variant="destructive"
      />
    </div>
  );
}

export default withAuth(withModule(ProductsPage, 'estoque'), ['admin', 'manager']);
