import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import type { PrivateFileStorage } from '../lib/storage.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  GeminiClinicalVoiceAiService,
  VoiceAiProcessingError,
  type ClinicalVoiceAiService,
} from '../lib/voice-ai.ts';
import {
  asyncRoute,
  authenticateSession,
  checkProfessionalScheduleAccess,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  approveVoiceReviewSchema,
  ClinicalRecordStatus,
  createVoiceSessionSchema,
  grantVoiceConsentSchema,
  revokeVoiceConsentSchema,
  updateVoiceDraftSchema,
  uploadVoiceAudioSchema,
  UserRole,
  VoiceConsentStatus,
  VoiceSessionStatus,
  type SpecialtyFieldDefinition,
  type VoiceAnamnesisSessionDTO,
  type VoiceConsentDTO,
  type VoiceProcessingLogEntry,
  type VoiceReviewChecklist,
  type VoiceStructuredOutput,
} from '../../../../packages/shared/src/index.ts';

export const VOICE_PRIVACY_DISCLOSURE_VERSION = '2026-11-v1';

export const VOICE_PRIVACY_DISCLOSURE = {
  version: VOICE_PRIVACY_DISCLOSURE_VERSION,
  title: 'Aviso de Privacidade, Consentimento de Gravação e Retenção de Áudio Clínico',
  purpose:
    'A captação de áudio tem finalidade exclusivamente assistencial para apoiar a transcrição e organização da anamnese clínica realizada pelo profissional responsável.',
  processing:
    'O áudio é transmitido em canal autenticado ao servidor seguro da clínica e processado por inteligência artificial exclusivamente como assistente de documentação. A IA não realiza diagnósticos, não toma decisões clínicas e nunca salva registros definitivos sem revisão humana.',
  storage:
    'Enquanto retido temporariamente, o áudio é armazenado em repositório privado isolado por clínica com criptografia AES-256-GCM e acesso restrito ao profissional responsável.',
  sharing:
    'O áudio e a transcrição preliminar não são exibidos a gestores administrativos, recepção ou financeiro, nem compartilhados com terceiros sem autorização específica.',
  legalBasisSeparation:
    'A base legal do tratamento dos dados clínicos decorre da tutela da saúde (LGPD Art. 7º VIII e Art. 11 II, f). A gravação de voz é opcional e exige autorização específica e revogável do paciente ou responsável legal; é sempre possível optar pela documentação manual sem áudio.',
};

const EMPTY_CHECKLIST: VoiceReviewChecklist = {
  checkedTranscript: false,
  correctedErrors: false,
  reviewedStructuring: false,
  confirmedFidelity: false,
  approvedFinalVersion: false,
};

interface VoiceConsentRow {
  id: string;
  tenant_id: string;
  patient_id: string;
  appointment_id: string | null;
  clinical_record_id: string | null;
  signer_type: 'PATIENT' | 'LEGAL_GUARDIAN';
  signer_name: string;
  signer_document_masked: string | null;
  legal_basis_clinical: string;
  disclosure_version: string;
  disclosure_text: string;
  purpose_summary: string;
  retention_hours: number;
  status: string;
  granted_by_user_id: string;
  granted_at: string;
  revoked_by_user_id: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

interface VoiceSessionRow {
  id: string;
  tenant_id: string;
  patient_id: string;
  appointment_id: string | null;
  clinical_record_id: string;
  consent_id: string;
  professional_id: string;
  specialty_name: string;
  template_id: string | null;
  status: string;
  duration_seconds: number;
  audio_storage_key: string | null;
  audio_iv: string | null;
  audio_tag: string | null;
  audio_mime_type: string | null;
  audio_size_bytes: number | null;
  audio_deleted_at: string | null;
  audio_retention_expires_at: string | null;
  ai_provider: string | null;
  ai_transcription_model: string | null;
  ai_structuring_model: string | null;
  transcript_text: string | null;
  structured_json: string | null;
  edited_transcript: string | null;
  edited_structured_json: string | null;
  uncertain_excerpts_json: string;
  review_checklist_json: string;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  inserted_into_record_at: string | null;
  failure_reason: string | null;
  processing_history_json: string;
  created_at: string;
  updated_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function maskDocument(doc: string | null | undefined): string | null {
  if (!doc) return null;
  const clean = doc.trim();
  if (!clean) return null;
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function toConsentDto(row: VoiceConsentRow): VoiceConsentDTO {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    patientId: row.patient_id,
    appointmentId: row.appointment_id,
    clinicalRecordId: row.clinical_record_id,
    signerType: row.signer_type,
    signerName: row.signer_name,
    signerDocumentMasked: row.signer_document_masked,
    legalBasisClinical: row.legal_basis_clinical,
    disclosureVersion: row.disclosure_version,
    disclosureText: row.disclosure_text,
    purposeSummary: row.purpose_summary,
    retentionHours: Number(row.retention_hours),
    status: row.status as VoiceConsentDTO['status'],
    grantedByUserId: row.granted_by_user_id,
    grantedAt: row.granted_at,
    revokedByUserId: row.revoked_by_user_id,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
  };
}

function toSessionDto(row: VoiceSessionRow): VoiceAnamnesisSessionDTO {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    patientId: row.patient_id,
    appointmentId: row.appointment_id,
    clinicalRecordId: row.clinical_record_id,
    consentId: row.consent_id,
    professionalId: row.professional_id,
    specialtyName: row.specialty_name,
    templateId: row.template_id,
    status: row.status as VoiceAnamnesisSessionDTO['status'],
    durationSeconds: Number(row.duration_seconds || 0),
    hasAudio: Boolean(row.audio_storage_key && !row.audio_deleted_at),
    audioMimeType: row.audio_mime_type,
    audioSizeBytes: row.audio_size_bytes !== null ? Number(row.audio_size_bytes) : null,
    audioDeletedAt: row.audio_deleted_at,
    audioRetentionExpiresAt: row.audio_retention_expires_at,
    aiProvider: row.ai_provider,
    aiTranscriptionModel: row.ai_transcription_model,
    aiStructuringModel: row.ai_structuring_model,
    transcriptText: row.transcript_text,
    structured: row.structured_json ? safeParseJson<VoiceStructuredOutput | null>(row.structured_json, null) : null,
    editedTranscript: row.edited_transcript,
    editedStructured: row.edited_structured_json
      ? safeParseJson<VoiceStructuredOutput | null>(row.edited_structured_json, null)
      : null,
    uncertainExcerpts: safeParseJson<string[]>(row.uncertain_excerpts_json, []),
    reviewChecklist: {
      ...EMPTY_CHECKLIST,
      ...safeParseJson<Partial<VoiceReviewChecklist>>(row.review_checklist_json, {}),
    },
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedByName: row.reviewed_by_name,
    reviewedAt: row.reviewed_at,
    insertedIntoRecordAt: row.inserted_into_record_at,
    failureReason: row.failure_reason,
    processingHistory: safeParseJson<VoiceProcessingLogEntry[]>(row.processing_history_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function signAudioAccessToken(
  payload: { sessionId: string; tenantId: string; userId: string; exp: number },
  secret: string
): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAudioAccessToken(
  token: string,
  secret: string
): { sessionId: string; tenantId: string; userId: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sessionId: string;
      tenantId: string;
      userId: string;
      exp: number;
    };
    if (!payload.sessionId || !payload.tenantId || !payload.userId || !payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function buildCombinedAnamnesisText(s: VoiceStructuredOutput, existing: string | null): string {
  const sections: string[] = [];
  if (s.historyPresentIllness?.trim()) {
    sections.push(`História da condição atual:\n${s.historyPresentIllness.trim()}`);
  }
  if (s.reportedSymptoms?.trim()) {
    sections.push(`Sintomas relatados:\n${s.reportedSymptoms.trim()}`);
  }
  if (s.reportedHistory?.trim()) {
    sections.push(`Antecedentes relatados:\n${s.reportedHistory.trim()}`);
  }
  if (s.mentionedMedications?.trim()) {
    sections.push(`Medicamentos mencionados:\n${s.mentionedMedications.trim()}`);
  }
  if (s.relevantInfo?.trim()) {
    sections.push(`Informações relevantes:\n${s.relevantInfo.trim()}`);
  }
  const compiled = sections.join('\n\n').trim();
  if (!compiled) return existing || '';
  if (existing && existing.trim() && !existing.includes(compiled)) {
    return `${existing.trim()}\n\n--- Anamnese por voz revisada ---\n${compiled}`;
  }
  return compiled;
}

export async function purgeExpiredVoiceAudioForTenant(
  db: AppDatabase,
  storage: PrivateFileStorage,
  tenantId: string,
  now: Date,
  actor?: { userId: string; role: string }
): Promise<{ purgedCount: number; purgedSessionIds: string[] }> {
  const nowIso = now.toISOString();
  const expiredRows = await db.queryAll<VoiceSessionRow>(
    `SELECT * FROM clinical_voice_sessions
     WHERE tenant_id = ?
       AND audio_storage_key IS NOT NULL
       AND audio_deleted_at IS NULL
       AND audio_retention_expires_at IS NOT NULL
       AND audio_retention_expires_at <= ?`,
    [tenantId, nowIso]
  );

  const purgedSessionIds: string[] = [];
  for (const row of expiredRows) {
    if (row.audio_storage_key) {
      await storage.deleteEncrypted(row.audio_storage_key);
    }
    const history = safeParseJson<VoiceProcessingLogEntry[]>(row.processing_history_json, []);
    history.push({
      timestamp: nowIso,
      stage: 'RETENTION_PURGE',
      status: 'INFO',
      message: `Áudio temporário excluído automaticamente após expirar a janela de retenção (${row.audio_retention_expires_at}).`,
    });
    const nextStatus =
      row.status === VoiceSessionStatus.UPLOADED || row.status === VoiceSessionStatus.FAILED
        ? VoiceSessionStatus.AUDIO_DELETED
        : row.status;

    await db.execute(
      `UPDATE clinical_voice_sessions
       SET audio_storage_key = NULL,
           audio_iv = NULL,
           audio_tag = NULL,
           audio_deleted_at = ?,
           status = ?,
           processing_history_json = ?,
           updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [nowIso, nextStatus, JSON.stringify(history), nowIso, row.id, tenantId]
    );

    await recordAudit(db, {
      tenantId,
      actorUserId: actor?.userId ?? 'system-retention',
      actorRole: actor?.role ?? 'SYSTEM',
      action: 'VOICE_AUDIO_RETENTION_PURGED',
      resourceType: 'VOICE_ANAMNESIS_SESSION',
      resourceId: row.id,
      outcome: 'ALLOWED',
      details: {
        clinicalRecordId: row.clinical_record_id,
        expiredAt: row.audio_retention_expires_at,
        purgedAt: nowIso,
      },
    });
    purgedSessionIds.push(row.id);
  }

  return { purgedCount: purgedSessionIds.length, purgedSessionIds };
}

export interface VoiceAnamnesisRouterOptions {
  voiceAiService?: ClinicalVoiceAiService;
  signingSecret?: string;
  defaultRetentionHours?: number;
  nowFn?: () => Date;
}

export function createVoiceAnamnesisRouter(
  db: AppDatabase,
  storage: PrivateFileStorage,
  options: VoiceAnamnesisRouterOptions = {}
): Router {
  const router = Router();
  const voiceAi = options.voiceAiService ?? new GeminiClinicalVoiceAiService();
  const signingSecret = options.signingSecret || process.env.AUTH_SECRET || 'conectaclin-voice-temp-url-fallback-secret-key';
  const fallbackRetentionHours = options.defaultRetentionHours ?? 24;
  const nowFn = options.nowFn ?? (() => new Date());

  router.use(authenticateSession(db));

  async function requireVoiceProfessionalAccess(req: AuthedRequest, res: import('express').Response) {
    const auth = req.auth!;
    if (!auth.tenantId) {
      res.status(403).json({ error: 'Módulo de anamnese por voz restrito a clínicas.' });
      return null;
    }
    if (auth.activeRole !== UserRole.PROFESSIONAL || !auth.professionalId) {
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'VOICE_ANAMNESIS_ROLE_DENIED',
        resourceType: 'VOICE_ANAMNESIS',
        outcome: 'DENIED',
        ipAddress: req.ip,
        details: { path: req.path },
      });
      res.status(403).json({
        error: 'Acesso à anamnese por voz restrito ao profissional de saúde responsável pelo atendimento.',
        code: 'CLINICAL_VOICE_ROLE_REQUIRED',
      });
      return null;
    }

    const access = await checkProfessionalScheduleAccess(db, auth.userId, auth.tenantId, nowFn());
    if (!access.allowed) {
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'VOICE_ANAMNESIS_OUTSIDE_HOURS_DENIED',
        resourceType: 'VOICE_ANAMNESIS',
        outcome: 'DENIED',
        ipAddress: req.ip,
        details: { reason: access.reason },
      });
      res.status(403).json({
        error:
          access.reason === 'NOT_VERIFIED'
            ? 'Seu registro profissional aguarda verificação administrativa.'
            : 'Acesso clínico bloqueado fora do horário de trabalho. Utilize acesso extraordinário autorizado.',
        code: access.reason,
      });
      return null;
    }
    return access;
  }

  async function getClinicRetentionHours(tenantId: string): Promise<number> {
    const clinic = await db.queryOne<{ settings_json: string }>(
      'SELECT settings_json FROM clinics WHERE id = ?',
      [tenantId]
    );
    const parsed = safeParseJson<{ voiceAudioRetentionHours?: number }>(clinic?.settings_json, {});
    const hrs = Number(parsed.voiceAudioRetentionHours ?? fallbackRetentionHours);
    if (!Number.isFinite(hrs) || hrs < 1) return fallbackRetentionHours;
    return Math.min(720, Math.trunc(hrs));
  }

  async function loadOwnedRecord(recordId: string, tenantId: string, professionalId: string) {
    return db.queryOne<{
      id: string;
      tenant_id: string;
      patient_id: string;
      appointment_id: string | null;
      professional_id: string;
      specialty_name: string;
      template_id: string | null;
      status: string;
      chief_complaint: string | null;
      anamnesis: string | null;
      assessment: string | null;
      clinical_evolution: string | null;
      conduct_plan: string | null;
      specialty_data_json: string;
      version: number;
      patient_name: string;
      professional_name: string;
    }>(
      `SELECT cr.*, pt.full_name AS patient_name, p.full_name AS professional_name
       FROM clinical_records cr
       JOIN patients pt ON pt.id = cr.patient_id
       JOIN professionals p ON p.id = cr.professional_id
       WHERE cr.id = ? AND cr.tenant_id = ?`,
      [recordId, tenantId]
    ).then((row) => {
      if (!row) return { status: 'NOT_FOUND' as const };
      if (row.professional_id !== professionalId) return { status: 'FORBIDDEN' as const, row };
      return { status: 'OK' as const, row };
    });
  }

  // =========================================================================
  // 1. CONTEXTO DO ATENDIMENTO (Consentimentos, Sessões, Política de Retenção)
  // =========================================================================
  router.get(
    '/records/:recordId/context',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const owned = await loadOwnedRecord(req.params.recordId, tenantId, auth.professionalId!);
      if (owned.status === 'NOT_FOUND') {
        return res.status(404).json({ error: 'Registro clínico não encontrado nesta clínica.' });
      }
      if (owned.status === 'FORBIDDEN') {
        return res.status(403).json({
          error: 'Somente o profissional responsável pelo atendimento pode gerenciar anamnese por voz deste registro.',
          code: 'VOICE_OWNER_REQUIRED',
        });
      }

      await purgeExpiredVoiceAudioForTenant(db, storage, tenantId, nowFn(), {
        userId: auth.userId,
        role: auth.activeRole,
      });

      const retentionHours = await getClinicRetentionHours(tenantId);
      const consents = await db.queryAll<VoiceConsentRow>(
        `SELECT * FROM clinical_voice_consents
         WHERE tenant_id = ? AND patient_id = ?
         ORDER BY granted_at DESC`,
        [tenantId, owned.row.patient_id]
      );

      const activeConsent =
        consents.find(
          (c) =>
            c.status === VoiceConsentStatus.GRANTED &&
            (!c.clinical_record_id || c.clinical_record_id === owned.row.id)
        ) ?? null;

      const sessions = await db.queryAll<VoiceSessionRow>(
        `SELECT * FROM clinical_voice_sessions
         WHERE tenant_id = ? AND clinical_record_id = ?
         ORDER BY created_at DESC`,
        [tenantId, owned.row.id]
      );

      res.json({
        disclosure: VOICE_PRIVACY_DISCLOSURE,
        retentionHours,
        activeConsent: activeConsent ? toConsentDto(activeConsent) : null,
        consents: consents.map(toConsentDto),
        sessions: sessions.map(toSessionDto),
      });
    })
  );

  // =========================================================================
  // 2. CONSENTIMENTO ESPECÍFICO DE GRAVAÇÃO E REVOGAÇÃO
  // =========================================================================
  router.post(
    '/consents',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = grantVoiceConsentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados de consentimento inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;

      const patient = await db.queryOne<{ id: string; full_name: string }>(
        'SELECT id, full_name FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [d.patientId, tenantId]
      );
      if (!patient) {
        return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });
      }

      if (d.clinicalRecordId) {
        const owned = await loadOwnedRecord(d.clinicalRecordId, tenantId, auth.professionalId!);
        if (owned.status === 'NOT_FOUND') {
          return res.status(404).json({ error: 'Registro clínico não encontrado.' });
        }
        if (owned.status === 'FORBIDDEN' || owned.row.patient_id !== d.patientId) {
          return res.status(403).json({ error: 'Atendimento não autorizado para este profissional/paciente.' });
        }
      }

      const retentionHours = d.retentionHours ?? (await getClinicRetentionHours(tenantId));
      const nowIso = nowFn().toISOString();
      const consentId = `vcs-${crypto.randomUUID().slice(0, 8)}`;
      const disclosureText = [
        VOICE_PRIVACY_DISCLOSURE.purpose,
        VOICE_PRIVACY_DISCLOSURE.processing,
        VOICE_PRIVACY_DISCLOSURE.storage,
        VOICE_PRIVACY_DISCLOSURE.sharing,
        `Retenção temporária configurada para áudio: ${retentionHours}h (distinta do prontuário clínico).`,
        VOICE_PRIVACY_DISCLOSURE.legalBasisSeparation,
      ].join(' ');

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinical_voice_consents (
             id, tenant_id, patient_id, appointment_id, clinical_record_id,
             signer_type, signer_name, signer_document_masked, legal_basis_clinical,
             disclosure_version, disclosure_text, purpose_summary, retention_hours,
             status, granted_by_user_id, granted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            consentId,
            tenantId,
            d.patientId,
            d.appointmentId || null,
            d.clinicalRecordId || null,
            d.signerType,
            d.signerName.trim(),
            maskDocument(d.signerDocument),
            d.legalBasisClinical.trim(),
            VOICE_PRIVACY_DISCLOSURE_VERSION,
            disclosureText,
            VOICE_PRIVACY_DISCLOSURE.purpose,
            retentionHours,
            VoiceConsentStatus.GRANTED,
            auth.userId,
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_CONSENT_GRANTED',
          resourceType: 'VOICE_CONSENT',
          resourceId: consentId,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: {
            patientId: d.patientId,
            clinicalRecordId: d.clinicalRecordId || null,
            signerType: d.signerType,
            retentionHours,
            legalBasisClinical: d.legalBasisClinical,
          },
        });
      });

      const created = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ?',
        [consentId]
      );

      res.status(201).json({
        consent: toConsentDto(created!),
        message: 'Autorização específica para gravação de voz registrada com sucesso.',
      });
    })
  );

  router.post(
    '/consents/:consentId/revoke',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = revokeVoiceConsentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Informe o motivo da revogação do consentimento.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const consent = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ? AND tenant_id = ?',
        [req.params.consentId, tenantId]
      );
      if (!consent) {
        return res.status(404).json({ error: 'Termo de consentimento não encontrado nesta clínica.' });
      }
      if (consent.status === VoiceConsentStatus.REVOKED) {
        return res.status(409).json({ error: 'Este consentimento de gravação já foi revogado.' });
      }

      const linkedSessions = await db.queryAll<VoiceSessionRow>(
        `SELECT s.* FROM clinical_voice_sessions s
         WHERE s.tenant_id = ? AND s.consent_id = ?`,
        [tenantId, consent.id]
      );

      const nowIso = nowFn().toISOString();
      let deletedAudioCount = 0;

      // Apagar áudios temporários vinculados ao consentimento revogado (respeitando conservação do prontuário já finalizado)
      for (const s of linkedSessions) {
        if (s.audio_storage_key && !s.audio_deleted_at) {
          await storage.deleteEncrypted(s.audio_storage_key);
          deletedAudioCount += 1;
        }
      }

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_voice_consents
           SET status = ?, revoked_by_user_id = ?, revoked_at = ?, revoke_reason = ?
           WHERE id = ? AND tenant_id = ?`,
          [VoiceConsentStatus.REVOKED, auth.userId, nowIso, parsed.data.reason.trim(), consent.id, tenantId]
        );

        for (const s of linkedSessions) {
          const history = safeParseJson<VoiceProcessingLogEntry[]>(s.processing_history_json, []);
          history.push({
            timestamp: nowIso,
            stage: 'CONSENT_REVOKED',
            status: 'INFO',
            message: `Consentimento revogado (${parsed.data.reason.trim()}). Áudio bruto removido; registros clínicos já incorporados permanecem sob obrigação legal de guarda.`,
          });
          const nextStatus =
            s.status === VoiceSessionStatus.RECORDING ||
            s.status === VoiceSessionStatus.PAUSED ||
            s.status === VoiceSessionStatus.UPLOADED
              ? VoiceSessionStatus.AUDIO_DELETED
              : s.status;

          await tx.execute(
            `UPDATE clinical_voice_sessions
             SET audio_storage_key = NULL,
                 audio_iv = NULL,
                 audio_tag = NULL,
                 audio_deleted_at = COALESCE(audio_deleted_at, ?),
                 status = ?,
                 processing_history_json = ?,
                 updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [nowIso, nextStatus, JSON.stringify(history), nowIso, s.id, tenantId]
          );
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_CONSENT_REVOKED',
          resourceType: 'VOICE_CONSENT',
          resourceId: consent.id,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: {
            patientId: consent.patient_id,
            reason: parsed.data.reason.trim(),
            deletedAudioCount,
            legalConservationNote: 'Prontuário revisado/finalizado preservado conforme obrigação legal.',
          },
        });
      });

      const updated = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ?',
        [consent.id]
      );

      res.json({
        consent: toConsentDto(updated!),
        deletedAudioCount,
        message:
          'Consentimento para gravação revogado. Áudios temporários foram descartados, preservando os registros já incorporados sob obrigação legal de guarda.',
      });
    })
  );

  // =========================================================================
  // 3. INICIAR SESSÃO DE GRAVAÇÃO (Bloqueado se sem consentimento válido!)
  // =========================================================================
  router.post(
    '/sessions',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createVoiceSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_RECORDING_BLOCKED_NO_CONSENT',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { reason: 'CONSENT_REQUIRED' },
        });
        return res.status(403).json({
          error: 'Gravação bloqueada: registre primeiro a autorização específica do paciente ou responsável legal.',
          code: 'VOICE_CONSENT_REQUIRED',
        });
      }
      const d = parsed.data;

      const owned = await loadOwnedRecord(d.clinicalRecordId, tenantId, auth.professionalId!);
      if (owned.status === 'NOT_FOUND') {
        return res.status(404).json({ error: 'Registro clínico não encontrado nesta clínica.' });
      }
      if (owned.status === 'FORBIDDEN') {
        return res.status(403).json({ error: 'Somente o profissional responsável pode gravar anamnese neste prontuário.' });
      }

      const consent = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ? AND tenant_id = ? AND patient_id = ?',
        [d.consentId, tenantId, owned.row.patient_id]
      );

      if (!consent || consent.status !== VoiceConsentStatus.GRANTED) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_RECORDING_BLOCKED_CONSENT_INVALID',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: d.clinicalRecordId,
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { consentId: d.consentId, status: consent?.status ?? 'MISSING' },
        });
        return res.status(403).json({
          error:
            consent?.status === VoiceConsentStatus.REVOKED
              ? 'Gravação bloqueada: o consentimento para gravação foi revogado. Utilize a documentação manual.'
              : 'Gravação bloqueada: autorização específica válida não encontrada para este paciente.',
          code: consent?.status === VoiceConsentStatus.REVOKED ? 'VOICE_CONSENT_REVOKED' : 'VOICE_CONSENT_REQUIRED',
        });
      }

      const nowIso = nowFn().toISOString();
      const sessionId = `vs-${crypto.randomUUID().slice(0, 8)}`;
      const history: VoiceProcessingLogEntry[] = [
        {
          timestamp: nowIso,
          stage: 'RECORDING_STARTED',
          status: 'INFO',
          message: `Sessão de anamnese por voz autorizada (consentimento ${consent.id}) e iniciada para ${owned.row.specialty_name}.`,
        },
      ];

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinical_voice_sessions (
             id, tenant_id, patient_id, appointment_id, clinical_record_id, consent_id,
             professional_id, specialty_name, template_id, status, duration_seconds,
             uncertain_excerpts_json, review_checklist_json, processing_history_json,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?, ?, ?, ?)`,
          [
            sessionId,
            tenantId,
            owned.row.patient_id,
            owned.row.appointment_id,
            owned.row.id,
            consent.id,
            auth.professionalId!,
            d.specialtyName?.trim() || owned.row.specialty_name,
            d.templateId ?? owned.row.template_id,
            VoiceSessionStatus.RECORDING,
            JSON.stringify(EMPTY_CHECKLIST),
            JSON.stringify(history),
            nowIso,
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_RECORDING_STARTED',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: sessionId,
          outcome: 'ALLOWED',
          details: {
            clinicalRecordId: owned.row.id,
            patientId: owned.row.patient_id,
            consentId: consent.id,
            specialtyName: d.specialtyName?.trim() || owned.row.specialty_name,
          },
        });
      });

      const created = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ?',
        [sessionId]
      );
      res.status(201).json({ session: toSessionDto(created!), message: 'Sessão de gravação iniciada.' });
    })
  );

  // =========================================================================
  // 4. ENVIO AUTENTICADO & ARMAZENAMENTO PRIVADO CRIPTOGRAFADO DO ÁUDIO
  // =========================================================================
  router.post(
    '/sessions/:sessionId/audio',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = uploadVoiceAudioSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Áudio inválido para envio.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão de anamnese por voz não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Somente o profissional autor pode enviar áudio desta sessão.' });
      }

      const consent = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ? AND tenant_id = ?',
        [session.consent_id, tenantId]
      );
      if (!consent || consent.status !== VoiceConsentStatus.GRANTED) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_AUDIO_UPLOAD_BLOCKED_CONSENT',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: session.id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({
          error: 'Envio bloqueado: o consentimento de gravação foi revogado.',
          code: 'VOICE_CONSENT_REVOKED',
        });
      }

      const cleanBase64 = d.audioBase64.includes(',') ? d.audioBase64.split(',')[1] : d.audioBase64;
      const audioBuffer = Buffer.from(cleanBase64, 'base64');
      if (audioBuffer.length === 0) {
        return res.status(400).json({ error: 'O arquivo de áudio está vazio.' });
      }
      if (audioBuffer.length > 10 * 1024 * 1024) {
        return res.status(413).json({ error: 'O áudio excede o limite máximo de 10 MB por gravação.' });
      }

      const ext = d.mimeType.includes('wav')
        ? 'wav'
        : d.mimeType.includes('mp3') || d.mimeType.includes('mpeg')
        ? 'mp3'
        : d.mimeType.includes('ogg')
        ? 'ogg'
        : d.mimeType.includes('mp4')
        ? 'm4a'
        : 'webm';

      if (session.audio_storage_key && !session.audio_deleted_at) {
        await storage.deleteEncrypted(session.audio_storage_key);
      }

      const stored = await storage.storeEncrypted(tenantId, `voice-${session.id}.${ext}`, audioBuffer);
      const now = nowFn();
      const nowIso = now.toISOString();
      const expiresAt = new Date(now.getTime() + Number(consent.retention_hours) * 3600_000).toISOString();

      const history = safeParseJson<VoiceProcessingLogEntry[]>(session.processing_history_json, []);
      history.push({
        timestamp: nowIso,
        stage: 'AUDIO_UPLOADED',
        status: 'SUCCESS',
        message: `Áudio (${Math.max(1, Math.round(stored.sizeBytes / 1024))} KB, ${d.durationSeconds}s) armazenado com criptografia AES-256-GCM. Retenção até ${expiresAt}.`,
      });

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_voice_sessions
           SET status = ?,
               duration_seconds = ?,
               audio_storage_key = ?,
               audio_iv = ?,
               audio_tag = ?,
               audio_mime_type = ?,
               audio_size_bytes = ?,
               audio_deleted_at = NULL,
               audio_retention_expires_at = ?,
               failure_reason = NULL,
               processing_history_json = ?,
               updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            VoiceSessionStatus.UPLOADED,
            d.durationSeconds,
            stored.storageKey,
            stored.iv,
            stored.tag,
            d.mimeType,
            stored.sizeBytes,
            expiresAt,
            JSON.stringify(history),
            nowIso,
            session.id,
            tenantId,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_AUDIO_STORED_ENCRYPTED',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: session.id,
          outcome: 'ALLOWED',
          details: {
            sizeBytes: stored.sizeBytes,
            mimeType: d.mimeType,
            durationSeconds: d.durationSeconds,
            retentionExpiresAt: expiresAt,
          },
        });
      });

      const updated = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ?',
        [session.id]
      );
      res.json({ session: toSessionDto(updated!), message: 'Áudio enviado e protegido com criptografia.' });
    })
  );

  // =========================================================================
  // 5. PROCESSAR TRANSCRIÇÃO + ESTRUTURAÇÃO INTELIGENTE POR ESPECIALIDADE
  // =========================================================================
  router.post(
    '/sessions/:sessionId/process',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão de anamnese por voz não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Sem permissão para processar esta gravação.' });
      }

      const consent = await db.queryOne<VoiceConsentRow>(
        'SELECT * FROM clinical_voice_consents WHERE id = ? AND tenant_id = ?',
        [session.consent_id, tenantId]
      );
      if (!consent || consent.status !== VoiceConsentStatus.GRANTED) {
        return res.status(403).json({
          error: 'Processamento bloqueado: o consentimento para gravação não está ativo.',
          code: 'VOICE_CONSENT_REVOKED',
        });
      }

      if (!session.audio_storage_key || !session.audio_iv || !session.audio_tag || session.audio_deleted_at) {
        return res.status(409).json({
          error: 'O arquivo de áudio não está mais disponível para processamento.',
          code: 'VOICE_AUDIO_UNAVAILABLE',
        });
      }

      const template = session.template_id
        ? await db.queryOne<{ title: string; specialty_name: string; fields_json: string }>(
            'SELECT title, specialty_name, fields_json FROM clinical_specialty_templates WHERE id = ? AND tenant_id = ?',
            [session.template_id, tenantId]
          )
        : await db.queryOne<{ title: string; specialty_name: string; fields_json: string }>(
            'SELECT title, specialty_name, fields_json FROM clinical_specialty_templates WHERE tenant_id = ? AND LOWER(specialty_name) = LOWER(?) LIMIT 1',
            [tenantId, session.specialty_name]
          );

      const templateFields = template ? safeParseJson<SpecialtyFieldDefinition[]>(template.fields_json, []) : [];
      const startIso = nowFn().toISOString();
      const history = safeParseJson<VoiceProcessingLogEntry[]>(session.processing_history_json, []);
      history.push({
        timestamp: startIso,
        stage: 'AI_PROCESSING_STARTED',
        status: 'INFO',
        message: `Iniciando transcrição e estruturação clínica assistiva para ${session.specialty_name}.`,
      });

      await db.execute(
        `UPDATE clinical_voice_sessions
         SET status = ?, failure_reason = NULL, processing_history_json = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [VoiceSessionStatus.PROCESSING, JSON.stringify(history), startIso, session.id, tenantId]
      );

      let audioBuffer: Buffer;
      try {
        audioBuffer = await storage.readDecrypted(session.audio_storage_key, session.audio_iv, session.audio_tag);
      } catch (err: unknown) {
        const failIso = nowFn().toISOString();
        const reason = err instanceof Error ? err.message : 'Erro ao descriptografar áudio privado.';
        history.push({ timestamp: failIso, stage: 'AUDIO_DECRYPT_FAILED', status: 'ERROR', message: reason });
        await db.execute(
          `UPDATE clinical_voice_sessions
           SET status = ?, failure_reason = ?, processing_history_json = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [VoiceSessionStatus.FAILED, reason, JSON.stringify(history), failIso, session.id, tenantId]
        );
        return res.status(500).json({ error: reason, code: 'VOICE_STORAGE_READ_FAILED' });
      }

      try {
        const result = await voiceAi.transcribeAndStructure({
          audioBuffer,
          mimeType: session.audio_mime_type || 'audio/webm',
          specialtyName: template?.specialty_name || session.specialty_name,
          templateTitle: template?.title || `Prontuário ${session.specialty_name}`,
          templateFields,
        });

        const doneIso = nowFn().toISOString();
        history.push({
          timestamp: doneIso,
          stage: 'AI_PROCESSING_COMPLETED',
          status: 'SUCCESS',
          message: `Transcrição (${result.transcriptionModel}) e estruturação (${result.structuringModel}) concluídas. Aguardando revisão clínica obrigatória.`,
        });

        await withTransaction(db, async (tx) => {
          await tx.execute(
            `UPDATE clinical_voice_sessions
             SET status = ?,
                 ai_provider = ?,
                 ai_transcription_model = ?,
                 ai_structuring_model = ?,
                 transcript_text = ?,
                 structured_json = ?,
                 edited_transcript = ?,
                 edited_structured_json = ?,
                 uncertain_excerpts_json = ?,
                 review_checklist_json = ?,
                 failure_reason = NULL,
                 processing_history_json = ?,
                 updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              VoiceSessionStatus.COMPLETED,
              result.provider,
              result.transcriptionModel,
              result.structuringModel,
              result.transcriptText,
              JSON.stringify(result.structured),
              result.transcriptText,
              JSON.stringify(result.structured),
              JSON.stringify(result.uncertainExcerpts),
              JSON.stringify(EMPTY_CHECKLIST),
              JSON.stringify(history),
              doneIso,
              session.id,
              tenantId,
            ]
          );

          await recordAudit(tx, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'VOICE_AI_PROCESSED',
            resourceType: 'VOICE_ANAMNESIS_SESSION',
            resourceId: session.id,
            outcome: 'ALLOWED',
            details: {
              provider: result.provider,
              transcriptionModel: result.transcriptionModel,
              structuringModel: result.structuringModel,
              uncertainCount: result.uncertainExcerpts.length,
              specialtyName: session.specialty_name,
            },
          });
        });

        const updated = await db.queryOne<VoiceSessionRow>(
          'SELECT * FROM clinical_voice_sessions WHERE id = ?',
          [session.id]
        );
        return res.json({
          session: toSessionDto(updated!),
          message: 'Transcrição e estruturação concluídas. Realize a revisão clínica obrigatória antes de inserir no prontuário.',
        });
      } catch (err: unknown) {
        const failIso = nowFn().toISOString();
        const reason =
          err instanceof Error
            ? err.message
            : 'Falha ao processar transcrição inteligente. Utilize a tentativa novamente ou a documentação manual.';
        const errCode = err instanceof VoiceAiProcessingError ? err.code : 'AI_PROCESSING_FAILED';

        history.push({
          timestamp: failIso,
          stage: 'AI_PROCESSING_FAILED',
          status: 'ERROR',
          message: reason,
        });

        await withTransaction(db, async (tx) => {
          await tx.execute(
            `UPDATE clinical_voice_sessions
             SET status = ?, failure_reason = ?, processing_history_json = ?, updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [VoiceSessionStatus.FAILED, reason, JSON.stringify(history), failIso, session.id, tenantId]
          );

          await recordAudit(tx, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'VOICE_AI_FAILED',
            resourceType: 'VOICE_ANAMNESIS_SESSION',
            resourceId: session.id,
            outcome: 'ERROR',
            details: { errorCode: errCode, reason },
          });
        });

        const updated = await db.queryOne<VoiceSessionRow>(
          'SELECT * FROM clinical_voice_sessions WHERE id = ?',
          [session.id]
        );
        return res.status(502).json({
          error: reason,
          code: errCode,
          session: updated ? toSessionDto(updated) : null,
        });
      }
    })
  );

  // =========================================================================
  // 6. LINK TEMPORÁRIO ASSINADO & STREAMING PRIVADO DO ÁUDIO
  // =========================================================================
  router.get(
    '/sessions/:sessionId/audio-link',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Acesso negado ao áudio de outro profissional.' });
      }
      if (!session.audio_storage_key || session.audio_deleted_at) {
        return res.status(410).json({ error: 'O áudio temporário desta sessão já foi excluído.' });
      }
      if (
        session.audio_retention_expires_at &&
        new Date(session.audio_retention_expires_at).getTime() <= nowFn().getTime()
      ) {
        await purgeExpiredVoiceAudioForTenant(db, storage, tenantId, nowFn(), {
          userId: auth.userId,
          role: auth.activeRole,
        });
        return res.status(410).json({ error: 'Prazo de retenção do áudio expirado; arquivo excluído.' });
      }

      const exp = nowFn().getTime() + 5 * 60_000;
      const token = signAudioAccessToken(
        {
          sessionId: session.id,
          tenantId,
          userId: auth.userId,
          exp,
        },
        signingSecret
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'VOICE_AUDIO_TEMP_LINK_ISSUED',
        resourceType: 'VOICE_ANAMNESIS_SESSION',
        resourceId: session.id,
        outcome: 'ALLOWED',
        details: { expiresAt: new Date(exp).toISOString() },
      });

      res.json({
        url: `/api/v1/clinical/voice/audio/${session.id}?token=${encodeURIComponent(token)}`,
        expiresAt: new Date(exp).toISOString(),
      });
    })
  );

  router.get(
    '/audio/:sessionId',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const rawToken = typeof req.query.token === 'string' ? req.query.token : '';
      const payload = rawToken ? verifyAudioAccessToken(rawToken, signingSecret) : null;

      if (!payload) {
        return res.status(401).json({ error: 'Token temporário de acesso ao áudio inválido ou ausente.' });
      }
      if (payload.exp <= nowFn().getTime()) {
        return res.status(401).json({ error: 'Link temporário de acesso ao áudio expirado.' });
      }
      if (
        payload.sessionId !== req.params.sessionId ||
        payload.tenantId !== tenantId ||
        payload.userId !== auth.userId
      ) {
        return res.status(403).json({ error: 'Token temporário não autorizado para este usuário ou clínica.' });
      }

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão de áudio não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Somente o profissional responsável pode reproduzir este áudio.' });
      }
      if (!session.audio_storage_key || !session.audio_iv || !session.audio_tag || session.audio_deleted_at) {
        return res.status(410).json({ error: 'Áudio já removido pela política de retenção.' });
      }

      const plainAudio = await storage.readDecrypted(session.audio_storage_key, session.audio_iv, session.audio_tag);

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'VOICE_AUDIO_STREAMED',
        resourceType: 'VOICE_ANAMNESIS_SESSION',
        resourceId: session.id,
        outcome: 'ALLOWED',
        details: { sizeBytes: plainAudio.length },
      });

      res.setHeader('Content-Type', session.audio_mime_type || 'audio/webm');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.send(plainAudio);
    })
  );

  // =========================================================================
  // 7. SALVAR RASCUNHO DE REVISÃO (Sem finalizar nem alterar prontuário oficial)
  // =========================================================================
  router.put(
    '/sessions/:sessionId/draft',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = updateVoiceDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados de rascunho da anamnese por voz inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão de voz não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Apenas o profissional autor pode editar o rascunho de revisão.' });
      }

      const nowIso = nowFn().toISOString();
      const nextStatus = d.status ?? session.status;
      const nextDuration = d.durationSeconds !== undefined ? d.durationSeconds : session.duration_seconds;
      const nextTranscript = d.editedTranscript !== undefined ? d.editedTranscript : session.edited_transcript;
      const nextStructuredJson =
        d.editedStructured !== undefined ? JSON.stringify(d.editedStructured) : session.edited_structured_json;
      const nextChecklistJson =
        d.reviewChecklist !== undefined ? JSON.stringify(d.reviewChecklist) : session.review_checklist_json;

      await db.execute(
        `UPDATE clinical_voice_sessions
         SET status = ?,
             duration_seconds = ?,
             edited_transcript = ?,
             edited_structured_json = ?,
             review_checklist_json = ?,
             updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [nextStatus, nextDuration, nextTranscript, nextStructuredJson, nextChecklistJson, nowIso, session.id, tenantId]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'VOICE_DRAFT_SAVED',
        resourceType: 'VOICE_ANAMNESIS_SESSION',
        resourceId: session.id,
        outcome: 'ALLOWED',
        details: { status: nextStatus, durationSeconds: nextDuration },
      });

      const updated = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ?',
        [session.id]
      );
      res.json({ session: toSessionDto(updated!), message: 'Rascunho de revisão salvo.' });
    })
  );

  // =========================================================================
  // 8. REVISÃO CLÍNICA OBRIGATÓRIA & INCORPORAÇÃO AO PRONTUÁRIO
  // =========================================================================
  router.post(
    '/sessions/:sessionId/approve-and-insert',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;

      const parsed = approveVoiceReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error:
            parsed.error.issues[0]?.message ||
            'Todas as 5 etapas obrigatórias da revisão clínica devem ser confirmadas antes de inserir no prontuário.',
          code: 'VOICE_REVIEW_INCOMPLETE',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão de anamnese por voz não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Somente o profissional responsável pode aprovar e incorporar ao prontuário.' });
      }

      const owned = await loadOwnedRecord(session.clinical_record_id, tenantId, auth.professionalId!);
      if (owned.status !== 'OK') {
        return res.status(403).json({ error: 'Prontuário vinculado inacessível.' });
      }
      const rec = owned.row;

      if (rec.status === ClinicalRecordStatus.FINALIZED && d.insertMode !== 'CREATE_ADDENDUM') {
        return res.status(409).json({
          error:
            'Este prontuário já foi finalizado e está protegido contra edição direta. Utilize a incorporação como Adendo Formal.',
          code: 'CLINICAL_RECORD_FINALIZED',
        });
      }

      const reviewerUser = await db.queryOne<{ name: string }>('SELECT name FROM users WHERE id = ?', [auth.userId]);
      const reviewerName = reviewerUser?.name || rec.professional_name;
      const nowIso = nowFn().toISOString();

      const history = safeParseJson<VoiceProcessingLogEntry[]>(session.processing_history_json, []);
      history.push({
        timestamp: nowIso,
        stage: 'CLINICAL_REVIEW_APPROVED',
        status: 'SUCCESS',
        message: `Revisão clínica obrigatória aprovada por ${reviewerName} e incorporada ao prontuário (${rec.status === ClinicalRecordStatus.FINALIZED ? 'como adendo formal' : 'como rascunho editável'}).`,
      });

      const nextChief = d.editedStructured.chiefComplaint?.trim() || rec.chief_complaint || '';
      const nextAnamnesis = buildCombinedAnamnesisText(d.editedStructured, rec.anamnesis);
      const nextAssessment = rec.assessment || '';
      const nextEvolution = rec.clinical_evolution || '';
      const nextConduct =
        d.editedStructured.professionalObservationsAndPlan?.trim()
          ? rec.conduct_plan && rec.conduct_plan.trim() && !rec.conduct_plan.includes(d.editedStructured.professionalObservationsAndPlan.trim())
            ? `${rec.conduct_plan.trim()}\n\n${d.editedStructured.professionalObservationsAndPlan.trim()}`
            : d.editedStructured.professionalObservationsAndPlan.trim()
          : rec.conduct_plan || '';

      const existingSpec = safeParseJson<Record<string, unknown>>(rec.specialty_data_json, {});
      const incomingSpec = d.editedStructured.specialtyFields || {};
      const mergedSpec: Record<string, unknown> = { ...existingSpec };
      for (const [k, v] of Object.entries(incomingSpec)) {
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          mergedSpec[k] = v;
        }
      }

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_voice_sessions
           SET status = ?,
               edited_transcript = ?,
               edited_structured_json = ?,
               review_checklist_json = ?,
               reviewed_by_user_id = ?,
               reviewed_by_name = ?,
               reviewed_at = ?,
               inserted_into_record_at = ?,
               processing_history_json = ?,
               updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            VoiceSessionStatus.INSERTED,
            d.editedTranscript,
            JSON.stringify(d.editedStructured),
            JSON.stringify(d.reviewChecklist),
            auth.userId,
            reviewerName,
            nowIso,
            nowIso,
            JSON.stringify(history),
            nowIso,
            session.id,
            tenantId,
          ]
        );

        if (rec.status === ClinicalRecordStatus.DRAFT) {
          const nextVersion = Number(rec.version) + 1;
          await tx.execute(
            `UPDATE clinical_records
             SET chief_complaint = ?,
                 anamnesis = ?,
                 assessment = ?,
                 clinical_evolution = ?,
                 conduct_plan = ?,
                 specialty_data_json = ?,
                 version = ?,
                 last_autosaved_at = ?,
                 updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              nextChief,
              nextAnamnesis,
              nextAssessment,
              nextEvolution,
              nextConduct,
              JSON.stringify(mergedSpec),
              nextVersion,
              nowIso,
              nowIso,
              rec.id,
              tenantId,
            ]
          );

          await tx.execute(
            `INSERT INTO clinical_record_versions (
               id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
               changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
             ) VALUES (?, ?, ?, ?, 'UPDATED', ?, ?, ?, ?, ?, ?)`,
            [
              `ver-${crypto.randomUUID().slice(0, 8)}`,
              tenantId,
              rec.id,
              nextVersion,
              JSON.stringify({
                status: ClinicalRecordStatus.DRAFT,
                chiefComplaint: nextChief,
                anamnesis: nextAnamnesis,
                assessment: nextAssessment,
                clinicalEvolution: nextEvolution,
                conductPlan: nextConduct,
                specialtyData: mergedSpec,
                voiceSessionId: session.id,
              }),
              auth.userId,
              reviewerName,
              auth.activeRole,
              `Anamnese por voz revisada e incorporada ao rascunho por ${reviewerName}`,
              nowIso,
            ]
          );
        } else {
          const addendumId = `add-${crypto.randomUUID().slice(0, 8)}`;
          const addendumReason = d.addendumReason?.trim() || 'Complemento por anamnese por voz revisada';
          const addendumBody = [
            nextChief ? `Queixa principal: ${nextChief}` : '',
            nextAnamnesis,
            nextConduct ? `Observações e plano: ${nextConduct}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');

          await tx.execute(
            `INSERT INTO clinical_record_addenda (
               id, tenant_id, clinical_record_id, author_professional_id, author_user_id, author_name, reason, content, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [addendumId, tenantId, rec.id, auth.professionalId!, auth.userId, reviewerName, addendumReason, addendumBody, nowIso]
          );

          const nextVersion = Number(rec.version) + 1;
          await tx.execute('UPDATE clinical_records SET version = ?, updated_at = ? WHERE id = ? AND tenant_id = ?', [
            nextVersion,
            nowIso,
            rec.id,
            tenantId,
          ]);

          await tx.execute(
            `INSERT INTO clinical_record_versions (
               id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
               changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
             ) VALUES (?, ?, ?, ?, 'ADDENDUM_ADDED', ?, ?, ?, ?, ?, ?)`,
            [
              `ver-${crypto.randomUUID().slice(0, 8)}`,
              tenantId,
              rec.id,
              nextVersion,
              JSON.stringify({ addendumId, reason: addendumReason, voiceSessionId: session.id }),
              auth.userId,
              reviewerName,
              auth.activeRole,
              `Adendo formal incorporado após revisão de anamnese por voz: ${addendumReason}`,
              nowIso,
            ]
          );
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_REVIEW_APPROVED_AND_INSERTED',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: session.id,
          outcome: 'ALLOWED',
          details: {
            clinicalRecordId: rec.id,
            recordStatusAfter: rec.status,
            reviewedByName: reviewerName,
            reviewedAt: nowIso,
          },
        });
      });

      const updated = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ?',
        [session.id]
      );

      res.json({
        session: toSessionDto(updated!),
        clinicalRecordStatus: rec.status,
        message:
          rec.status === ClinicalRecordStatus.FINALIZED
            ? 'Revisão confirmada e incorporada ao prontuário como adendo formal.'
            : 'Revisão clínica confirmada e conteúdo inserido no rascunho do prontuário (finalize o atendimento quando concluir).',
      });
    })
  );

  // =========================================================================
  // 9. RETENÇÃO DE ÁUDIO: EXCLUSÃO MANUAL E EXPURGO DE ÁUDIOS EXPIRADOS
  // =========================================================================
  router.delete(
    '/sessions/:sessionId/audio',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;

      const session = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ? AND tenant_id = ?',
        [req.params.sessionId, tenantId]
      );
      if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
      if (session.professional_id !== auth.professionalId) {
        return res.status(403).json({ error: 'Somente o profissional autor pode excluir o áudio.' });
      }

      if (session.audio_storage_key && !session.audio_deleted_at) {
        await storage.deleteEncrypted(session.audio_storage_key);
      }

      const nowIso = nowFn().toISOString();
      const history = safeParseJson<VoiceProcessingLogEntry[]>(session.processing_history_json, []);
      history.push({
        timestamp: nowIso,
        stage: 'AUDIO_MANUALLY_DELETED',
        status: 'INFO',
        message: 'Áudio temporário excluído do armazenamento privado mantendo trilha de auditoria e textos revisados.',
      });

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_voice_sessions
           SET audio_storage_key = NULL,
               audio_iv = NULL,
               audio_tag = NULL,
               audio_deleted_at = ?,
               status = ?,
               processing_history_json = ?,
               updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            nowIso,
            session.status === VoiceSessionStatus.UPLOADED || session.status === VoiceSessionStatus.FAILED
              ? VoiceSessionStatus.AUDIO_DELETED
              : session.status,
            JSON.stringify(history),
            nowIso,
            session.id,
            tenantId,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'VOICE_AUDIO_DELETED',
          resourceType: 'VOICE_ANAMNESIS_SESSION',
          resourceId: session.id,
          outcome: 'ALLOWED',
          details: { clinicalRecordId: session.clinical_record_id, deletedAt: nowIso },
        });
      });

      const updated = await db.queryOne<VoiceSessionRow>(
        'SELECT * FROM clinical_voice_sessions WHERE id = ?',
        [session.id]
      );
      res.json({ session: toSessionDto(updated!), message: 'Áudio temporário excluído com segurança.' });
    })
  );

  router.post(
    '/retention/purge-expired',
    requirePermission(db, 'clinical:voice:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireVoiceProfessionalAccess(req, res);
      if (!access) return;

      const auth = req.auth!;
      const result = await purgeExpiredVoiceAudioForTenant(db, storage, auth.tenantId!, nowFn(), {
        userId: auth.userId,
        role: auth.activeRole,
      });
      res.json(result);
    })
  );

  return router;
}
