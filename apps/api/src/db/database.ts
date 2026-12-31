import type { DatabaseSync as SqliteDatabaseSync, SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import pg from 'pg';
import type { DatabaseDriver } from '../config/env.ts';

// Converte BIGINT/INT8 (COUNT, SUM) de string para number em respostas PostgreSQL
pg.types.setTypeParser(20, (val: string) => Number(val));

export type SqlParam = string | number | bigint | Uint8Array | boolean | null | undefined;

export interface AppDbClient {
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  queryAll<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  execute(sql: string, params?: SqlParam[]): Promise<{ rowCount: number }>;
}

export interface AppDatabase extends AppDbClient {
  readonly driver: DatabaseDriver;
  transaction<T>(fn: (tx: AppDbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export type OpenDatabaseOptions =
  | {
      driver: 'postgresql';
      databaseUrl: string;
    }
  | {
      driver: 'mysql';
      databaseUrl: string;
    }
  | {
      driver: 'sqlite';
      sqlitePath: string;
    };

export function toPgSql(sql: string): string {
  let out = '';
  let paramIndex = 0;
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      paramIndex += 1;
      out += `$${paramIndex}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function normalizePgParams(params: SqlParam[] = []): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

function normalizeSqliteParams(params: SqlParam[] = []): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

function shouldUseSslForPostgres(databaseUrl: string): boolean | { rejectUnauthorized: boolean } {
  try {
    const parsed = new URL(databaseUrl);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname.toLowerCase());
    if (isLocalHost && !sslMode) return false;
    return { rejectUnauthorized: false };
  } catch {
    return { rejectUnauthorized: false };
  }
}

export function toMysqlSql(sql: string): string {
  let out = sql.trim();
  out = out.replace(/^INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT IGNORE INTO');
  if (/ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+NOTHING/i.test(out)) {
    out = out.replace(/^INSERT\s+INTO\b/i, 'INSERT IGNORE INTO');
    out = out.replace(/\s*ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+NOTHING\s*;?\s*$/i, '');
  } else if (/ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\b/i.test(out)) {
    out = out.replace(
      /\s*ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\b/i,
      ' ON DUPLICATE KEY UPDATE'
    );
    out = out.replace(/\bEXCLUDED\.([a-zA-Z0-9_]+)/gi, 'VALUES($1)');
  }
  return out;
}

function parseMysqlConnectionOptions(databaseUrl: string): mysql.PoolOptions {
  const parsed = new URL(databaseUrl);
  const sslMode = (parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl') || '').toLowerCase();
  const useSsl = sslMode === 'require' || sslMode === 'true' || sslMode === 'verify-full';
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4',
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

function collectIndexedColumns(statements: string[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const stmt of statements) {
    const m = stmt.match(/CREATE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\w+\s+ON\s+(\w+)\s*\(([^)]+)\)/i);
    if (!m) continue;
    const table = m[1];
    const cols = m[2].split(',').map((c) => c.trim().split(/\s+/)[0]);
    if (!map.has(table)) map.set(table, new Set());
    const set = map.get(table)!;
    for (const c of cols) set.add(c);
  }
  return map;
}

export function toMysqlCreateTable(stmt: string, indexedColsByTable: Map<string, Set<string>>): string {
  const headerMatch = stmt.match(/^\s*CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(\w+)\s*\(([\s\S]+)\)\s*$/i);
  if (!headerMatch) return stmt;

  const tableName = headerMatch[1];
  const body = headerMatch[2];
  const indexedCols = indexedColsByTable.get(tableName) ?? new Set<string>();

  const rawLines = body
    .split('\n')
    .map((l) => l.trim().replace(/,$/, ''))
    .filter(Boolean);

  // Inclui colunas usadas em constraints de tabela (UNIQUE/PRIMARY KEY/FOREIGN KEY)
  // para evitar BLOB/TEXT sem tamanho de chave no MySQL/MariaDB.
  const tableKeyCols = new Set<string>(indexedCols);
  for (const line of rawLines) {
    const keyMatch = line.match(/^(?:CONSTRAINT\s+\w+\s+)?(?:UNIQUE(?:\s+KEY)?|PRIMARY\s+KEY|FOREIGN\s+KEY)\s*(?:\w+\s*)?\(([^)]+)\)/i);
    if (!keyMatch) continue;
    for (const part of keyMatch[1].split(',')) {
      const col = part.trim().split(/\s+/)[0].replace(/[`"]/g, '');
      if (col) tableKeyCols.add(col);
    }
  }

  const colLines: string[] = [];
  const fkConstraints: string[] = [];
  let fkIdx = 0;

  for (const line of rawLines) {
    if (/^(UNIQUE|PRIMARY\s+KEY|FOREIGN\s+KEY|CONSTRAINT|CHECK)\b/i.test(line)) {
      colLines.push(line);
      continue;
    }

    const colMatch = line.match(/^(\w+)\s+(TEXT|INTEGER)\b([\s\S]*)$/i);
    if (!colMatch) {
      colLines.push(line);
      continue;
    }

    const colName = colMatch[1];
    const rawType = colMatch[2].toUpperCase();
    let rest = colMatch[3] || '';

    // Extrai REFERENCES inline para FOREIGN KEY explícita (MySQL ignora REFERENCES inline).
    const fkMatch = rest.match(/\s+REFERENCES\s+(\w+)\s*\((\w+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i);
    let isFkCol = false;
    if (fkMatch) {
      isFkCol = true;
      fkIdx += 1;
      const refTable = fkMatch[1];
      const refCol = fkMatch[2];
      const onDelete = fkMatch[3] ? ` ON DELETE ${fkMatch[3].toUpperCase()}` : '';
      fkConstraints.push(`FOREIGN KEY (\`${colName}\`) REFERENCES \`${refTable}\`(\`${refCol}\`)${onDelete}`);
      rest = rest.replace(fkMatch[0], '');
    }

    if (rawType === 'INTEGER') {
      colLines.push(`\`${colName}\` INT${rest}`);
      continue;
    }

    const isKeyCol =
      /\b(PRIMARY\s+KEY|UNIQUE)\b/i.test(rest) || isFkCol || tableKeyCols.has(colName);
    const defaultMatch = rest.match(/\bDEFAULT\s+'([^']*)'/i);
    const isBlobLike = /_(json|html|text|notes|summary|content|reason|description)$/i.test(colName);

    if (isKeyCol) {
      colLines.push(`\`${colName}\` VARCHAR(191)${rest}`);
    } else if (defaultMatch && !isBlobLike) {
      colLines.push(`\`${colName}\` VARCHAR(255)${rest}`);
    } else if (defaultMatch && isBlobLike) {
      // Remove literal DEFAULT em LONGTEXT para compatibilidade entre MySQL 8 e MariaDB.
      const cleanedRest = rest.replace(/\bNOT\s+NULL\b/i, '').replace(/\bDEFAULT\s+'[^']*'/i, '').trim();
      colLines.push(`\`${colName}\` LONGTEXT${cleanedRest ? ` ${cleanedRest}` : ''}`);
    } else {
      colLines.push(`\`${colName}\` LONGTEXT${rest}`);
    }
  }

  const allDefs = [...colLines, ...fkConstraints];
  return `CREATE TABLE IF NOT EXISTS \`${tableName}\` (\n  ${allDefs.join(',\n  ')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
}

function normalizeMysqlParams(params: SqlParam[] = []): Array<string | number | bigint | Uint8Array | null> {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS clinics (
    id TEXT PRIMARY KEY,
    fantasy_name TEXT NOT NULL,
    corporate_name TEXT NOT NULL,
    cnpj TEXT NOT NULL UNIQUE,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    website TEXT,
    social_links_json TEXT,
    slogan TEXT,
    logo_url TEXT,
    primary_color TEXT NOT NULL DEFAULT '#134E52',
    accent_color TEXT NOT NULL DEFAULT '#388D72',
    timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    business_hours_json TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    subscription_status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinic_units (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    corporate_name TEXT,
    cnpj TEXT,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    website TEXT,
    social_links_json TEXT,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS clinic_rooms (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    unit_id TEXT NOT NULL REFERENCES clinic_units(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    resource TEXT,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS specialties (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    council_type TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE(tenant_id, name)
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    specialty_name TEXT NOT NULL,
    name TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    price_cents INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    phone TEXT,
    avatar_url TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    email_verified INTEGER NOT NULL DEFAULT 0,
    mfa_enabled INTEGER NOT NULL DEFAULT 0,
    mfa_secret TEXT,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    granted_by TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, role)
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE CASCADE,
    active_role TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    csrf_token TEXT NOT NULL,
    mfa_verified INTEGER NOT NULL DEFAULT 0,
    user_agent TEXT,
    ip_address TEXT,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS professionals (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    council_type TEXT NOT NULL,
    council_number TEXT NOT NULL,
    council_uf TEXT NOT NULL,
    verification_status TEXT NOT NULL DEFAULT 'PENDING',
    verified_by_user_id TEXT,
    verified_at TEXT,
    verification_evidence TEXT,
    work_schedule_json TEXT NOT NULL,
    commission_rate_bps INTEGER NOT NULL DEFAULT 6000,
    unit_ids_json TEXT NOT NULL DEFAULT '[]',
    avatar_url TEXT,
    active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS patients (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    social_name TEXT,
    birth_date TEXT NOT NULL,
    cpf_masked TEXT,
    cpf_hash TEXT,
    phone TEXT NOT NULL,
    email TEXT,
    address TEXT,
    emergency_contact TEXT,
    legal_guardian TEXT,
    contact_preference TEXT NOT NULL DEFAULT 'WHATSAPP',
    communication_consent INTEGER NOT NULL DEFAULT 1,
    insurance_info TEXT,
    merged_into_patient_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS self_registrations (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    user_type TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    cpf_masked TEXT,
    birth_date TEXT,
    specialty TEXT,
    council_type TEXT,
    council_number TEXT,
    council_uf TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    reviewed_by_user_id TEXT,
    reviewed_at TEXT,
    review_notes TEXT,
    verification_evidence TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    unit_id TEXT NOT NULL REFERENCES clinic_units(id),
    room_id TEXT REFERENCES clinic_rooms(id),
    professional_id TEXT NOT NULL REFERENCES professionals(id),
    patient_id TEXT NOT NULL REFERENCES patients(id),
    service_id TEXT NOT NULL REFERENCES services(id),
    start_at_utc TEXT NOT NULL,
    end_at_utc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SCHEDULED',
    is_walk_in INTEGER NOT NULL DEFAULT 0,
    recurrence_group_id TEXT,
    check_in_at TEXT,
    check_in_by TEXT,
    queue_order INTEGER,
    notes_admin TEXT,
    cancellation_reason TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS waiting_list (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    unit_id TEXT NOT NULL REFERENCES clinic_units(id),
    professional_id TEXT REFERENCES professionals(id),
    patient_id TEXT NOT NULL REFERENCES patients(id),
    service_id TEXT NOT NULL REFERENCES services(id),
    preferred_window TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'NORMAL',
    status TEXT NOT NULL DEFAULT 'WAITING',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS professional_blocks (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    block_type TEXT NOT NULL,
    start_at_utc TEXT NOT NULL,
    end_at_utc TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS financial_categories (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cost_centers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS financial_entries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    unit_id TEXT,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PLANNED',
    description TEXT NOT NULL,
    gross_amount_cents INTEGER NOT NULL,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    net_amount_cents INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    paid_at TEXT,
    payment_method TEXT,
    installments_count INTEGER NOT NULL DEFAULT 1,
    installment_index INTEGER NOT NULL DEFAULT 1,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    professional_id TEXT,
    patient_id TEXT,
    category_id TEXT,
    cost_center_id TEXT,
    confirmed_by TEXT,
    receipt_code TEXT,
    refund_reason TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS professional_repasses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    professional_id TEXT NOT NULL REFERENCES professionals(id),
    financial_entry_id TEXT NOT NULL REFERENCES financial_entries(id) ON DELETE CASCADE,
    appointment_id TEXT,
    gross_cents INTEGER NOT NULL,
    commission_bps INTEGER NOT NULL,
    repasse_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    paid_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS extraordinary_access_requests (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    requester_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    justification TEXT NOT NULL,
    requested_minutes INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    reviewer_user_id TEXT,
    reviewed_at TEXT,
    review_reason TEXT,
    token_hash TEXT,
    token_expires_at TEXT,
    activated_at TEXT,
    session_expires_at TEXT,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    revoked_by TEXT,
    revoked_at TEXT,
    last_activity_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    uploaded_by_user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    encryption_iv TEXT,
    encryption_tag TEXT,
    released_to_patient INTEGER NOT NULL DEFAULT 0,
    released_by_user_id TEXT,
    released_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    actor_user_id TEXT,
    actor_role TEXT,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    outcome TEXT NOT NULL,
    ip_address TEXT,
    details_json TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    rollback_sql TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_specialty_templates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    specialty_name TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    fields_json TEXT NOT NULL,
    is_system_default INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(tenant_id, specialty_name)
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_records (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    specialty_name TEXT NOT NULL,
    template_id TEXT REFERENCES clinical_specialty_templates(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT',
    chief_complaint TEXT,
    anamnesis TEXT,
    assessment TEXT,
    clinical_evolution TEXT,
    conduct_plan TEXT,
    specialty_data_json TEXT NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1,
    finalized_at TEXT,
    finalized_by_user_id TEXT,
    last_autosaved_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_record_versions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    clinical_record_id TEXT NOT NULL REFERENCES clinical_records(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    change_type TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    changed_by_user_id TEXT NOT NULL,
    changed_by_name TEXT NOT NULL,
    changed_by_role TEXT NOT NULL,
    change_summary TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_record_addenda (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    clinical_record_id TEXT NOT NULL REFERENCES clinical_records(id) ON DELETE CASCADE,
    author_professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    author_user_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    reason TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_shares (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    source_professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    target_professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    info_category TEXT NOT NULL DEFAULT 'ALL',
    purpose TEXT NOT NULL,
    valid_from TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    authorized_by_user_id TEXT NOT NULL,
    authorized_by_name TEXT NOT NULL,
    authorized_by_role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    revoked_by_user_id TEXT,
    revoked_at TEXT,
    revoke_reason TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_patients_tenant ON patients(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_tenant_start ON appointments(tenant_id, start_at_utc)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_prof ON appointments(tenant_id, professional_id, start_at_utc)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_tenant_due ON financial_entries(tenant_id, due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_extraordinary_tenant_status ON extraordinary_access_requests(tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_templates_tenant ON clinical_specialty_templates(tenant_id, specialty_name)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_records_tenant_patient ON clinical_records(tenant_id, patient_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_records_prof ON clinical_records(tenant_id, professional_id, updated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_records_appt ON clinical_records(tenant_id, appointment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_versions_record ON clinical_record_versions(clinical_record_id, version)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_addenda_record ON clinical_record_addenda(clinical_record_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_clinical_shares_lookup ON clinical_shares(tenant_id, target_professional_id, patient_id, status)`,
  `CREATE TABLE IF NOT EXISTS clinical_voice_consents (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    clinical_record_id TEXT REFERENCES clinical_records(id) ON DELETE SET NULL,
    signer_type TEXT NOT NULL,
    signer_name TEXT NOT NULL,
    signer_document_masked TEXT,
    legal_basis_clinical TEXT NOT NULL,
    disclosure_version TEXT NOT NULL,
    disclosure_text TEXT NOT NULL,
    purpose_summary TEXT NOT NULL,
    retention_hours INTEGER NOT NULL DEFAULT 24,
    status TEXT NOT NULL DEFAULT 'GRANTED',
    granted_by_user_id TEXT NOT NULL,
    granted_at TEXT NOT NULL,
    revoked_by_user_id TEXT,
    revoked_at TEXT,
    revoke_reason TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS clinical_voice_sessions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    clinical_record_id TEXT NOT NULL REFERENCES clinical_records(id) ON DELETE CASCADE,
    consent_id TEXT NOT NULL REFERENCES clinical_voice_consents(id) ON DELETE RESTRICT,
    professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    specialty_name TEXT NOT NULL,
    template_id TEXT REFERENCES clinical_specialty_templates(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'RECORDING',
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    audio_storage_key TEXT,
    audio_iv TEXT,
    audio_tag TEXT,
    audio_mime_type TEXT,
    audio_size_bytes INTEGER,
    audio_deleted_at TEXT,
    audio_retention_expires_at TEXT,
    ai_provider TEXT,
    ai_transcription_model TEXT,
    ai_structuring_model TEXT,
    transcript_text TEXT,
    structured_json TEXT,
    edited_transcript TEXT,
    edited_structured_json TEXT,
    uncertain_excerpts_json TEXT NOT NULL DEFAULT '[]',
    review_checklist_json TEXT NOT NULL DEFAULT '{}',
    reviewed_by_user_id TEXT,
    reviewed_by_name TEXT,
    reviewed_at TEXT,
    inserted_into_record_at TEXT,
    failure_reason TEXT,
    processing_history_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_voice_consents_lookup ON clinical_voice_consents(tenant_id, patient_id, status, granted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_voice_sessions_record ON clinical_voice_sessions(tenant_id, clinical_record_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_voice_sessions_retention ON clinical_voice_sessions(audio_retention_expires_at, audio_deleted_at)`,
  `CREATE TABLE IF NOT EXISTS document_templates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    library_type TEXT NOT NULL DEFAULT 'CUSTOM',
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    specialty TEXT NOT NULL DEFAULT 'Geral',
    description TEXT,
    clinical_scope TEXT NOT NULL DEFAULT 'CLINICAL',
    visibility TEXT NOT NULL DEFAULT 'PRIVATE',
    shared_with_user_ids_json TEXT NOT NULL DEFAULT '[]',
    owner_user_id TEXT NOT NULL,
    owner_professional_id TEXT REFERENCES professionals(id) ON DELETE SET NULL,
    owner_name TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'DRAFT',
    is_configurable INTEGER NOT NULL DEFAULT 1,
    requires_signature INTEGER NOT NULL DEFAULT 1,
    recommended_signature_level TEXT NOT NULL DEFAULT 'ADVANCED',
    legal_validation_status TEXT NOT NULL DEFAULT 'PENDING_VALIDATION',
    legal_validation_notes TEXT,
    validated_by_name TEXT,
    validated_at TEXT,
    header_html TEXT NOT NULL DEFAULT '',
    body_html TEXT NOT NULL,
    footer_html TEXT NOT NULL DEFAULT '',
    page_config_json TEXT NOT NULL,
    last_autosaved_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS document_template_versions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    change_type TEXT NOT NULL,
    changed_by_user_id TEXT NOT NULL,
    changed_by_name TEXT NOT NULL,
    change_summary TEXT,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS issued_documents (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    template_id TEXT REFERENCES document_templates(id) ON DELETE SET NULL,
    template_name TEXT NOT NULL,
    template_version INTEGER NOT NULL DEFAULT 1,
    category TEXT NOT NULL,
    specialty TEXT NOT NULL DEFAULT 'Geral',
    clinical_scope TEXT NOT NULL DEFAULT 'CLINICAL',
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    professional_id TEXT REFERENCES professionals(id) ON DELETE SET NULL,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    clinical_record_id TEXT REFERENCES clinical_records(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT',
    rendered_html TEXT NOT NULL,
    rendered_text TEXT NOT NULL,
    page_config_json TEXT NOT NULL,
    resolved_variables_json TEXT NOT NULL DEFAULT '{}',
    clinical_review_confirmed INTEGER NOT NULL DEFAULT 0,
    reviewed_by_user_id TEXT,
    reviewed_by_name TEXT,
    reviewed_at TEXT,
    document_hash_sha256 TEXT,
    pdf_hash_sha256 TEXT,
    verification_code TEXT UNIQUE,
    pdf_storage_key TEXT,
    pdf_encryption_iv TEXT,
    pdf_encryption_tag TEXT,
    pdf_size_bytes INTEGER,
    portal_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    released_to_patient INTEGER NOT NULL DEFAULT 0,
    released_by_user_id TEXT,
    released_at TEXT,
    revoke_reason TEXT,
    issued_by_user_id TEXT NOT NULL,
    issued_by_name TEXT NOT NULL,
    issued_by_role TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS document_signatures (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    issued_document_id TEXT NOT NULL REFERENCES issued_documents(id) ON DELETE CASCADE,
    signature_level TEXT NOT NULL,
    signer_user_id TEXT NOT NULL,
    signer_name TEXT NOT NULL,
    signer_role TEXT NOT NULL,
    signer_council TEXT,
    intent_confirmed INTEGER NOT NULL DEFAULT 1,
    intent_statement TEXT NOT NULL,
    reauth_method TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    provider_reference TEXT,
    provider_status TEXT NOT NULL,
    certificate_subject TEXT,
    certificate_serial TEXT,
    document_hash_sha256 TEXT NOT NULL,
    pdf_hash_sha256 TEXT,
    signature_seal_hmac TEXT NOT NULL,
    verification_code TEXT NOT NULL,
    signed_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_doc_templates_tenant ON document_templates(tenant_id, library_type, status, category)`,
  `CREATE INDEX IF NOT EXISTS idx_doc_template_versions_lookup ON document_template_versions(template_id, version)`,
  `CREATE INDEX IF NOT EXISTS idx_issued_docs_tenant_patient ON issued_documents(tenant_id, patient_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_issued_docs_verification ON issued_documents(verification_code)`,
  `CREATE INDEX IF NOT EXISTS idx_doc_signatures_doc ON document_signatures(issued_document_id, signed_at)`,
  `CREATE TABLE IF NOT EXISTS mobile_devices (
    id TEXT PRIMARY KEY,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    platform TEXT NOT NULL,
    device_name TEXT NOT NULL,
    device_identifier_hash TEXT NOT NULL,
    device_identifier_masked TEXT NOT NULL,
    app_version TEXT NOT NULL DEFAULT '1.0.0',
    os_version TEXT,
    expo_push_token TEXT,
    biometric_lock_enabled INTEGER NOT NULL DEFAULT 0,
    trust_status TEXT NOT NULL DEFAULT 'ACTIVE',
    remote_wipe_pending INTEGER NOT NULL DEFAULT 0,
    last_seen_at TEXT NOT NULL,
    revoked_at TEXT,
    revoked_by_user_id TEXT,
    revoked_reason TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE CASCADE,
    allow_in_app INTEGER NOT NULL DEFAULT 1,
    allow_push INTEGER NOT NULL DEFAULT 1,
    allow_email INTEGER NOT NULL DEFAULT 1,
    allow_whatsapp INTEGER NOT NULL DEFAULT 1,
    allow_appointment_reminders INTEGER NOT NULL DEFAULT 1,
    allow_operational_alerts INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinic_notification_channels (
    tenant_id TEXT PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
    whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
    whatsapp_phone_number_id TEXT,
    whatsapp_business_account_id TEXT,
    email_enabled INTEGER NOT NULL DEFAULT 1,
    push_enabled INTEGER NOT NULL DEFAULT 1,
    reminder_hours_json TEXT NOT NULL DEFAULT '[24, 2]',
    send_confirmation_immediately INTEGER NOT NULL DEFAULT 1,
    updated_by_user_id TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notification_dispatches (
    id TEXT PRIMARY KEY,
    tenant_id TEXT REFERENCES clinics(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    channel TEXT NOT NULL,
    status TEXT NOT NULL,
    recipient_masked TEXT,
    title TEXT NOT NULL,
    safe_body_preview TEXT NOT NULL,
    external_message_id TEXT,
    error_reason TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_devices_user ON mobile_devices(user_id, trust_status, last_seen_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_devices_session ON mobile_devices(session_id, trust_status)`,
  `CREATE INDEX IF NOT EXISTS idx_notif_dispatches_tenant ON notification_dispatches(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_notif_dispatches_appt ON notification_dispatches(appointment_id, event_type)`,
  `CREATE TABLE IF NOT EXISTS platform_plans (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    billing_mode TEXT NOT NULL DEFAULT 'FIXED',
    base_price_cents INTEGER NOT NULL DEFAULT 0,
    price_per_specialty_cents INTEGER NOT NULL DEFAULT 0,
    price_per_unit_cents INTEGER NOT NULL DEFAULT 0,
    price_per_professional_cents INTEGER NOT NULL DEFAULT 0,
    includes_all_specialties INTEGER NOT NULL DEFAULT 0,
    included_specialties_count INTEGER NOT NULL DEFAULT 1,
    included_specialties_json TEXT,
    max_units INTEGER NOT NULL DEFAULT 1,
    max_professionals INTEGER NOT NULL DEFAULT 5,
    billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
    annual_discount_percent INTEGER NOT NULL DEFAULT 15,
    trial_days INTEGER NOT NULL DEFAULT 7,
    grace_days INTEGER NOT NULL DEFAULT 5,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_current_version INTEGER NOT NULL DEFAULT 1,
    created_by_user_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clinic_subscriptions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL UNIQUE REFERENCES clinics(id) ON DELETE CASCADE,
    plan_id TEXT REFERENCES platform_plans(id) ON DELETE SET NULL,
    plan_name TEXT,
    plan_version INTEGER NOT NULL DEFAULT 1,
    billing_mode TEXT NOT NULL DEFAULT 'FIXED',
    selected_specialties_json TEXT,
    contracted_specialties_count INTEGER NOT NULL DEFAULT 1,
    contracted_units_count INTEGER NOT NULL DEFAULT 1,
    contracted_professionals_count INTEGER NOT NULL DEFAULT 1,
    custom_discount_cents INTEGER NOT NULL DEFAULT 0,
    agreed_price_cents INTEGER NOT NULL DEFAULT 0,
    billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
    annual_discount_percent INTEGER NOT NULL DEFAULT 0,
    monthly_equivalent_cents INTEGER NOT NULL DEFAULT 0,
    due_day INTEGER NOT NULL DEFAULT 10,
    grace_days INTEGER NOT NULL DEFAULT 5,
    trial_ends_at TEXT,
    next_due_date TEXT,
    last_paid_at TEXT,
    auto_suspend_enabled INTEGER NOT NULL DEFAULT 1,
    auto_suspended_at TEXT,
    auto_suspend_reason TEXT,
    cancelled_at TEXT,
    cancel_reason TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    previous_plan_id TEXT,
    previous_plan_name TEXT,
    previous_price_cents INTEGER,
    last_change_type TEXT,
    last_plan_changed_at TEXT,
    last_trial_warning_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS platform_invoices (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    subscription_id TEXT REFERENCES clinic_subscriptions(id) ON DELETE SET NULL,
    plan_id TEXT REFERENCES platform_plans(id) ON DELETE SET NULL,
    plan_name TEXT NOT NULL,
    plan_version INTEGER NOT NULL DEFAULT 1,
    reference_month TEXT NOT NULL,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    grace_until TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    payment_method TEXT,
    payment_reference TEXT,
    paid_at TEXT,
    confirmed_by_user_id TEXT,
    billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
    warning_count INTEGER NOT NULL DEFAULT 0,
    last_warning_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_platform_plans_code ON platform_plans(code, is_current_version, version)`,
  `CREATE INDEX IF NOT EXISTS idx_clinic_subscriptions_tenant ON clinic_subscriptions(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_platform_invoices_tenant_status ON platform_invoices(tenant_id, status, due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_platform_invoices_due ON platform_invoices(status, grace_until)`,
  `CREATE TABLE IF NOT EXISTS clinic_sites (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL UNIQUE REFERENCES clinics(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    is_published INTEGER NOT NULL DEFAULT 0,
    template_key TEXT NOT NULL DEFAULT 'MODERNA',
    hero_title TEXT,
    hero_subtitle TEXT,
    hero_image_url TEXT,
    cta_label TEXT,
    about_title TEXT,
    about_text TEXT,
    opening_hours_text TEXT,
    whatsapp_number TEXT,
    show_about INTEGER NOT NULL DEFAULT 1,
    show_specialties INTEGER NOT NULL DEFAULT 1,
    show_professionals INTEGER NOT NULL DEFAULT 1,
    show_units INTEGER NOT NULL DEFAULT 1,
    show_faq INTEGER NOT NULL DEFAULT 1,
    show_whatsapp_button INTEGER NOT NULL DEFAULT 1,
    faq_json TEXT,
    seo_title TEXT,
    seo_description TEXT,
    custom_domain TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clinic_sites_slug ON clinic_sites(slug, is_published)`,
  `CREATE TABLE IF NOT EXISTS clinic_insurances (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    code TEXT,
    notes TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_by_user_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clinic_insurances_tenant ON clinic_insurances(tenant_id, active)`,
];

const POST_MIGRATION_STATEMENTS: string[] = [
  `CREATE INDEX IF NOT EXISTS idx_documents_clinical_record ON documents(tenant_id, clinical_record_id)`,
];

const SCHEMA_COLUMN_MIGRATIONS: Array<{ table: string; column: string; type: string }> = [
  { table: 'clinics', column: 'website', type: 'TEXT' },
  { table: 'clinics', column: 'social_links_json', type: 'TEXT' },
  { table: 'clinics', column: 'slogan', type: 'TEXT' },
  { table: 'clinic_units', column: 'corporate_name', type: 'TEXT' },
  { table: 'clinic_units', column: 'cnpj', type: 'TEXT' },
  { table: 'clinic_units', column: 'email', type: 'TEXT' },
  { table: 'clinic_units', column: 'website', type: 'TEXT' },
  { table: 'clinic_units', column: 'social_links_json', type: 'TEXT' },
  { table: 'appointments', column: 'started_at', type: 'TEXT' },
  { table: 'appointments', column: 'finished_at', type: 'TEXT' },
  { table: 'documents', column: 'clinical_record_id', type: 'TEXT' },
  { table: 'documents', column: 'appointment_id', type: 'TEXT' },
  { table: 'documents', column: 'clinical_confidential', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'appointments', column: 'updated_at', type: 'TEXT' },
  { table: 'patients', column: 'updated_at', type: 'TEXT' },
  { table: 'specialties', column: 'council_type', type: 'TEXT' },
  { table: 'platform_plans', column: 'annual_discount_percent', type: 'INTEGER NOT NULL DEFAULT 15' },
  { table: 'clinic_subscriptions', column: 'annual_discount_percent', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'clinic_subscriptions', column: 'monthly_equivalent_cents', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'clinic_subscriptions', column: 'cancelled_at', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'cancel_reason', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'cancel_at_period_end', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'clinic_subscriptions', column: 'previous_plan_id', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'previous_plan_name', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'previous_price_cents', type: 'INTEGER' },
  { table: 'clinic_subscriptions', column: 'last_change_type', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'last_plan_changed_at', type: 'TEXT' },
  { table: 'clinic_subscriptions', column: 'last_trial_warning_at', type: 'TEXT' },
  { table: 'platform_invoices', column: 'billing_cycle', type: 'TEXT NOT NULL DEFAULT \'MONTHLY\'' },
  { table: 'platform_invoices', column: 'warning_count', type: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'platform_invoices', column: 'last_warning_at', type: 'TEXT' },
  { table: 'self_registrations', column: 'insurance_info', type: 'TEXT' },
  { table: 'self_registrations', column: 'specializations', type: 'TEXT' },
  { table: 'professionals', column: 'specializations', type: 'TEXT' },
];

export const INCREMENTAL_MIGRATION_CATALOG = [
  {
    version: '002_part2_appointments_encounter_timestamps',
    name: 'Adiciona timestamps de início e fim clínico na tabela appointments',
    rollbackSql: 'ALTER TABLE appointments DROP COLUMN IF EXISTS finished_at; ALTER TABLE appointments DROP COLUMN IF EXISTS started_at;',
  },
  {
    version: '003_part2_clinical_specialty_templates',
    name: 'Cria modelos configuráveis de prontuário por especialidade',
    rollbackSql: 'DROP TABLE IF EXISTS clinical_specialty_templates;',
  },
  {
    version: '004_part2_clinical_records_versions_addenda',
    name: 'Cria prontuários eletrônicos, histórico de versões e adendos de retificação',
    rollbackSql: 'DROP TABLE IF EXISTS clinical_record_addenda; DROP TABLE IF EXISTS clinical_record_versions; DROP TABLE IF EXISTS clinical_records;',
  },
  {
    version: '005_part2_clinical_shares_and_confidential_docs',
    name: 'Cria compartilhamentos clínicos com validade e marcação de sigilo em documentos',
    rollbackSql: 'DROP INDEX IF EXISTS idx_documents_clinical_record; DROP TABLE IF EXISTS clinical_shares; ALTER TABLE documents DROP COLUMN IF EXISTS clinical_confidential; ALTER TABLE documents DROP COLUMN IF EXISTS appointment_id; ALTER TABLE documents DROP COLUMN IF EXISTS clinical_record_id;',
  },
  {
    version: '006_part3_voice_anamnesis_consent_retention',
    name: 'Cria consentimentos de gravação e sessões de anamnese por voz com retenção temporária e revisão clínica',
    rollbackSql: 'DROP INDEX IF EXISTS idx_voice_sessions_retention; DROP INDEX IF EXISTS idx_voice_sessions_record; DROP INDEX IF EXISTS idx_voice_consents_lookup; DROP TABLE IF EXISTS clinical_voice_sessions; DROP TABLE IF EXISTS clinical_voice_consents;',
  },
  {
    version: '007_part4_document_library_templates_signatures',
    name: 'Cria biblioteca de modelos, versões, emissão de documentos, assinaturas e códigos de verificação',
    rollbackSql: 'DROP INDEX IF EXISTS idx_doc_signatures_doc; DROP INDEX IF EXISTS idx_issued_docs_verification; DROP INDEX IF EXISTS idx_issued_docs_tenant_patient; DROP INDEX IF EXISTS idx_doc_template_versions_lookup; DROP INDEX IF EXISTS idx_doc_templates_tenant; DROP TABLE IF EXISTS document_signatures; DROP TABLE IF EXISTS issued_documents; DROP TABLE IF EXISTS document_template_versions; DROP TABLE IF EXISTS document_templates;',
  },
  {
    version: '008_part5_mobile_notifications_sync',
    name: 'Cria dispositivos móveis, preferências/despachos de notificações, canais WhatsApp e timestamps de sincronização',
    rollbackSql: 'DROP INDEX IF EXISTS idx_notif_dispatches_appt; DROP INDEX IF EXISTS idx_notif_dispatches_tenant; DROP INDEX IF EXISTS idx_mobile_devices_session; DROP INDEX IF EXISTS idx_mobile_devices_user; DROP TABLE IF EXISTS notification_dispatches; DROP TABLE IF EXISTS clinic_notification_channels; DROP TABLE IF EXISTS notification_preferences; DROP TABLE IF EXISTS mobile_devices; ALTER TABLE patients DROP COLUMN IF EXISTS updated_at; ALTER TABLE appointments DROP COLUMN IF EXISTS updated_at;',
  },
  {
    version: '009_specialty_council_type',
    name: 'Adiciona tipo de registro profissional (council_type) na tabela specialties',
    rollbackSql: 'ALTER TABLE specialties DROP COLUMN IF EXISTS council_type;',
  },
  {
    version: '010_platform_billing_plans_invoices',
    name: 'Cria planos versionados da plataforma, assinaturas por clínica e faturas com suspensão automática',
    rollbackSql: 'DROP INDEX IF EXISTS idx_platform_invoices_due; DROP INDEX IF EXISTS idx_platform_invoices_tenant_status; DROP INDEX IF EXISTS idx_clinic_subscriptions_tenant; DROP INDEX IF EXISTS idx_platform_plans_code; DROP TABLE IF EXISTS platform_invoices; DROP TABLE IF EXISTS clinic_subscriptions; DROP TABLE IF EXISTS platform_plans;',
  },
  {
    version: '011_platform_billing_lifecycle',
    name: 'Adiciona desconto anual, trial gratuito, histórico de upgrade/downgrade, avisos de inadimplência e cancelamento',
    rollbackSql: 'ALTER TABLE platform_invoices DROP COLUMN IF EXISTS last_warning_at; ALTER TABLE platform_invoices DROP COLUMN IF EXISTS warning_count; ALTER TABLE platform_invoices DROP COLUMN IF EXISTS billing_cycle; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS last_trial_warning_at; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS last_plan_changed_at; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS last_change_type; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS previous_price_cents; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS previous_plan_name; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS previous_plan_id; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS cancel_at_period_end; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS cancel_reason; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS cancelled_at; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS monthly_equivalent_cents; ALTER TABLE clinic_subscriptions DROP COLUMN IF EXISTS annual_discount_percent; ALTER TABLE platform_plans DROP COLUMN IF EXISTS annual_discount_percent;',
  },
  {
    version: '012_clinic_public_sites',
    name: 'Cria configuração de sites públicos multi-template personalizáveis por clínica',
    rollbackSql: 'DROP INDEX IF EXISTS idx_clinic_sites_slug; DROP TABLE IF EXISTS clinic_sites;',
  },
  {
    version: '013_clinic_insurances',
    name: 'Cria cadastro de convênios aceitos pela clínica e vincula ao autocadastro de pacientes',
    rollbackSql: 'ALTER TABLE self_registrations DROP COLUMN IF EXISTS insurance_info; DROP INDEX IF EXISTS idx_clinic_insurances_tenant; DROP TABLE IF EXISTS clinic_insurances;',
  },
] as const;

const DEFAULT_SPECIALTY_COUNCILS: Array<[string, string]> = [
  ['Psicologia', 'CRP'],
  ['Psiquiatria', 'CRM'],
  ['Medicina', 'CRM'],
  ['Nutrição', 'CRN'],
  ['Fisioterapia', 'CREFITO'],
  ['Enfermagem', 'COREN'],
  ['Fonoaudiologia', 'CRFa'],
  ['Terapia Ocupacional', 'COFFITO'],
];

class PostgresDatabase implements AppDatabase {
  readonly driver = 'postgresql' as const;
  private readonly pool: pg.Pool;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: shouldUseSslForPostgres(databaseUrl),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  async init(): Promise<void> {
    const client = await this.pool.connect();
    try {
      for (const stmt of SCHEMA_STATEMENTS) {
        await client.query(stmt);
      }
      for (const m of SCHEMA_COLUMN_MIGRATIONS) {
        await client.query(`ALTER TABLE ${m.table} ADD COLUMN IF NOT EXISTS ${m.column} ${m.type}`);
      }
      for (const stmt of POST_MIGRATION_STATEMENTS) {
        await client.query(stmt);
      }
      for (const [specName, council] of DEFAULT_SPECIALTY_COUNCILS) {
        await client.query(
          `UPDATE specialties SET council_type = $1 WHERE (council_type IS NULL OR council_type = '') AND LOWER(name) = LOWER($2)`,
          [council, specName]
        );
      }
      const nowIso = new Date().toISOString();
      for (const mig of INCREMENTAL_MIGRATION_CATALOG) {
        await client.query(
          `INSERT INTO schema_migrations (version, name, rollback_sql, applied_at)
           VALUES ($1, $2, $3, $4) ON CONFLICT (version) DO NOTHING`,
          [mig.version, mig.name, mig.rollbackSql, nowIso]
        );
      }
    } finally {
      client.release();
    }
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    const res = await this.pool.query(toPgSql(sql), normalizePgParams(params));
    return (res.rows[0] as T | undefined) ?? undefined;
  }

  async queryAll<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    const res = await this.pool.query(toPgSql(sql), normalizePgParams(params));
    return res.rows as T[];
  }

  async execute(sql: string, params?: SqlParam[]): Promise<{ rowCount: number }> {
    const res = await this.pool.query(toPgSql(sql), normalizePgParams(params));
    return { rowCount: res.rowCount ?? 0 };
  }

  async transaction<T>(fn: (tx: AppDbClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const txClient: AppDbClient = {
      queryOne: async <R = Record<string, unknown>>(sql: string, params?: SqlParam[]) => {
        const res = await client.query(toPgSql(sql), normalizePgParams(params));
        return (res.rows[0] as R | undefined) ?? undefined;
      },
      queryAll: async <R = Record<string, unknown>>(sql: string, params?: SqlParam[]) => {
        const res = await client.query(toPgSql(sql), normalizePgParams(params));
        return res.rows as R[];
      },
      execute: async (sql: string, params?: SqlParam[]) => {
        const res = await client.query(toPgSql(sql), normalizePgParams(params));
        return { rowCount: res.rowCount ?? 0 };
      },
    };

    try {
      await client.query('BEGIN');
      const out = await fn(txClient);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class SqliteDatabase implements AppDatabase {
  readonly driver = 'sqlite' as const;
  private readonly raw: SqliteDatabaseSync;

  constructor(DatabaseSyncCtor: new (filename: string) => SqliteDatabaseSync, sqlitePath: string) {
    const resolved = sqlitePath === ':memory:' ? ':memory:' : path.resolve(sqlitePath);
    if (resolved !== ':memory:') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }
    this.raw = new DatabaseSyncCtor(resolved);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    if (resolved !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
    }
    for (const stmt of SCHEMA_STATEMENTS) {
      this.raw.exec(stmt);
    }
    const tableCols = new Map<string, Set<string>>();
    for (const m of SCHEMA_COLUMN_MIGRATIONS) {
      let cols = tableCols.get(m.table);
      if (!cols) {
        const info = this.raw.prepare(`PRAGMA table_info(${m.table})`).all() as Array<{ name: string }>;
        cols = new Set(info.map((c) => c.name));
        tableCols.set(m.table, cols);
      }
      if (!cols.has(m.column)) {
        this.raw.exec(`ALTER TABLE ${m.table} ADD COLUMN ${m.column} ${m.type}`);
        cols.add(m.column);
      }
    }
    for (const stmt of POST_MIGRATION_STATEMENTS) {
      this.raw.exec(stmt);
    }
    const fillCouncil = this.raw.prepare(
      `UPDATE specialties SET council_type = ? WHERE (council_type IS NULL OR council_type = '') AND LOWER(name) = LOWER(?)`
    );
    for (const [specName, council] of DEFAULT_SPECIALTY_COUNCILS) {
      fillCouncil.run(council, specName);
    }
    const nowIso = new Date().toISOString();
    const insertMig = this.raw.prepare(
      `INSERT OR IGNORE INTO schema_migrations (version, name, rollback_sql, applied_at) VALUES (?, ?, ?, ?)`
    );
    for (const mig of INCREMENTAL_MIGRATION_CATALOG) {
      insertMig.run(mig.version, mig.name, mig.rollbackSql, nowIso);
    }
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    return this.raw.prepare(sql).get(...normalizeSqliteParams(params)) as T | undefined;
  }

  async queryAll<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.raw.prepare(sql).all(...normalizeSqliteParams(params)) as T[];
  }

  async execute(sql: string, params?: SqlParam[]): Promise<{ rowCount: number }> {
    const res = this.raw.prepare(sql).run(...normalizeSqliteParams(params));
    return { rowCount: Number(res.changes ?? 0) };
  }

  async transaction<T>(fn: (tx: AppDbClient) => Promise<T>): Promise<T> {
    this.raw.exec('BEGIN IMMEDIATE;');
    try {
      const out = await fn(this);
      this.raw.exec('COMMIT;');
      return out;
    } catch (err) {
      try {
        this.raw.exec('ROLLBACK;');
      } catch {
        // ignore rollback failure
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    this.raw.close();
  }
}

class MysqlDatabase implements AppDatabase {
  readonly driver = 'mysql' as const;
  private readonly pool: mysql.Pool;
  private readonly databaseName: string;

  constructor(databaseUrl: string) {
    const opts = parseMysqlConnectionOptions(databaseUrl);
    this.databaseName = opts.database || '';
    this.pool = mysql.createPool(opts);
  }

  async init(): Promise<void> {
    const conn = await this.pool.getConnection();
    try {
      const indexedColsByTable = collectIndexedColumns([...SCHEMA_STATEMENTS, ...POST_MIGRATION_STATEMENTS]);
      const createTableStmts = SCHEMA_STATEMENTS.filter((s) => /^\s*CREATE\s+TABLE\b/i.test(s));
      const createIndexStmts = [
        ...SCHEMA_STATEMENTS.filter((s) => /^\s*CREATE\s+INDEX\b/i.test(s)),
        ...POST_MIGRATION_STATEMENTS.filter((s) => /^\s*CREATE\s+INDEX\b/i.test(s)),
      ];

      for (const stmt of createTableStmts) {
        await conn.query(toMysqlCreateTable(stmt, indexedColsByTable));
      }

      for (const m of SCHEMA_COLUMN_MIGRATIONS) {
        const [rows] = await conn.query<mysql.RowDataPacket[]>(
          `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
          [this.databaseName, m.table, m.column]
        );
        if (rows.length === 0) {
          const isIndexed = indexedColsByTable.get(m.table)?.has(m.column) ?? false;
          let mysqlType = m.type;
          if (/^INTEGER\b/i.test(m.type)) {
            mysqlType = m.type.replace(/^INTEGER\b/i, 'INT');
          } else if (/^TEXT\b/i.test(m.type)) {
            mysqlType = isIndexed ? m.type.replace(/^TEXT\b/i, 'VARCHAR(191)') : m.type.replace(/^TEXT\b/i, 'LONGTEXT');
          }
          await conn.query(`ALTER TABLE \`${m.table}\` ADD COLUMN \`${m.column}\` ${mysqlType}`);
        }
      }

      for (const stmt of createIndexStmts) {
        const m = stmt.match(/CREATE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+(\w+)\s*\(([^)]+)\)/i);
        if (!m) continue;
        const [, idxName, tableName, cols] = m;
        const [rows] = await conn.query<mysql.RowDataPacket[]>(
          `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
          [this.databaseName, tableName, idxName]
        );
        if (rows.length === 0) {
          await conn.query(`CREATE INDEX \`${idxName}\` ON \`${tableName}\` (${cols})`);
        }
      }

      for (const [specName, council] of DEFAULT_SPECIALTY_COUNCILS) {
        await conn.execute(
          `UPDATE specialties SET council_type = ? WHERE (council_type IS NULL OR council_type = '') AND LOWER(name) = LOWER(?)`,
          [council, specName]
        );
      }

      const nowIso = new Date().toISOString();
      for (const mig of INCREMENTAL_MIGRATION_CATALOG) {
        await conn.execute(
          `INSERT IGNORE INTO schema_migrations (version, name, rollback_sql, applied_at) VALUES (?, ?, ?, ?)`,
          [mig.version, mig.name, mig.rollbackSql, nowIso]
        );
      }
    } finally {
      conn.release();
    }
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(toMysqlSql(sql), normalizeMysqlParams(params));
    return (rows[0] as T | undefined) ?? undefined;
  }

  async queryAll<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    const [rows] = await this.pool.execute<mysql.RowDataPacket[]>(toMysqlSql(sql), normalizeMysqlParams(params));
    return rows as T[];
  }

  async execute(sql: string, params?: SqlParam[]): Promise<{ rowCount: number }> {
    const [res] = await this.pool.execute<mysql.ResultSetHeader>(toMysqlSql(sql), normalizeMysqlParams(params));
    return { rowCount: Number(res.affectedRows ?? 0) };
  }

  async transaction<T>(fn: (tx: AppDbClient) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    const txClient: AppDbClient = {
      queryOne: async <R = Record<string, unknown>>(sql: string, params?: SqlParam[]) => {
        const [rows] = await conn.execute<mysql.RowDataPacket[]>(toMysqlSql(sql), normalizeMysqlParams(params));
        return (rows[0] as R | undefined) ?? undefined;
      },
      queryAll: async <R = Record<string, unknown>>(sql: string, params?: SqlParam[]) => {
        const [rows] = await conn.execute<mysql.RowDataPacket[]>(toMysqlSql(sql), normalizeMysqlParams(params));
        return rows as R[];
      },
      execute: async (sql: string, params?: SqlParam[]) => {
        const [res] = await conn.execute<mysql.ResultSetHeader>(toMysqlSql(sql), normalizeMysqlParams(params));
        return { rowCount: Number(res.affectedRows ?? 0) };
      },
    };

    try {
      await conn.beginTransaction();
      const out = await fn(txClient);
      await conn.commit();
      return out;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function openDatabase(options: OpenDatabaseOptions): Promise<AppDatabase> {
  if (options.driver === 'postgresql') {
    const db = new PostgresDatabase(options.databaseUrl);
    await db.init();
    return db;
  }
  if (options.driver === 'mysql') {
    const db = new MysqlDatabase(options.databaseUrl);
    await db.init();
    return db;
  }
  const { DatabaseSync } = await import('node:sqlite');
  return new SqliteDatabase(DatabaseSync, options.sqlitePath);
}

export async function withTransaction<T>(
  db: AppDatabase,
  fn: (tx: AppDbClient) => Promise<T>
): Promise<T> {
  return db.transaction(fn);
}

export async function rollbackPart2Migration(db: AppDatabase, version: string): Promise<boolean> {
  const row = await db.queryOne<{ version: string; rollback_sql: string }>(
    'SELECT version, rollback_sql FROM schema_migrations WHERE version = ?',
    [version]
  );
  if (!row) return false;
  const statements = row.rollback_sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const rawStmt of statements) {
    const stmt =
      db.driver === 'sqlite'
        ? rawStmt.replace(/DROP\s+COLUMN\s+IF\s+EXISTS\s+/gi, 'DROP COLUMN ')
        : rawStmt;
    try {
      await db.execute(stmt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (db.driver === 'sqlite' && /no such column/i.test(msg)) {
        continue;
      }
      throw err;
    }
  }
  await db.execute('DELETE FROM schema_migrations WHERE version = ?', [version]);
  return true;
}
