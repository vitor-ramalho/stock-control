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
