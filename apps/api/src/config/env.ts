import { z } from 'zod';

export type DatabaseDriver = 'postgresql' | 'mysql' | 'sqlite';
export type StorageDriver = 'supabase' | 'local' | 's3';

export const SECURITY_DEFAULTS = {
  nodeEnv: 'development' as const,
  port: 3000,
  databaseDriver: 'postgresql' as DatabaseDriver,
  storageDriver: 'supabase' as StorageDriver,
  supabaseStorageBucket: 'conectaclin-private-docs',
  localStorageDir: './storage/private-docs',
  sessionTtlHours: 12,
  extraordinaryTokenTtlMinutes: 15,
  emailVerificationTtlHours: 24,
  passwordResetTtlMinutes: 30,
  accountLockoutAttempts: 5,
  accountLockoutMinutes: 15,
  authRateLimitMax: 30,
  tokenRateLimitMax: 12,
  rateLimitWindowMs: 60_000,
  smtpPort: 587,
  smtpFrom: 'no-reply@conectaclin.com.br',
  voiceAudioRetentionHours: 24,
} as const;

const FORBIDDEN_SECRET_PLACEHOLDERS = [
  'gere-um-segredo',
  'changeme',
  'secret',
  'dev-secret',
  'example',
  'substitua',
  'your-secret',
];

function isPlaceholderSecret(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return FORBIDDEN_SECRET_PLACEHOLDERS.some((p) => lower.includes(p));
}

function optionalNonEmpty(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const positiveIntFromEnv = (fallback: number, min: number, max: number) =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') return fallback;
      const num = Number(val);
      return Number.isFinite(num) ? Math.trunc(num) : val;
    },
    z.number().int().min(min).max(max)
  );

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default(SECURITY_DEFAULTS.nodeEnv),
    PORT: positiveIntFromEnv(SECURITY_DEFAULTS.port, 1, 65535),
    APP_URL: z.preprocess(optionalNonEmpty, z.string().url().optional()),

    DATABASE_DRIVER: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : SECURITY_DEFAULTS.databaseDriver),
        z.enum(['postgresql', 'mysql', 'sqlite'])
      ),
    DATABASE_URL: z.preprocess(optionalNonEmpty, z.string().optional()),
    SQLITE_DB_PATH: z.preprocess(optionalNonEmpty, z.string().optional()),

    STORAGE_DRIVER: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : SECURITY_DEFAULTS.storageDriver),
        z.enum(['supabase', 'local', 's3'])
      ),
    STORAGE_LOCAL_DIR: z.preprocess(optionalNonEmpty, z.string().optional()),
    SUPABASE_URL: z.preprocess(optionalNonEmpty, z.string().optional()),
    SUPABASE_SECRET_KEY: z.preprocess(optionalNonEmpty, z.string().optional()),
    SUPABASE_STORAGE_BUCKET: z.preprocess(
      (v) => optionalNonEmpty(v) ?? SECURITY_DEFAULTS.supabaseStorageBucket,
      z.string().min(2)
    ),

    S3_ENDPOINT: z.preprocess(optionalNonEmpty, z.string().optional()),
    S3_REGION: z.preprocess(optionalNonEmpty, z.string().optional()),
    S3_BUCKET: z.preprocess(optionalNonEmpty, z.string().optional()),
    S3_ACCESS_KEY: z.preprocess(optionalNonEmpty, z.string().optional()),
    S3_SECRET_KEY: z.preprocess(optionalNonEmpty, z.string().optional()),
    S3_KMS_KEY_ID: z.preprocess(optionalNonEmpty, z.string().optional()),

    AUTH_SECRET: z.preprocess(optionalNonEmpty, z.string().optional()),
    CSRF_SECRET: z.preprocess(optionalNonEmpty, z.string().optional()),

    SESSION_TTL_HOURS: positiveIntFromEnv(SECURITY_DEFAULTS.sessionTtlHours, 1, 168),
    EXTRAORDINARY_TOKEN_TTL_MINUTES: positiveIntFromEnv(SECURITY_DEFAULTS.extraordinaryTokenTtlMinutes, 5, 120),
    EMAIL_VERIFICATION_TTL_HOURS: positiveIntFromEnv(SECURITY_DEFAULTS.emailVerificationTtlHours, 1, 168),
    PASSWORD_RESET_TTL_MINUTES: positiveIntFromEnv(SECURITY_DEFAULTS.passwordResetTtlMinutes, 5, 120),
    ACCOUNT_LOCKOUT_ATTEMPTS: positiveIntFromEnv(SECURITY_DEFAULTS.accountLockoutAttempts, 3, 20),
    ACCOUNT_LOCKOUT_MINUTES: positiveIntFromEnv(SECURITY_DEFAULTS.accountLockoutMinutes, 5, 120),

    SMTP_HOST: z.preprocess(optionalNonEmpty, z.string().optional()),
    SMTP_PORT: positiveIntFromEnv(SECURITY_DEFAULTS.smtpPort, 1, 65535),
    SMTP_USER: z.preprocess(optionalNonEmpty, z.string().optional()),
    SMTP_PASS: z.preprocess(optionalNonEmpty, z.string().optional()),
    SMTP_FROM: z.preprocess(
      (v) => optionalNonEmpty(v) ?? SECURITY_DEFAULTS.smtpFrom,
      z.string().email()
    ),

    SEED_DEMO_DATA: z.preprocess((v) => {
      const s = optionalNonEmpty(v);
      if (!s) return undefined;
      const withoutKey = s.replace(/^SEED_DEMO_DATA\s*=\s*/i, '');
      const clean = withoutKey.replace(/^['"]|['"]$/g, '').trim().toLowerCase().replace(/[.,;]+$/, '');
      if (['true', '1', 'yes', 'sim', 'verdadeiro', 'on', 'ativo'].includes(clean)) return 'true';
      if (['false', '0', 'no', 'nao', 'não', 'falso', 'off', 'inativo'].includes(clean)) return 'false';
      console.warn(`[GestorClin] Valor não reconhecido em SEED_DEMO_DATA ("${s}"). Usando "false" por segurança.`);
      return 'false';
    }, z.enum(['true', 'false']).optional()),
    GEMINI_API_KEY: z.preprocess(optionalNonEmpty, z.string().optional()),
    VOICE_AUDIO_RETENTION_HOURS: positiveIntFromEnv(SECURITY_DEFAULTS.voiceAudioRetentionHours, 1, 720),
    QUALIFIED_SIGNATURE_PROVIDER: z.preprocess(optionalNonEmpty, z.string().optional()),
    QUALIFIED_SIGNATURE_API_URL: z.preprocess(optionalNonEmpty, z.string().url().optional()),
    QUALIFIED_SIGNATURE_API_KEY: z.preprocess(optionalNonEmpty, z.string().optional()),

    EXPO_PUSH_ACCESS_TOKEN: z.preprocess(optionalNonEmpty, z.string().optional()),
    WHATSAPP_API_VERSION: z.preprocess(
      (v) => optionalNonEmpty(v) ?? 'v21.0',
      z.string().min(2)
    ),
    WHATSAPP_ACCESS_TOKEN: z.preprocess(optionalNonEmpty, z.string().optional()),
    WHATSAPP_PHONE_NUMBER_ID: z.preprocess(optionalNonEmpty, z.string().optional()),
    WHATSAPP_BUSINESS_ACCOUNT_ID: z.preprocess(optionalNonEmpty, z.string().optional()),
    WHATSAPP_VERIFY_TOKEN: z.preprocess(optionalNonEmpty, z.string().optional()),
    WHATSAPP_APP_SECRET: z.preprocess(optionalNonEmpty, z.string().optional()),
  })
  .superRefine((env, ctx) => {
    // 1. Segredos obrigatórios
    if (!env.AUTH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_SECRET'],
        message: 'AUTH_SECRET é obrigatório (mínimo 32 caracteres aleatórios).',
      });
    } else if (env.AUTH_SECRET.length < 32 || isPlaceholderSecret(env.AUTH_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_SECRET'],
        message: 'AUTH_SECRET deve ter pelo menos 32 caracteres aleatórios reais (sem valores de exemplo).',
      });
    }

    if (!env.CSRF_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CSRF_SECRET'],
        message: 'CSRF_SECRET é obrigatório (mínimo 32 caracteres aleatórios).',
      });
    } else if (env.CSRF_SECRET.length < 32 || isPlaceholderSecret(env.CSRF_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CSRF_SECRET'],
        message: 'CSRF_SECRET deve ter pelo menos 32 caracteres aleatórios reais (sem valores de exemplo).',
      });
    } else if (env.AUTH_SECRET && env.CSRF_SECRET === env.AUTH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CSRF_SECRET'],
        message: 'CSRF_SECRET deve ser distinto de AUTH_SECRET.',
      });
    }

    // 2. Validação condicional de banco conforme DATABASE_DRIVER
    if (env.DATABASE_DRIVER === 'postgresql') {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL é obrigatória quando DATABASE_DRIVER=postgresql.',
        });
      } else if (!/^postgres(ql)?:\/\//i.test(env.DATABASE_URL)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL deve ser uma string de conexão PostgreSQL válida (postgresql://...).',
        });
      }
      // SQLITE_DB_PATH nunca é exigido quando DATABASE_DRIVER === 'postgresql'
    } else if (env.DATABASE_DRIVER === 'mysql') {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL é obrigatória quando DATABASE_DRIVER=mysql (ex.: mysql://usuario:senha@host:3306/banco).',
        });
      } else if (!/^mysql2?:\/\//i.test(env.DATABASE_URL)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL deve ser uma string de conexão MySQL válida (mysql://...).',
        });
      }
    }

    // 3. Validação condicional de armazenamento conforme STORAGE_DRIVER
    if (env.STORAGE_DRIVER === 'supabase') {
      if (!env.SUPABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SUPABASE_URL'],
          message: 'SUPABASE_URL é obrigatória quando STORAGE_DRIVER=supabase.',
        });
      } else {
        try {
          const parsed = new URL(env.SUPABASE_URL);
          if (!['https:', 'http:'].includes(parsed.protocol)) {
            throw new Error('Protocolo inválido');
          }
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['SUPABASE_URL'],
            message: 'SUPABASE_URL deve ser uma URL válida (ex.: https://<projeto>.supabase.co).',
          });
        }
      }

      if (!env.SUPABASE_SECRET_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SUPABASE_SECRET_KEY'],
          message: 'SUPABASE_SECRET_KEY é obrigatória quando STORAGE_DRIVER=supabase.',
        });
      } else if (env.SUPABASE_SECRET_KEY.startsWith('sb_publishable_')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SUPABASE_SECRET_KEY'],
          message:
            'SUPABASE_SECRET_KEY não pode receber chave pública sb_publishable_; informe a Secret API Key (sb_secret_...) exclusiva do backend.',
        });
      }
      // S3_* não são exigidas enquanto STORAGE_DRIVER !== 's3'
    } else if (env.STORAGE_DRIVER === 's3') {
      const requiredS3: Array<keyof typeof env> = [
        'S3_ENDPOINT',
        'S3_REGION',
        'S3_BUCKET',
        'S3_ACCESS_KEY',
        'S3_SECRET_KEY',
      ];
      for (const key of requiredS3) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${String(key)} é obrigatória quando STORAGE_DRIVER=s3.`,
          });
        }
      }
    }
  });

export interface ServerConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  appUrl?: string;
  databaseDriver: DatabaseDriver;
  databaseUrl?: string;
  sqliteDbPath?: string;
  storageDriver: StorageDriver;
  localStorageDir?: string;
  supabase?: {
    url: string;
    secretKey: string;
    bucket: string;
  };
  s3?: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
    kmsKeyId?: string;
  };
  authSecret: string;
  csrfSecret: string;
  sessionTtlHours: number;
  extraordinaryTokenTtlMinutes: number;
  emailVerificationTtlHours: number;
  passwordResetTtlMinutes: number;
  accountLockoutAttempts: number;
  accountLockoutMinutes: number;
  smtp: {
    configured: boolean;
    host?: string;
    port: number;
    user?: string;
    from: string;
  };
  seedDemoData: boolean;
  geminiConfigured: boolean;
  voiceAudioRetentionHours: number;
  qualifiedSignature?: {
    configured: boolean;
    provider?: string;
    apiUrl?: string;
    apiKey?: string;
  };
  whatsapp?: {
    configured: boolean;
    apiVersion: string;
    accessToken?: string;
    phoneNumberId?: string;
    businessAccountId?: string;
    verifyToken?: string;
    appSecret?: string;
  };
  expoPush?: {
    configured: boolean;
    accessToken?: string;
  };
}

export interface ConfigIssue {
  variable: string;
  message: string;
}

export type ConfigValidationResult =
  | { ok: true; config: ServerConfig }
  | {
      ok: false;
      databaseDriver: DatabaseDriver;
      storageDriver: StorageDriver;
      missingVariables: string[];
      issues: ConfigIssue[];
    };

export function parseServerConfig(rawEnv: Record<string, string | undefined> = process.env): ConfigValidationResult {
  const result = rawEnvSchema.safeParse(rawEnv);

  const dbCandidate = rawEnv.DATABASE_DRIVER?.trim().toLowerCase();
  const rawDbDriver: DatabaseDriver =
    dbCandidate === 'sqlite' ? 'sqlite' : dbCandidate === 'mysql' ? 'mysql' : SECURITY_DEFAULTS.databaseDriver;
  const storageCandidate = rawEnv.STORAGE_DRIVER?.trim().toLowerCase();
  const rawStorageDriver: StorageDriver =
    storageCandidate === 's3' ? 's3' : storageCandidate === 'local' ? 'local' : SECURITY_DEFAULTS.storageDriver;

  if (!result.success) {
    const issues: ConfigIssue[] = result.error.issues.map((issue) => ({
      variable: issue.path[0] ? String(issue.path[0]) : 'ENV',
      message: issue.message,
    }));
    const missingVariables = Array.from(new Set(issues.map((i) => i.variable)));
    return {
      ok: false,
      databaseDriver: rawDbDriver,
      storageDriver: rawStorageDriver,
      missingVariables,
      issues,
    };
  }

  const d = result.data;
  const seedDemoData = d.SEED_DEMO_DATA ? d.SEED_DEMO_DATA === 'true' : d.NODE_ENV !== 'production';

  return {
    ok: true,
    config: {
      nodeEnv: d.NODE_ENV,
      port: d.PORT,
      appUrl: d.APP_URL,
      databaseDriver: d.DATABASE_DRIVER,
      databaseUrl:
        d.DATABASE_DRIVER === 'postgresql' || d.DATABASE_DRIVER === 'mysql' ? d.DATABASE_URL : undefined,
      sqliteDbPath: d.DATABASE_DRIVER === 'sqlite' ? d.SQLITE_DB_PATH || './data/conectaclin.db' : undefined,
      storageDriver: d.STORAGE_DRIVER,
      localStorageDir:
        d.STORAGE_DRIVER === 'local' ? d.STORAGE_LOCAL_DIR || SECURITY_DEFAULTS.localStorageDir : undefined,
      supabase:
        d.STORAGE_DRIVER === 'supabase'
          ? {
              url: d.SUPABASE_URL!,
              secretKey: d.SUPABASE_SECRET_KEY!,
              bucket: d.SUPABASE_STORAGE_BUCKET,
            }
          : undefined,
      s3:
        d.STORAGE_DRIVER === 's3'
          ? {
              endpoint: d.S3_ENDPOINT!,
              region: d.S3_REGION!,
              bucket: d.S3_BUCKET!,
              accessKey: d.S3_ACCESS_KEY!,
              secretKey: d.S3_SECRET_KEY!,
              kmsKeyId: d.S3_KMS_KEY_ID,
            }
          : undefined,
      authSecret: d.AUTH_SECRET!,
      csrfSecret: d.CSRF_SECRET!,
      sessionTtlHours: d.SESSION_TTL_HOURS,
      extraordinaryTokenTtlMinutes: d.EXTRAORDINARY_TOKEN_TTL_MINUTES,
      emailVerificationTtlHours: d.EMAIL_VERIFICATION_TTL_HOURS,
      passwordResetTtlMinutes: d.PASSWORD_RESET_TTL_MINUTES,
      accountLockoutAttempts: d.ACCOUNT_LOCKOUT_ATTEMPTS,
      accountLockoutMinutes: d.ACCOUNT_LOCKOUT_MINUTES,
      smtp: {
        configured: Boolean(d.SMTP_HOST),
        host: d.SMTP_HOST,
        port: d.SMTP_PORT,
        user: d.SMTP_USER,
        from: d.SMTP_FROM,
      },
      seedDemoData,
      geminiConfigured: Boolean(d.GEMINI_API_KEY),
      voiceAudioRetentionHours: d.VOICE_AUDIO_RETENTION_HOURS,
      qualifiedSignature: {
        configured: Boolean(d.QUALIFIED_SIGNATURE_PROVIDER && d.QUALIFIED_SIGNATURE_API_URL && d.QUALIFIED_SIGNATURE_API_KEY),
        provider: d.QUALIFIED_SIGNATURE_PROVIDER,
        apiUrl: d.QUALIFIED_SIGNATURE_API_URL,
        apiKey: d.QUALIFIED_SIGNATURE_API_KEY,
      },
      whatsapp: {
        configured: Boolean(d.WHATSAPP_ACCESS_TOKEN && d.WHATSAPP_PHONE_NUMBER_ID),
        apiVersion: d.WHATSAPP_API_VERSION,
        accessToken: d.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: d.WHATSAPP_PHONE_NUMBER_ID,
        businessAccountId: d.WHATSAPP_BUSINESS_ACCOUNT_ID,
        verifyToken: d.WHATSAPP_VERIFY_TOKEN,
        appSecret: d.WHATSAPP_APP_SECRET,
      },
      expoPush: {
        configured: true,
        accessToken: d.EXPO_PUSH_ACCESS_TOKEN,
      },
    },
  };
}
