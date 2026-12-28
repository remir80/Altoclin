import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseServerConfig } from '../apps/api/src/config/env.ts';
import { toMysqlCreateTable, toMysqlSql } from '../apps/api/src/db/database.ts';
import { createStorageAdapter, LocalStorageAdapter } from '../apps/api/src/lib/storage.ts';

describe('Hostinger — MySQL + Armazenamento Local Criptografado', () => {
  it('valida configuração DATABASE_DRIVER=mysql + STORAGE_DRIVER=local sem exigir Supabase', () => {
    const res = parseServerConfig({
      NODE_ENV: 'production',
      DATABASE_DRIVER: 'mysql',
      DATABASE_URL: 'mysql://u123_altoclin:SenhaSegura123@srv123.hstgr.io:3306/u123_altoclin',
      STORAGE_DRIVER: 'local',
      AUTH_SECRET: 'a'.repeat(32) + '1234567890abcdef',
      CSRF_SECRET: 'b'.repeat(32) + 'fedcba0987654321',
    });

    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.config.databaseDriver, 'mysql');
    assert.equal(res.config.storageDriver, 'local');
    assert.equal(res.config.localStorageDir, './storage/private-docs');
    assert.equal(res.config.supabase, undefined);
  });

  it('rejeita DATABASE_URL inválida quando DATABASE_DRIVER=mysql', () => {
    const res = parseServerConfig({
      DATABASE_DRIVER: 'mysql',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      STORAGE_DRIVER: 'local',
      AUTH_SECRET: 'a'.repeat(32) + '1234567890abcdef',
      CSRF_SECRET: 'b'.repeat(32) + 'fedcba0987654321',
    });

    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.ok(res.missingVariables.includes('DATABASE_URL'));
  });

  it('traduz queries SQLite/PostgreSQL de upsert para sintaxe compatível com MySQL/MariaDB', () => {
    assert.equal(
      toMysqlSql('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)'),
      'INSERT IGNORE INTO schema_migrations (version) VALUES (?)'
    );

    assert.equal(
      toMysqlSql('INSERT INTO schema_migrations (version, name) VALUES (?, ?) ON CONFLICT (version) DO NOTHING'),
      'INSERT IGNORE INTO schema_migrations (version, name) VALUES (?, ?)'
    );

    assert.equal(
      toMysqlSql(
        'INSERT INTO notification_preferences (user_id, allow_push) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET allow_push = EXCLUDED.allow_push'
      ),
      'INSERT INTO notification_preferences (user_id, allow_push) VALUES (?, ?) ON DUPLICATE KEY UPDATE allow_push = VALUES(allow_push)'
    );
  });

  it('converte CREATE TABLE com chaves, FKs e índices para DDL InnoDB utf8mb4 válida no MySQL', () => {
    const indexed = new Map([['documents', new Set(['tenant_id', 'clinical_record_id'])]]);
    const ddl = toMysqlCreateTable(
      `CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        clinical_record_id TEXT,
        title TEXT NOT NULL,
        specialty_data_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'DRAFT',
        size_bytes INTEGER NOT NULL
      )`,
      indexed
    );

    assert.match(ddl, /`id` VARCHAR\(191\) PRIMARY KEY/);
    assert.match(ddl, /`tenant_id` VARCHAR\(191\) NOT NULL/);
    assert.match(ddl, /`clinical_record_id` VARCHAR\(191\)/);
    assert.match(ddl, /`specialty_data_json` LONGTEXT/);
    assert.doesNotMatch(ddl, /`specialty_data_json` LONGTEXT.*DEFAULT/);
    assert.match(ddl, /`status` VARCHAR\(255\) NOT NULL DEFAULT 'DRAFT'/);
    assert.match(ddl, /`size_bytes` INT NOT NULL/);
    assert.match(ddl, /FOREIGN KEY \(`tenant_id`\) REFERENCES `clinics`\(`id`\) ON DELETE CASCADE/);
    assert.match(ddl, /ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/);

    const userRolesDdl = toMysqlCreateTable(
      `CREATE TABLE IF NOT EXISTS user_roles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        UNIQUE(user_id, role)
      )`,
      new Map()
    );
    assert.match(userRolesDdl, /`role` VARCHAR\(191\) NOT NULL/);
  });

  it('armazena, lê e exclui arquivos criptografados com AES-256-GCM e bloqueia path traversal', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'altoclin-local-storage-'));
    try {
      const parsed = parseServerConfig({
        DATABASE_DRIVER: 'mysql',
        DATABASE_URL: 'mysql://u:p@localhost:3306/db',
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_DIR: tmpDir,
        AUTH_SECRET: 'a'.repeat(32) + '1234567890abcdef',
        CSRF_SECRET: 'b'.repeat(32) + 'fedcba0987654321',
      });
      assert.equal(parsed.ok, true);
      if (!parsed.ok) return;

      const adapter = createStorageAdapter(parsed.config);
      assert.ok(adapter instanceof LocalStorageAdapter);
      assert.equal(adapter.driver, 'local');

      const original = Buffer.from('Conteúdo confidencial de teste - altoclin', 'utf8');
      const stored = await adapter.storeEncrypted('tenant-test', 'laudo.pdf', original);
      assert.equal(stored.driver, 'local');

      const diskBytes = await fs.readFile(path.join(tmpDir, stored.storageKey));
      assert.notDeepEqual(diskBytes, original);

      const decrypted = await adapter.readDecrypted(stored.storageKey, stored.iv, stored.tag);
      assert.deepEqual(decrypted, original);

      await assert.rejects(() => adapter.readDecrypted('../../etc/passwd', stored.iv, stored.tag));
      await assert.rejects(() => adapter.deleteEncrypted('../fora.txt'));

      await adapter.deleteEncrypted(stored.storageKey);
      await adapter.deleteEncrypted(stored.storageKey); // idempotente
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
