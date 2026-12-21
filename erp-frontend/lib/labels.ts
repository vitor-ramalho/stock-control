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
