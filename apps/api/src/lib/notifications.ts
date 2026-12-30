import crypto from 'node:crypto';
import type { AppDbClient } from '../db/database.ts';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventType,
  type ClinicNotificationChannelConfigDTO,
} from '../../../../packages/shared/src/index.ts';

export interface NotificationRuntimeConfig {
  whatsapp?: {
    configured: boolean;
    apiVersion: string;
    accessToken?: string;
    phoneNumberId?: string;
    businessAccountId?: string;
    verifyToken?: string;
    appSecret?: string;
  };
  smtp?: {
    configured: boolean;
    host?: string;
    port: number;
    user?: string;
    from: string;
  };
  expoPush?: {
    configured: boolean;
    accessToken?: string;
  };
  fetchFn?: typeof fetch;
}

const CLINICAL_SENSITIVE_PATTERNS: RegExp[] = [
  /\bprontu[aá]rio\b/i,
  /\banamnese\b/i,
  /\bdiagn[oó]stico\b/i,
  /\bhip[oó]tese diagn[oó]stica\b/i,
  /\bcid[-\s]?\d+/i,
  /\bprescri[çc][aã]o\b/i,
  /\bmedicamento\b/i,
  /\bposologia\b/i,
  /\bevolu[çc][aã]o cl[ií]nica\b/i,
  /\batestado m[eé]dico\b/i,
  /\blaudo cl[ií]nico\b/i,
  /\bsintoma(s)?\b/i,
  /\bidea[çc][aã]o\b/i,
  /\bpsicofarmacol/i,
  /\bexame f[ií]sico\b/i,
];

export function containsSensitiveClinicalContent(text: string): boolean {
  return CLINICAL_SENSITIVE_PATTERNS.some((rx) => rx.test(text));
}

export function sanitizeOperationalNotificationText(title: string, message: string): {
  safe: boolean;
  title: string;
  message: string;
  blockedReason?: string;
} {
  const combined = `${title} ${message}`;
  if (containsSensitiveClinicalContent(combined)) {
    return {
      safe: false,
      title,
      message,
      blockedReason:
        'Conteúdo bloqueado pelo filtro de sigilo clínico: notificações externas não podem conter termos ou dados clínicos sensíveis.',
    };
  }
  return {
    safe: true,
    title: title.trim().slice(0, 140),
    message: message.trim().slice(0, 480),
  };
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `***${digits.slice(-4)}`;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function normalizeBrazilianWhatsAppPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  return `55${digits}`;
}

export function verifyWhatsAppWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function getClinicNotificationChannelConfig(
  db: AppDbClient,
  tenantId: string,
  runtimeCfg?: NotificationRuntimeConfig
): Promise<ClinicNotificationChannelConfigDTO> {
  const row = await db.queryOne<{
    whatsapp_enabled: number;
    whatsapp_phone_number_id: string | null;
    whatsapp_business_account_id: string | null;
    email_enabled: number;
    push_enabled: number;
    reminder_hours_json: string;
    send_confirmation_immediately: number;
  }>('SELECT * FROM clinic_notification_channels WHERE tenant_id = ?', [tenantId]);

  const whatsappEnabled = row ? Boolean(row.whatsapp_enabled) : false;
  const emailEnabled = row ? Boolean(row.email_enabled) : true;
  const pushEnabled = row ? Boolean(row.push_enabled) : true;
  let reminderHoursBefore: number[] = [24, 2];
  if (row?.reminder_hours_json) {
    try {
      const parsed = JSON.parse(row.reminder_hours_json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        reminderHoursBefore = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
      }
    } catch {
      reminderHoursBefore = [24, 2];
    }
  }

  const hasWaCreds = Boolean(
    runtimeCfg?.whatsapp?.accessToken &&
      (runtimeCfg?.whatsapp?.phoneNumberId || row?.whatsapp_phone_number_id)
  );
  const hasSmtp = Boolean(runtimeCfg?.smtp?.configured || process.env.SMTP_HOST);

  return {
    whatsappEnabled,
    whatsappPhoneNumberId: row?.whatsapp_phone_number_id || runtimeCfg?.whatsapp?.phoneNumberId || null,
    whatsappBusinessAccountId:
      row?.whatsapp_business_account_id || runtimeCfg?.whatsapp?.businessAccountId || null,
    whatsappProviderStatus: !whatsappEnabled
      ? 'DISABLED'
      : hasWaCreds
        ? 'READY'
        : 'MISSING_ENV_CREDENTIALS',
    emailEnabled,
    emailProviderStatus: !emailEnabled ? 'DISABLED' : hasSmtp ? 'READY' : 'MISSING_SMTP_CONFIG',
    pushEnabled,
    pushProviderStatus: pushEnabled ? 'READY' : 'DISABLED',
    reminderHoursBefore: reminderHoursBefore.length ? reminderHoursBefore : [24, 2],
    sendConfirmationImmediately: row ? Boolean(row.send_confirmation_immediately) : true,
    privacyRuleNotice:
      'Regra estrita de sigilo: nenhuma notificação (Push, E-mail ou WhatsApp) inclui conteúdo clínico, queixa, CID, especialidade detalhada ou textos do prontuário.',
  };
}

export async function createNotification(
  db: AppDbClient,
  params: {
    tenantId?: string | null;
    userId: string;
    type: string;
    title: string;
    message: string;
  }
): Promise<string> {
  const safeCheck = sanitizeOperationalNotificationText(params.title, params.message);
  const finalTitle = safeCheck.safe ? safeCheck.title : 'Atualização operacional';
  const finalMessage = safeCheck.safe
    ? safeCheck.message
    : 'Você possui uma nova atualização administrativa. Acesse o aplicativo GestorClin para visualizar.';

  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO notifications (id, tenant_id, user_id, type, title, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.tenantId ?? null,
      params.userId,
      params.type,
      finalTitle,
      finalMessage,
      new Date().toISOString(),
    ]
  );
  return id;
}

export async function notifyTenantRoles(
  db: AppDbClient,
  tenantId: string,
  roles: string[],
  params: { type: string; title: string; message: string }
): Promise<void> {
  if (!roles.length) return;
  const placeholders = roles.map(() => '?').join(',');
  const users = await db.queryAll<{ id: string }>(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE u.tenant_id = ? AND u.status = 'ACTIVE' AND ur.role IN (${placeholders})`,
    [tenantId, ...roles]
  );

  for (const u of users) {
    await createNotification(db, {
      tenantId,
      userId: u.id,
      ...params,
    });
  }
}

export interface MultiChannelDispatchResult {
  inAppNotificationId: string | null;
  dispatches: Array<{
    id: string;
    channel: NotificationChannel;
    status: NotificationDeliveryStatus;
    externalMessageId?: string | null;
    errorReason?: string | null;
  }>;
}

export async function dispatchMultiChannelNotification(
  db: AppDbClient,
  params: {
    tenantId?: string | null;
    userId: string;
    appointmentId?: string | null;
    eventType: string;
    title: string;
    message: string;
    channels?: NotificationChannel[];
  },
  runtimeCfg?: NotificationRuntimeConfig
): Promise<MultiChannelDispatchResult> {
  const safeCheck = sanitizeOperationalNotificationText(params.title, params.message);
  const nowIso = new Date().toISOString();
  const targetChannels: NotificationChannel[] = params.channels ?? [
    NotificationChannel.IN_APP,
    NotificationChannel.PUSH,
    NotificationChannel.EMAIL,
    NotificationChannel.WHATSAPP,
  ];

  // If sensitive clinical content is detected, block ALL external dispatches & log violation attempt
  if (!safeCheck.safe) {
    const dispatches: MultiChannelDispatchResult['dispatches'] = [];
    for (const ch of targetChannels) {
      const dispatchId = `ndisp-${crypto.randomUUID().slice(0, 10)}`;
      await db.execute(
        `INSERT INTO notification_dispatches (
           id, tenant_id, user_id, appointment_id, event_type, channel, status, recipient_masked,
           title, safe_body_preview, external_message_id, error_reason, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?)`,
        [
          dispatchId,
          params.tenantId ?? null,
          params.userId,
          params.appointmentId ?? null,
          params.eventType,
          ch,
          NotificationDeliveryStatus.BLOCKED_SENSITIVE_CONTENT,
          '[BLOQUEADO POR SIGILO]',
          '[Conteúdo potencialmente clínico bloqueado antes do envio]',
          safeCheck.blockedReason || 'Conteúdo clínico bloqueado.',
          nowIso,
        ]
      );
      dispatches.push({
        id: dispatchId,
        channel: ch,
        status: NotificationDeliveryStatus.BLOCKED_SENSITIVE_CONTENT,
        errorReason: safeCheck.blockedReason,
      });
    }
    return { inAppNotificationId: null, dispatches };
  }

  const user = await db.queryOne<{ id: string; email: string; phone: string | null; name: string }>(
    'SELECT id, email, phone, name FROM users WHERE id = ?',
    [params.userId]
  );
  if (!user) {
    return { inAppNotificationId: null, dispatches: [] };
  }

  const prefRow = await db.queryOne<{
    allow_in_app: number;
    allow_push: number;
    allow_email: number;
    allow_whatsapp: number;
    allow_appointment_reminders: number;
    allow_operational_alerts: number;
  }>('SELECT * FROM notification_preferences WHERE user_id = ?', [params.userId]);

  const patientRow = await db.queryOne<{ communication_consent: number }>(
    'SELECT communication_consent FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL',
    [params.userId]
  );

  const generalConsent = patientRow ? Boolean(patientRow.communication_consent) : true;
  const allowInApp = prefRow ? Boolean(prefRow.allow_in_app) : true;
  const allowPush = prefRow ? Boolean(prefRow.allow_push) : true;
  const allowEmail = prefRow ? Boolean(prefRow.allow_email) : true;
  const allowWhatsapp = prefRow ? Boolean(prefRow.allow_whatsapp) : true;
  const allowReminders = prefRow ? Boolean(prefRow.allow_appointment_reminders) : true;
  const allowOperational = prefRow ? Boolean(prefRow.allow_operational_alerts) : true;

  const isReminder = params.eventType === NotificationEventType.APPOINTMENT_REMINDER;
  const isOperational = params.eventType === NotificationEventType.OPERATIONAL_ALERT;

  const clinicCfg = params.tenantId
    ? await getClinicNotificationChannelConfig(db, params.tenantId, runtimeCfg)
    : null;

  const fetchImpl = runtimeCfg?.fetchFn ?? globalThis.fetch;
  let inAppNotificationId: string | null = null;
  const dispatches: MultiChannelDispatchResult['dispatches'] = [];

  for (const ch of targetChannels) {
    const dispatchId = `ndisp-${crypto.randomUUID().slice(0, 10)}`;
    let status: NotificationDeliveryStatus = NotificationDeliveryStatus.SENT;
    let recipientMasked: string | null = null;
    let externalMessageId: string | null = null;
    let errorReason: string | null = null;

    if ((isReminder && !allowReminders) || (isOperational && !allowOperational)) {
      status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
      errorReason = 'Preferência de categoria desativada pelo usuário (LGPD opt-out).';
    } else if (ch === NotificationChannel.IN_APP) {
      if (!allowInApp) {
        status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
        errorReason = 'Notificações in-app desativadas pelo usuário.';
      } else {
        inAppNotificationId = crypto.randomUUID();
        await db.execute(
          `INSERT INTO notifications (id, tenant_id, user_id, type, title, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            inAppNotificationId,
            params.tenantId ?? null,
            params.userId,
            params.eventType,
            safeCheck.title,
            safeCheck.message,
            nowIso,
          ]
        );
        status = NotificationDeliveryStatus.SENT;
        recipientMasked = 'in-app';
      }
    } else if (ch === NotificationChannel.PUSH) {
      if (!generalConsent || !allowPush || (clinicCfg && !clinicCfg.pushEnabled)) {
        status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
        errorReason = 'Push desativado nas preferências de privacidade ou da clínica.';
      } else {
        const pushDevices = await db.queryAll<{ id: string; expo_push_token: string }>(
          `SELECT id, expo_push_token FROM mobile_devices
           WHERE user_id = ? AND trust_status = 'ACTIVE' AND expo_push_token IS NOT NULL AND expo_push_token != ''`,
          [params.userId]
        );
        if (pushDevices.length === 0) {
          status = NotificationDeliveryStatus.SKIPPED_NOT_CONFIGURED;
          errorReason = 'Nenhum dispositivo móvel ativo com Push Token registrado para este usuário.';
        } else {
          recipientMasked = `${pushDevices.length} dispositivo(s)`;
          try {
            const messages = pushDevices.map((d) => ({
              to: d.expo_push_token,
              sound: 'default',
              title: safeCheck.title,
              body: safeCheck.message,
              data: { eventType: params.eventType, appointmentId: params.appointmentId ?? null },
            }));
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (runtimeCfg?.expoPush?.accessToken) {
              headers.Authorization = `Bearer ${runtimeCfg.expoPush.accessToken}`;
            }
            const res = await fetchImpl('https://exp.host/--/api/v2/push/send', {
              method: 'POST',
              headers,
              body: JSON.stringify(messages),
            });
            if (!res.ok) {
              status = NotificationDeliveryStatus.FAILED;
              errorReason = `Expo Push HTTP ${res.status}`;
            } else {
              const payload = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
              status = NotificationDeliveryStatus.SENT;
              externalMessageId = payload?.data?.[0]?.id ?? `expo-${crypto.randomUUID().slice(0, 8)}`;
            }
          } catch (err: unknown) {
            status = NotificationDeliveryStatus.FAILED;
            errorReason = err instanceof Error ? err.message : 'Falha ao enviar via Expo Push API.';
          }
        }
      }
    } else if (ch === NotificationChannel.EMAIL) {
      recipientMasked = maskEmail(user.email);
      if (!generalConsent || !allowEmail || (clinicCfg && !clinicCfg.emailEnabled)) {
        status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
        errorReason = 'Canal de e-mail desativado pelo usuário ou pela clínica.';
      } else if (!runtimeCfg?.smtp?.configured && !process.env.SMTP_HOST) {
        status = NotificationDeliveryStatus.SKIPPED_NOT_CONFIGURED;
        errorReason = 'Servidor SMTP não configurado no ambiente (SMTP_HOST ausente).';
      } else {
        // Real SMTP transport would run here via nodemailer/relay when SMTP_HOST is provided
        status = NotificationDeliveryStatus.QUEUED;
        externalMessageId = `smtp-queued-${crypto.randomUUID().slice(0, 8)}`;
        errorReason = 'Enfileirado para envio SMTP quando agente de entrega estiver ativo.';
      }
    } else if (ch === NotificationChannel.WHATSAPP) {
      const normalizedPhone = normalizeBrazilianWhatsAppPhone(user.phone);
      recipientMasked = maskPhone(user.phone);
      const waEnabledByClinic = clinicCfg ? clinicCfg.whatsappEnabled : false;
      const waToken = runtimeCfg?.whatsapp?.accessToken ?? process.env.WHATSAPP_ACCESS_TOKEN;
      const waPhoneId =
        clinicCfg?.whatsappPhoneNumberId ||
        runtimeCfg?.whatsapp?.phoneNumberId ||
        process.env.WHATSAPP_PHONE_NUMBER_ID;
      const waVersion = runtimeCfg?.whatsapp?.apiVersion || process.env.WHATSAPP_API_VERSION || 'v21.0';

      if (!generalConsent || !allowWhatsapp) {
        status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
        errorReason = 'Paciente/usuário não autorizou comunicações por WhatsApp (LGPD opt-out).';
      } else if (!waEnabledByClinic) {
        status = NotificationDeliveryStatus.SKIPPED_OPT_OUT;
        errorReason = 'Canal WhatsApp Business desativado nas configurações da clínica.';
      } else if (!waToken || !waPhoneId) {
        status = NotificationDeliveryStatus.SKIPPED_NOT_CONFIGURED;
        errorReason =
          'WhatsApp Business Cloud API não configurado (WHATSAPP_ACCESS_TOKEN ou WHATSAPP_PHONE_NUMBER_ID ausente).';
      } else if (!normalizedPhone) {
        status = NotificationDeliveryStatus.FAILED;
        errorReason = 'Telefone válido do destinatário ausente para envio WhatsApp.';
      } else {
        try {
          const url = `https://graph.facebook.com/${waVersion}/${waPhoneId}/messages`;
          const res = await fetchImpl(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${waToken}`,
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: normalizedPhone,
              type: 'text',
              text: {
                preview_url: false,
                body: `${safeCheck.title}\n${safeCheck.message}`,
              },
            }),
          });
          const payload = (await res.json().catch(() => ({}))) as {
            messages?: Array<{ id?: string }>;
            error?: { message?: string };
          };
          if (!res.ok) {
            status = NotificationDeliveryStatus.FAILED;
            errorReason = payload?.error?.message || `WhatsApp Graph API HTTP ${res.status}`;
          } else {
            status = NotificationDeliveryStatus.SENT;
            externalMessageId = payload?.messages?.[0]?.id ?? null;
          }
        } catch (err: unknown) {
          status = NotificationDeliveryStatus.FAILED;
          errorReason = err instanceof Error ? err.message : 'Erro de rede ao conectar à Meta Cloud API.';
        }
      }
    }

    await db.execute(
      `INSERT INTO notification_dispatches (
         id, tenant_id, user_id, appointment_id, event_type, channel, status, recipient_masked,
         title, safe_body_preview, external_message_id, error_reason, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        dispatchId,
        params.tenantId ?? null,
        params.userId,
        params.appointmentId ?? null,
        params.eventType,
        ch,
        status,
        recipientMasked,
        safeCheck.title,
        safeCheck.message,
        externalMessageId,
        errorReason,
        nowIso,
      ]
    );

    dispatches.push({
      id: dispatchId,
      channel: ch,
      status,
      externalMessageId,
      errorReason,
    });
  }

  return { inAppNotificationId, dispatches };
}
