import { AsyncLocalStorage } from 'async_hooks';

/** E-mail of the softV admin behind the current internal-admin request; BackofficeAuditService stamps it on every row. */
export const adminActorContext = new AsyncLocalStorage<string>();

/** actorUserId (non-null uuid, no FK) for writes made through softv-admin; the person is in actorEmail. */
export const SOFTV_ADMIN_ACTOR_ID = '00000000-0000-0000-0000-000000000000';
