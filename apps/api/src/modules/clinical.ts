import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import type { PrivateFileStorage } from '../lib/storage.ts';
import { recordAudit } from '../lib/audit.ts';
import { createNotification } from '../lib/notifications.ts';
import {
  asyncRoute,
  authenticateSession,
  checkProfessionalScheduleAccess,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  AppointmentStatus,
  ClinicalRecordStatus,
  ClinicalShareCategory,
  ClinicalShareStatus,
  createClinicalAddendumSchema,
  createClinicalShareSchema,
  finalizeClinicalRecordSchema,
  FinancialEntryStatus,
  revokeClinicalShareSchema,
  saveClinicalRecordSchema,
  uploadClinicalAttachmentSchema,
  upsertSpecialtyTemplateSchema,
  UserRole,
  type SpecialtyFieldDefinition,
} from '../../../../packages/shared/src/index.ts';

interface ClinicalRecordRow {
  id: string;
  tenant_id: string;
  patient_id: string;
  patient_name: string;
  appointment_id: string | null;
  professional_id: string;
  professional_name: string;
  council_type: string | null;
  council_number: string | null;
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
  finalized_at: string | null;
  finalized_by_user_id: string | null;
  last_autosaved_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ShareAccessRow {
  id: string;
  info_category: ClinicalShareCategory;
  purpose: string;
  valid_until: string;
  authorized_by_name: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function requireClinicalScheduleOrExtraordinary(
  db: AppDatabase,
  req: AuthedRequest,
  res: import('express').Response
) {
  const auth = req.auth!;
  if (!auth.tenantId) {
    res.status(403).json({ error: 'Operação clínica restrita à clínica.' });
    return null;
  }
  if (auth.activeRole !== UserRole.PROFESSIONAL || !auth.professionalId) {
    await recordAudit(db, {
      tenantId: auth.tenantId,
      actorUserId: auth.userId,
      actorRole: auth.activeRole,
      action: 'CLINICAL_ROLE_REQUIRED_DENIED',
      resourceType: 'CLINICAL_RECORD',
      outcome: 'DENIED',
      ipAddress: req.ip,
      details: { path: req.path },
    });
    res.status(403).json({
      error: 'Acesso clínico restrito a profissionais de saúde habilitados.',
      code: 'CLINICAL_ROLE_REQUIRED',
    });
    return null;
  }

  const access = await checkProfessionalScheduleAccess(db, auth.userId, auth.tenantId);
  if (!access.allowed) {
    await recordAudit(db, {
      tenantId: auth.tenantId,
      actorUserId: auth.userId,
      actorRole: auth.activeRole,
      action: 'CLINICAL_ACCESS_BLOCKED_OUTSIDE_HOURS',
      resourceType: 'CLINICAL_ACCESS',
      outcome: 'DENIED',
      ipAddress: req.ip,
      details: { reason: access.reason, path: req.path },
    });
    res.status(403).json({
      error:
        access.reason === 'NOT_VERIFIED'
          ? 'Seu registro profissional ainda aguarda verificação administrativa.'
          : 'Acesso clínico bloqueado fora do horário de trabalho. Solicite acesso extraordinário por token.',
      code: access.reason,
      workWindowToday: access.workWindowToday ?? null,
    });
    return null;
  }

  return access;
}

function getAllowedCategoriesFromShares(shares: ShareAccessRow[]): Set<ClinicalShareCategory> {
  const set = new Set<ClinicalShareCategory>();
  for (const s of shares) {
    set.add(s.info_category);
  }
  return set;
}

function filterRecordByCategories(
  row: ClinicalRecordRow,
  isOwnRecord: boolean,
  allowedCategories: Set<ClinicalShareCategory>,
  primaryShare: ShareAccessRow | null,
  templateFields: SpecialtyFieldDefinition[]
) {
  const hasAll = isOwnRecord || allowedCategories.has(ClinicalShareCategory.ALL);
  const canAnamnesis = hasAll || allowedCategories.has(ClinicalShareCategory.ANAMNESIS);
  const canAssessment = hasAll || allowedCategories.has(ClinicalShareCategory.ASSESSMENT);
  const canEvolution = hasAll || allowedCategories.has(ClinicalShareCategory.EVOLUTION);
  const canConduct = hasAll || allowedCategories.has(ClinicalShareCategory.CONDUCT_PLAN);

  const rawSpec = safeParseJson<Record<string, unknown>>(row.specialty_data_json, {});
  const filteredSpec: Record<string, unknown> = {};
  if (hasAll) {
    Object.assign(filteredSpec, rawSpec);
  } else {
    const fieldSectionMap = new Map(templateFields.map((f) => [f.key, f.section || 'ASSESSMENT']));
    for (const [k, v] of Object.entries(rawSpec)) {
      const sec = fieldSectionMap.get(k) || 'ASSESSMENT';
      if (
        (sec === 'ANAMNESIS' && canAnamnesis) ||
        (sec === 'ASSESSMENT' && canAssessment) ||
        (sec === 'EVOLUTION' && canEvolution) ||
        (sec === 'CONDUCT' && canConduct)
      ) {
        filteredSpec[k] = v;
      }
    }
  }

  return {
    id: row.id,
    tenantId: row.tenant_id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    appointmentId: row.appointment_id,
    professionalId: row.professional_id,
    professionalName: row.professional_name,
    councilType: row.council_type,
    councilNumber: row.council_number,
    specialtyName: row.specialty_name,
    templateId: row.template_id,
    status: row.status,
    chiefComplaint: canAnamnesis ? row.chief_complaint : null,
    anamnesis: canAnamnesis ? row.anamnesis : null,
    assessment: canAssessment ? row.assessment : null,
    clinicalEvolution: canEvolution ? row.clinical_evolution : null,
    conductPlan: canConduct ? row.conduct_plan : null,
    specialtyData: filteredSpec,
    version: Number(row.version),
    finalizedAt: row.finalized_at,
    lastAutosavedAt: row.last_autosaved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isOwnRecord,
    shareAccess: isOwnRecord || !primaryShare
      ? null
      : {
          shareId: primaryShare.id,
          infoCategory: primaryShare.info_category,
          purpose: primaryShare.purpose,
          validUntil: primaryShare.valid_until,
          authorizedByName: primaryShare.authorized_by_name,
        },
  };
}

export function createClinicalRouter(db: AppDatabase, storage: PrivateFileStorage): Router {
  const router = Router();
  router.use(authenticateSession(db));

  // =========================================================================
  // 1. MODELOS DE PRONTUÁRIO POR ESPECIALIDADE (Gestão estrutural sem sigilo clínico)
  // =========================================================================
  router.get(
    '/templates',
    requirePermission(db, 'clinical:templates:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const rows = await db.queryAll<{
        id: string;
        tenant_id: string;
        specialty_name: string;
        title: string;
        description: string | null;
        fields_json: string;
        is_system_default: number;
        active: number;
        updated_at: string;
      }>(
        `SELECT id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, updated_at
         FROM clinical_specialty_templates
         WHERE tenant_id = ?
         ORDER BY is_system_default DESC, specialty_name ASC`,
        [tenantId]
      );

      res.json({
        templates: rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          specialtyName: r.specialty_name,
          title: r.title,
          description: r.description,
          fields: safeParseJson<SpecialtyFieldDefinition[]>(r.fields_json, []),
          isSystemDefault: Boolean(r.is_system_default),
          active: Boolean(r.active),
          updatedAt: r.updated_at,
        })),
      });
    })
  );

  router.post(
    '/templates',
    requirePermission(db, 'clinical:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = upsertSpecialtyTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados do modelo por especialidade inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;
      const specialtyName = d.specialtyName.trim();
      const nowIso = new Date().toISOString();

      const existing = await db.queryOne<{ id: string }>(
        'SELECT id FROM clinical_specialty_templates WHERE tenant_id = ? AND LOWER(specialty_name) = LOWER(?)',
        [tenantId, specialtyName]
      );

      let templateId: string;
      if (existing) {
        templateId = existing.id;
        await db.execute(
          `UPDATE clinical_specialty_templates
           SET specialty_name = ?, title = ?, description = ?, fields_json = ?, active = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [specialtyName, d.title.trim(), d.description?.trim() || null, JSON.stringify(d.fields), d.active ? 1 : 0, nowIso, templateId, tenantId]
        );
      } else {
        templateId = `tpl-${crypto.randomUUID().slice(0, 8)}`;
        await db.execute(
          `INSERT INTO clinical_specialty_templates (
             id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, created_by, updated_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
          [
            templateId,
            tenantId,
            specialtyName,
            d.title.trim(),
            d.description?.trim() || null,
            JSON.stringify(d.fields),
            d.active ? 1 : 0,
            auth.userId,
            nowIso,
            nowIso,
          ]
        );
      }

      // Garante que a especialidade conste na lista de especialidades configuráveis da clínica
      const specExists = await db.queryOne(
        'SELECT id FROM specialties WHERE tenant_id = ? AND LOWER(name) = LOWER(?)',
        [tenantId, specialtyName]
      );
      if (!specExists) {
        await db.execute('INSERT INTO specialties (id, tenant_id, name, active) VALUES (?, ?, ?, 1)', [
          `spec-${crypto.randomUUID().slice(0, 8)}`,
          tenantId,
          specialtyName,
        ]);
      }

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINICAL_TEMPLATE_SAVED',
        resourceType: 'CLINICAL_TEMPLATE',
        resourceId: templateId,
        outcome: 'ALLOWED',
        details: { specialtyName, fieldCount: d.fields.length, updated: Boolean(existing) },
      });

      res.status(existing ? 200 : 201).json({
        id: templateId,
        message: existing ? 'Modelo da especialidade atualizado com sucesso.' : 'Modelo da especialidade criado com sucesso.',
      });
    })
  );

  // =========================================================================
  // 2. PAINEL CLÍNICO & FILA DE ATENDIMENTOS (Somente Profissional em expediente/token)
  // =========================================================================
  router.get(
    '/dashboard',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;
      const nowIso = new Date().toISOString();
      const todayYmd = nowIso.slice(0, 10);

      const prof = await db.queryOne<{
        id: string;
        full_name: string;
        specialty: string;
        council_type: string;
        council_number: string;
        council_uf: string;
      }>('SELECT id, full_name, specialty, council_type, council_number, council_uf FROM professionals WHERE id = ?', [profId]);

      const queueRows = await db.queryAll<Record<string, unknown>>(
        `SELECT a.id, a.unit_id AS "unitId", u.name AS "unitName", a.room_id AS "roomId", r.name AS "roomName",
                a.patient_id AS "patientId", pt.full_name AS "patientName", pt.social_name AS "patientSocialName",
                pt.birth_date AS "patientBirthDate", pt.phone AS "patientPhone",
                a.service_id AS "serviceId", s.name AS "serviceName", s.duration_minutes AS "durationMinutes",
                a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc", a.status,
                a.check_in_at AS "checkInAt", a.queue_order AS "queueOrder",
                a.started_at AS "startedAt", a.finished_at AS "finishedAt",
                cr.id AS "clinicalRecordId", cr.status AS "clinicalRecordStatus", cr.version AS "clinicalRecordVersion"
         FROM appointments a
         JOIN clinic_units u ON u.id = a.unit_id
         LEFT JOIN clinic_rooms r ON r.id = a.room_id
         JOIN patients pt ON pt.id = a.patient_id
         JOIN services s ON s.id = a.service_id
         LEFT JOIN clinical_records cr ON cr.appointment_id = a.id AND cr.tenant_id = a.tenant_id
         WHERE a.tenant_id = ? AND a.professional_id = ?
         ORDER BY
           CASE a.status
             WHEN 'IN_PROGRESS' THEN 0
             WHEN 'CHECKED_IN' THEN 1
             WHEN 'CONFIRMED' THEN 2
             WHEN 'SCHEDULED' THEN 3
             WHEN 'COMPLETED' THEN 4
             ELSE 5
           END,
           a.start_at_utc ASC`,
        [tenantId, profId]
      );

      const countsRow = await db.queryOne<{
        draftCount: number;
        finalizedCount: number;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END), 0) AS "draftCount",
           COALESCE(SUM(CASE WHEN status = 'FINALIZED' THEN 1 ELSE 0 END), 0) AS "finalizedCount"
         FROM clinical_records
         WHERE tenant_id = ? AND professional_id = ?`,
        [tenantId, profId]
      );

      const sharesReceivedRow = await db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM clinical_shares
         WHERE tenant_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?`,
        [tenantId, profId, nowIso]
      );
      const sharesGrantedRow = await db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM clinical_shares
         WHERE tenant_id = ? AND source_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?`,
        [tenantId, profId, nowIso]
      );

      const waitingQueue = queueRows.filter((q) => q.status === AppointmentStatus.CHECKED_IN).length;
      const inProgressCount = queueRows.filter((q) => q.status === AppointmentStatus.IN_PROGRESS).length;
      const completedToday = queueRows.filter(
        (q) => q.status === AppointmentStatus.COMPLETED && String(q.startAtUtc || '').slice(0, 10) === todayYmd
      ).length;

      res.json({
        accessMode: access.reason,
        extraordinarySession: access.extraordinarySession ?? null,
        workWindowToday: access.workWindowToday ?? null,
        professional: prof
          ? {
              id: prof.id,
              fullName: prof.full_name,
              specialty: prof.specialty,
              councilType: prof.council_type,
              councilNumber: prof.council_number,
              councilUf: prof.council_uf,
            }
          : null,
        metrics: {
          waitingQueue,
          inProgressCount,
          completedToday,
          draftCount: Number(countsRow?.draftCount ?? 0),
          finalizedCount: Number(countsRow?.finalizedCount ?? 0),
          activeSharesReceived: Number(sharesReceivedRow?.cnt ?? 0),
          activeSharesGranted: Number(sharesGrantedRow?.cnt ?? 0),
        },
        queue: queueRows,
      });
    })
  );

  router.get(
    '/queue',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      const conditions = ['a.tenant_id = ?', 'a.professional_id = ?'];
      const params: SqlParam[] = [tenantId, auth.professionalId!];
      if (status) {
        conditions.push('a.status = ?');
        params.push(status);
      }

      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT a.id, a.unit_id AS "unitId", u.name AS "unitName", a.room_id AS "roomId", r.name AS "roomName",
                a.patient_id AS "patientId", pt.full_name AS "patientName", pt.social_name AS "patientSocialName",
                pt.birth_date AS "patientBirthDate", pt.phone AS "patientPhone",
                a.service_id AS "serviceId", s.name AS "serviceName", s.duration_minutes AS "durationMinutes",
                a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc", a.status,
                a.check_in_at AS "checkInAt", a.queue_order AS "queueOrder",
                a.started_at AS "startedAt", a.finished_at AS "finishedAt",
                cr.id AS "clinicalRecordId", cr.status AS "clinicalRecordStatus"
         FROM appointments a
         JOIN clinic_units u ON u.id = a.unit_id
         LEFT JOIN clinic_rooms r ON r.id = a.room_id
         JOIN patients pt ON pt.id = a.patient_id
         JOIN services s ON s.id = a.service_id
         LEFT JOIN clinical_records cr ON cr.appointment_id = a.id AND cr.tenant_id = a.tenant_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY a.start_at_utc DESC`,
        params
      );

      const filtered = q
        ? rows.filter(
            (r) =>
              String(r.patientName || '').toLowerCase().includes(q) ||
              String(r.serviceName || '').toLowerCase().includes(q) ||
              String(r.unitName || '').toLowerCase().includes(q)
          )
        : rows;

      res.json({
        accessMode: access.reason,
        queue: filtered,
      });
    })
  );

  // =========================================================================
  // 3. INICIAR ATENDIMENTO, SALVAR RASCUNHO (AUTOSAVE), FINALIZAR E ADENDO
  // =========================================================================
  router.post(
    '/appointments/:appointmentId/start',
    requirePermission(db, 'clinical:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const appt = await db.queryOne<{
        id: string;
        tenant_id: string;
        professional_id: string;
        patient_id: string;
        service_id: string;
        status: string;
        started_at: string | null;
        start_at_utc: string;
        end_at_utc: string;
      }>('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', [req.params.appointmentId, tenantId]);

      if (!appt) {
        return res.status(404).json({ error: 'Agendamento não encontrado nesta clínica.' });
      }

      if (appt.professional_id !== profId) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_APPOINTMENT_FORBIDDEN',
          resourceType: 'APPOINTMENT',
          resourceId: appt.id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({ error: 'Este atendimento pertence a outro profissional.' });
      }

      if ([AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW].includes(appt.status as never)) {
        return res.status(400).json({ error: 'Não é possível iniciar atendimento para consulta cancelada ou com falta.' });
      }

      const prof = await db.queryOne<{
        id: string;
        full_name: string;
        specialty: string;
      }>('SELECT id, full_name, specialty FROM professionals WHERE id = ? AND tenant_id = ?', [profId, tenantId]);

      const service = await db.queryOne<{ specialty_name: string; name: string }>(
        'SELECT specialty_name, name FROM services WHERE id = ?',
        [appt.service_id]
      );
      const specialtyName = prof?.specialty || service?.specialty_name || 'Medicina';

      let template = await db.queryOne<{
        id: string;
        specialty_name: string;
        title: string;
        description: string | null;
        fields_json: string;
      }>(
        `SELECT id, specialty_name, title, description, fields_json
         FROM clinical_specialty_templates
         WHERE tenant_id = ? AND LOWER(specialty_name) = LOWER(?) AND active = 1
         LIMIT 1`,
        [tenantId, specialtyName]
      );
      if (!template) {
        template = await db.queryOne<{
          id: string;
          specialty_name: string;
          title: string;
          description: string | null;
          fields_json: string;
        }>(
          `SELECT id, specialty_name, title, description, fields_json
           FROM clinical_specialty_templates
           WHERE tenant_id = ? AND active = 1
           ORDER BY is_system_default DESC, specialty_name ASC
           LIMIT 1`,
          [tenantId]
        );
      }

      let existingRecord = await db.queryOne<{ id: string }>(
        'SELECT id FROM clinical_records WHERE tenant_id = ? AND appointment_id = ?',
        [tenantId, appt.id]
      );

      const nowIso = new Date().toISOString();
      let recordId = existingRecord?.id;

      await withTransaction(db, async (tx) => {
        if (
          [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED, AppointmentStatus.CHECKED_IN].includes(
            appt.status as never
          )
        ) {
          await tx.execute(
            `UPDATE appointments
             SET status = ?, started_at = COALESCE(started_at, ?)
             WHERE id = ? AND tenant_id = ?`,
            [AppointmentStatus.IN_PROGRESS, nowIso, appt.id, tenantId]
          );
        }

        if (!recordId) {
          recordId = `rec-${crypto.randomUUID().slice(0, 8)}`;
          await tx.execute(
            `INSERT INTO clinical_records (
               id, tenant_id, patient_id, appointment_id, professional_id, specialty_name, template_id, status,
               chief_complaint, anamnesis, assessment, clinical_evolution, conduct_plan, specialty_data_json,
               version, last_autosaved_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '', '{}', 1, ?, ?, ?)`,
            [
              recordId,
              tenantId,
              appt.patient_id,
              appt.id,
              profId,
              specialtyName,
              template?.id ?? null,
              ClinicalRecordStatus.DRAFT,
              nowIso,
              nowIso,
              nowIso,
            ]
          );

          await tx.execute(
            `INSERT INTO clinical_record_versions (
               id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
               changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
             ) VALUES (?, ?, ?, 1, 'CREATED', ?, ?, ?, ?, ?, ?)`,
            [
              `ver-${crypto.randomUUID().slice(0, 8)}`,
              tenantId,
              recordId,
              JSON.stringify({ status: ClinicalRecordStatus.DRAFT, specialtyName, specialtyData: {} }),
              auth.userId,
              prof?.full_name || 'Profissional',
              auth.activeRole,
              `Atendimento iniciado (${service?.name || 'Consulta'})`,
              nowIso,
            ]
          );

          await recordAudit(tx, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'CLINICAL_ENCOUNTER_STARTED',
            resourceType: 'CLINICAL_RECORD',
            resourceId: recordId,
            outcome: 'ALLOWED',
            details: {
              appointmentId: appt.id,
              patientId: appt.patient_id,
              accessMode: access.reason,
            },
          });
        }
      });

      res.status(existingRecord ? 200 : 201).json({
        recordId,
        appointmentId: appt.id,
        patientId: appt.patient_id,
        template: template
          ? {
              id: template.id,
              specialtyName: template.specialty_name,
              title: template.title,
              description: template.description,
              fields: safeParseJson<SpecialtyFieldDefinition[]>(template.fields_json, []),
            }
          : null,
        message: existingRecord ? 'Atendimento retomado.' : 'Atendimento iniciado com rascunho de prontuário criado.',
      });
    })
  );

  router.get(
    '/records/:recordId',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;
      const nowIso = new Date().toISOString();

      const row = await db.queryOne<ClinicalRecordRow>(
        `SELECT cr.*, pt.full_name AS patient_name, p.full_name AS professional_name,
                p.council_type, p.council_number
         FROM clinical_records cr
         JOIN patients pt ON pt.id = cr.patient_id
         JOIN professionals p ON p.id = cr.professional_id
         WHERE cr.id = ? AND cr.tenant_id = ?`,
        [req.params.recordId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Registro clínico não encontrado nesta clínica.' });

      const isOwnRecord = row.professional_id === profId;
      let shares: ShareAccessRow[] = [];
      if (!isOwnRecord) {
        shares = await db.queryAll<ShareAccessRow>(
          `SELECT id, info_category, purpose, valid_until, authorized_by_name
           FROM clinical_shares
           WHERE tenant_id = ? AND patient_id = ? AND source_professional_id = ? AND target_professional_id = ?
             AND status = 'ACTIVE' AND valid_until > ?
           ORDER BY created_at DESC`,
          [tenantId, row.patient_id, row.professional_id, profId, nowIso]
        );
        if (shares.length === 0) {
          await recordAudit(db, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'CLINICAL_RECORD_ACCESS_DENIED',
            resourceType: 'CLINICAL_RECORD',
            resourceId: row.id,
            outcome: 'DENIED',
            ipAddress: req.ip,
            details: { accessMode: access.reason, reason: 'NO_ACTIVE_SHARE' },
          });
          return res.status(403).json({
            error: 'Sigilo clínico: você não possui autorização ou compartilhamento válido para acessar este registro.',
            code: 'CLINICAL_CONFIDENTIALITY_DENIED',
          });
        }
      }

      const templateRow = row.template_id
        ? await db.queryOne<{ id: string; specialty_name: string; title: string; description: string | null; fields_json: string }>(
            'SELECT id, specialty_name, title, description, fields_json FROM clinical_specialty_templates WHERE id = ?',
            [row.template_id]
          )
        : await db.queryOne<{ id: string; specialty_name: string; title: string; description: string | null; fields_json: string }>(
            'SELECT id, specialty_name, title, description, fields_json FROM clinical_specialty_templates WHERE tenant_id = ? AND LOWER(specialty_name) = LOWER(?) LIMIT 1',
            [tenantId, row.specialty_name]
          );

      const templateFields = templateRow ? safeParseJson<SpecialtyFieldDefinition[]>(templateRow.fields_json, []) : [];
      const allowedCategories = getAllowedCategoriesFromShares(shares);
      const recordDto = filterRecordByCategories(row, isOwnRecord, allowedCategories, shares[0] ?? null, templateFields);

      const patient = await db.queryOne<Record<string, unknown>>(
        `SELECT id, full_name AS "fullName", social_name AS "socialName", birth_date AS "birthDate",
                cpf_masked AS "cpfMasked", phone, email, emergency_contact AS "emergencyContact",
                legal_guardian AS "legalGuardian", insurance_info AS "insuranceInfo"
         FROM patients WHERE id = ? AND tenant_id = ?`,
        [row.patient_id, tenantId]
      );

      const addenda = await db.queryAll<Record<string, unknown>>(
        `SELECT id, clinical_record_id AS "clinicalRecordId", author_professional_id AS "authorProfessionalId",
                author_name AS "authorName", reason, content, created_at AS "createdAt"
         FROM clinical_record_addenda
         WHERE clinical_record_id = ? AND tenant_id = ?
         ORDER BY created_at ASC`,
        [row.id, tenantId]
      );

      const versions = isOwnRecord
        ? await db.queryAll<Record<string, unknown>>(
            `SELECT id, clinical_record_id AS "clinicalRecordId", version, change_type AS "changeType",
                    snapshot_json AS "snapshotJson", changed_by_user_id AS "changedByUserId",
                    changed_by_name AS "changedByName", changed_by_role AS "changedByRole",
                    change_summary AS "changeSummary", created_at AS "createdAt"
             FROM clinical_record_versions
             WHERE clinical_record_id = ? AND tenant_id = ?
             ORDER BY version DESC, created_at DESC`,
            [row.id, tenantId]
          )
        : [];

      const canReadAttachments =
        isOwnRecord ||
        allowedCategories.has(ClinicalShareCategory.ALL) ||
        allowedCategories.has(ClinicalShareCategory.ATTACHMENTS);

      const attachments = canReadAttachments
        ? await db.queryAll<Record<string, unknown>>(
            `SELECT d.id, d.patient_id AS "patientId", d.clinical_record_id AS "clinicalRecordId",
                    d.appointment_id AS "appointmentId", d.title, d.category, d.mime_type AS "mimeType",
                    d.size_bytes AS "sizeBytes", d.released_to_patient AS "releasedToPatient",
                    COALESCE(d.clinical_confidential, 0) AS "clinicalConfidential",
                    u.name AS "uploadedByName", d.created_at AS "createdAt"
             FROM documents d
             LEFT JOIN users u ON u.id = d.uploaded_by_user_id
             WHERE d.tenant_id = ? AND d.clinical_record_id = ?
             ORDER BY d.created_at DESC`,
            [tenantId, row.id]
          )
        : [];

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: isOwnRecord ? 'CLINICAL_RECORD_VIEWED' : 'CLINICAL_SHARED_RECORD_VIEWED',
        resourceType: 'CLINICAL_RECORD',
        resourceId: row.id,
        outcome: 'ALLOWED',
        details: { isOwnRecord, shareId: shares[0]?.id || null, accessMode: access.reason },
      });

      res.json({
        record: {
          ...recordDto,
          addenda,
          versions: versions.map((v) => ({
            ...v,
            snapshot: safeParseJson<Record<string, unknown>>(String(v.snapshotJson || '{}'), {}),
          })),
          attachments: attachments.map((a) => ({
            ...a,
            releasedToPatient: Boolean(a.releasedToPatient),
            clinicalConfidential: Boolean(a.clinicalConfidential),
          })),
        },
        patient,
        template: templateRow
          ? {
              id: templateRow.id,
              specialtyName: templateRow.specialty_name,
              title: templateRow.title,
              description: templateRow.description,
              fields: templateFields,
            }
          : null,
      });
    })
  );

  router.put(
    '/records/:recordId',
    requirePermission(db, 'clinical:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = saveClinicalRecordSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do prontuário inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      const row = await db.queryOne<ClinicalRecordRow>(
        `SELECT cr.*, pt.full_name AS patient_name, p.full_name AS professional_name, p.council_type, p.council_number
         FROM clinical_records cr
         JOIN patients pt ON pt.id = cr.patient_id
         JOIN professionals p ON p.id = cr.professional_id
         WHERE cr.id = ? AND cr.tenant_id = ?`,
        [req.params.recordId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Registro clínico não encontrado.' });

      if (row.professional_id !== profId) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_RECORD_EDIT_DENIED',
          resourceType: 'CLINICAL_RECORD',
          resourceId: row.id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({ error: 'Somente o profissional autor pode editar este rascunho.' });
      }

      if (row.status === ClinicalRecordStatus.FINALIZED) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_RECORD_EDIT_BLOCKED',
          resourceType: 'CLINICAL_RECORD',
          resourceId: row.id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(409).json({
          error: 'Registro clínico finalizado é imutável. Para retificar ou complementar, registre um adendo formal.',
          code: 'CLINICAL_RECORD_FINALIZED',
        });
      }

      const nextChief = d.chiefComplaint !== undefined ? d.chiefComplaint ?? '' : row.chief_complaint ?? '';
      const nextAnamnesis = d.anamnesis !== undefined ? d.anamnesis ?? '' : row.anamnesis ?? '';
      const nextAssessment = d.assessment !== undefined ? d.assessment ?? '' : row.assessment ?? '';
      const nextEvolution = d.clinicalEvolution !== undefined ? d.clinicalEvolution ?? '' : row.clinical_evolution ?? '';
      const nextConduct = d.conductPlan !== undefined ? d.conductPlan ?? '' : row.conduct_plan ?? '';
      const nextSpecialtyJson =
        d.specialtyData !== undefined ? JSON.stringify(d.specialtyData) : row.specialty_data_json;
      const nextTemplateId = d.templateId !== undefined ? d.templateId : row.template_id;

      const changed =
        nextChief !== (row.chief_complaint ?? '') ||
        nextAnamnesis !== (row.anamnesis ?? '') ||
        nextAssessment !== (row.assessment ?? '') ||
        nextEvolution !== (row.clinical_evolution ?? '') ||
        nextConduct !== (row.conduct_plan ?? '') ||
        nextSpecialtyJson !== row.specialty_data_json;

      const nowIso = new Date().toISOString();
      const nextVersion = changed ? Number(row.version) + 1 : Number(row.version);

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_records
           SET chief_complaint = ?, anamnesis = ?, assessment = ?, clinical_evolution = ?, conduct_plan = ?,
               specialty_data_json = ?, template_id = ?, version = ?, last_autosaved_at = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            nextChief,
            nextAnamnesis,
            nextAssessment,
            nextEvolution,
            nextConduct,
            nextSpecialtyJson,
            nextTemplateId,
            nextVersion,
            nowIso,
            nowIso,
            row.id,
            tenantId,
          ]
        );

        if (changed) {
          await tx.execute(
            `INSERT INTO clinical_record_versions (
               id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
               changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `ver-${crypto.randomUUID().slice(0, 8)}`,
              tenantId,
              row.id,
              nextVersion,
              d.isAutosave ? 'AUTOSAVE' : 'UPDATED',
              JSON.stringify({
                status: ClinicalRecordStatus.DRAFT,
                chiefComplaint: nextChief,
                anamnesis: nextAnamnesis,
                assessment: nextAssessment,
                clinicalEvolution: nextEvolution,
                conductPlan: nextConduct,
                specialtyData: safeParseJson(nextSpecialtyJson, {}),
              }),
              auth.userId,
              row.professional_name,
              auth.activeRole,
              d.isAutosave ? 'Rascunho salvo automaticamente' : 'Rascunho clínico atualizado',
              nowIso,
            ]
          );

          await recordAudit(tx, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'CLINICAL_RECORD_SAVED',
            resourceType: 'CLINICAL_RECORD',
            resourceId: row.id,
            outcome: 'ALLOWED',
            details: { version: nextVersion, isAutosave: Boolean(d.isAutosave) },
          });
        }
      });

      res.json({
        id: row.id,
        version: nextVersion,
        lastAutosavedAt: nowIso,
        status: ClinicalRecordStatus.DRAFT,
        message: d.isAutosave ? 'Rascunho automático salvo.' : 'Rascunho clínico salvo.',
      });
    })
  );

  router.post(
    '/records/:recordId/finalize',
    requirePermission(db, 'clinical:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = finalizeClinicalRecordSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Confirmação explícita obrigatória para finalizar o atendimento.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;

      const row = await db.queryOne<ClinicalRecordRow>(
        `SELECT cr.*, pt.full_name AS patient_name, p.full_name AS professional_name, p.council_type, p.council_number
         FROM clinical_records cr
         JOIN patients pt ON pt.id = cr.patient_id
         JOIN professionals p ON p.id = cr.professional_id
         WHERE cr.id = ? AND cr.tenant_id = ?`,
        [req.params.recordId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Registro clínico não encontrado.' });

      if (row.professional_id !== profId) {
        return res.status(403).json({ error: 'Somente o profissional responsável pode finalizar este atendimento.' });
      }
      if (row.status === ClinicalRecordStatus.FINALIZED) {
        return res.status(409).json({ error: 'Este registro clínico já foi finalizado.' });
      }

      const finalChief = (d.chiefComplaint !== undefined ? d.chiefComplaint ?? '' : row.chief_complaint ?? '').trim();
      const finalAnamnesis = (d.anamnesis !== undefined ? d.anamnesis ?? '' : row.anamnesis ?? '').trim();
      const finalAssessment = (d.assessment !== undefined ? d.assessment ?? '' : row.assessment ?? '').trim();
      const finalEvolution = (d.clinicalEvolution !== undefined ? d.clinicalEvolution ?? '' : row.clinical_evolution ?? '').trim();
      const finalConduct = (d.conductPlan !== undefined ? d.conductPlan ?? '' : row.conduct_plan ?? '').trim();
      const finalSpecJson = d.specialtyData !== undefined ? JSON.stringify(d.specialtyData) : row.specialty_data_json;

      if (!finalChief && !finalEvolution && !finalAssessment) {
        return res.status(400).json({
          error: 'Preencha ao menos o motivo da consulta, avaliação ou evolução clínica antes de finalizar.',
        });
      }

      const nowIso = new Date().toISOString();
      const nextVersion = Number(row.version) + 1;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_records
           SET chief_complaint = ?, anamnesis = ?, assessment = ?, clinical_evolution = ?, conduct_plan = ?,
               specialty_data_json = ?, status = ?, version = ?, finalized_at = ?, finalized_by_user_id = ?,
               last_autosaved_at = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            finalChief,
            finalAnamnesis,
            finalAssessment,
            finalEvolution,
            finalConduct,
            finalSpecJson,
            ClinicalRecordStatus.FINALIZED,
            nextVersion,
            nowIso,
            auth.userId,
            nowIso,
            nowIso,
            row.id,
            tenantId,
          ]
        );

        await tx.execute(
          `INSERT INTO clinical_record_versions (
             id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
             changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
           ) VALUES (?, ?, ?, ?, 'FINALIZED', ?, ?, ?, ?, ?, ?)`,
          [
            `ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            row.id,
            nextVersion,
            JSON.stringify({
              status: ClinicalRecordStatus.FINALIZED,
              chiefComplaint: finalChief,
              anamnesis: finalAnamnesis,
              assessment: finalAssessment,
              clinicalEvolution: finalEvolution,
              conductPlan: finalConduct,
              specialtyData: safeParseJson(finalSpecJson, {}),
            }),
            auth.userId,
            row.professional_name,
            auth.activeRole,
            'Atendimento finalizado e prontuário bloqueado contra alterações diretas.',
            nowIso,
          ]
        );

        if (row.appointment_id) {
          await tx.execute(
            `UPDATE appointments
             SET status = ?, finished_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [AppointmentStatus.COMPLETED, nowIso, row.appointment_id, tenantId]
          );
          await tx.execute(
            `UPDATE financial_entries SET status = ? WHERE appointment_id = ? AND tenant_id = ? AND status = ?`,
            [FinancialEntryStatus.ELIGIBLE, row.appointment_id, tenantId, FinancialEntryStatus.PLANNED]
          );
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_RECORD_FINALIZED',
          resourceType: 'CLINICAL_RECORD',
          resourceId: row.id,
          outcome: 'ALLOWED',
          details: { appointmentId: row.appointment_id, version: nextVersion },
        });
      });

      res.json({
        id: row.id,
        status: ClinicalRecordStatus.FINALIZED,
        version: nextVersion,
        finalizedAt: nowIso,
        message: 'Atendimento finalizado e prontuário registrado com integridade.',
      });
    })
  );

  router.post(
    '/records/:recordId/addenda',
    requirePermission(db, 'clinical:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = createClinicalAddendumSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do adendo inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      const row = await db.queryOne<ClinicalRecordRow>(
        `SELECT cr.*, p.full_name AS professional_name
         FROM clinical_records cr
         JOIN professionals p ON p.id = cr.professional_id
         WHERE cr.id = ? AND cr.tenant_id = ?`,
        [req.params.recordId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Registro clínico não encontrado.' });

      if (row.professional_id !== profId) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_ADDENDUM_DENIED',
          resourceType: 'CLINICAL_RECORD',
          resourceId: row.id,
          outcome: 'DENIED',
        });
        return res.status(403).json({ error: 'Somente o profissional autor pode emitir adendo neste registro.' });
      }

      if (row.status !== ClinicalRecordStatus.FINALIZED) {
        return res.status(400).json({ error: 'Adendos aplicam-se somente a prontuários já finalizados.' });
      }

      const addendumId = `add-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const nextVersion = Number(row.version) + 1;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinical_record_addenda (
             id, tenant_id, clinical_record_id, author_professional_id, author_user_id, author_name, reason, content, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [addendumId, tenantId, row.id, profId, auth.userId, row.professional_name, d.reason.trim(), d.content.trim(), nowIso]
        );

        await tx.execute('UPDATE clinical_records SET version = ?, updated_at = ? WHERE id = ? AND tenant_id = ?', [
          nextVersion,
          nowIso,
          row.id,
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
            row.id,
            nextVersion,
            JSON.stringify({
              addendumId,
              reason: d.reason.trim(),
              content: d.content.trim(),
              originalStatus: ClinicalRecordStatus.FINALIZED,
            }),
            auth.userId,
            row.professional_name,
            auth.activeRole,
            `Retificação por adendo: ${d.reason.trim()}`,
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_ADDENDUM_CREATED',
          resourceType: 'CLINICAL_RECORD',
          resourceId: row.id,
          outcome: 'ALLOWED',
          details: { addendumId, reason: d.reason.trim(), version: nextVersion },
        });
      });

      res.status(201).json({
        id: addendumId,
        version: nextVersion,
        createdAt: nowIso,
        message: 'Adendo registrado sem alterar o conteúdo original.',
      });
    })
  );

  // =========================================================================
  // 4. PRONTUÁRIO & HISTÓRICO CLÍNICO DO PACIENTE (Com pesquisa, filtros e compartilhamentos)
  // =========================================================================
  router.get(
    '/patients/:patientId/chart',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;
      const patientId = req.params.patientId;
      const nowIso = new Date().toISOString();

      const patient = await db.queryOne<Record<string, unknown>>(
        `SELECT id, tenant_id AS "tenantId", full_name AS "fullName", social_name AS "socialName",
                birth_date AS "birthDate", cpf_masked AS "cpfMasked", phone, email,
                emergency_contact AS "emergencyContact", legal_guardian AS "legalGuardian",
                insurance_info AS "insuranceInfo"
         FROM patients
         WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL`,
        [patientId, tenantId]
      );
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      const hasApptLink = await db.queryOne<{ id: string }>(
        'SELECT id FROM appointments WHERE tenant_id = ? AND patient_id = ? AND professional_id = ? LIMIT 1',
        [tenantId, patientId, profId]
      );
      const activeShares = await db.queryAll<ShareAccessRow & { source_professional_id: string }>(
        `SELECT id, source_professional_id, info_category, purpose, valid_until, authorized_by_name
         FROM clinical_shares
         WHERE tenant_id = ? AND patient_id = ? AND target_professional_id = ?
           AND status = 'ACTIVE' AND valid_until > ?
         ORDER BY created_at DESC`,
        [tenantId, patientId, profId, nowIso]
      );

      if (!hasApptLink && activeShares.length === 0) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'PATIENT_CHART_ACCESS_DENIED',
          resourceType: 'PATIENT_CHART',
          resourceId: patientId,
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { accessMode: access.reason },
        });
        return res.status(403).json({
          error: 'Sigilo clínico: você só pode acessar prontuários de pacientes vinculados aos seus atendimentos ou compartilhados com você.',
          code: 'PATIENT_NOT_LINKED',
        });
      }

      const sharesBySource = new Map<string, ShareAccessRow[]>();
      for (const sh of activeShares) {
        const list = sharesBySource.get(sh.source_professional_id) || [];
        list.push(sh);
        sharesBySource.set(sh.source_professional_id, list);
      }

      const templates = await db.queryAll<{ id: string; specialty_name: string; fields_json: string }>(
        'SELECT id, specialty_name, fields_json FROM clinical_specialty_templates WHERE tenant_id = ?',
        [tenantId]
      );
      const fieldsByTemplateId = new Map<string, SpecialtyFieldDefinition[]>();
      const fieldsBySpecialty = new Map<string, SpecialtyFieldDefinition[]>();
      for (const t of templates) {
        const parsedFields = safeParseJson<SpecialtyFieldDefinition[]>(t.fields_json, []);
        fieldsByTemplateId.set(t.id, parsedFields);
        fieldsBySpecialty.set(t.specialty_name.toLowerCase(), parsedFields);
      }

      const allRecords = await db.queryAll<ClinicalRecordRow>(
        `SELECT cr.*, pt.full_name AS patient_name, p.full_name AS professional_name,
                p.council_type, p.council_number
         FROM clinical_records cr
         JOIN patients pt ON pt.id = cr.patient_id
         JOIN professionals p ON p.id = cr.professional_id
         WHERE cr.tenant_id = ? AND cr.patient_id = ?
         ORDER BY cr.created_at DESC`,
        [tenantId, patientId]
      );

      const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
      const specFilter = typeof req.query.specialty === 'string' ? req.query.specialty.trim().toLowerCase() : '';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const fromFilter = typeof req.query.from === 'string' ? req.query.from : '';
      const toFilter = typeof req.query.to === 'string' ? req.query.to : '';

      const authorizedRecords = [];
      for (const rec of allRecords) {
        const isOwn = rec.professional_id === profId;
        const sourceShares = sharesBySource.get(rec.professional_id) || [];
        if (!isOwn && sourceShares.length === 0) continue;

        const tplFields =
          (rec.template_id ? fieldsByTemplateId.get(rec.template_id) : undefined) ||
          fieldsBySpecialty.get(rec.specialty_name.toLowerCase()) ||
          [];
        const allowedCats = getAllowedCategoriesFromShares(sourceShares);
        const filtered = filterRecordByCategories(rec, isOwn, allowedCats, sourceShares[0] ?? null, tplFields);

        if (statusFilter && filtered.status !== statusFilter) continue;
        if (specFilter && !filtered.specialtyName.toLowerCase().includes(specFilter)) continue;
        if (fromFilter && filtered.createdAt.slice(0, 10) < fromFilter) continue;
        if (toFilter && filtered.createdAt.slice(0, 10) > toFilter) continue;

        const addenda = await db.queryAll<Record<string, unknown>>(
          `SELECT id, clinical_record_id AS "clinicalRecordId", author_professional_id AS "authorProfessionalId",
                  author_name AS "authorName", reason, content, created_at AS "createdAt"
           FROM clinical_record_addenda
           WHERE clinical_record_id = ? AND tenant_id = ?
           ORDER BY created_at ASC`,
          [rec.id, tenantId]
        );

        const versions = isOwn
          ? await db.queryAll<Record<string, unknown>>(
              `SELECT id, clinical_record_id AS "clinicalRecordId", version, change_type AS "changeType",
                      snapshot_json AS "snapshotJson", changed_by_user_id AS "changedByUserId",
                      changed_by_name AS "changedByName", changed_by_role AS "changedByRole",
                      change_summary AS "changeSummary", created_at AS "createdAt"
               FROM clinical_record_versions
               WHERE clinical_record_id = ? AND tenant_id = ?
               ORDER BY version DESC, created_at DESC`,
              [rec.id, tenantId]
            )
          : [];

        const canAtt =
          isOwn || allowedCats.has(ClinicalShareCategory.ALL) || allowedCats.has(ClinicalShareCategory.ATTACHMENTS);
        const attachments = canAtt
          ? await db.queryAll<Record<string, unknown>>(
              `SELECT d.id, d.patient_id AS "patientId", d.clinical_record_id AS "clinicalRecordId",
                      d.appointment_id AS "appointmentId", d.title, d.category, d.mime_type AS "mimeType",
                      d.size_bytes AS "sizeBytes", d.released_to_patient AS "releasedToPatient",
                      COALESCE(d.clinical_confidential, 0) AS "clinicalConfidential",
                      u.name AS "uploadedByName", d.created_at AS "createdAt"
               FROM documents d
               LEFT JOIN users u ON u.id = d.uploaded_by_user_id
               WHERE d.tenant_id = ? AND d.clinical_record_id = ?
               ORDER BY d.created_at DESC`,
              [tenantId, rec.id]
            )
          : [];

        if (q) {
          const hay = [
            filtered.specialtyName,
            filtered.professionalName,
            filtered.chiefComplaint,
            filtered.anamnesis,
            filtered.assessment,
            filtered.clinicalEvolution,
            filtered.conductPlan,
            JSON.stringify(filtered.specialtyData),
            ...addenda.map((a) => `${a.reason} ${a.content}`),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }

        authorizedRecords.push({
          ...filtered,
          addenda,
          versions: versions.map((v) => ({
            ...v,
            snapshot: safeParseJson<Record<string, unknown>>(String(v.snapshotJson || '{}'), {}),
          })),
          attachments: attachments.map((a) => ({
            ...a,
            releasedToPatient: Boolean(a.releasedToPatient),
            clinicalConfidential: Boolean(a.clinicalConfidential),
          })),
        });
      }

      const appointments = await db.queryAll(
        `SELECT a.id, a.start_at_utc AS "startAtUtc", a.status, a.professional_id AS "professionalId",
                p.full_name AS "professionalName", p.specialty, s.name AS "serviceName", u.name AS "unitName",
                cr.id AS "clinicalRecordId", cr.status AS "clinicalRecordStatus"
         FROM appointments a
         JOIN professionals p ON p.id = a.professional_id
         JOIN services s ON s.id = a.service_id
         JOIN clinic_units u ON u.id = a.unit_id
         LEFT JOIN clinical_records cr ON cr.appointment_id = a.id AND cr.tenant_id = a.tenant_id
         WHERE a.tenant_id = ? AND a.patient_id = ? AND a.professional_id = ?
         ORDER BY a.start_at_utc DESC`,
        [tenantId, patientId, profId]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PATIENT_CHART_VIEWED',
        resourceType: 'PATIENT_CHART',
        resourceId: patientId,
        outcome: 'ALLOWED',
        details: {
          recordCount: authorizedRecords.length,
          sharedCount: authorizedRecords.filter((r) => !r.isOwnRecord).length,
          accessMode: access.reason,
        },
      });

      res.json({
        accessMode: access.reason,
        patient,
        records: authorizedRecords,
        appointments,
      });
    })
  );

  // =========================================================================
  // 5. ANEXOS CLÍNICOS PRIVADOS CRIPTOGRAFADOS (Supabase Storage / S3)
  // =========================================================================
  router.post(
    '/records/:recordId/attachments',
    requirePermission(db, 'clinical:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = uploadClinicalAttachmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do anexo clínico inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      const rec = await db.queryOne<{ id: string; patient_id: string; professional_id: string; appointment_id: string | null }>(
        'SELECT id, patient_id, professional_id, appointment_id FROM clinical_records WHERE id = ? AND tenant_id = ?',
        [req.params.recordId, tenantId]
      );
      if (!rec) return res.status(404).json({ error: 'Prontuário não encontrado.' });
      if (rec.professional_id !== profId) {
        return res.status(403).json({ error: 'Somente o profissional responsável pode anexar arquivos neste prontuário.' });
      }

      const buf = d.contentBase64
        ? Buffer.from(d.contentBase64.replace(/^data:[^;]+;base64,/i, ''), 'base64')
        : Buffer.from(d.contentText || '', 'utf8');

      const stored = await storage.storeEncrypted(tenantId, d.title, buf);
      const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const isReleased = Boolean(d.releasedToPatient);

      await db.execute(
        `INSERT INTO documents (
           id, tenant_id, patient_id, uploaded_by_user_id, clinical_record_id, appointment_id,
           title, category, storage_key, mime_type, size_bytes, encryption_iv, encryption_tag,
           released_to_patient, released_by_user_id, released_at, clinical_confidential, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [
          docId,
          tenantId,
          rec.patient_id,
          auth.userId,
          rec.id,
          rec.appointment_id,
          d.title.trim(),
          d.category,
          stored.storageKey,
          d.mimeType,
          stored.sizeBytes,
          stored.iv,
          stored.tag,
          isReleased ? 1 : 0,
          isReleased ? auth.userId : null,
          isReleased ? nowIso : null,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINICAL_ATTACHMENT_UPLOADED',
        resourceType: 'DOCUMENT',
        resourceId: docId,
        outcome: 'ALLOWED',
        details: { clinicalRecordId: rec.id, patientId: rec.patient_id, storageDriver: stored.driver },
      });

      res.status(201).json({
        id: docId,
        storageDriver: stored.driver,
        sizeBytes: stored.sizeBytes,
        message: 'Anexo clínico armazenado com criptografia em bucket privado.',
      });
    })
  );

  router.get(
    '/attachments/:documentId/content',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;
      const nowIso = new Date().toISOString();

      const doc = await db.queryOne<{
        id: string;
        tenant_id: string;
        patient_id: string;
        uploaded_by_user_id: string;
        clinical_record_id: string | null;
        title: string;
        mime_type: string;
        storage_key: string;
        encryption_iv: string | null;
        encryption_tag: string | null;
      }>('SELECT * FROM documents WHERE id = ? AND tenant_id = ?', [req.params.documentId, tenantId]);

      if (!doc) return res.status(404).json({ error: 'Anexo clínico não encontrado.' });

      let authorized = doc.uploaded_by_user_id === auth.userId;
      if (!authorized && doc.clinical_record_id) {
        const rec = await db.queryOne<{ professional_id: string }>(
          'SELECT professional_id FROM clinical_records WHERE id = ? AND tenant_id = ?',
          [doc.clinical_record_id, tenantId]
        );
        if (rec?.professional_id === profId) {
          authorized = true;
        } else if (rec) {
          const share = await db.queryOne<{ id: string }>(
            `SELECT id FROM clinical_shares
             WHERE tenant_id = ? AND patient_id = ? AND source_professional_id = ? AND target_professional_id = ?
               AND info_category IN ('ALL', 'ATTACHMENTS') AND status = 'ACTIVE' AND valid_until > ?
             LIMIT 1`,
            [tenantId, doc.patient_id, rec.professional_id, profId, nowIso]
          );
          if (share) authorized = true;
        }
      }

      if (!authorized) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_ATTACHMENT_ACCESS_DENIED',
          resourceType: 'DOCUMENT',
          resourceId: doc.id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({ error: 'Sem autorização para acessar este anexo clínico privado.' });
      }

      if (!doc.encryption_iv || !doc.encryption_tag) {
        return res.status(404).json({ error: 'Conteúdo criptografado não disponível.' });
      }

      const content = await storage.readDecrypted(doc.storage_key, doc.encryption_iv, doc.encryption_tag);

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINICAL_ATTACHMENT_DOWNLOADED',
        resourceType: 'DOCUMENT',
        resourceId: doc.id,
        outcome: 'ALLOWED',
      });

      const isText = doc.mime_type.startsWith('text/') || doc.mime_type === 'application/json';
      res.json({
        id: doc.id,
        title: doc.title,
        mimeType: doc.mime_type,
        content: isText ? content.toString('utf8') : undefined,
        contentBase64: !isText ? content.toString('base64') : undefined,
      });
    })
  );

  // =========================================================================
  // 6. COMPARTILHAMENTO CLÍNICO AUTORIZADO & REVOGAÇÃO
  // =========================================================================
  router.get(
    '/colleagues',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const rows = await db.queryAll(
        `SELECT id, full_name AS "fullName", specialty, council_type AS "councilType",
                council_number AS "councilNumber", council_uf AS "councilUf"
         FROM professionals
         WHERE tenant_id = ? AND id != ? AND active = 1 AND verification_status = 'VERIFIED'
         ORDER BY full_name ASC`,
        [auth.tenantId!, auth.professionalId!]
      );
      res.json({ colleagues: rows });
    })
  );

  router.get(
    '/shares',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;
      const nowIso = new Date().toISOString();

      const rows = await db.queryAll<{
        id: string;
        tenantId: string;
        patientId: string;
        patientName: string;
        sourceProfessionalId: string;
        sourceProfessionalName: string;
        targetProfessionalId: string;
        targetProfessionalName: string;
        targetSpecialty: string;
        infoCategory: ClinicalShareCategory;
        purpose: string;
        validFrom: string;
        validUntil: string;
        authorizedByUserId: string;
        authorizedByName: string;
        authorizedByRole: string;
        status: string;
        revokedAt: string | null;
        revokeReason: string | null;
        createdAt: string;
      }>(
        `SELECT cs.id, cs.tenant_id AS "tenantId", cs.patient_id AS "patientId", pt.full_name AS "patientName",
                cs.source_professional_id AS "sourceProfessionalId", sp.full_name AS "sourceProfessionalName",
                cs.target_professional_id AS "targetProfessionalId", tp.full_name AS "targetProfessionalName",
                tp.specialty AS "targetSpecialty", cs.info_category AS "infoCategory", cs.purpose,
                cs.valid_from AS "validFrom", cs.valid_until AS "validUntil",
                cs.authorized_by_user_id AS "authorizedByUserId", cs.authorized_by_name AS "authorizedByName",
                cs.authorized_by_role AS "authorizedByRole", cs.status, cs.revoked_at AS "revokedAt",
                cs.revoke_reason AS "revokeReason", cs.created_at AS "createdAt"
         FROM clinical_shares cs
         JOIN patients pt ON pt.id = cs.patient_id
         JOIN professionals sp ON sp.id = cs.source_professional_id
         JOIN professionals tp ON tp.id = cs.target_professional_id
         WHERE cs.tenant_id = ? AND (cs.source_professional_id = ? OR cs.target_professional_id = ?)
         ORDER BY cs.created_at DESC`,
        [tenantId, profId, profId]
      );

      res.json({
        shares: rows.map((r) => ({
          ...r,
          status:
            r.status === ClinicalShareStatus.ACTIVE && r.validUntil <= nowIso
              ? ClinicalShareStatus.EXPIRED
              : r.status,
        })),
      });
    })
  );

  router.post(
    '/shares',
    requirePermission(db, 'clinical:share:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = createClinicalShareSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de compartilhamento inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      if (d.targetProfessionalId === profId) {
        return res.status(400).json({ error: 'Selecione outro profissional da clínica como destinatário.' });
      }

      if (new Date(d.validUntil).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'A data de validade deve ser posterior ao momento atual.' });
      }

      const patient = await db.queryOne<{ id: string; full_name: string }>(
        'SELECT id, full_name FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [d.patientId, tenantId]
      );
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      const targetProf = await db.queryOne<{ id: string; user_id: string; full_name: string; active: number }>(
        'SELECT id, user_id, full_name, active FROM professionals WHERE id = ? AND tenant_id = ? AND active = 1',
        [d.targetProfessionalId, tenantId]
      );
      if (!targetProf) return res.status(404).json({ error: 'Profissional destinatário não encontrado nesta clínica.' });

      const hasLink = await db.queryOne<{ id: string }>(
        `SELECT id FROM clinical_records WHERE tenant_id = ? AND patient_id = ? AND professional_id = ?
         UNION ALL
         SELECT id FROM appointments WHERE tenant_id = ? AND patient_id = ? AND professional_id = ?
         LIMIT 1`,
        [tenantId, d.patientId, profId, tenantId, d.patientId, profId]
      );
      if (!hasLink) {
        return res.status(403).json({
          error: 'Você só pode compartilhar prontuários de pacientes vinculados aos seus atendimentos.',
        });
      }

      const actorUser = await db.queryOne<{ name: string }>('SELECT name FROM users WHERE id = ?', [auth.userId]);
      const shareId = `shr-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinical_shares (
             id, tenant_id, patient_id, source_professional_id, target_professional_id,
             info_category, purpose, valid_from, valid_until, authorized_by_user_id,
             authorized_by_name, authorized_by_role, status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            shareId,
            tenantId,
            d.patientId,
            profId,
            d.targetProfessionalId,
            d.infoCategory,
            d.purpose.trim(),
            nowIso,
            d.validUntil,
            auth.userId,
            actorUser?.name || 'Profissional Responsável',
            auth.activeRole,
            ClinicalShareStatus.ACTIVE,
            nowIso,
          ]
        );

        await createNotification(tx, {
          tenantId,
          userId: targetProf.user_id,
          type: 'CLINICAL_SHARE_GRANTED',
          title: 'Prontuário compartilhado com você',
          message: `Compartilhamento autorizado para o paciente ${patient.full_name} (${d.infoCategory}) · Finalidade: ${d.purpose.trim()}.`,
        });

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_SHARE_CREATED',
          resourceType: 'CLINICAL_SHARE',
          resourceId: shareId,
          outcome: 'ALLOWED',
          details: {
            patientId: d.patientId,
            targetProfessionalId: d.targetProfessionalId,
            infoCategory: d.infoCategory,
            validUntil: d.validUntil,
            purpose: d.purpose.trim(),
          },
        });
      });

      res.status(201).json({
        id: shareId,
        message: 'Compartilhamento clínico autorizado com validade e registro de auditoria.',
      });
    })
  );

  router.post(
    '/shares/:shareId/revoke',
    requirePermission(db, 'clinical:share:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const profId = auth.professionalId!;

      const parsed = revokeClinicalShareSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Motivo de revogação inválido.' });
      }

      const share = await db.queryOne<{
        id: string;
        source_professional_id: string;
        target_professional_id: string;
        patient_id: string;
        status: string;
      }>('SELECT * FROM clinical_shares WHERE id = ? AND tenant_id = ?', [req.params.shareId, tenantId]);

      if (!share) return res.status(404).json({ error: 'Compartilhamento clínico não encontrado.' });

      if (share.source_professional_id !== profId) {
        return res.status(403).json({ error: 'Apenas o profissional que originou o compartilhamento pode revogá-lo.' });
      }

      if (share.status === ClinicalShareStatus.REVOKED) {
        return res.status(409).json({ error: 'Este compartilhamento já está revogado.' });
      }

      const nowIso = new Date().toISOString();
      const reason = parsed.data.reason?.trim() || 'Revogação solicitada pelo profissional responsável.';

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE clinical_shares
           SET status = ?, revoked_by_user_id = ?, revoked_at = ?, revoke_reason = ?
           WHERE id = ? AND tenant_id = ?`,
          [ClinicalShareStatus.REVOKED, auth.userId, nowIso, reason, share.id, tenantId]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_SHARE_REVOKED',
          resourceType: 'CLINICAL_SHARE',
          resourceId: share.id,
          outcome: 'ALLOWED',
          details: { patientId: share.patient_id, targetProfessionalId: share.target_professional_id, reason },
        });
      });

      res.json({ message: 'Compartilhamento clínico revogado imediatamente.' });
    })
  );

  // Compatibilidade com rota legada da Parte 1 (/api/v1/clinical/modules)
  router.get(
    '/modules',
    requirePermission(db, 'clinical:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const access = await requireClinicalScheduleOrExtraordinary(db, req, res);
      if (!access) return;

      const auth = req.auth!;
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINICAL_MODULE_ACCESSED',
        resourceType: 'CLINICAL_MODULE',
        outcome: 'ALLOWED',
        details: { mode: access.reason },
      });

      res.json({
        accessMode: access.reason,
        extraordinarySession: access.extraordinarySession || null,
        workWindowToday: access.workWindowToday || null,
        modules: [
          { key: 'prontuario', title: 'Prontuário Multiprofissional', stage: 'PART_2_ACTIVE', implemented: true },
          { key: 'atendimento', title: 'Atendimento e Evolução Clínica', stage: 'PART_2_ACTIVE', implemented: true },
          { key: 'adendos_versoes', title: 'Versões e Retificação por Adendo', stage: 'PART_2_ACTIVE', implemented: true },
          { key: 'compartilhamento_multi', title: 'Compartilhamento Multiprofissional', stage: 'PART_2_ACTIVE', implemented: true },
          { key: 'anexos_privados', title: 'Anexos Privados Criptografados', stage: 'PART_2_ACTIVE', implemented: true },
          { key: 'modelos_especialidade', title: 'Modelos por Especialidade', stage: 'PART_2_ACTIVE', implemented: true },
        ],
      });
    })
  );

  return router;
}
