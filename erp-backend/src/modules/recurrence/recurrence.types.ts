/**
 * Optional NFS-e emitter, provided by the NFS-e module. Wiring point (orchestrator, after T7):
 * in NfseModule add
 *   { provide: RECURRENCE_NFSE_EMITTER, useExisting: NfseService }  // exported
 * and import NfseModule into RecurrenceModule (or make a @Global provider). Until then
 * runs with autoNfse record "NFS-e pendente: módulo não disponível".
 */
export const RECURRENCE_NFSE_EMITTER = 'RECURRENCE_NFSE_EMITTER';

export interface RecurrenceNfseEmitter {
  requestEmissionForOrder(
    tenantId: string,
    orderId: string,
    userId?: string,
  ): Promise<unknown>;
}
