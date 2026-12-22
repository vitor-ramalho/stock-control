'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSearchCustomers } from '@/hooks/use-customers';
import type { Customer } from '@/types';

interface Props {
  customer?: Customer;
  onChange: (customer?: Customer) => void;
  error?: string;
  /** Lock the choice (e.g. contract customer is not editable). */
  readOnly?: boolean;
}

export function CustomerPicker({ customer, onChange, error, readOnly }: Props) {
  const [query, setQuery] = useState('');
  const { data: found } = useSearchCustomers(query);

  if (customer) {
    return (
      <div className="flex items-center justify-between rounded-md border p-3">
        <span>{customer.name}{customer.document ? ` · ${customer.document}` : ''}</span>
        {!readOnly && <Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)}>Trocar</Button>}
      </div>
    );
  }
  return (
    <>
      <Input
        aria-label="Buscar cliente"
        placeholder="Buscar cliente por nome (mín. 2 letras)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found?.length ? (
        <ul className="rounded-md border divide-y">
          {found.map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => onChange(c)}>
                {c.name}{c.document ? ` · ${c.document}` : ''}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {query.trim().length >= 2 && found?.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
      )}
      <p className="text-sm text-muted-foreground">
        Cliente novo? <Link href="/customers" className="underline">Cadastre em Clientes</Link>.
      </p>
      {error && <p className="text-sm text-destructive mt-1">{error}</p>}
    </>
  );
}
