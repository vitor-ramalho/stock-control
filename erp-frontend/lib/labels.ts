import { format } from 'date-fns';

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Dinheiro',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  card: 'Cartão',
  pix: 'PIX',
};

export function paymentMethodLabel(method?: string | null): string {
  if (!method) return '-';
  return PAYMENT_METHOD_LABELS[method] ?? method;
}

const SALE_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendente',
  closed: 'Concluída',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

export function saleStatusLabel(status?: string | null): string {
  if (!status) return '-';
  return SALE_STATUS_LABELS[status] ?? status;
}

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Superadmin',
  admin: 'Admin',
  manager: 'Gerente',
  cashier: 'Caixa',
  user: 'Usuário',
};

export function roleLabel(role?: string | null): string {
  if (!role) return '';
  return ROLE_LABELS[role.toLowerCase()] ?? role;
}

/** Short sale reference, same as the receipt number: "#A46E4362". */
export function saleRef(saleId: string): string {
  return `#${saleId.slice(0, 8).toUpperCase()}`;
}

/** One date-time format for every list and report: "21/12/2026 00:26". */
export function formatDateTime(value: string | Date): string {
  return format(new Date(value), 'dd/MM/yyyy HH:mm');
}

const ENTRY_CATEGORY_LABELS: Record<string, string> = {
  sales: 'Venda',
  sale: 'Venda',
  purchase: 'Compra',
  expense: 'Despesa',
  other: 'Outros',
};

export function entryCategoryLabel(category?: string | null): string {
  if (!category) return '-';
  return ENTRY_CATEGORY_LABELS[category.toLowerCase()] ?? category;
}

// Entries written before the pt-BR fix read "Sale #<uuid> - <method>".
const LEGACY_SALE_DESCRIPTION = /^Sale #([0-9a-f-]{8,36})(?: - \w+)?$/i;

export function entryDescriptionLabel(description?: string | null): string {
  if (!description) return '-';
  const legacy = LEGACY_SALE_DESCRIPTION.exec(description);
  return legacy?.[1] ? `Venda ${saleRef(legacy[1])}` : description;
}

const STOCK_ORIGIN_LABELS: Record<string, string> = {
  pos: 'PDV',
  manual: 'Manual',
};

export function stockOriginLabel(origin?: string | null): string {
  if (!origin) return '-';
  return STOCK_ORIGIN_LABELS[origin.toLowerCase()] ?? origin;
}

export const MODULE_KEYS = [
  'pdv',
  'caixa',
  'estoque',
  'nfce',
  'servicos',
  'nfse',
  'recorrencia',
  'integracao_agendador',
  'financeiro',
  'cobranca',
  'fidelidade',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export const MODULE_INFO: Record<ModuleKey, { label: string; description: string }> = {
  pdv: { label: 'PDV', description: 'Frente de caixa para vendas no balcão.' },
  caixa: { label: 'Caixa', description: 'Abertura e fechamento de caixa e lançamentos financeiros.' },
  estoque: { label: 'Estoque', description: 'Produtos, categorias e movimentação de estoque.' },
  nfce: { label: 'NFC-e', description: 'Emissão de NFC-e nas vendas do PDV.' },
  servicos: { label: 'Serviços', description: 'Ordens de serviço, peças e faturamento.' },
  nfse: { label: 'NFS-e', description: 'Emissão de NFS-e a partir das ordens de serviço.' },
  recorrencia: { label: 'Recorrência', description: 'Contratos que geram cobranças automaticamente.' },
  integracao_agendador: { label: 'Integração Agendador', description: 'Recebe ordens de serviço do sistema de agendamento.' },
  financeiro: { label: 'Financeiro', description: 'Contas a pagar e receber, fluxo de caixa e DRE.' },
  cobranca: { label: 'Cobrança', description: 'Cobrança por PIX, link de pagamento, lembretes e inadimplência.' },
  fidelidade: { label: 'Cartão Fidelidade', description: 'Cartão de pontos na Apple/Google Wallet, com crédito no balcão.' },
};

export function moduleLabel(key: string): string {
  return MODULE_INFO[key as ModuleKey]?.label ?? key;
}

export const SERVICE_ORDER_STATUSES = ['aberta', 'em_andamento', 'concluida', 'faturada', 'cancelada'] as const;
export type ServiceOrderStatus = (typeof SERVICE_ORDER_STATUSES)[number];

const SERVICE_ORDER_STATUS_LABELS: Record<ServiceOrderStatus, string> = {
  aberta: 'Aberta',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  faturada: 'Faturada',
  cancelada: 'Cancelada',
};

export function serviceOrderStatusLabel(status?: string | null): string {
  if (!status) return '-';
  return SERVICE_ORDER_STATUS_LABELS[status as ServiceOrderStatus] ?? status;
}

export const SERVICE_ORDER_ORIGINS = ['manual', 'agendador', 'recorrencia'] as const;
export type ServiceOrderOrigin = (typeof SERVICE_ORDER_ORIGINS)[number];

const SERVICE_ORDER_ORIGIN_LABELS: Record<ServiceOrderOrigin, string> = {
  manual: 'Manual',
  agendador: 'Agendador',
  recorrencia: 'Recorrência',
};

export function serviceOrderOriginLabel(origin?: string | null): string {
  if (!origin) return '-';
  return SERVICE_ORDER_ORIGIN_LABELS[origin as ServiceOrderOrigin] ?? origin;
}

/** "OS-000042" */
export function serviceOrderNumber(n: number): string {
  return `OS-${String(n).padStart(6, '0')}`;
}

export const CONTRACT_STATUSES = ['ativo', 'pausado', 'encerrado'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  ativo: 'Ativo',
  pausado: 'Pausado',
  encerrado: 'Encerrado',
};

export function contractStatusLabel(status?: string | null): string {
  if (!status) return '-';
  return CONTRACT_STATUS_LABELS[status as ContractStatus] ?? status;
}

export const RUN_STATUSES = ['generated', 'billed', 'nfse_requested', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  generated: 'OS gerada',
  billed: 'Faturada',
  nfse_requested: 'NFS-e solicitada',
  failed: 'Falhou',
};

export function runStatusLabel(status?: string | null): string {
  if (!status) return '-';
  return RUN_STATUS_LABELS[status as RunStatus] ?? status;
}

/** 'YYYY-MM-DD' -> '21/12/2026' without timezone shifts. */
export function formatDateOnly(value?: string | null): string {
  if (!value) return '-';
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** 'YYYY-MM' -> '12/2026' */
export function formatCompetence(value: string): string {
  const [y, m] = value.split('-');
  return `${m}/${y}`;
}

export const NFSE_CANCEL_MOTIVOS = [
  { value: 1, label: 'Erro na emissão' },
  { value: 2, label: 'Serviço não prestado' },
  { value: 9, label: 'Outros' },
] as const;

export function nfseEnvironmentLabel(mode: 'STUB' | 'NACIONAL' | undefined, env: 'HOMOLOGATION' | 'PRODUCTION'): string {
  if (mode === 'STUB') return 'Simulador (STUB)';
  return env === 'PRODUCTION' ? 'Produção' : 'Produção restrita';
}

export const TITLE_STATUSES = ['aberto', 'parcial', 'pago', 'cancelado'] as const;
export type TitleStatus = (typeof TITLE_STATUSES)[number];

const TITLE_STATUS_LABELS: Record<TitleStatus | 'vencido', string> = {
  aberto: 'Em aberto',
  parcial: 'Parcial',
  pago: 'Pago',
  cancelado: 'Cancelado',
  vencido: 'Vencido',
};

export function titleStatusLabel(status?: string | null): string {
  if (!status) return '-';
  return TITLE_STATUS_LABELS[status as TitleStatus | 'vencido'] ?? status;
}

export type TitleType = 'pagar' | 'receber';
export const titleTypeLabel = (t: TitleType) => (t === 'pagar' ? 'Contas a pagar' : 'Contas a receber');

const TITLE_ORIGIN_LABELS: Record<string, string> = { manual: 'Manual', os: 'Ordem de serviço', recorrencia: 'Recorrência' };
export const titleOriginLabel = (o?: string | null) => (o ? (TITLE_ORIGIN_LABELS[o] ?? o) : '-');

export const CHARGE_STATE_LABELS = { ativa: 'Ativa', paga: 'Paga', cancelada: 'Cancelada', expirada: 'Expirada' } as const;
export const chargeStateLabel = (s?: string | null) => (s ? (CHARGE_STATE_LABELS[s as keyof typeof CHARGE_STATE_LABELS] ?? s) : '-');

export const PIX_KEY_TYPE_LABELS = { cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', telefone: 'Telefone', evp: 'Chave aleatória' } as const;
export const REMINDER_KIND_LABELS = { antes: 'Antes do vencimento', hoje: 'No vencimento', atraso: 'Em atraso' } as const;
