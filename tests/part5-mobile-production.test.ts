import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { openDatabase, rollbackPart2Migration, type AppDatabase } from '../apps/api/src/db/database.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { InMemoryTestStorageAdapter } from '../apps/api/src/lib/storage.ts';
import {
  dispatchMultiChannelNotification,
  type NotificationRuntimeConfig,
} from '../apps/api/src/lib/notifications.ts';
import {
  exportClinicBackupSnapshot,
  restoreClinicBackupSnapshot,
  verifyBackupSnapshotIntegrity,
} from '../apps/api/src/lib/backup.ts';
import { ConectaClinMobileClient } from '../apps/mobile/src/api/client.ts';
import {
  assertOnlineClinicalOperationAllowed,
  isRemoteWipeError,
  isSyncConflictError,
  MobileApiError,
} from '../apps/mobile/src/security/syncEngine.ts';

let db: AppDatabase;
let server: http.Server;
let baseUrl: string;
let currentNow = new Date('2026-12-23T14:00:00.000Z'); // Quarta-feira 11:00 BRT (horário comercial)

const ALWAYS_OPEN_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '00:00',
  endTime: '23:59',
  enabled: true,
}));

async function apiReq(
  pathname: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
  customBase = baseUrl
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${customBase}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    const parsed = JSON.parse(text);
    data = typeof parsed === 'object' && parsed !== null ? parsed : { rawText: text };
  } catch {
    data = { rawText: text };
  }
  return { status: res.status, data };
}

async function loginAs(email: string, password = 'Conecta@2026', customBase = baseUrl) {
  return apiReq('/api/v1/auth/login', { method: 'POST', body: { email, password } }, customBase);
}

before(async () => {
  db = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  const app = await createApiApp({
    db,
    storage: new InMemoryTestStorageAdapter(),
    nowFn: () => currentNow,
    notificationConfig: {
      whatsapp: {
        configured: false,
        apiVersion: 'v21.0',
        verifyToken: 'cc-test-verify-token',
        appSecret: 'cc-test-app-secret',
      },
      smtp: {
        configured: false,
        port: 587,
        from: 'nao-responda@conectaclin.test',
      },
      expoPush: {
        configured: true,
      },
    },
  });

  await db.execute('UPDATE professionals SET work_schedule_json = ?', [
    JSON.stringify(ALWAYS_OPEN_SCHEDULE),
  ]);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await db.close();
});

describe('PARTE 5 — Mobile Integration, Notificações, Sincronização, Segurança & Produção', () => {
  it('1. Mobile auth, consulta de status de aprovação, registro de dispositivo e limpeza remota por perda/roubo', async () => {
    // 1.1 Consulta de status de cadastro pendente (sem liberar login antes da aprovação)
    const statusPending = await apiReq('/api/v1/auth/registration-status', {
      method: 'POST',
      body: { email: 'gabriel.santos@email.com', password: 'Conecta@2026' },
    });
    assert.equal(statusPending.status, 200);
    assert.equal(statusPending.data.registrationStatus.approvalStatus, 'PENDING_APPROVAL');
    assert.equal(statusPending.data.registrationStatus.accountStatus, 'PENDING_APPROVAL');

    // Senha incorreta não vaza status
    const wrongPass = await apiReq('/api/v1/auth/registration-status', {
      method: 'POST',
      body: { email: 'gabriel.santos@email.com', password: 'Errada@123' },
    });
    assert.equal(wrongPass.status, 401);

    // 1.2 Cliente Mobile oficial conecta ao mesmo backend / banco
    const patClient = new ConectaClinMobileClient({ baseUrl });
    const loginRes = await patClient.login('ana.silva@paciente.com.br', 'Conecta@2026');
    assert.ok(loginRes.accessToken);
    assert.equal(loginRes.user?.activeRole, 'PATIENT');
    patClient.setToken(loginRes.accessToken!);

    const regDevice = await patClient.registerDevice({
      platform: 'ANDROID',
      deviceName: 'Pixel 8 Pro Ana',
      deviceIdentifier: 'android-pixel8-unique-001',
      appVersion: '1.0.0',
      osVersion: '15',
      expoPushToken: 'ExponentPushToken[test-ana-001]',
      biometricLockEnabled: true,
    });
    assert.equal(regDevice.trustStatus, 'ACTIVE');
    assert.equal(regDevice.offlineClinicalCacheAllowed, false);

    // Gestora de outra clínica NÃO pode revogar dispositivo da Clínica Equilíbrio
    const otherMgr = await loginAs('gestor@viverbem.com.br');
    const crossRevoke = await apiReq(`/api/v1/mobile/devices/${regDevice.deviceId}/report-lost`, {
      method: 'POST',
      token: otherMgr.data.accessToken,
      body: { reason: 'Tentativa indevida cross-tenant' },
    });
    assert.equal(crossRevoke.status, 403);

    // Gestora da mesma clínica aciona perda/roubo do aparelho
    const mgrLogin = await loginAs('gestora@equilibrio.com.br');
    const lostRes = await apiReq(`/api/v1/mobile/devices/${regDevice.deviceId}/report-lost`, {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: { reason: 'Paciente reportou furto do celular.' },
    });
    assert.equal(lostRes.status, 200);
    assert.equal(lostRes.data.remoteWipeRequired, true);

    // Próxima chamada do aparelho roubado é rejeitada com 401 DEVICE_REVOKED + remoteWipeRequired
    await assert.rejects(
      () => patClient.syncState(),
      (err: unknown) => {
        assert.ok(err instanceof MobileApiError);
        assert.equal(err.status, 401);
        assert.equal(isRemoteWipeError(err), true);
        return true;
      }
    );
  });

  it('2. Bloqueio rígido de sigilo clínico em notificações, adaptador Meta WhatsApp honesto, webhook HMAC e opt-out LGPD', async () => {
    const mgrLogin = await loginAs('gestora@equilibrio.com.br');
    const patLogin = await loginAs('ana.silva@paciente.com.br');
    const patUserId = patLogin.data.user.id as string;

    // 2.1 Inicialmente WhatsApp está DISABLED na clínica; ao ativar sem credenciais Meta no .env, reporta MISSING_ENV_CREDENTIALS
    const chResBefore = await apiReq('/api/v1/notifications/channels', { token: mgrLogin.data.accessToken });
    assert.equal(chResBefore.status, 200);
    assert.equal(chResBefore.data.channels.whatsappProviderStatus, 'DISABLED');

    // Habilita WhatsApp na clínica (continuando sem token no .env)
    const chPatch = await apiReq('/api/v1/notifications/channels', {
      method: 'PATCH',
      token: mgrLogin.data.accessToken,
      body: {
        whatsappEnabled: true,
        whatsappPhoneNumberId: '1092837465',
        whatsappBusinessAccountId: '9988776655',
        emailEnabled: true,
        pushEnabled: true,
        reminderHoursBefore: [24, 2],
        sendConfirmationImmediately: true,
      },
    });
    assert.equal(chPatch.status, 200);
    assert.equal(chPatch.data.channels.whatsappProviderStatus, 'MISSING_ENV_CREDENTIALS');

    // 2.2 Filtro de sigilo clínico bloqueia tentativa de envio com diagnóstico/anamnese/CID
    const blocked = await dispatchMultiChannelNotification(db, {
      tenantId: 'tenant-equilibrio',
      userId: patUserId,
      eventType: 'OPERATIONAL_ALERT',
      title: 'Resumo de atendimento',
      message: 'Paciente apresentou hipótese diagnóstica CID-10 F41.1 na anamnese.',
    });
    assert.equal(blocked.inAppNotificationId, null);
    assert.ok(blocked.dispatches.every((d) => d.status === 'BLOCKED_SENSITIVE_CONTENT'));

    // 2.3 Disparo operacional seguro registra IN_APP SENT e WHATSAPP SKIPPED_NOT_CONFIGURED
    const safeResult = await dispatchMultiChannelNotification(db, {
      tenantId: 'tenant-equilibrio',
      userId: patUserId,
      eventType: 'APPOINTMENT_CONFIRMED',
      title: 'Consulta confirmada',
      message: 'Seu atendimento foi confirmado para amanhã às 10:00 na Unidade Paulista.',
    });
    assert.ok(safeResult.inAppNotificationId);
    const waRow = safeResult.dispatches.find((d) => d.channel === 'WHATSAPP');
    assert.equal(waRow?.status, 'SKIPPED_NOT_CONFIGURED');

    // 2.4 Simulação real com credenciais WhatsApp + Expo Push configuradas via fetchFn
    const sentUrls: string[] = [];
    const configuredRuntime: NotificationRuntimeConfig = {
      whatsapp: {
        configured: true,
        apiVersion: 'v21.0',
        accessToken: 'meta-token-demo',
        phoneNumberId: '1092837465',
      },
      expoPush: { configured: true },
      fetchFn: (async (url: string) => {
        sentUrls.push(String(url));
        return new Response(
          JSON.stringify({ messages: [{ id: 'wamid.HBgMNTUxMTk5' }], data: { status: 'ok', id: 'expo-msg-1' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    };

    const realMocked = await dispatchMultiChannelNotification(
      db,
      {
        tenantId: 'tenant-equilibrio',
        userId: patUserId,
        eventType: 'APPOINTMENT_CONFIRMED',
        title: 'Confirmação de horário',
        message: 'Comparecer com 10 minutos de antecedência na Unidade Paulista.',
      },
      configuredRuntime
    );
    const waSent = realMocked.dispatches.find((d) => d.channel === 'WHATSAPP');
    assert.equal(waSent?.status, 'SENT');
    assert.equal(waSent?.externalMessageId, 'wamid.HBgMNTUxMTk5');
    assert.ok(sentUrls.some((u) => u.includes('graph.facebook.com/v21.0/1092837465/messages')));

    // 2.5 Opt-out LGPD do paciente impede WhatsApp/Push futuros
    const privRes = await apiReq('/api/v1/privacy/settings', {
      method: 'PATCH',
      token: patLogin.data.accessToken,
      body: {
        communicationConsent: true,
        allowInApp: true,
        allowPush: false,
        allowEmail: false,
        allowWhatsapp: false,
        allowAppointmentReminders: false,
        allowOperationalAlerts: true,
      },
    });
    assert.equal(privRes.status, 200);

    const optOutDispatch = await dispatchMultiChannelNotification(
      db,
      {
        tenantId: 'tenant-equilibrio',
        userId: patUserId,
        eventType: 'APPOINTMENT_REMINDER',
        title: 'Lembrete de consulta',
        message: 'Seu atendimento está marcado para amanhã às 14:00.',
      },
      configuredRuntime
    );
    assert.ok(optOutDispatch.dispatches.every((d) => d.status === 'SKIPPED_OPT_OUT'));

    // Reativa consentimento para demais testes
    await apiReq('/api/v1/privacy/settings', {
      method: 'PATCH',
      token: patLogin.data.accessToken,
      body: {
        communicationConsent: true,
        allowInApp: true,
        allowPush: true,
        allowEmail: true,
        allowWhatsapp: true,
        allowAppointmentReminders: true,
        allowOperationalAlerts: true,
      },
    });

    // 2.6 Webhook GET challenge & POST HMAC SHA-256
    const webhookGet = await apiReq(
      '/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=cc-test-verify-token&hub.challenge=987654'
    );
    assert.equal(webhookGet.status, 200);
    assert.equal(webhookGet.data.rawText, '987654');

    const webhookBody = {
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [{ id: 'wamid.HBgMNTUxMTk5', status: 'delivered' }],
              },
            },
          ],
        },
      ],
    };
    const rawWebhook = JSON.stringify(webhookBody);
    const validSig =
      'sha256=' + crypto.createHmac('sha256', 'cc-test-app-secret').update(rawWebhook).digest('hex');

    const badWebhook = await apiReq('/api/v1/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'x-hub-signature-256': 'sha256=invalido' },
      body: webhookBody,
    });
    assert.equal(badWebhook.status, 401);

    const okWebhook = await apiReq('/api/v1/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'x-hub-signature-256': validSig },
      body: webhookBody,
    });
    assert.equal(okWebhook.status, 200);
    assert.equal(okWebhook.data.processedStatuses, 1);
  });

  it('3. Sincronização Web <-> Mobile no mesmo PostgreSQL, conflito otimista (409) e bloqueio offline de prontuário/voz', async () => {
    const patClient = new ConectaClinMobileClient({ baseUrl });
    const patLogin = await patClient.login('ana.silva@paciente.com.br', 'Conecta@2026');
    patClient.setToken(patLogin.accessToken!);

    const mgrLogin = await loginAs('gestora@equilibrio.com.br');

    // 3.1 Bloqueio explícito contra tentativa de cache clínico offline / fila offline
    const cacheAttempt = await apiReq('/api/v1/sync/state?includeOfflineClinicalCache=true', {
      token: patLogin.accessToken,
    });
    assert.equal(cacheAttempt.status, 403);
    assert.equal(cacheAttempt.data.code, 'OFFLINE_CLINICAL_CACHE_FORBIDDEN');

    const offlineQueueAttempt = await apiReq('/api/v1/sync/offline-clinical-queue', {
      method: 'POST',
      token: patLogin.accessToken,
      body: { draftText: 'Tentativa offline' },
    });
    assert.equal(offlineQueueAttempt.status, 403);
    assert.equal(offlineQueueAttempt.data.code, 'OFFLINE_CLINICAL_SYNC_BLOCKED');

    assert.throws(
      () => assertOnlineClinicalOperationAllowed(false, 'Gravação de Voz'),
      /Operação bloqueada sem conexão/
    );

    // 3.2 Cria consulta futura pelo cliente Mobile -> visível imediatamente na API Web + lembrete deduplicado
    const futureStart = new Date(currentNow.getTime() + 18 * 3600_000);
    const futureEnd = new Date(futureStart.getTime() + 50 * 60_000);
    const created = await patClient.createAppointment({
      unitId: 'unit-eq-paulista',
      professionalId: 'prof-eq-mariana',
      patientId: patLogin.user!.patientId!,
      serviceId: 'srv-eq-psico',
      startAtUtc: futureStart.toISOString(),
    });
    const apptId = created.ids[0];
    assert.ok(apptId);

    const syncSnap = await patClient.syncState();
    assert.equal(syncSnap.sync.offlineClinicalCacheAllowed, false);
    const createdAppt = syncSnap.appointments.find((a) => a.id === apptId);
    assert.ok(createdAppt);
    const originalUpdatedAt = String(createdAppt.updatedAt);

    // Disparo de lembretes 24h processa a consulta criada e deduplica na segunda tentativa
    const rem1 = await apiReq('/api/v1/notifications/dispatch-reminders', {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: { horizonHours: 24 },
    });
    assert.equal(rem1.status, 200);
    assert.ok(rem1.data.dispatchedCount >= 1);

    const rem2 = await apiReq('/api/v1/notifications/dispatch-reminders', {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: { horizonHours: 24 },
    });
    assert.equal(rem2.status, 200);
    assert.ok(rem2.data.skippedDuplicateCount >= 1);

    // 3.3 Web (recepção) confirma consulta -> mobile com expectedUpdatedAt antigo recebe 409 SYNC_CONFLICT
    const recLogin = await loginAs('recepcao@equilibrio.com.br');
    const confirmWeb = await apiReq(`/api/v1/appointments/${apptId}`, {
      method: 'PATCH',
      token: recLogin.data.accessToken,
      body: { status: 'CONFIRMED', expectedUpdatedAt: originalUpdatedAt },
    });
    assert.equal(confirmWeb.status, 200);

    const rescheduledStart = new Date(currentNow.getTime() + 72 * 3600_000);
    await assert.rejects(
      () =>
        patClient.updateAppointmentStatus(apptId, {
          status: 'SCHEDULED',
          startAtUtc: rescheduledStart.toISOString(),
          endAtUtc: new Date(rescheduledStart.getTime() + 50 * 60_000).toISOString(),
          expectedUpdatedAt: originalUpdatedAt, // timestamp desatualizado!
        }),
      (err: unknown) => {
        assert.equal(isSyncConflictError(err), true);
        return true;
      }
    );

    // Após ressincronizar timestamp atual, reagendamento funciona
    const updatedRes = await patClient.updateAppointmentStatus(apptId, {
      status: 'SCHEDULED',
      startAtUtc: rescheduledStart.toISOString(),
      endAtUtc: new Date(rescheduledStart.getTime() + 50 * 60_000).toISOString(),
      expectedUpdatedAt: confirmWeb.data.updatedAt,
    });
    assert.ok(updatedRes.updatedAt);

    // 3.4 Paridade de segurança no mobile: Paciente e Financeiro não lêem prontuários/painel clínico
    const patTryClinical = await apiReq('/api/v1/clinical/dashboard', {
      token: patLogin.accessToken,
    });
    assert.equal(patTryClinical.status, 403);

    const finLogin = await loginAs('financeiro@equilibrio.com.br');
    const finTryClinical = await apiReq('/api/v1/clinical/dashboard', {
      token: finLogin.data.accessToken,
    });
    assert.equal(finTryClinical.status, 403);

    // Profissional fora do horário volta a ser bloqueado também no mobile
    await db.execute('UPDATE professionals SET work_schedule_json = ? WHERE id = ?', [
      JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: '00:00', endTime: '00:01', enabled: false }))),
      'prof-eq-mariana',
    ]);
    const profMobile = new ConectaClinMobileClient({ baseUrl });
    const profLogin = await profMobile.login('mariana.lima@equilibrio.com.br', 'Conecta@2026');
    profMobile.setToken(profLogin.accessToken!);
    const schedCheck = await profMobile.getClinicalScheduleStatus();
    assert.equal(schedCheck.allowed, false);
    assert.equal(schedCheck.reason, 'OUTSIDE_WORK_HOURS');

    await db.execute('UPDATE professionals SET work_schedule_json = ? WHERE id = ?', [
      JSON.stringify(ALWAYS_OPEN_SCHEDULE),
      'prof-eq-mariana',
    ]);
  });

  it('4. Backup verificável SHA-256, detecção de adulteração, teste de restauração e rollback da migração 008', async () => {
    const mgrLogin = await loginAs('gestora@equilibrio.com.br');

    // 4.1 Exporta snapshot e valida integridade
    const exportRes = await apiReq('/api/v1/clinic/backup/export', {
      token: mgrLogin.data.accessToken,
    });
    assert.equal(exportRes.status, 200);
    const snapshot = exportRes.data.snapshot;
    assert.ok(snapshot.checksumSha256);

    const verifyOk = await apiReq('/api/v1/clinic/backup/verify', {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: { snapshot },
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.integrity.valid, true);

    // 4.2 Adulteração no snapshot deve invalidar SHA-256 e bloquear restauração
    const tampered = structuredClone(snapshot);
    tampered.tables.clinics[0].fantasy_name = 'Clínica Adulterada';
    assert.equal(verifyBackupSnapshotIntegrity(tampered).valid, false);
    await assert.rejects(() => restoreClinicBackupSnapshot(db, tampered));

    // 4.3 Simula alteração no banco e executa restauração transacional real a partir do snapshot íntegro
    await db.execute(`UPDATE clinics SET fantasy_name = 'NOME TEMPORARIO PERDIDO' WHERE id = 'tenant-equilibrio'`);
    const restoreOut = await restoreClinicBackupSnapshot(db, snapshot);
    assert.ok(restoreOut.restoredRows > 0);
    const restoredClinic = await db.queryOne<{ fantasy_name: string }>(
      `SELECT fantasy_name FROM clinics WHERE id = 'tenant-equilibrio'`
    );
    assert.notEqual(restoredClinic?.fantasy_name, 'NOME TEMPORARIO PERDIDO');

    // 4.4 Verifica exportBackup helper direto
    const snapDirect = await exportClinicBackupSnapshot(db, 'tenant-viverbem');
    assert.equal(snapDirect.tenantId, 'tenant-viverbem');

    // 4.5 Testa reversibilidade incremental da migração 008_part5_mobile_notifications_sync
    const rolledBack = await rollbackPart2Migration(db, '008_part5_mobile_notifications_sync');
    assert.equal(rolledBack, true);
  });
});
