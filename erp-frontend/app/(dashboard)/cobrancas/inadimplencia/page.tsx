'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { OverdueView } from '@/components/cobranca/overdue-view';
import { withModule } from '@/components/module-gate';
import { Button } from '@/components/ui/button';

function InadimplenciaPage() {
  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/cobrancas"><ArrowLeft className="mr-1 h-4 w-4" /> Cobranças</Link>
        </Button>
        <h1 className="text-3xl font-bold">Inadimplência</h1>
        <p className="text-muted-foreground">Quem está devendo, quanto e há quantos dias</p>
      </div>
      <OverdueView />
    </div>
  );
}

export default withAuth(withModule(InadimplenciaPage, 'cobranca'));
