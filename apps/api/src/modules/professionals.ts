import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { hashPassword } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  AccountStatus,
  CouncilVerificationStatus,
  createUserSchema,
  updateUserRolesSchema,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

export function createProfessionalsAndUsersRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  // Listar profissionais da clínica
  router.get(
    '/professionals',
    requirePermission(db, 'professionals:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const rows = await db.queryAll<{
        id: string;
        userId: string;
        fullName: string;
        specialty: string;
        councilType: string;
        councilNumber: string;
        councilUf: string;
        verificationStatus: string;
        verifiedAt: string | null;
        verificationEvidence: string | null;
        workScheduleJson: string;
        commissionRateBps: number;
        unitIdsJson: string;
        avatarUrl: string | null;
        active: number;
        email: string;
        phone: string | null;
      }>(
        `SELECT p.id, p.user_id AS "userId", p.full_name AS "fullName", p.specialty,
                p.council_type AS "councilType", p.council_number AS "councilNumber", p.council_uf AS "councilUf",
                p.verification_status AS "verificationStatus", p.verified_at AS "verifiedAt",
                p.verification_evidence AS "verificationEvidence",
                p.work_schedule_json AS "workScheduleJson", p.commission_rate_bps AS "commissionRateBps",
                p.unit_ids_json AS "unitIdsJson", p.avatar_url AS "avatarUrl", p.active,
                u.email, u.phone
         FROM professionals p
         JOIN users u ON u.id = p.user_id
         WHERE p.tenant_id = ?
         ORDER BY p.full_name ASC`,
        [tenantId]
      );

      res.json({
        professionals: rows.map((r) => ({
          ...r,
          workSchedule: JSON.parse(String(r.workScheduleJson)),
          unitIds: JSON.parse(String(r.unitIdsJson || '[]')),
          active: Boolean(r.active),
        })),
      });
    })
  );

  // Atualizar horário de trabalho do profissional (pelo gestor ou próprio profissional)
  router.patch(
    '/professionals/:professionalId/schedule',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const { professionalId } = req.params;
      const prof = await db.queryOne<{ id: string; tenant_id: string; user_id: string }>(
        'SELECT id, tenant_id, user_id FROM professionals WHERE id = ?',
        [professionalId]
      );

      if (!prof || prof.tenant_id !== auth.tenantId) {
        return res.status(404).json({ error: 'Profissional não encontrado nesta clínica.' });
      }
      const isManager = auth.activeRole === UserRole.CLINIC_MANAGER;
      const isSelf = prof.user_id === auth.userId && auth.activeRole === UserRole.PROFESSIONAL;
      if (!isManager && !isSelf) {
        return res.status(403).json({ error: 'Sem permissão para alterar agenda de trabalho.' });
      }

      const workSchedule = req.body?.workSchedule;
      if (!Array.isArray(workSchedule)) {
        return res.status(400).json({ error: 'Formato de grade de horários inválido.' });
      }

      await db.execute('UPDATE professionals SET work_schedule_json = ? WHERE id = ?', [
        JSON.stringify(workSchedule),
        professionalId,
      ]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PROFESSIONAL_SCHEDULE_UPDATED',
        resourceType: 'PROFESSIONAL',
        resourceId: professionalId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Horário de trabalho atualizado.' });
    })
  );

  // Gestor: listar usuários e papéis da clínica
  router.get(
    '/users',
    requirePermission(db, 'users:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const users = await db.queryAll<{
        id: string;
        name: string;
        email: string;
        phone: string | null;
        status: string;
        mfaEnabled: number;
        emailVerified: number;
        createdAt: string;
      }>(
        `SELECT id, name, email, phone, status, mfa_enabled AS "mfaEnabled", email_verified AS "emailVerified", created_at AS "createdAt"
         FROM users WHERE tenant_id = ? ORDER BY created_at DESC`,
        [tenantId]
      );

      const roles = await db.queryAll<{ userId: string; role: string }>(
        'SELECT user_id AS "userId", role FROM user_roles WHERE tenant_id = ?',
        [tenantId]
      );

      res.json({
        users: users.map((u) => ({
          ...u,
          mfaEnabled: Boolean(u.mfaEnabled),
          emailVerified: Boolean(u.emailVerified),
          roles: roles.filter((r) => r.userId === u.id).map((r) => r.role),
        })),
      });
    })
  );

  // Gestor: criar usuário interno (com múltiplos papéis autorizados)
  router.post(
    '/users',
    requirePermission(db, 'users:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do usuário inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const emailLower = d.email.trim().toLowerCase();
      if (await db.queryOne('SELECT id FROM users WHERE LOWER(email) = ?', [emailLower])) {
        return res.status(409).json({ error: 'E-mail já cadastrado.' });
      }

      const userId = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, tenant_id, name, email, password_hash, phone, status, email_verified, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [userId, tenantId, d.name, emailLower, hashPassword(d.password), d.phone || null, AccountStatus.ACTIVE, nowIso]
        );

        for (const role of d.roles) {
          await tx.execute(
            'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [crypto.randomUUID(), userId, tenantId, role, auth.userId, nowIso]
          );
        }

        if (d.roles.includes(UserRole.PROFESSIONAL)) {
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
               id, tenant_id, user_id, full_name, specialty, council_type, council_number, council_uf,
               verification_status, verified_by_user_id, verified_at, verification_evidence,
               work_schedule_json, commission_rate_bps, active
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6000, 1)`,
            [
              `prof-${crypto.randomUUID().slice(0, 8)}`,
              tenantId,
              userId,
              d.name,
              d.specialty || 'Multiprofissional',
              d.councilType || 'CRP',
              d.councilNumber || 'Pendente',
              d.councilUf || 'SP',
              d.councilNumber ? CouncilVerificationStatus.VERIFIED : CouncilVerificationStatus.PENDING,
              d.councilNumber ? auth.userId : null,
              d.councilNumber ? nowIso : null,
              d.councilNumber ? 'Verificado pelo gestor no cadastro administrativo.' : null,
              JSON.stringify(defaultSchedule),
            ]
          );
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'USER_CREATED',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: { roles: d.roles },
        });
      });

      res.status(201).json({ id: userId, message: 'Usuário criado com sucesso.' });
    })
  );

  // Gestor: suspender/reativar usuário e revogar sessões
  router.patch(
    '/users/:userId/status',
    requirePermission(db, 'users:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const target = await db.queryOne<{ id: string; tenant_id: string | null }>(
        'SELECT id, tenant_id FROM users WHERE id = ?',
        [req.params.userId]
      );
      if (!target || target.tenant_id !== auth.tenantId) {
        return res.status(404).json({ error: 'Usuário não encontrado nesta clínica.' });
      }
      const status = req.body?.status;
      if (![AccountStatus.ACTIVE, AccountStatus.SUSPENDED].includes(status)) {
        return res.status(400).json({ error: 'Status inválido.' });
      }
      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE users SET status = ? WHERE id = ?', [status, target.id]);
        if (status === AccountStatus.SUSPENDED) {
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
            nowIso,
            target.id,
          ]);
        }
        await recordAudit(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'USER_STATUS_CHANGED',
          resourceType: 'USER',
          resourceId: target.id,
          outcome: 'ALLOWED',
          details: { status },
        });
      });
      res.json({ message: 'Status do usuário atualizado.' });
    })
  );

  // Gestor: editar / atribuir funções (papéis) do usuário
  router.patch(
    '/users/:userId/roles',
    requirePermission(db, 'users:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const target = await db.queryOne<{ id: string; tenant_id: string | null; name: string }>(
        'SELECT id, tenant_id, name FROM users WHERE id = ?',
        [req.params.userId]
      );
      if (!target || target.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Usuário não encontrado nesta clínica.' });
      }

      const parsed = updateUserRolesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Funções inválidas.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const nextRoles = Array.from(new Set(parsed.data.roles));
      if (target.id === auth.userId && !nextRoles.includes(UserRole.CLINIC_MANAGER)) {
        return res.status(400).json({ error: 'Você não pode remover sua própria função de Gestor da Clínica.' });
      }

      const currentRoleRows = await db.queryAll<{ role: string }>(
        'SELECT role FROM user_roles WHERE user_id = ? AND tenant_id = ?',
        [target.id, tenantId]
      );
      const previousRoles = currentRoleRows.map((r) => r.role);
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute('DELETE FROM user_roles WHERE user_id = ? AND tenant_id = ?', [target.id, tenantId]);
        for (const role of nextRoles) {
          await tx.execute(
            'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [crypto.randomUUID(), target.id, tenantId, role, auth.userId, nowIso]
          );
        }

        const existingProf = await tx.queryOne<{ id: string }>(
          'SELECT id FROM professionals WHERE user_id = ? AND tenant_id = ?',
          [target.id, tenantId]
        );

        if (nextRoles.includes(UserRole.PROFESSIONAL)) {
          if (existingProf) {
            await tx.execute('UPDATE professionals SET active = 1 WHERE id = ?', [existingProf.id]);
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
            const councilNumber = parsed.data.councilNumber?.trim() || 'Pendente';
            const hasCouncil = councilNumber !== 'Pendente';
            await tx.execute(
              `INSERT INTO professionals (
                 id, tenant_id, user_id, full_name, specialty, council_type, council_number, council_uf,
                 verification_status, verified_by_user_id, verified_at, verification_evidence,
                 work_schedule_json, commission_rate_bps, active
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6000, 1)`,
              [
                `prof-${crypto.randomUUID().slice(0, 8)}`,
                tenantId,
                target.id,
                target.name,
                parsed.data.specialty?.trim() || 'Multiprofissional',
                parsed.data.councilType?.trim() || 'CRP',
                councilNumber,
                parsed.data.councilUf?.trim().toUpperCase() || 'SP',
                hasCouncil ? CouncilVerificationStatus.VERIFIED : CouncilVerificationStatus.PENDING,
                hasCouncil ? auth.userId : null,
                hasCouncil ? nowIso : null,
                hasCouncil ? 'Verificado pelo gestor ao atribuir função profissional.' : null,
                JSON.stringify(defaultSchedule),
              ]
            );
          }
        } else if (existingProf) {
          await tx.execute('UPDATE professionals SET active = 0 WHERE id = ?', [existingProf.id]);
        }

        const activeSessions = await tx.queryAll<{ id: string; active_role: string }>(
          'SELECT id, active_role FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
          [target.id]
        );
        for (const sess of activeSessions) {
          if (!(nextRoles as UserRole[]).includes(sess.active_role as UserRole)) {
            await tx.execute('UPDATE sessions SET active_role = ? WHERE id = ?', [nextRoles[0], sess.id]);
          }
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'USER_ROLES_UPDATED',
          resourceType: 'USER',
          resourceId: target.id,
          outcome: 'ALLOWED',
          details: { previousRoles, newRoles: nextRoles },
        });
      });

      res.json({ message: 'Funções do usuário atualizadas com sucesso.', roles: nextRoles });
    })
  );

  return router;
}
