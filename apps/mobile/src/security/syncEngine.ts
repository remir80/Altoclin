import type { DeviceTrustStatus, SyncStateDTO } from '../../../../packages/shared/src/index.ts';

export class MobileApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly remoteWipeRequired?: boolean;
  readonly serverUpdatedAt?: string;
  readonly serverStatus?: string;
  readonly serverStartAtUtc?: string;
  readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    extra: {
      code?: string;
      remoteWipeRequired?: boolean;
      serverUpdatedAt?: string;
      serverStatus?: string;
      serverStartAtUtc?: string;
      details?: Record<string, string[]>;
    } = {}
  ) {
    super(message);
    this.name = 'MobileApiError';
    this.status = status;
    this.code = extra.code;
    this.remoteWipeRequired = extra.remoteWipeRequired;
    this.serverUpdatedAt = extra.serverUpdatedAt;
    this.serverStatus = extra.serverStatus;
    this.serverStartAtUtc = extra.serverStartAtUtc;
    this.details = extra.details;
  }
}

export interface SyncRuntimeState {
  isOnline: boolean;
  syncing: boolean;
  lastSyncedAtUtc: string | null;
  serverCursor: string | null;
  deviceStatus: DeviceTrustStatus | null;
  offlineClinicalCacheAllowed: false;
  unreadNotificationsCount: number;
  lastConflictMessage: string | null;
  lastError: string | null;
}

export const INITIAL_SYNC_STATE: SyncRuntimeState = {
  isOnline: true,
  syncing: false,
  lastSyncedAtUtc: null,
  serverCursor: null,
  deviceStatus: null,
  offlineClinicalCacheAllowed: false,
  unreadNotificationsCount: 0,
  lastConflictMessage: null,
  lastError: null,
};

/**
 * Política estrita ConectaClin Parte 5:
 * Nenhuma gravação de áudio clínico ou edição de prontuário é permitida offline
 * sem arquitetura validada de proteção local e reconciliação criptográfica.
 */
export function assertOnlineClinicalOperationAllowed(isOnline: boolean, featureName: string): void {
  if (!isOnline) {
    throw new Error(
      `Operação bloqueada sem conexão (${featureName}): por segurança, sigilo profissional e integridade do prontuário único no PostgreSQL, registros clínicos e captação por voz exigem conexão ativa autenticado com o servidor.`
    );
  }
}

export function isRemoteWipeError(err: unknown): boolean {
  if (err instanceof MobileApiError) {
    return err.code === 'DEVICE_REVOKED' || Boolean(err.remoteWipeRequired);
  }
  return false;
}

export function isSyncConflictError(err: unknown): err is MobileApiError {
  return err instanceof MobileApiError && (err.status === 409 && err.code === 'SYNC_CONFLICT');
}

export function applySyncSnapshotState(
  prev: SyncRuntimeState,
  sync: SyncStateDTO
): SyncRuntimeState {
  return {
    ...prev,
    isOnline: true,
    syncing: false,
    lastSyncedAtUtc: sync.serverTimeUtc,
    serverCursor: sync.syncCursor,
    deviceStatus: sync.deviceStatus,
    offlineClinicalCacheAllowed: false,
    unreadNotificationsCount: sync.unreadNotificationsCount,
    lastError: null,
  };
}
