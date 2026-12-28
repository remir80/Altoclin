import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';

export interface ClinicBackupSnapshot {
  version: '1.0';
  exportedAtUtc: string;
  tenantId: string;
  counts: Record<string, number>;
  checksumSha256: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

const TENANT_BACKUP_TABLES = [
  'clinics',
  'clinic_units',
  'clinic_rooms',
  'specialties',
  'services',
  'patients',
  'professionals',
  'appointments',
  'financial_entries',
  'clinical_specialty_templates',
  'clinical_records',
  'clinical_shares',
  'document_templates',
  'issued_documents',
  'clinic_notification_channels',
] as const;

function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computeBackupChecksum(
  tenantId: string,
  tables: Record<string, Array<Record<string, unknown>>>
): string {
  return crypto
    .createHash('sha256')
    .update(`${tenantId}:${canonicalStringify(tables)}`)
    .digest('hex');
}

export async function exportClinicBackupSnapshot(
  db: AppDatabase,
  tenantId: string
): Promise<ClinicBackupSnapshot> {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const counts: Record<string, number> = {};

  for (const table of TENANT_BACKUP_TABLES) {
    const col = table === 'clinics' ? 'id' : 'tenant_id';
    const rows = await db.queryAll<Record<string, unknown>>(
      `SELECT * FROM ${table} WHERE ${col} = ?`,
      [tenantId]
    );
    tables[table] = rows;
    counts[table] = rows.length;
  }

  return {
    version: '1.0',
    exportedAtUtc: new Date().toISOString(),
    tenantId,
    counts,
    checksumSha256: computeBackupChecksum(tenantId, tables),
    tables,
  };
}

export function verifyBackupSnapshotIntegrity(snapshot: ClinicBackupSnapshot): {
  valid: boolean;
  expectedChecksum: string;
  actualChecksum: string;
} {
  const expectedChecksum = computeBackupChecksum(snapshot.tenantId, snapshot.tables);
  return {
    valid: expectedChecksum === snapshot.checksumSha256,
    expectedChecksum,
    actualChecksum: snapshot.checksumSha256,
  };
}

export async function restoreClinicBackupSnapshot(
  db: AppDatabase,
  snapshot: ClinicBackupSnapshot
): Promise<{ restoredTables: number; restoredRows: number }> {
  const integrity = verifyBackupSnapshotIntegrity(snapshot);
  if (!integrity.valid) {
    throw new Error('Falha na verificação de integridade (SHA-256) do snapshot de backup.');
  }

  let restoredTables = 0;
  let restoredRows = 0;

  await withTransaction(db, async (tx) => {
    for (const table of TENANT_BACKUP_TABLES) {
      const rows = snapshot.tables[table] || [];
      if (rows.length === 0) continue;
      restoredTables += 1;

      for (const row of rows) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        const colList = cols.join(', ');
        const placeholders = cols.map(() => '?').join(', ');
        const pk = table === 'clinic_notification_channels' ? 'tenant_id' : 'id';
        const updates = cols
          .filter((c) => c !== pk)
          .map((c) => `${c} = EXCLUDED.${c}`)
          .join(', ');

        const sql = updates
          ? `INSERT INTO ${table} (${colList}) VALUES (${placeholders}) ON CONFLICT (${pk}) DO UPDATE SET ${updates}`
          : `INSERT INTO ${table} (${colList}) VALUES (${placeholders}) ON CONFLICT (${pk}) DO NOTHING`;

        const values = cols.map((c) => {
          const val = row[c];
          if (val === undefined) return null;
          return val as string | number | boolean | null;
        });

        await tx.execute(sql, values);
        restoredRows += 1;
      }
    }
  });

  return { restoredTables, restoredRows };
}
