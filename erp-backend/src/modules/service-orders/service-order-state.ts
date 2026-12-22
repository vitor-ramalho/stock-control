import { ConflictException } from '@nestjs/common';
import { ServiceOrderStatus as S } from './entities/service-order.entity';

export type ServiceOrderAction = 'start' | 'conclude' | 'bill' | 'cancel';

const TRANSITIONS: Record<ServiceOrderAction, Partial<Record<S, S>>> = {
  start: { [S.ABERTA]: S.EM_ANDAMENTO },
  conclude: { [S.EM_ANDAMENTO]: S.CONCLUIDA },
  bill: { [S.CONCLUIDA]: S.FATURADA },
  cancel: {
    [S.ABERTA]: S.CANCELADA,
    [S.EM_ANDAMENTO]: S.CANCELADA,
    [S.CONCLUIDA]: S.CANCELADA,
  },
};

/** Pure state machine: returns the next status or throws 409. */
export function nextStatus(from: S, action: ServiceOrderAction): S {
  const to = TRANSITIONS[action][from];
  if (!to) {
    throw new ConflictException(
      `Transição inválida: não é possível executar "${action}" em uma OS com status "${from}"`,
    );
  }
  return to;
}
