import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { SECURITY_DEFAULTS } from '../config/env.ts';
import { generateOneTimeToken, sha256, timingSafeEqualsText, verifyTotpCode } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { createNotification, notifyTenantRoles } from '../lib/notifications.ts';
import {
  asyncRoute,
  authenticateSession,
  checkProfessionalScheduleAccess,
  createRateLimiter,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  activateExtraordinaryAccessSchema,
  ExtraordinaryAccessStatus,
  requestExtraordinaryAccessSchema,
  reviewExtraordinaryAccessSchema,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

interface ExtraordinaryRow {
  id: string;
  tenant_id: string;
  requester_user_id: string;
  professional_id: string;
  purpose: string;
  justification: string;
  requested_minutes: number;
  status: string;
  token_hash: string | null;
  token_expires_at: string | null;
  failed_attempts: number;
  locked_until: string | null;
}

export interface ExtraordinaryAccessConfig {
  defaultTokenTtlMinutes?: number;
}

export function createExtraordinaryAccessRouter(db: AppDatabase, cfg: ExtraordinaryAccessConfig = {}): Router {
  const router = Router();
  const tokenLimiter = createRateLimiter(SECURITY_DEFAULTS.tokenRateLimitMax, SECURITY_DEFAULTS.rateLimitWindowMs);
  const defaultTokenTtlMinutes = cfg.defaultTokenTtlMinutes ?? SECURITY_DEFAULTS.extraordinaryTokenTtlMinutes;
  router.use(authenticateSession(db));

  router.get(
    '/',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita à clínica.' });

      const isReviewer = [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never);
      if (!isReviewer && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({ error: 'Sem permissão para acessar solicitações extraordinárias.' });
      }

      const nowIso = new Date().toISOString();
      await db.execute(
        `UPDATE extraordinary_access_requests SET status = 'EXPIRED'
         WHERE tenant_id = ? AND status = 'ACTIVE' AND session_expires_at <= ?`,
        [auth.tenantId, nowIso]
      );
      await db.execute(
        `UPDATE extraordinary_access_requests SET status = 'EXPIRED'
         WHERE tenant_id = ? AND status = 'APPROVED' AND token_expires_at <= ?`,
        [auth.tenantId, nowIso]
      );

      const whereClause =
        auth.activeRole === UserRole.PROFESSIONAL ? 'e.tenant_id = ? AND e.requester_user_id = ?' : 'e.tenant_id = ?';
      const params = auth.activeRole === UserRole.PROFESSIONAL ? [auth.tenantId, auth.userId] : [auth.tenantId];

      const requests = await db.queryAll(
        `SELECT e.id, e.tenant_id AS "tenantId", e.requester_user_id AS "requesterUserId",
                u.name AS "requesterName", p.id AS "professionalId", p.specialty, p.council_type AS "councilType", p.council_number AS "councilNumber",
                e.purpose, e.justification, e.requested_minutes AS "requestedMinutes", e.status,
                e.reviewer_user_id AS "reviewerUserId", rev.name AS "reviewerName", e.reviewed_at AS "reviewedAt",
                e.review_reason AS "reviewReason", e.token_expires_at AS "tokenExpiresAt",
                e.activated_at AS "activatedAt", e.session_expires_at AS "sessionExpiresAt",
                e.failed_attempts AS "failedAttempts", e.revoked_at AS "revokedAt", e.created_at AS "createdAt"
         FROM extraordinary_access_requests e
         JOIN users u ON u.id = e.requester_user_id
         JOIN professionals p ON p.id = e.professional_id
         LEFT JOIN users rev ON rev.id = e.reviewer_user_id
         WHERE ${whereClause}
         ORDER BY e.created_at DESC`,
        params
      );

      const scheduleStatus =
        auth.activeRole === UserRole.PROFESSIONAL
          ? await checkProfessionalScheduleAccess(db, auth.userId, auth.tenantId)
          : null;

      res.json({ requests, scheduleStatus });
    })
  );

  router.post(
    '/request',
    requirePermission(db, 'extraordinary:request'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      if (!auth.professionalId) {
        return res.status(403).json({ error: 'Apenas profissionais vinculados podem solicitar acesso extraordinário.' });
      }

      const parsed = requestExtraordinaryAccessSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      const clinic = (await db.queryOne<{ settings_json: string }>('SELECT settings_json FROM clinics WHERE id = ?', [
        tenantId,
      ]))!;
      const policy = JSON.parse(clinic.settings_json).extraordinaryAccess;
      const maxMinutes = policy?.managerMaxMinutes ?? 240;

      if (d.requestedMinutes > maxMinutes) {
        return res.status(400).json({
          error: `Duração máxima permitida pela política da clínica é de ${maxMinutes} minutos.`,
        });
      }

      const id = `ext-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO extraordinary_access_requests (
             id, tenant_id, requester_user_id, professional_id, purpose, justification, requested_minutes, status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            tenantId,
            auth.userId,
            auth.professionalId!,
            d.purpose.trim(),
            d.justification.trim(),
            d.requestedMinutes,
            ExtraordinaryAccessStatus.PENDING,
            nowIso,
          ]
        );

        const approverRoles = policy?.receptionCanApprove
          ? [UserRole.CLINIC_MANAGER, UserRole.RECEPTION]
          : [UserRole.CLINIC_MANAGER];

        await notifyTenantRoles(tx, tenantId, approverRoles, {
          type: 'EXTRAORDINARY_ACCESS_REQUESTED',
          title: 'Solicitação de acesso extraordinário',
          message: `Profissional solicitou acesso por ${d.requestedMinutes} min (${d.purpose}).`,
        });

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'EXTRAORDINARY_ACCESS_REQUESTED',
          resourceType: 'EXTRAORDINARY_ACCESS',
          resourceId: id,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: { requestedMinutes: d.requestedMinutes, purpose: d.purpose },
        });
      });

      res.status(201).json({
        id,
        status: ExtraordinaryAccessStatus.PENDING,
        message: 'Solicitação enviada para avaliação.',
      });
    })
  );

  router.post(
    '/:requestId/review',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const isManager = auth.activeRole === UserRole.CLINIC_MANAGER;
      const isReception = auth.activeRole === UserRole.RECEPTION;
      if (!isManager && !isReception) {
        return res.status(403).json({ error: 'Apenas gestor ou secretaria autorizada podem avaliar solicitações.' });
      }

      const parsed = reviewExtraordinaryAccessSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Decisão inválida.' });
      const { decision, reviewReason, approvedMinutes } = parsed.data;

      const reqRow = await db.queryOne<ExtraordinaryRow>(
        'SELECT * FROM extraordinary_access_requests WHERE id = ? AND tenant_id = ?',
        [req.params.requestId, tenantId]
      );

      if (!reqRow) return res.status(404).json({ error: 'Solicitação não encontrada.' });
      if (reqRow.status !== ExtraordinaryAccessStatus.PENDING) {
        return res.status(409).json({ error: 'Esta solicitação já foi avaliada.' });
      }

      if (reqRow.requester_user_id === auth.userId) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'EXTRAORDINARY_SELF_APPROVAL_BLOCKED',
          resourceType: 'EXTRAORDINARY_ACCESS',
          resourceId: String(reqRow.id),
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({
          error: 'Violação de segregação de funções: não é permitido aprovar a própria solicitação.',
          code: 'SELF_APPROVAL_FORBIDDEN',
        });
      }

      const clinic = (await db.queryOne<{ settings_json: string }>('SELECT settings_json FROM clinics WHERE id = ?', [
        tenantId,
      ]))!;
      const policy = JSON.parse(clinic.settings_json).extraordinaryAccess;

      if (isReception && !policy?.receptionCanApprove) {
        return res.status(403).json({ error: 'A política desta clínica restringe aprovação extraordinária ao Gestor.' });
      }

      const minutes = approvedMinutes ?? Number(reqRow.requested_minutes);
      if (isReception && decision === 'APPROVE' && minutes > (policy?.receptionMaxMinutes ?? 60)) {
        return res.status(403).json({
          error: `A secretaria pode aprovar até ${policy?.receptionMaxMinutes ?? 60} minutos. Solicite avaliação do gestor.`,
        });
      }

      const nowIso = new Date().toISOString();
      let oneTimeTokenPlain: string | undefined;
      let tokenExpiresAt: string | null = null;

      await withTransaction(db, async (tx) => {
        if (decision === 'APPROVE') {
          oneTimeTokenPlain = generateOneTimeToken(8);
          const deadlineMin = policy?.activationDeadlineMinutes ?? defaultTokenTtlMinutes;
          tokenExpiresAt = new Date(Date.now() + deadlineMin * 60_000).toISOString();

          await tx.execute(
            `UPDATE extraordinary_access_requests
             SET status = ?, reviewer_user_id = ?, reviewed_at = ?, review_reason = ?,
                 requested_minutes = ?, token_hash = ?, token_expires_at = ?
             WHERE id = ?`,
            [
              ExtraordinaryAccessStatus.APPROVED,
              auth.userId,
              nowIso,
              reviewReason || null,
              minutes,
              sha256(oneTimeTokenPlain),
              tokenExpiresAt,
              reqRow.id,
            ]
          );

          await createNotification(tx, {
            tenantId,
            userId: String(reqRow.requester_user_id),
            type: 'EXTRAORDINARY_ACCESS_APPROVED',
            title: 'Acesso extraordinário aprovado',
            message: `Sua solicitação (${reqRow.purpose}) foi aprovada por ${minutes} minutos. Ative com o token de uso único antes de ${new Date(tokenExpiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`,
          });
        } else {
          await tx.execute(
            `UPDATE extraordinary_access_requests
             SET status = ?, reviewer_user_id = ?, reviewed_at = ?, review_reason = ?
             WHERE id = ?`,
            [
              ExtraordinaryAccessStatus.DENIED,
              auth.userId,
              nowIso,
              reviewReason || 'Recusado pela administração.',
              reqRow.id,
            ]
          );

          await createNotification(tx, {
            tenantId,
            userId: String(reqRow.requester_user_id),
            type: 'EXTRAORDINARY_ACCESS_DENIED',
            title: 'Acesso extraordinário recusado',
            message: `Solicitação recusada. Motivo: ${reviewReason || 'Não autorizado.'}`,
          });
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: decision === 'APPROVE' ? 'EXTRAORDINARY_ACCESS_APPROVED' : 'EXTRAORDINARY_ACCESS_DENIED',
          resourceType: 'EXTRAORDINARY_ACCESS',
          resourceId: String(reqRow.id),
          outcome: 'ALLOWED',
          details: { approvedMinutes: minutes },
        });
      });

      res.json({
        message:
          decision === 'APPROVE'
            ? 'Solicitação aprovada. Token criptográfico de uso único gerado.'
            : 'Solicitação recusada.',
        status: decision === 'APPROVE' ? ExtraordinaryAccessStatus.APPROVED : ExtraordinaryAccessStatus.DENIED,
        oneTimeToken: oneTimeTokenPlain,
        tokenExpiresAt,
      });
    })
  );

  router.post(
    '/:requestId/activate',
    tokenLimiter,
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = activateExtraordinaryAccessSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Informe o token de ativação.' });

      const reqRow = await db.queryOne<ExtraordinaryRow>(
        'SELECT * FROM extraordinary_access_requests WHERE id = ? AND tenant_id = ?',
        [req.params.requestId, tenantId]
      );

      if (!reqRow || reqRow.requester_user_id !== auth.userId) {
        return res.status(404).json({ error: 'Solicitação não encontrada para este profissional.' });
      }

      if (reqRow.status !== ExtraordinaryAccessStatus.APPROVED) {
        return res.status(409).json({ error: `Solicitação não está pronta para ativação (status: ${reqRow.status}).` });
      }

      if (reqRow.locked_until && new Date(String(reqRow.locked_until)).getTime() > Date.now()) {
        return res.status(423).json({ error: 'Ativação bloqueada temporariamente por tentativas inválidas.' });
      }

      if (!reqRow.token_expires_at || new Date(String(reqRow.token_expires_at)).getTime() <= Date.now()) {
        await db.execute('UPDATE extraordinary_access_requests SET status = ? WHERE id = ?', [
          ExtraordinaryAccessStatus.EXPIRED,
          reqRow.id,
        ]);
        return res.status(410).json({ error: 'Prazo de ativação do token expirou.' });
      }

      const clinic = (await db.queryOne<{ settings_json: string }>('SELECT settings_json FROM clinics WHERE id = ?', [
        tenantId,
      ]))!;
      const policy = JSON.parse(clinic.settings_json).extraordinaryAccess;
      const maxAttempts = policy?.maxActivationAttempts ?? 5;

      const user = (await db.queryOne<{ mfa_enabled: number; mfa_secret: string | null }>(
        'SELECT mfa_enabled, mfa_secret FROM users WHERE id = ?',
        [auth.userId]
      ))!;
      if (user.mfa_enabled && user.mfa_secret && policy?.requireMfaWhenEnabled !== false) {
        if (!parsed.data.totpCode || !verifyTotpCode(user.mfa_secret, parsed.data.totpCode)) {
          await recordAudit(db, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'EXTRAORDINARY_ACTIVATION_MFA_FAILED',
            resourceType: 'EXTRAORDINARY_ACCESS',
            resourceId: String(reqRow.id),
            outcome: 'DENIED',
          });
          return res.status(401).json({
            error: 'Código MFA TOTP obrigatório e inválido.',
            code: 'MFA_REQUIRED_FOR_EXTRAORDINARY',
          });
        }
      }

      const candidateHash = sha256(parsed.data.token.trim().toUpperCase());
      if (!reqRow.token_hash || !timingSafeEqualsText(candidateHash, String(reqRow.token_hash))) {
        const nextFails = Number(reqRow.failed_attempts || 0) + 1;
        const shouldLock = nextFails >= maxAttempts;
        await db.execute(
          'UPDATE extraordinary_access_requests SET failed_attempts = ?, locked_until = ?, status = ? WHERE id = ?',
          [
            nextFails,
            shouldLock ? new Date(Date.now() + 15 * 60_000).toISOString() : null,
            shouldLock ? ExtraordinaryAccessStatus.REVOKED : ExtraordinaryAccessStatus.APPROVED,
            reqRow.id,
          ]
        );
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'EXTRAORDINARY_ACTIVATION_BAD_TOKEN',
          resourceType: 'EXTRAORDINARY_ACCESS',
          resourceId: String(reqRow.id),
          outcome: 'DENIED',
          details: { failedAttempts: nextFails, locked: shouldLock },
        });
        return res.status(401).json({
          error: shouldLock
            ? 'Limite de tentativas excedido. Solicitação revogada por segurança.'
            : 'Token de acesso extraordinário inválido.',
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const sessionExpiresAt = new Date(now.getTime() + Number(reqRow.requested_minutes) * 60_000).toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE extraordinary_access_requests
           SET status = ?, token_hash = NULL, activated_at = ?, session_expires_at = ?, last_activity_at = ?
           WHERE id = ?`,
          [ExtraordinaryAccessStatus.ACTIVE, nowIso, sessionExpiresAt, nowIso, reqRow.id]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'EXTRAORDINARY_ACCESS_ACTIVATED',
          resourceType: 'EXTRAORDINARY_ACCESS',
          resourceId: String(reqRow.id),
          outcome: 'ALLOWED',
          details: { sessionExpiresAt },
        });
      });

      res.json({
        message: 'Sessão extraordinária temporária ativada.',
        status: ExtraordinaryAccessStatus.ACTIVE,
        sessionExpiresAt,
      });
    })
  );

  router.post(
    '/:requestId/revoke',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const reqRow = await db.queryOne<ExtraordinaryRow>(
        'SELECT * FROM extraordinary_access_requests WHERE id = ? AND tenant_id = ?',
        [req.params.requestId, tenantId]
      );

      if (!reqRow) return res.status(404).json({ error: 'Solicitação não encontrada.' });

      const isRequester = reqRow.requester_user_id === auth.userId;
      const isManager = auth.activeRole === UserRole.CLINIC_MANAGER;
      if (!isRequester && !isManager) {
        return res.status(403).json({ error: 'Sem permissão para revogar ou cancelar.' });
      }

      const nextStatus =
        isRequester && reqRow.status === ExtraordinaryAccessStatus.PENDING
          ? ExtraordinaryAccessStatus.CANCELLED
          : ExtraordinaryAccessStatus.REVOKED;

      await db.execute(
        `UPDATE extraordinary_access_requests
         SET status = ?, revoked_by = ?, revoked_at = ?, token_hash = NULL
         WHERE id = ?`,
        [nextStatus, auth.userId, new Date().toISOString(), reqRow.id]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action:
          nextStatus === ExtraordinaryAccessStatus.CANCELLED
            ? 'EXTRAORDINARY_ACCESS_CANCELLED'
            : 'EXTRAORDINARY_ACCESS_REVOKED',
        resourceType: 'EXTRAORDINARY_ACCESS',
        resourceId: String(reqRow.id),
        outcome: 'ALLOWED',
      });

      res.json({ message: 'Status atualizado.', status: nextStatus });
    })
  );

  return router;
}
