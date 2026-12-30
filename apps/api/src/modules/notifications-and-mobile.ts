import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { sha256 } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  dispatchMultiChannelNotification,
  getClinicNotificationChannelConfig,
  verifyWhatsAppWebhookSignature,
  type NotificationRuntimeConfig,
} from '../lib/notifications.ts';
import {
  exportClinicBackupSnapshot,
  verifyBackupSnapshotIntegrity,
  type ClinicBackupSnapshot,
} from '../lib/backup.ts';
import {
  asyncRoute,
  authenticateSession,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  DeviceTrustStatus,
  dispatchRemindersSchema,
  NotificationEventType,
  registerDeviceSchema,
  reportLostDeviceSchema,
  updateNotificationChannelsSchema,
  updatePrivacySettingsSchema,
  UserRole,
  type PrivacySettingsDTO,
} from '../../../../packages/shared/src/index.ts';

function maskIdentifier(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}***${clean.slice(-4)}`;
}

export function createWhatsAppWebhookRouter(
  db: AppDatabase,
  notifCfg?: NotificationRuntimeConfig
): Router {
  const webhookRouter = Router();

  // Verificação inicial GET (hub.mode=subscribe, hub.verify_token, hub.challenge)
  webhookRouter.get('/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = notifCfg?.whatsapp?.verifyToken ?? process.env.WHATSAPP_VERIFY_TOKEN;

    if (!expectedToken) {
      return res.status(503).json({
        error: 'WHATSAPP_VERIFY_TOKEN não configurado no servidor.',
        code: 'WHATSAPP_NOT_CONFIGURED',
      });
    }
    if (mode === 'subscribe' && token === expectedToken) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).json({ error: 'Token de verificação WhatsApp inválido.' });
  });

  // Recebimento de status de entrega/leitura POST com validação HMAC SHA-256 (X-Hub-Signature-256)
  webhookRouter.post(
    '/whatsapp',
    asyncRoute(async (req, res) => {
      const appSecret = notifCfg?.whatsapp?.appSecret ?? process.env.WHATSAPP_APP_SECRET;
      const sig = req.headers['x-hub-signature-256'] as string | undefined;
      const rawPayload = JSON.stringify(req.body ?? {});

      if (!appSecret) {
        return res.status(503).json({
          error: 'WHATSAPP_APP_SECRET não configurado para validação de webhook.',
          code: 'WHATSAPP_NOT_CONFIGURED',
        });
      }
      if (!verifyWhatsAppWebhookSignature(rawPayload, sig, appSecret)) {
        await recordAudit(db, {
          action: 'WHATSAPP_WEBHOOK_INVALID_SIGNATURE',
          resourceType: 'WEBHOOK',
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(401).json({ error: 'Assinatura HMAC do webhook inválida.' });
      }

      const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
      let processedStatuses = 0;
      for (const entry of entries) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const ch of changes) {
          const statuses = Array.isArray(ch?.value?.statuses) ? ch.value.statuses : [];
          for (const st of statuses) {
            if (st?.id && st?.status) {
              processedStatuses += 1;
              await db.execute(
                `UPDATE notification_dispatches SET error_reason = ? WHERE external_message_id = ?`,
                [`Meta status webhook: ${String(st.status)}`, String(st.id)]
              );
            }
          }
        }
      }

      return res.json({ received: true, processedStatuses });
    })
  );

  return webhookRouter;
}

export function createNotificationsAndMobileRouter(
  db: AppDatabase,
  notifCfg?: NotificationRuntimeConfig,
  nowFn: () => Date = () => new Date()
): Router {
  const router = Router();

  // Todas as rotas abaixo exigem sessão autenticada (Web Cookie ou Mobile Bearer Token)
  router.use(authenticateSession(db));

  // ==================== DISPOSITIVOS MÓVEIS & PERDA/ROUBO ====================
  router.post(
    '/mobile/devices/register',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const parsed = registerDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados do dispositivo inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;
      const nowIso = new Date().toISOString();
      const identifierHash = sha256(`${auth.userId}:${d.deviceIdentifier.trim()}`);
      const masked = maskIdentifier(d.deviceIdentifier);

      const existing = await db.queryOne<{ id: string; trust_status: string }>(
        `SELECT id, trust_status FROM mobile_devices
         WHERE user_id = ? AND device_identifier_hash = ? AND trust_status = 'ACTIVE'`,
        [auth.userId, identifierHash]
      );

      let deviceId = existing?.id;
      if (existing) {
        await db.execute(
          `UPDATE mobile_devices
           SET session_id = ?, device_name = ?, app_version = ?, os_version = ?,
               expo_push_token = COALESCE(?, expo_push_token),
               biometric_lock_enabled = ?, last_seen_at = ?
           WHERE id = ?`,
          [
            auth.sessionId,
            d.deviceName.trim(),
            d.appVersion,
            d.osVersion || null,
            d.expoPushToken || null,
            d.biometricLockEnabled ? 1 : 0,
            nowIso,
            existing.id,
          ]
        );
      } else {
        deviceId = `dev-${crypto.randomUUID().slice(0, 10)}`;
        await db.execute(
          `INSERT INTO mobile_devices (
             id, tenant_id, user_id, session_id, platform, device_name, device_identifier_hash,
             device_identifier_masked, app_version, os_version, expo_push_token, biometric_lock_enabled,
             trust_status, remote_wipe_pending, last_seen_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)`,
          [
            deviceId,
            auth.tenantId ?? null,
            auth.userId,
            auth.sessionId,
            d.platform,
            d.deviceName.trim(),
            identifierHash,
            masked,
            d.appVersion,
            d.osVersion || null,
            d.expoPushToken || null,
            d.biometricLockEnabled ? 1 : 0,
            nowIso,
            nowIso,
          ]
        );
      }

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'MOBILE_DEVICE_REGISTERED',
        resourceType: 'MOBILE_DEVICE',
        resourceId: deviceId,
        outcome: 'ALLOWED',
        ipAddress: req.ip,
        details: { platform: d.platform, appVersion: d.appVersion },
      });

      res.status(existing ? 200 : 201).json({
        deviceId,
        trustStatus: DeviceTrustStatus.ACTIVE,
        offlineClinicalCacheAllowed: false,
      });
    })
  );

  router.get(
    '/mobile/devices',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const scopeClinic = req.query.scope === 'clinic' && auth.activeRole === UserRole.CLINIC_MANAGER;

      const rows = await db.queryAll<{
        id: string;
        tenantId: string | null;
        userId: string;
        userName: string | null;
        sessionId: string | null;
        platform: string;
        deviceName: string;
        deviceIdentifierMasked: string;
        appVersion: string;
        osVersion: string | null;
        expoPushToken: string | null;
        biometricLockEnabled: number;
        trustStatus: string;
        remoteWipePending: number;
        lastSeenAt: string;
        revokedAt: string | null;
        revokedReason: string | null;
        createdAt: string;
      }>(
        scopeClinic
          ? `SELECT m.id, m.tenant_id AS "tenantId", m.user_id AS "userId", u.name AS "userName",
                    m.session_id AS "sessionId", m.platform, m.device_name AS "deviceName",
                    m.device_identifier_masked AS "deviceIdentifierMasked", m.app_version AS "appVersion",
                    m.os_version AS "osVersion", m.expo_push_token AS "expoPushToken",
                    m.biometric_lock_enabled AS "biometricLockEnabled", m.trust_status AS "trustStatus",
                    m.remote_wipe_pending AS "remoteWipePending", m.last_seen_at AS "lastSeenAt",
                    m.revoked_at AS "revokedAt", m.revoked_reason AS "revokedReason", m.created_at AS "createdAt"
             FROM mobile_devices m
             JOIN users u ON u.id = m.user_id
             WHERE m.tenant_id = ?
             ORDER BY m.last_seen_at DESC LIMIT 50`
          : `SELECT m.id, m.tenant_id AS "tenantId", m.user_id AS "userId", u.name AS "userName",
                    m.session_id AS "sessionId", m.platform, m.device_name AS "deviceName",
                    m.device_identifier_masked AS "deviceIdentifierMasked", m.app_version AS "appVersion",
                    m.os_version AS "osVersion", m.expo_push_token AS "expoPushToken",
                    m.biometric_lock_enabled AS "biometricLockEnabled", m.trust_status AS "trustStatus",
                    m.remote_wipe_pending AS "remoteWipePending", m.last_seen_at AS "lastSeenAt",
                    m.revoked_at AS "revokedAt", m.revoked_reason AS "revokedReason", m.created_at AS "createdAt"
             FROM mobile_devices m
             JOIN users u ON u.id = m.user_id
             WHERE m.user_id = ?
             ORDER BY m.last_seen_at DESC LIMIT 30`,
        [scopeClinic ? auth.tenantId! : auth.userId]
      );

      res.json({
        devices: rows.map((r) => ({
          id: r.id,
          tenantId: r.tenantId,
          userId: r.userId,
          userName: r.userName,
          sessionId: r.sessionId,
          platform: r.platform,
          deviceName: r.deviceName,
          deviceIdentifierMasked: r.deviceIdentifierMasked,
          appVersion: r.appVersion,
          osVersion: r.osVersion,
          hasPushToken: Boolean(r.expoPushToken),
          biometricLockEnabled: Boolean(r.biometricLockEnabled),
          trustStatus: r.trustStatus,
          remoteWipePending: Boolean(r.remoteWipePending),
          lastSeenAt: r.lastSeenAt,
          revokedAt: r.revokedAt,
          revokedReason: r.revokedReason,
          createdAt: r.createdAt,
          isCurrentSession: r.sessionId === auth.sessionId,
        })),
      });
    })
  );

  router.post(
    '/mobile/devices/:deviceId/revoke',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const device = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        user_id: string;
        session_id: string | null;
      }>('SELECT id, tenant_id, user_id, session_id FROM mobile_devices WHERE id = ?', [
        req.params.deviceId,
      ]);

      if (!device) return res.status(404).json({ error: 'Dispositivo não encontrado.' });

      const isOwner = device.user_id === auth.userId;
      const isClinicManager =
        auth.activeRole === UserRole.CLINIC_MANAGER &&
        auth.tenantId &&
        device.tenant_id === auth.tenantId;

      if (!isOwner && !isClinicManager) {
        return res.status(403).json({ error: 'Sem permissão para revogar este dispositivo.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE mobile_devices
           SET trust_status = ?, revoked_at = ?, revoked_by_user_id = ?, revoked_reason = ?
           WHERE id = ?`,
          [DeviceTrustStatus.REVOKED, nowIso, auth.userId, 'Revogação manual de dispositivo', device.id]
        );
        if (device.session_id) {
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [
            nowIso,
            device.session_id,
          ]);
        }
        await recordAudit(tx, {
          tenantId: device.tenant_id ?? auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'MOBILE_DEVICE_REVOKED',
          resourceType: 'MOBILE_DEVICE',
          resourceId: device.id,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
        });
      });

      res.json({ message: 'Dispositivo revogado e sessão encerrada.', trustStatus: DeviceTrustStatus.REVOKED });
    })
  );

  router.post(
    '/mobile/devices/:deviceId/report-lost',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const parsed = reportLostDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Motivo obrigatório.' });
      }
      const device = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        user_id: string;
        session_id: string | null;
        device_name: string;
      }>('SELECT id, tenant_id, user_id, session_id, device_name FROM mobile_devices WHERE id = ?', [
        req.params.deviceId,
      ]);

      if (!device) return res.status(404).json({ error: 'Dispositivo não encontrado.' });

      const isOwner = device.user_id === auth.userId;
      const isClinicManager =
        auth.activeRole === UserRole.CLINIC_MANAGER &&
        auth.tenantId &&
        device.tenant_id === auth.tenantId;

      if (!isOwner && !isClinicManager) {
        return res.status(403).json({ error: 'Sem permissão para bloquear este dispositivo.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE mobile_devices
           SET trust_status = ?, remote_wipe_pending = 1, expo_push_token = NULL,
               revoked_at = ?, revoked_by_user_id = ?, revoked_reason = ?
           WHERE id = ?`,
          [
            DeviceTrustStatus.LOST_OR_STOLEN,
            nowIso,
            auth.userId,
            parsed.data.reason.trim(),
            device.id,
          ]
        );
        if (device.session_id) {
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [
            nowIso,
            device.session_id,
          ]);
        }

        await dispatchMultiChannelNotification(
          tx,
          {
            tenantId: device.tenant_id ?? auth.tenantId,
            userId: device.user_id,
            eventType: NotificationEventType.OPERATIONAL_ALERT,
            title: 'Alerta de segurança: dispositivo bloqueado',
            message: `O aparelho "${device.device_name}" foi marcado como perdido/roubado e teve o acesso imediatamente revogado.`,
          },
          notifCfg
        );

        await recordAudit(tx, {
          tenantId: device.tenant_id ?? auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'MOBILE_DEVICE_LOST_REPORTED',
          resourceType: 'MOBILE_DEVICE',
          resourceId: device.id,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: { targetUserId: device.user_id, remoteWipePending: true },
        });
      });

      res.json({
        message: 'Dispositivo bloqueado como perdido/roubado, sessão revogada e limpeza remota acionada.',
        trustStatus: DeviceTrustStatus.LOST_OR_STOLEN,
        remoteWipeRequired: true,
      });
    })
  );

  // ==================== CONFIGURAÇÕES DE PRIVACIDADE (LGPD) ====================
  router.get(
    '/privacy/settings',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const pref = await db.queryOne<{
        allow_in_app: number;
        allow_push: number;
        allow_email: number;
        allow_whatsapp: number;
        allow_appointment_reminders: number;
        allow_operational_alerts: number;
        updated_at: string;
      }>('SELECT * FROM notification_preferences WHERE user_id = ?', [auth.userId]);

      const pat = await db.queryOne<{ communication_consent: number }>(
        'SELECT communication_consent FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL',
        [auth.userId]
      );

      const dto: PrivacySettingsDTO = {
        communicationConsent: pat ? Boolean(pat.communication_consent) : true,
        allowInApp: pref ? Boolean(pref.allow_in_app) : true,
        allowPush: pref ? Boolean(pref.allow_push) : true,
        allowEmail: pref ? Boolean(pref.allow_email) : true,
        allowWhatsapp: pref ? Boolean(pref.allow_whatsapp) : true,
        allowAppointmentReminders: pref ? Boolean(pref.allow_appointment_reminders) : true,
        allowOperationalAlerts: pref ? Boolean(pref.allow_operational_alerts) : true,
        biometricQuickLockRecommended: auth.activeRole === UserRole.PROFESSIONAL,
        updatedAt: pref?.updated_at ?? null,
      };

      res.json({ privacy: dto });
    })
  );

  router.patch(
    '/privacy/settings',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const parsed = updatePrivacySettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Preferências de privacidade inválidas.' });
      }
      const d = parsed.data;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO notification_preferences (
             user_id, tenant_id, allow_in_app, allow_push, allow_email, allow_whatsapp,
             allow_appointment_reminders, allow_operational_alerts, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET
             allow_in_app = EXCLUDED.allow_in_app,
             allow_push = EXCLUDED.allow_push,
             allow_email = EXCLUDED.allow_email,
             allow_whatsapp = EXCLUDED.allow_whatsapp,
             allow_appointment_reminders = EXCLUDED.allow_appointment_reminders,
             allow_operational_alerts = EXCLUDED.allow_operational_alerts,
             updated_at = EXCLUDED.updated_at`,
          [
            auth.userId,
            auth.tenantId ?? null,
            d.allowInApp ? 1 : 0,
            d.allowPush ? 1 : 0,
            d.allowEmail ? 1 : 0,
            d.allowWhatsapp ? 1 : 0,
            d.allowAppointmentReminders ? 1 : 0,
            d.allowOperationalAlerts ? 1 : 0,
            nowIso,
          ]
        );

        await tx.execute(
          'UPDATE patients SET communication_consent = ?, updated_at = ? WHERE user_id = ?',
          [d.communicationConsent ? 1 : 0, nowIso, auth.userId]
        );

        await recordAudit(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'PRIVACY_SETTINGS_UPDATED',
          resourceType: 'PRIVACY_SETTINGS',
          resourceId: auth.userId,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: {
            communicationConsent: d.communicationConsent,
            allowWhatsapp: d.allowWhatsapp,
            allowPush: d.allowPush,
          },
        });
      });

      res.json({ message: 'Preferências de privacidade e notificações atualizadas.', updatedAt: nowIso });
    })
  );

  // ==================== CANAIS DE NOTIFICAÇÃO, WHATSAPP & LEMBRETES ====================
  router.get(
    '/notifications/channels',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita à clínica.' });
      const config = await getClinicNotificationChannelConfig(db, auth.tenantId, notifCfg);
      res.json({ channels: config });
    })
  );

  router.patch(
    '/notifications/channels',
    requirePermission(db, 'clinic:settings:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = updateNotificationChannelsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Configuração de canais inválida.' });
      }
      const d = parsed.data;
      const nowIso = new Date().toISOString();

      await db.execute(
        `INSERT INTO clinic_notification_channels (
           tenant_id, whatsapp_enabled, whatsapp_phone_number_id, whatsapp_business_account_id,
           email_enabled, push_enabled, reminder_hours_json, send_confirmation_immediately,
           updated_by_user_id, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id) DO UPDATE SET
           whatsapp_enabled = EXCLUDED.whatsapp_enabled,
           whatsapp_phone_number_id = EXCLUDED.whatsapp_phone_number_id,
           whatsapp_business_account_id = EXCLUDED.whatsapp_business_account_id,
           email_enabled = EXCLUDED.email_enabled,
           push_enabled = EXCLUDED.push_enabled,
           reminder_hours_json = EXCLUDED.reminder_hours_json,
           send_confirmation_immediately = EXCLUDED.send_confirmation_immediately,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_at = EXCLUDED.updated_at`,
        [
          tenantId,
          d.whatsappEnabled ? 1 : 0,
          d.whatsappPhoneNumberId?.trim() || null,
          d.whatsappBusinessAccountId?.trim() || null,
          d.emailEnabled ? 1 : 0,
          d.pushEnabled ? 1 : 0,
          JSON.stringify(d.reminderHoursBefore),
          d.sendConfirmationImmediately ? 1 : 0,
          auth.userId,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'NOTIFICATION_CHANNELS_UPDATED',
        resourceType: 'CLINIC_NOTIFICATION_CHANNELS',
        resourceId: tenantId,
        outcome: 'ALLOWED',
        details: { whatsappEnabled: d.whatsappEnabled, pushEnabled: d.pushEnabled, emailEnabled: d.emailEnabled },
      });

      const updated = await getClinicNotificationChannelConfig(db, tenantId, notifCfg);
      res.json({ message: 'Canais de notificação atualizados.', channels: updated });
    })
  );

  router.get(
    '/notifications/dispatches',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const isAdminView =
        auth.tenantId &&
        [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never);

      const dispatches = await db.queryAll(
        isAdminView
          ? `SELECT id, tenant_id AS "tenantId", user_id AS "userId", event_type AS "eventType",
                    channel, status, recipient_masked AS "recipientMasked", title,
                    safe_body_preview AS "safeBodyPreview", external_message_id AS "externalMessageId",
                    error_reason AS "errorReason", created_at AS "createdAt"
             FROM notification_dispatches
             WHERE tenant_id = ?
             ORDER BY created_at DESC LIMIT 60`
          : `SELECT id, tenant_id AS "tenantId", user_id AS "userId", event_type AS "eventType",
                    channel, status, recipient_masked AS "recipientMasked", title,
                    safe_body_preview AS "safeBodyPreview", external_message_id AS "externalMessageId",
                    error_reason AS "errorReason", created_at AS "createdAt"
             FROM notification_dispatches
             WHERE user_id = ?
             ORDER BY created_at DESC LIMIT 40`,
        [isAdminView ? auth.tenantId! : auth.userId]
      );

      res.json({ dispatches });
    })
  );

  router.post(
    '/notifications/dispatch-reminders',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (
        !auth.tenantId ||
        ![UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never)
      ) {
        return res.status(403).json({ error: 'Apenas gestor ou recepção podem disparar lembretes em lote.' });
      }
      const parsed = dispatchRemindersSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Parâmetros inválidos.' });
      }
      const { horizonHours, dryRun } = parsed.data;
      const now = nowFn();
      const untilIso = new Date(now.getTime() + horizonHours * 3600_000).toISOString();

      const upcoming = await db.queryAll<{
        id: string;
        start_at_utc: string;
        patient_user_id: string | null;
        professional_name: string;
        unit_name: string;
      }>(
        `SELECT a.id, a.start_at_utc, pt.user_id AS patient_user_id,
                p.full_name AS professional_name, u.name AS unit_name
         FROM appointments a
         JOIN patients pt ON pt.id = a.patient_id
         JOIN professionals p ON p.id = a.professional_id
         JOIN clinic_units u ON u.id = a.unit_id
         WHERE a.tenant_id = ?
           AND a.status IN ('SCHEDULED', 'CONFIRMED')
           AND a.start_at_utc >= ? AND a.start_at_utc <= ?
           AND pt.user_id IS NOT NULL`,
        [auth.tenantId, now.toISOString(), untilIso]
      );

      let dispatchedCount = 0;
      let skippedDuplicateCount = 0;
      const channelSummary: Record<string, number> = {};

      for (const appt of upcoming) {
        if (!appt.patient_user_id) continue;
        const alreadySent = await db.queryOne<{ id: string }>(
          `SELECT id FROM notification_dispatches
           WHERE appointment_id = ? AND event_type = ? LIMIT 1`,
          [appt.id, NotificationEventType.APPOINTMENT_REMINDER]
        );
        if (alreadySent) {
          skippedDuplicateCount += 1;
          continue;
        }
        dispatchedCount += 1;
        if (!dryRun) {
          const dt = new Date(appt.start_at_utc);
          const dateBr = dt.toLocaleDateString('pt-BR');
          const timeBr = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          const out = await dispatchMultiChannelNotification(
            db,
            {
              tenantId: auth.tenantId,
              userId: appt.patient_user_id,
              appointmentId: appt.id,
              eventType: NotificationEventType.APPOINTMENT_REMINDER,
              title: 'Lembrete de consulta',
              message: `Lembramos seu atendimento agendado para ${dateBr} às ${timeBr} com ${appt.professional_name} (${appt.unit_name}).`,
            },
            notifCfg
          );
          for (const d of out.dispatches) {
            const key = `${d.channel}:${d.status}`;
            channelSummary[key] = (channelSummary[key] || 0) + 1;
          }
        }
      }

      if (!dryRun) {
        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'APPOINTMENT_REMINDERS_DISPATCHED',
          resourceType: 'NOTIFICATION_DISPATCH',
          outcome: 'ALLOWED',
          details: { horizonHours, dispatchedCount, skippedDuplicateCount },
        });
      }

      res.json({
        dryRun,
        candidatesCount: upcoming.length,
        dispatchedCount,
        skippedDuplicateCount,
        channelSummary,
      });
    })
  );

  // ==================== SINCRONIZAÇÃO MULTIPLATAFORMA & INTEGRIDADE ====================
  router.get(
    '/sync/state',
    asyncRoute(async (req: AuthedRequest, res) => {
      if (req.query.includeOfflineClinicalCache === 'true') {
        return res.status(403).json({
          error:
            'Cache offline de prontuário clínico em texto claro é proibido pela política de segurança GestorClin.',
          code: 'OFFLINE_CLINICAL_CACHE_FORBIDDEN',
        });
      }

      const auth = req.auth!;
      const nowIso = new Date().toISOString();
      const since = typeof req.query.since === 'string' && req.query.since ? req.query.since : null;

      const device = await db.queryOne<{ trust_status: string; remote_wipe_pending: number }>(
        'SELECT trust_status, remote_wipe_pending FROM mobile_devices WHERE session_id = ? LIMIT 1',
        [auth.sessionId]
      );

      if (device && device.trust_status !== DeviceTrustStatus.ACTIVE) {
        return res.status(401).json({
          error: 'Dispositivo bloqueado ou revogado.',
          code: 'DEVICE_REVOKED',
          remoteWipeRequired: Boolean(device.remote_wipe_pending || device.trust_status === DeviceTrustStatus.LOST_OR_STOLEN),
        });
      }

      if (device) {
        await db.execute('UPDATE mobile_devices SET last_seen_at = ? WHERE session_id = ?', [
          nowIso,
          auth.sessionId,
        ]);
      }

      const unreadRow = await db.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND read_at IS NULL',
        [auth.userId]
      );

      let appointments: Array<Record<string, unknown>> = [];
      if (auth.tenantId) {
        const apptParams: string[] = [auth.tenantId];
        let scopeSql = '';
        if (auth.activeRole === UserRole.PATIENT) {
          if (auth.patientId) {
            scopeSql = 'AND a.patient_id = ?';
            apptParams.push(auth.patientId);
          } else {
            scopeSql = 'AND 1 = 0';
          }
        } else if (auth.activeRole === UserRole.PROFESSIONAL) {
          if (auth.professionalId) {
            scopeSql = 'AND a.professional_id = ?';
            apptParams.push(auth.professionalId);
          } else {
            scopeSql = 'AND 1 = 0';
          }
        }
        const sinceSql = since ? 'AND COALESCE(a.updated_at, a.created_at) >= ?' : '';
        if (since) apptParams.push(since);

        appointments = await db.queryAll<Record<string, unknown>>(
          `SELECT a.id, a.status, a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc",
                  a.room_id AS "roomId", COALESCE(a.updated_at, a.created_at) AS "updatedAt",
                  p.full_name AS "professionalName", pt.full_name AS "patientName", s.name AS "serviceName"
           FROM appointments a
           JOIN professionals p ON p.id = a.professional_id
           JOIN patients pt ON pt.id = a.patient_id
           JOIN services s ON s.id = a.service_id
           WHERE a.tenant_id = ? ${scopeSql} ${sinceSql}
           ORDER BY COALESCE(a.updated_at, a.created_at) DESC
           LIMIT 50`,
          apptParams
        );
      }

      const notifications = await db.queryAll(
        `SELECT id, type, title, message, read_at AS "readAt", created_at AS "createdAt"
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`,
        [auth.userId]
      );

      res.json({
        sync: {
          serverTimeUtc: nowIso,
          syncCursor: nowIso,
          offlineClinicalCacheAllowed: false,
          deviceStatus: (device?.trust_status as DeviceTrustStatus) ?? null,
          remoteWipeRequired: false,
          unreadNotificationsCount: Number(unreadRow?.cnt ?? 0),
          pendingSyncConflictsCount: 0,
        },
        appointments,
        notifications,
      });
    })
  );

  // Bloqueio explícito contra tentativa de sincronização offline de áudio/prontuário não validada
  router.post(
    '/sync/offline-clinical-queue',
    asyncRoute(async (_req, res) => {
      return res.status(403).json({
        error:
          'Gravação ou alteração clínica offline sem arquitetura validada de proteção local e reconciliação é bloqueada por segurança e sigilo profissional.',
        code: 'OFFLINE_CLINICAL_SYNC_BLOCKED',
      });
    })
  );

  // ==================== BACKUP EXPORT & VERIFICATION ====================
  router.get(
    '/clinic/backup/export',
    requirePermission(db, 'clinic:settings:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const snapshot = await exportClinicBackupSnapshot(db, tenantId);

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINIC_BACKUP_EXPORTED',
        resourceType: 'BACKUP',
        resourceId: tenantId,
        outcome: 'ALLOWED',
        ipAddress: req.ip,
        details: { checksumSha256: snapshot.checksumSha256, counts: snapshot.counts },
      });

      res.json({ snapshot });
    })
  );

  router.post(
    '/clinic/backup/verify',
    requirePermission(db, 'clinic:settings:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const snapshot = req.body?.snapshot as ClinicBackupSnapshot | undefined;
      if (!snapshot || !snapshot.checksumSha256 || !snapshot.tables) {
        return res.status(400).json({ error: 'Snapshot inválido para verificação.' });
      }
      if (snapshot.tenantId !== req.auth!.tenantId) {
        return res.status(403).json({ error: 'Snapshot pertence a outra clínica.' });
      }
      const integrity = verifyBackupSnapshotIntegrity(snapshot);
      res.json({ integrity });
    })
  );

  return router;
}
