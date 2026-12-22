'use client';

import { useRouter } from 'next/navigation';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { OrderForm } from '@/components/servicos/order-form';
import { useCreateServiceOrder } from '@/hooks/use-service-orders';

function NovaOrdemPage() {
  const router = useRouter();
  const create = useCreateServiceOrder();

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Nova ordem de serviço</h1>
      <OrderForm
        saving={create.isPending}
        onCancel={() => router.push('/servicos')}
        onSubmit={(data) =>
          create.mutate(data, { onSuccess: (order) => router.push(`/servicos/detalhe?id=${order.id}`) })
        }
      />
    </div>
  );
}

export default withAuth(withModule(NovaOrdemPage, 'servicos'), ['admin', 'manager']);
