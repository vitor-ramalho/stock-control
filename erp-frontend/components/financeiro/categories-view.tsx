'use client';

import { useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
  useUpdateCategory,
  type CategoryKind,
  type FinanceCategory,
} from '@/hooks/use-finance';

function CategoryRow({ category }: { category: FinanceCategory }) {
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === category.name) return setEditing(false);
    update.mutate({ id: category.id, name: trimmed }, { onSuccess: () => setEditing(false) });
  };

  return (
    <li className="flex items-center justify-between gap-2 py-2">
      {editing ? (
        <Input
          aria-label={`Nome da categoria ${category.name}`}
          className="max-w-xs"
          value={name}
          maxLength={60}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      ) : (
        <span className={category.active ? '' : 'text-muted-foreground line-through'}>
          {category.name}
          {category.isSystem && <Badge variant="outline" className="ml-2">Sistema</Badge>}
          {!category.active && <Badge variant="secondary" className="ml-2">Inativa</Badge>}
        </span>
      )}
      <div className="flex items-center gap-1">
        {editing ? (
          <>
            <Button size="icon" variant="ghost" aria-label="Salvar nome" disabled={update.isPending} onClick={save}>
              <Check className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Cancelar edição" onClick={() => { setName(category.name); setEditing(false); }}>
              <X className="h-4 w-4" />
            </Button>
          </>
        ) : (
          !category.isSystem && (
            <>
              <Button size="icon" variant="ghost" aria-label={`Renomear ${category.name}`} onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={update.isPending}
                onClick={() => update.mutate({ id: category.id, active: !category.active })}
              >
                {category.active ? 'Desativar' : 'Reativar'}
              </Button>
              <Button size="icon" variant="ghost" aria-label={`Remover ${category.name}`} onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )
        )}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Remover "${category.name}"?`}
        description={
          category.inUse
            ? 'Esta categoria está em uso: ela será desativada e continua nos lançamentos existentes.'
            : 'A categoria será removida.'
        }
        confirmText="Remover"
        variant="destructive"
        onConfirm={() => remove.mutate(category.id)}
      />
    </li>
  );
}

function KindCard({ kind, title, categories }: { kind: CategoryKind; title: string; categories: FinanceCategory[] }) {
  const create = useCreateCategory();
  const [name, setName] = useState('');

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed) create.mutate({ name: trimmed, kind }, { onSuccess: () => setName('') });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Categorias de {kind === 'receita' ? 'entrada' : 'saída'}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={add} className="flex gap-2">
          <Input
            aria-label={`Nova categoria de ${title.toLowerCase()}`}
            placeholder="Nova categoria"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={create.isPending || !name.trim()}>Adicionar</Button>
        </form>
        {categories.length === 0 ? (
          <EmptyState title="Nenhuma categoria" />
        ) : (
          <ul className="divide-y">
            {categories.map((c) => <CategoryRow key={c.id} category={c} />)}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function CategoriesView() {
  const { data, isLoading, isError, refetch } = useCategories({ includeInactive: true });
  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState title="Erro" message="Falha ao carregar categorias" retry={() => refetch()} />;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <KindCard kind="receita" title="Receitas" categories={data.filter((c) => c.kind === 'receita')} />
      <KindCard kind="despesa" title="Despesas" categories={data.filter((c) => c.kind === 'despesa')} />
    </div>
  );
}
