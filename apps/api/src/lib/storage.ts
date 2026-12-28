import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ServerConfig, StorageDriver } from '../config/env.ts';
import { decryptBuffer, deriveEncryptionKey, encryptBuffer } from './crypto.ts';

export interface StoredFileMetadata {
  storageKey: string;
  iv: string;
  tag: string;
  sizeBytes: number;
  driver: StorageDriver | 'memory-test';
}

export interface PrivateFileStorage {
  readonly driver: StorageDriver | 'memory-test';
  storeEncrypted(tenantId: string, originalName: string, content: Buffer): Promise<StoredFileMetadata>;
  readDecrypted(storageKey: string, ivHex: string, tagHex: string): Promise<Buffer>;
  deleteEncrypted(storageKey: string): Promise<void>;
}

function buildStorageKey(tenantId: string, originalName: string): string {
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${tenantId}/${crypto.randomUUID()}-${safeName}.enc`;
}

function encodeStoragePath(storageKey: string): string {
  return storageKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function isLegacyJwtKey(key: string): boolean {
  return key.startsWith('eyJ') && key.split('.').length === 3;
}

function buildSupabaseAuthHeaders(secretKey: string): Record<string, string> {
  // A Secret API Key (sb_secret_...) não é um JWT; o API Gateway do Supabase
  // autentica via cabeçalho `apikey`. Enviar `sb_secret_` em `Authorization: Bearer`
  // pode provocar erro 401 em serviços que validam JWT nesse cabeçalho.
  if (secretKey.startsWith('sb_secret_') || !isLegacyJwtKey(secretKey)) {
    return {
      apikey: secretKey,
      'X-Client-Info': 'conectaclin-backend/1.0',
    };
  }
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'X-Client-Info': 'conectaclin-backend/1.0',
  };
}

/**
 * Adaptador para armazenamento privado no Supabase Storage.
 * Os arquivos clínicos/documentos são criptografados com AES-256-GCM antes do envio
 * ao bucket privado via Secret API Key (SUPABASE_SECRET_KEY) exclusivamente no backend.
 */
export class SupabaseStorageAdapter implements PrivateFileStorage {
  readonly driver = 'supabase' as const;
  private readonly baseUrl: string;
  private readonly secretKey: string;
  private readonly bucket: string;
  private readonly encryptionKey: Buffer;

  constructor(options: { url: string; secretKey: string; bucket: string; authSecret: string }) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.secretKey = options.secretKey;
    this.bucket = options.bucket;
    this.encryptionKey = deriveEncryptionKey(options.authSecret, 'conectaclin-supabase-storage-v1');
  }

  async storeEncrypted(tenantId: string, originalName: string, content: Buffer): Promise<StoredFileMetadata> {
    const storageKey = buildStorageKey(tenantId, originalName);
    const { iv, tag, encrypted } = encryptBuffer(content, this.encryptionKey);
    const endpoint = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodeStoragePath(storageKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        ...buildSupabaseAuthHeaders(this.secretKey),
        'Content-Type': 'application/octet-stream',
        'x-upsert': 'false',
      },
      body: new Uint8Array(encrypted),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        `Falha ao enviar arquivo criptografado ao Supabase Storage (${res.status}): ${detail || res.statusText}`
      );
    }

    return {
      storageKey,
      iv,
      tag,
      sizeBytes: content.length,
      driver: this.driver,
    };
  }

  async readDecrypted(storageKey: string, ivHex: string, tagHex: string): Promise<Buffer> {
    const endpoint = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodeStoragePath(storageKey)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: buildSupabaseAuthHeaders(this.secretKey),
    });

    if (!res.ok) {
      throw new Error(`Falha ao ler arquivo do Supabase Storage (${res.status}): ${res.statusText}`);
    }

    const arrayBuf = await res.arrayBuffer();
    return decryptBuffer(Buffer.from(arrayBuf), ivHex, tagHex, this.encryptionKey);
  }

  async deleteEncrypted(storageKey: string): Promise<void> {
    const endpoint = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodeStoragePath(storageKey)}`;
    const res = await fetch(endpoint, {
      method: 'DELETE',
      headers: buildSupabaseAuthHeaders(this.secretKey),
    });

    if (!res.ok && res.status !== 404) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        `Falha ao excluir arquivo temporário no Supabase Storage (${res.status}): ${detail || res.statusText}`
      );
    }
  }
}

/**
 * Adaptador para armazenamento privado criptografado no disco local do servidor (ex.: Hostinger).
 * Todos os arquivos clínicos, PDFs assinados e áudios temporários são criptografados com AES-256-GCM
 * antes da gravação, fora de diretórios públicos e com proteção estrita contra path traversal.
 */
export class LocalStorageAdapter implements PrivateFileStorage {
  readonly driver = 'local' as const;
  private readonly baseDir: string;
  private readonly encryptionKey: Buffer;

  constructor(options: { baseDir: string; authSecret: string }) {
    this.baseDir = path.resolve(options.baseDir);
    this.encryptionKey = deriveEncryptionKey(options.authSecret, 'conectaclin-local-storage-v1');
  }

  private resolveSafePath(storageKey: string): string {
    const normalized = storageKey.replace(/^\/+/, '');
    if (!normalized || normalized.includes('\0')) {
      throw new Error('Chave de armazenamento inválida.');
    }
    const resolved = path.resolve(this.baseDir, normalized);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new Error('Chave de armazenamento fora do diretório privado permitido.');
    }
    return resolved;
  }

  async storeEncrypted(tenantId: string, originalName: string, content: Buffer): Promise<StoredFileMetadata> {
    const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const storageKey = buildStorageKey(safeTenant, originalName);
    const targetPath = this.resolveSafePath(storageKey);
    const { iv, tag, encrypted } = encryptBuffer(content, this.encryptionKey);

    await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
    await fs.writeFile(targetPath, encrypted, { mode: 0o600 });

    return {
      storageKey,
      iv,
      tag,
      sizeBytes: content.length,
      driver: this.driver,
    };
  }

  async readDecrypted(storageKey: string, ivHex: string, tagHex: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    const encrypted = await fs.readFile(targetPath);
    return decryptBuffer(encrypted, ivHex, tagHex, this.encryptionKey);
  }

  async deleteEncrypted(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(targetPath);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

/**
 * Adaptador preparado para armazenamento privado S3-compatível.
 * Só é instanciado e validado quando STORAGE_DRIVER="s3".
 */
export class S3StorageAdapter implements PrivateFileStorage {
  readonly driver = 's3' as const;
  private readonly config: NonNullable<ServerConfig['s3']>;

  constructor(config: NonNullable<ServerConfig['s3']>) {
    this.config = config;
  }

  async storeEncrypted(): Promise<StoredFileMetadata> {
    throw new Error(
      `Adaptador S3 (${this.config.bucket} em ${this.config.region}) requer cliente @aws-sdk/client-s3 configurado para envio real.`
    );
  }

  async readDecrypted(): Promise<Buffer> {
    throw new Error(
      `Adaptador S3 (${this.config.bucket} em ${this.config.region}) requer cliente @aws-sdk/client-s3 configurado para leitura real.`
    );
  }

  async deleteEncrypted(): Promise<void> {
    throw new Error(
      `Adaptador S3 (${this.config.bucket} em ${this.config.region}) requer cliente @aws-sdk/client-s3 configurado para exclusão real.`
    );
  }
}

/**
 * Adaptador exclusivamente em memória para suíte automatizada de testes unitários/API.
 * Nunca utilizado em runtime de servidor ou produção.
 */
export class InMemoryTestStorageAdapter implements PrivateFileStorage {
  readonly driver = 'memory-test' as const;
  private readonly store = new Map<string, Buffer>();
  private readonly encryptionKey: Buffer;

  constructor(testSecret = 'conectaclin-automated-test-storage-secret-32chars') {
    this.encryptionKey = deriveEncryptionKey(testSecret, 'conectaclin-test-storage');
  }

  async storeEncrypted(tenantId: string, originalName: string, content: Buffer): Promise<StoredFileMetadata> {
    const storageKey = buildStorageKey(tenantId, originalName);
    const { iv, tag, encrypted } = encryptBuffer(content, this.encryptionKey);
    this.store.set(storageKey, encrypted);
    return {
      storageKey,
      iv,
      tag,
      sizeBytes: content.length,
      driver: this.driver,
    };
  }

  async readDecrypted(storageKey: string, ivHex: string, tagHex: string): Promise<Buffer> {
    const encrypted = this.store.get(storageKey);
    if (!encrypted) {
      throw new Error('Arquivo não encontrado no armazenamento de teste.');
    }
    return decryptBuffer(encrypted, ivHex, tagHex, this.encryptionKey);
  }

  async deleteEncrypted(storageKey: string): Promise<void> {
    this.store.delete(storageKey);
  }

  has(storageKey: string): boolean {
    return this.store.has(storageKey);
  }
}

export function createStorageAdapter(config: ServerConfig): PrivateFileStorage {
  if (config.storageDriver === 'supabase') {
    if (!config.supabase) {
      throw new Error('Configuração do Supabase Storage ausente.');
    }
    return new SupabaseStorageAdapter({
      url: config.supabase.url,
      secretKey: config.supabase.secretKey,
      bucket: config.supabase.bucket,
      authSecret: config.authSecret,
    });
  }

  if (config.storageDriver === 'local') {
    if (!config.localStorageDir) {
      throw new Error('Diretório do armazenamento local ausente (STORAGE_LOCAL_DIR).');
    }
    return new LocalStorageAdapter({
      baseDir: config.localStorageDir,
      authSecret: config.authSecret,
    });
  }

  if (config.storageDriver === 's3') {
    if (!config.s3) {
      throw new Error('Configuração do S3 ausente.');
    }
    return new S3StorageAdapter(config.s3);
  }

  throw new Error(`Driver de armazenamento não suportado: ${String(config.storageDriver)}`);
}
