import crypto from 'node:crypto';
import type { AppDbClient } from '../db/database.ts';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'tokenHash',
  'csrfToken',
  'mfaSecret',
  'totpCode',
  'clinicalNotes',
  'anamnesis',
  'transcription',
  'authSecret',
  'csrfSecret',
  'secretKey',
  'supabaseSecretKey',
  'serviceRoleKey',
]);

function scrubObject(obj: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!obj) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k)) {
      clean[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = scrubObject(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export interface AuditInput {
  tenantId?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: 'ALLOWED' | 'DENIED' | 'ERROR';
  ipAddress?: string | null;
  details?: Record<string, unknown>;
}

export async function recordAudit(db: AppDbClient, input: AuditInput): Promise<void> {
  const safeDetails = scrubObject(input.details);
  await db.execute(
    `INSERT INTO audit_logs (
      id, tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, outcome, ip_address, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      input.tenantId ?? null,
      input.actorUserId ?? null,
      input.actorRole ?? null,
      input.action,
      input.resourceType,
      input.resourceId ?? null,
      input.outcome,
      input.ipAddress ?? null,
      safeDetails ? JSON.stringify(safeDetails) : null,
      new Date().toISOString(),
    ]
  );
}
