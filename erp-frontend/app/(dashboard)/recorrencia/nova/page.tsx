'use client';

import { useRouter } from 'next/navigation';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { ContractForm } from '@/components/recorrencia/contract-form';
import { useCreateContract } from '@/hooks/use-recurrence';

function NovoContratoPage() {
  const router = useRouter();
  const create = useCreateContract();

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Novo contrato recorrente</h1>
      <ContractForm
        saving={create.isPending}
        onCancel={() => router.push('/recorrencia')}
        onSubmit={(data) =>
          create.mutate(data, { onSuccess: (c) => router.push(`/recorrencia/detalhe?id=${c.id}`) })
        }
      />
    </div>
  );
}

export default withAuth(withModule(NovoContratoPage, 'recorrencia'), ['admin', 'manager']);
