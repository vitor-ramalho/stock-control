export type ChargeState = 'ativa' | 'paga' | 'cancelada' | 'expirada';

export function resolveChargeState(
  charge: {
    status: 'ativa' | 'paga' | 'cancelada' | 'expirada';
    expiresAt: Date;
  },
  title: { status: string },
  now: Date,
): ChargeState {
  if (title.status === 'cancelado' || charge.status === 'cancelada')
    return 'cancelada';
  if (title.status === 'pago' || charge.status === 'paga') return 'paga';
  return now.getTime() > charge.expiresAt.getTime() ? 'expirada' : 'ativa';
}
