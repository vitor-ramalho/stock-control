/** Optional NFS-e emitter; provided by NfseModule (useExisting NfseService), imported by RecurrenceModule. */
export const RECURRENCE_NFSE_EMITTER = 'RECURRENCE_NFSE_EMITTER';

export interface RecurrenceNfseEmitter {
  requestEmissionForOrder(
    tenantId: string,
    orderId: string,
    userId?: string,
  ): Promise<unknown>;
}
