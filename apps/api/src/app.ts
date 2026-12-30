import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import type { AppDatabase } from './db/database.ts';
import type { ServerConfig } from './config/env.ts';
import { seedIfEmpty } from './db/seed.ts';
import { createStorageAdapter, type PrivateFileStorage } from './lib/storage.ts';
import { createAuthRouter } from './modules/auth.ts';
import { createTenantsRouter } from './modules/tenants.ts';
import { createApprovalsRouter } from './modules/approvals.ts';
import { createProfessionalsAndUsersRouter } from './modules/professionals.ts';
import { createPatientsRouter } from './modules/patients.ts';
import { createSchedulingRouter } from './modules/scheduling.ts';
import { createFinancialRouter } from './modules/financial.ts';
import { createExtraordinaryAccessRouter } from './modules/extraordinary-access.ts';
import { createDocumentsAndClinicalRouter } from './modules/documents-and-clinical.ts';
import { createClinicalRouter } from './modules/clinical.ts';
import { createVoiceAnamnesisRouter } from './modules/voice-anamnesis.ts';
import { createDocumentLibraryRouter } from './modules/document-library.ts';
import { createDashboardAndAuditRouter } from './modules/audit-and-dashboard.ts';
import {
  createMySubscriptionRouter,
  createPlatformBillingRouter,
} from './modules/platform-billing.ts';
import {
  createClinicSiteManagerRouter,
  createPublicClinicSitesRouter,
} from './modules/clinic-sites.ts';
import {
  enforceOverdueSubscriptions,
  ensureDefaultPlatformPlans,
} from './lib/platform-billing.ts';
import {
  createNotificationsAndMobileRouter,
  createWhatsAppWebhookRouter,
} from './modules/notifications-and-mobile.ts';
import type { NotificationRuntimeConfig } from './lib/notifications.ts';
import type { ClinicalVoiceAiService } from './lib/voice-ai.ts';
import type { DocumentAiService } from './lib/document-ai.ts';
import {
  createQualifiedSignatureProviderFromEnv,
  type QualifiedSignatureProviderAdapter,
} from './lib/signature-provider.ts';

export interface CreateAppOptions {
  db: AppDatabase;
  storage?: PrivateFileStorage;
  config?: ServerConfig;
  skipSeed?: boolean;
  voiceAiService?: ClinicalVoiceAiService;
  documentAiService?: DocumentAiService;
  qualifiedSignatureProvider?: QualifiedSignatureProviderAdapter;
  notificationConfig?: NotificationRuntimeConfig;
  nowFn?: () => Date;
}

export async function createApiApp(options: CreateAppOptions): Promise<Express> {
  const { db, config, skipSeed = false } = options;
  const shouldSeed = !skipSeed && (config ? config.seedDemoData : true);
  if (shouldSeed) {
    await seedIfEmpty(db);
  }
  await ensureDefaultPlatformPlans(db);
  await enforceOverdueSubscriptions(db).catch((err) => {
    console.warn('[GestorClin] Falha ao verificar assinaturas vencidas na inicialização:', err);
  });

  // Verificação automática periódica de inadimplência (15 min), sem impedir encerramento de testes/processo
  const billingTimer = setInterval(() => {
    void enforceOverdueSubscriptions(db).catch((err) => {
      console.warn('[GestorClin] Falha na verificação automática de cobranças:', err);
    });
  }, 15 * 60_000);
  if (typeof billingTimer.unref === 'function') {
    billingTimer.unref();
  }

  const storage = options.storage ?? (config ? createStorageAdapter(config) : undefined);
  if (!storage) {
    throw new Error('Adaptador de armazenamento privado é obrigatório para inicializar a API.');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16mb' }));
  app.use(cookieParser());

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      ok: true,
      configured: true,
      service: 'conectaclin-api',
      databaseDriver: db.driver,
      storageDriver: storage.driver === 'memory-test' ? 'memory-test' : storage.driver,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/v1/auth',
    createAuthRouter(
      db,
      config
        ? {
            sessionTtlHours: config.sessionTtlHours,
            emailVerificationTtlHours: config.emailVerificationTtlHours,
            passwordResetTtlMinutes: config.passwordResetTtlMinutes,
            accountLockoutAttempts: config.accountLockoutAttempts,
            accountLockoutMinutes: config.accountLockoutMinutes,
            smtpConfigured: config.smtp.configured,
            isProduction: config.nodeEnv === 'production',
          }
        : undefined
    )
  );
  const notifConfig: NotificationRuntimeConfig =
    options.notificationConfig ?? {
      whatsapp: config?.whatsapp,
      smtp: config?.smtp,
      expoPush: config?.expoPush,
    };

  app.use('/api/v1/webhooks', createWhatsAppWebhookRouter(db, notifConfig));
  app.use('/api/v1/public/sites', createPublicClinicSitesRouter(db));
  app.use('/api/v1', createTenantsRouter(db));
  app.use('/api/v1/approvals', createApprovalsRouter(db, notifConfig));
  app.use('/api/v1', createProfessionalsAndUsersRouter(db));
  app.use('/api/v1', createPatientsRouter(db));
  app.use('/api/v1', createSchedulingRouter(db, notifConfig));
  app.use('/api/v1/financial', createFinancialRouter(db));
  app.use(
    '/api/v1/extraordinary-access',
    createExtraordinaryAccessRouter(
      db,
      config ? { defaultTokenTtlMinutes: config.extraordinaryTokenTtlMinutes } : undefined
    )
  );
  app.use('/api/v1', createDocumentsAndClinicalRouter(db, storage));
  app.use('/api/v1/clinical', createClinicalRouter(db, storage));
  app.use(
    '/api/v1/clinical/voice',
    createVoiceAnamnesisRouter(db, storage, {
      voiceAiService: options.voiceAiService,
      signingSecret: config?.authSecret,
      defaultRetentionHours: config?.voiceAudioRetentionHours ?? 24,
      nowFn: options.nowFn,
    })
  );
  app.use(
    '/api/v1/document-library',
    createDocumentLibraryRouter(db, storage, {
      documentAiService: options.documentAiService,
      qualifiedSignatureProvider:
        options.qualifiedSignatureProvider ??
        createQualifiedSignatureProviderFromEnv(config?.qualifiedSignature),
      signingSecret: config?.authSecret,
    })
  );
  app.use('/api/v1', createDashboardAndAuditRouter(db));
  app.use('/api/v1/platform/billing', createPlatformBillingRouter(db));
  app.use('/api/v1/my-subscription', createMySubscriptionRouter(db));
  app.use('/api/v1/clinic-site', createClinicSiteManagerRouter(db));
  app.use('/api/v1', createNotificationsAndMobileRouter(db, notifConfig, options.nowFn));

  app.use('/api/v1', (_req, res) => {
    res.status(404).json({ error: 'Rota da API não encontrada.', code: 'API_NOT_FOUND' });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota da API não encontrada.', code: 'API_NOT_FOUND' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    res.status(500).json({ error: 'Erro interno ao processar a solicitação.' });
  });

  return app;
}
