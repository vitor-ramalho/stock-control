'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuth, useLogout } from '@/hooks/use-auth';
import { 
  LayoutDashboard, 
  Package, 
  FolderTree, 
  Archive, 
  Wallet, 
  ShoppingCart, 
  Monitor,
  LogOut,
  FileText,
  Users,
  UserPlus,
  Shield,
  Building,
  Wrench,
  Repeat,
  Plug,
  Landmark,
  CreditCard,
  BellRing,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { roleLabel } from '@/lib/labels';
import { usePermissions } from '@/hooks/use-permissions';
import { useModules } from '@/hooks/use-modules';
import type { ModuleKey } from '@/lib/labels';

type Perms = ReturnType<typeof usePermissions>;
type NavItem = { name: string; href: string; icon: typeof Package; visible: (p: Perms) => boolean; module?: ModuleKey | ModuleKey[] };

const navigation: NavItem[] = [
  { name: 'Painel', href: '/dashboard', icon: LayoutDashboard, visible: () => true },
  { name: 'Produtos', href: '/products', icon: Package, visible: (p: ReturnType<typeof usePermissions>) => p.canManageProducts, module: 'estoque' },
  { name: 'Categorias', href: '/categories', icon: FolderTree, visible: (p: ReturnType<typeof usePermissions>) => p.canManageCategories, module: 'estoque' },
  { name: 'Estoque', href: '/stock', icon: Archive, visible: (p: ReturnType<typeof usePermissions>) => p.canManageStock, module: 'estoque' },
  { name: 'Caixa', href: '/cash', icon: Wallet, visible: (p: ReturnType<typeof usePermissions>) => p.canAccessCash, module: 'caixa' },
  { name: 'Vendas', href: '/sales', icon: ShoppingCart, visible: (p: ReturnType<typeof usePermissions>) => p.canAccessSales, module: 'pdv' },
  { name: 'PDV', href: '/pos', icon: Monitor, visible: (p: ReturnType<typeof usePermissions>) => p.canAccessPOS, module: 'pdv' },
  { name: 'Clientes', href: '/customers', icon: Users, visible: (p: ReturnType<typeof usePermissions>) => p.canAccessCustomers },
  { name: 'Fiscal', href: '/fiscal', icon: Building, visible: (p: ReturnType<typeof usePermissions>) => p.canManageFiscalConfig, module: ['nfce', 'nfse'] },
  { name: 'Serviços', href: '/servicos', icon: Wrench, visible: (p: Perms) => p.canAccessSales, module: 'servicos' },
  { name: 'Recorrência', href: '/recorrencia', icon: Repeat, visible: (p: Perms) => p.canManageProducts, module: 'recorrencia' },
  { name: 'Financeiro', href: '/financeiro', icon: Landmark, visible: (p: Perms) => p.canManageProducts, module: 'financeiro' },
  { name: 'Cobranças', href: '/cobrancas', icon: BellRing, visible: (p: Perms) => p.canManageProducts, module: 'cobranca' },
  { name: 'Integrações', href: '/integracoes', icon: Plug, visible: (p: Perms) => p.canManageUsers, module: 'integracao_agendador' },
  { name: 'Meu plano', href: '/meu-plano', icon: CreditCard, visible: (p: Perms) => p.canManageUsers },
  { name: 'Usuários', href: '/users', icon: UserPlus, visible: (p: ReturnType<typeof usePermissions>) => p.canManageUsers },
  { name: 'Relatórios', href: '/reports', icon: FileText, visible: (p: ReturnType<typeof usePermissions>) => p.canAccessReports },
];

export function Sidebar({ className, onNavigate }: { className?: string; onNavigate?: () => void } = {}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const permissions = usePermissions();
  const logout = useLogout();
  const { isEnabled } = useModules();

  return (
    <aside className={cn('w-64 bg-gray-900 text-white flex flex-col h-full', className)}>
      <div className="p-6">
        <h1 className="text-2xl font-bold">softV Caixa</h1>
        <p className="text-sm text-gray-400">Painel Administrativo</p>
      </div>
      
      <nav className="flex-1 space-y-1 px-3">
        {navigation.filter((item) => item.visible(permissions) && (!item.module || [item.module].flat().some(isEnabled))).map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.name}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-sm',
                isActive 
                  ? 'bg-gray-800 text-white' 
                  : 'hover:bg-gray-800 text-gray-300'
              )}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span>{item.name}</span>
            </Link>
          );
        })}

        {/* Backoffice (superadmin only) */}
        {permissions.isSuperadmin && (
          <>
            <Separator className="bg-gray-700 my-2" />
            <Link
              href="/backoffice"
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-sm',
                pathname === '/backoffice'
                  ? 'bg-orange-600 text-white'
                  : 'hover:bg-gray-800 text-gray-300'
              )}
            >
              <Shield className="h-5 w-5 shrink-0" />
              <span>Backoffice</span>
              <Badge variant="outline" className="ml-auto text-xs border-gray-500 text-gray-100">
                Admin
              </Badge>
            </Link>
          </>
        )}
      </nav>

      <Separator className="bg-gray-700 my-4" />
      
      <div className="p-3 space-y-2">
        <div className="px-4 py-2 bg-gray-800 rounded-lg">
          <p className="text-xs text-gray-400">Conectado como</p>
          <p className="font-medium text-sm truncate">{user?.email}</p>
          <Badge variant="outline" className="mt-1 text-xs border-gray-500 text-gray-100">
            {roleLabel(user?.role)}
          </Badge>
        </div>
        <Button
          variant="ghost"
          className="w-full justify-start text-white hover:bg-gray-800"
          onClick={logout}
        >
          <LogOut className="mr-2 h-4 w-4" />
          Sair
        </Button>
      </div>
    </aside>
  );
}
