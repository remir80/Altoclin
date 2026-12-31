import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from '../lib/audit.ts';
import { dispatchMultiChannelNotification, type NotificationRuntimeConfig } from '../lib/notifications.ts';
import { asyncRoute, authenticateSession, type AuthedRequest } from '../middleware/security.ts';
import {
  AccountStatus,
  canApproveUserType,
  CouncilVerificationStatus,
  NotificationEventType,
  reviewRegistrationSchema,
} from '../../../../packages/shared/src/index.ts';

export function createApprovalsRouter(db: AppDatabase, notifCfg?: NotificationRuntimeConfig): Router {
  const router = Router();
  router.use(authenticateSession(db));

  router.get(
    '/registrations',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita ao ambiente da clínica.' });

      const canReviewPatient = canApproveUserType(auth.activeRole, 'PATIENT');
      const canReviewProf = canApproveUserType(auth.activeRole, 'PROFESSIONAL');
      if (!canReviewPatient && !canReviewProf) {
        return res.status(403).json({ error: 'Sem permissão para visualizar fila de aprovações.' });
      }

      const allowedTypes: string[] = [];
      if (canReviewPatient) allowedTypes.push('PATIENT');
      if (canReviewProf) allowedTypes.push('PROFESSIONAL');
      const placeholders = allowedTypes.map(() => '?').join(',');

      const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
      const whereStatus = statusFilter ? 'AND sr.status = ?' : '';
      const params: SqlParam[] = [auth.tenantId, ...allowedTypes];
      if (statusFilter) params.push(statusFilter);

      const registrations = await db.queryAll(
        `SELECT sr.id, sr.tenant_id AS "tenantId", c.fantasy_name AS "clinicName", sr.user_id AS "userId",
                sr.user_type AS "userType", sr.full_name AS "fullName", sr.email, sr.phone,
                sr.cpf_masked AS "cpfMasked", sr.birth_date AS "birthDate", sr.specialty,
                sr.council_type AS "councilType", sr.council_number AS "councilNumber", sr.council_uf AS "councilUf",
                sr.status, sr.reviewed_by_user_id AS "reviewedByUserId", rev.name AS "reviewedByName",
                sr.reviewed_at AS "reviewedAt", sr.review_notes AS "reviewNotes",
                sr.verification_evidence AS "verificationEvidence", sr.created_at AS "createdAt"
         FROM self_registrations sr
         JOIN clinics c ON c.id = sr.tenant_id
         LEFT JOIN users rev ON rev.id = sr.reviewed_by_user_id
         WHERE sr.tenant_id = ? AND sr.user_type IN (${placeholders}) ${whereStatus}
         ORDER BY CASE WHEN sr.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END, sr.created_at DESC`,
        params
      );

      res.json({ registrations });
    })
  );

  router.post(
    '/registrations/:registrationId/review',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita à clínica.' });

      const parsed = reviewRegistrationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de revisão inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const { decision, reviewNotes, verificationEvidence, councilCheckedManually } = parsed.data;

      const reg = await db.queryOne<{
        id: string;
        tenant_id: string;
        user_id: string;
        user_type: 'PATIENT' | 'PROFESSIONAL';
        full_name: string;
        email: string;
        phone: string;
        cpf_masked: string | null;
        birth_date: string | null;
        insurance_info: string | null;
        specialty: string | null;
        specializations: string | null;
        council_type: string | null;
        council_number: string | null;
        council_uf: string | null;
        status: string;
      }>('SELECT * FROM self_registrations WHERE id = ?', [req.params.registrationId]);

      if (!reg) return res.status(404).json({ error: 'Solicitação de cadastro não encontrada.' });

      if (reg.tenant_id !== auth.tenantId) {
        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CROSS_TENANT_APPROVAL_BLOCKED',
          resourceType: 'SELF_REGISTRATION',
          resourceId: reg.id,
          outcome: 'DENIED',
        });
        return res.status(403).json({ error: 'Acesso negado: solicitação pertence a outra clínica.' });
      }

      if (!canApproveUserType(auth.activeRole, reg.user_type)) {
        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'UNAUTHORIZED_APPROVAL_ROLE_BLOCKED',
          resourceType: 'SELF_REGISTRATION',
          resourceId: reg.id,
          outcome: 'DENIED',
          details: { userType: reg.user_type },
        });
        return res.status(403).json({
          error:
            reg.user_type === 'PROFESSIONAL'
              ? 'Aprovação de profissionais é exclusiva do Gestor Geral da Clínica.'
              : 'Você não tem permissão para revisar este tipo de cadastro.',
        });
      }

      if (reg.status !== 'PENDING_APPROVAL') {
        return res.status(409).json({ error: 'Este cadastro já foi revisado anteriormente.' });
      }

      if (reg.user_type === 'PROFESSIONAL' && decision === 'APPROVE') {
        if (!councilCheckedManually || !verificationEvidence || verificationEvidence.trim().length < 8) {
          return res.status(400).json({
            error:
              'Antes de aprovar o profissional, confirme a conferência manual do registro no conselho e informe a evidência/protocolo.',
            code: 'MANUAL_COUNCIL_VERIFICATION_REQUIRED',
          });
        }
      }

      const nowIso = new Date().toISOString();
      const nextRegStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const nextUserStatus = decision === 'APPROVE' ? AccountStatus.ACTIVE : AccountStatus.REJECTED;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE self_registrations
           SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_notes = ?, verification_evidence = ?
           WHERE id = ?`,
          [nextRegStatus, auth.userId, nowIso, reviewNotes || null, verificationEvidence || null, reg.id]
        );

        await tx.execute('UPDATE users SET status = ? WHERE id = ?', [nextUserStatus, reg.user_id]);

        if (decision === 'APPROVE') {
          if (reg.user_type === 'PATIENT') {
            await tx.execute(
              `INSERT INTO patients (
                 id, tenant_id, user_id, full_name, birth_date, cpf_masked, phone, email,
                 contact_preference, communication_consent, insurance_info, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'WHATSAPP', 1, ?, ?)`,
              [
                `pat-${crypto.randomUUID().slice(0, 8)}`,
                reg.tenant_id,
                reg.user_id,
                reg.full_name,
                reg.birth_date || '1990-01-01',
                reg.cpf_masked,
                reg.phone,
                reg.email,
                reg.insurance_info || null,
                nowIso,
              ]
            );
          } else {
            const defaultSchedule = [
              { dayOfWeek: 0, startTime: '00:00', endTime: '00:00', enabled: false },
              { dayOfWeek: 1, startTime: '08:00', endTime: '18:00', enabled: true },
              { dayOfWeek: 2, startTime: '08:00', endTime: '18:00', enabled: true },
              { dayOfWeek: 3, startTime: '08:00', endTime: '18:00', enabled: true },
              { dayOfWeek: 4, startTime: '08:00', endTime: '18:00', enabled: true },
              { dayOfWeek: 5, startTime: '08:00', endTime: '17:00', enabled: true },
              { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', enabled: false },
            ];
            await tx.execute(
              `INSERT INTO professionals (
                 id, tenant_id, user_id, full_name, specialty, specializations, council_type, council_number, council_uf,
                 verification_status, verified_by_user_id, verified_at, verification_evidence,
                 work_schedule_json, commission_rate_bps, active
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6000, 1)`,
              [
                `prof-${crypto.randomUUID().slice(0, 8)}`,
                reg.tenant_id,
                reg.user_id,
                reg.full_name,
                reg.specialty || 'Multiprofissional',
                reg.specializations?.trim() || null,
                reg.council_type || 'OUTRO',
                reg.council_number || 'N/A',
                reg.council_uf || 'SP',
                CouncilVerificationStatus.VERIFIED,
                auth.userId,
                nowIso,
                verificationEvidence || null,
                JSON.stringify(defaultSchedule),
              ]
            );
          }
        }

        await dispatchMultiChannelNotification(
          tx,
          {
            tenantId: reg.tenant_id,
            userId: reg.user_id,
            eventType:
              decision === 'APPROVE'
                ? NotificationEventType.REGISTRATION_APPROVED
                : NotificationEventType.REGISTRATION_REJECTED,
            title: decision === 'APPROVE' ? 'Cadastro aprovado!' : 'Cadastro não aprovado',
            message:
              decision === 'APPROVE'
                ? 'Seu acesso ao portal e aplicativo GestorClin foi liberado pela equipe da clínica.'
                : `Seu cadastro não foi aprovado pela administração. ${reviewNotes ? `Observação: ${reviewNotes}` : 'Entre em contato com a clínica.'}`,
          },
          notifCfg
        );

        await recordAudit(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: decision === 'APPROVE' ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED',
          resourceType: 'SELF_REGISTRATION',
          resourceId: reg.id,
          outcome: 'ALLOWED',
          details: {
            userType: reg.user_type,
            targetUserId: reg.user_id,
            councilVerifiedManually: Boolean(councilCheckedManually),
          },
        });
      });

      res.json({
        message:
          decision === 'APPROVE'
            ? 'Cadastro aprovado e perfil ativado com sucesso.'
            : 'Cadastro recusado e registrado na auditoria.',
        status: nextRegStatus,
      });
    })
  );

  return router;
}
