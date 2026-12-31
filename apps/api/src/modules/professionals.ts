import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { hashPassword } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { checkCouncilRegistrationOnline } from '../lib/council-verification.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  AccountStatus,
  CouncilVerificationStatus,
  createUserSchema,
  inferCouncilTypeFromSpecialty,
  updateProfessionalSchema,
  updateUserRolesSchema,
  UserRole,
  validateCouncilRegistration,
} from '../../../../packages/shared/src/index.ts';

function formatBrDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function resolveCouncilVerification(params: {
  specialty?: string | null;
  councilType?: string | null;
  councilNumber?: string | null;
  councilUf?: string | null;
  councilIrregularAcknowledged?: boolean;
  councilIrregularNotes?: string | null;
  councilVerifiedByManager?: boolean;
  councilVerifiedAtDate?: string | null;
  contextLabel: string;
}):
  | {
      ok: true;
      status: CouncilVerificationStatus;
      evidence: string;
      specialty: string;
      councilType: string;
      councilNumber: string;
      councilUf: string;
      verifiedAt?: string;
    }
  | { ok: false; error: string; code: string; details: Record<string, string[]> } {
  const specialty = (params.specialty || '').trim();
  const councilType = (params.councilType || '').trim() || inferCouncilTypeFromSpecialty(specialty);
  const councilNumber = (params.councilNumber || '').trim();
  const councilUf = (params.councilUf || '').trim().toUpperCase();

  const details: Record<string, string[]> = {};
  if (specialty.length < 2) details.specialty = ['Informe a área profissional.'];
  if (!councilNumber || councilNumber.toLowerCase() === 'pendente' || councilNumber.length < 3) {
    details.councilNumber = ['Informe o número de registro no conselho.'];
  }
  if (councilUf.length !== 2) details.councilUf = ['Informe a UF do registro (2 letras).'];

  if (Object.keys(details).length > 0) {
    return {
      ok: false,
      error: 'Para atuar como Profissional de Saúde, preencha obrigatoriamente área, número de registro e UF.',
      code: 'COUNCIL_FIELDS_REQUIRED',
      details,
    };
  }

  const check = validateCouncilRegistration(councilType, councilNumber, councilUf);
  if (params.councilVerifiedByManager) {
    const rawDate = (params.councilVerifiedAtDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return {
        ok: false,
        error: 'Informe a data da checagem no portal do Conselho.',
        code: 'COUNCIL_CHECK_DATE_REQUIRED',
        details: { councilVerifiedAtDate: ['Informe a data da checagem.'] },
      };
    }
    return {
      ok: true,
      status: CouncilVerificationStatus.VERIFIED,
      evidence: `Registro Regular verificado pelo gestor no portal do Conselho em ${formatBrDate(rawDate)}.`,
      specialty,
      councilType,
      councilNumber,
      councilUf,
      verifiedAt: `${rawDate}T12:00:00.000Z`,
    };
  }

  if (params.councilIrregularAcknowledged) {
    const note = (params.councilIrregularNotes || '').trim();
    const baseMsg = check.valid
      ? 'Registro Irregular, ou não aparece no portal do conselho. Ciente, registrar mesmo assim e verificar com o profissional.'
      : `Registro Irregular, ou não aparece no portal do conselho (${check.error}). Ciente, registrar mesmo assim e verificar com o profissional.`;
    return {
      ok: true,
      status: CouncilVerificationStatus.IRREGULAR_ACKNOWLEDGED,
      evidence: note ? `${baseMsg} Observação: ${note}` : baseMsg,
      specialty,
      councilType,
      councilNumber,
      councilUf,
    };
  }

  if (!check.valid) {
    return {
      ok: false,
      error: `O sistema não conseguiu validar o registro (${check.error}). Marque uma das opções de verificação do conselho para continuar.`,
      code: 'COUNCIL_INVALID_FORMAT',
      details: { councilNumber: [check.error || 'O sistema não conseguiu validar o registro.'] },
    };
  }

  return {
    ok: true,
    status: CouncilVerificationStatus.VERIFIED,
    evidence: params.contextLabel,
    specialty,
    councilType,
    councilNumber,
    councilUf,
  };
}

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
        specializations: string | null;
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
        `SELECT p.id, p.user_id AS "userId", p.full_name AS "fullName", p.specialty, p.specializations,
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

  // Validar registro profissional junto ao conselho correspondente à especialidade
  router.post(
    '/professionals/validate-council',
    requirePermission(db, 'professionals:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const specialty = typeof req.body?.specialty === 'string' ? req.body.specialty.trim() : '';
      const councilType = typeof req.body?.councilType === 'string' ? req.body.councilType.trim() : '';
      const councilNumber = typeof req.body?.councilNumber === 'string' ? req.body.councilNumber.trim() : '';
      const councilUf = typeof req.body?.councilUf === 'string' ? req.body.councilUf.trim().toUpperCase() : '';

      const customSpecialties = await db.queryAll<{ name: string; councilType: string | null }>(
        'SELECT name, council_type AS "councilType" FROM specialties WHERE tenant_id = ? AND active = 1',
        [tenantId]
      );

      const result = await checkCouncilRegistrationOnline({
        specialty,
        councilType: councilType || undefined,
        councilNumber,
        councilUf,
        customSpecialties,
      });

      res.json(result);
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

      const profs = await db.queryAll<{
        id: string;
        userId: string;
        specialty: string;
        specializations: string | null;
        councilType: string;
        councilNumber: string;
        councilUf: string;
        verificationStatus: string;
        verificationEvidence: string | null;
        active: number;
      }>(
        `SELECT id, user_id AS "userId", specialty, specializations, council_type AS "councilType",
                council_number AS "councilNumber", council_uf AS "councilUf",
                verification_status AS "verificationStatus",
                verification_evidence AS "verificationEvidence", active
         FROM professionals WHERE tenant_id = ?`,
        [tenantId]
      );

      res.json({
        users: users.map((u) => {
          const p = profs.find((x) => x.userId === u.id);
          return {
            ...u,
            mfaEnabled: Boolean(u.mfaEnabled),
            emailVerified: Boolean(u.emailVerified),
            roles: roles.filter((r) => r.userId === u.id).map((r) => r.role),
            professional: p ? { ...p, active: Boolean(p.active) } : null,
          };
        }),
      });
    })
  );

  // Gestor: editar dados cadastrais e registro profissional
  router.patch(
    '/professionals/:professionalId',
    requirePermission(db, 'professionals:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const current = await db.queryOne<{
        id: string;
        tenant_id: string;
        user_id: string;
        full_name: string;
        specialty: string;
        specializations: string | null;
        council_type: string;
        council_number: string;
        council_uf: string;
        verification_status: string;
        verification_evidence: string | null;
        commission_rate_bps: number;
        active: number;
      }>('SELECT * FROM professionals WHERE id = ?', [req.params.professionalId]);

      if (!current || current.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Profissional não encontrado nesta clínica.' });
      }

      const parsed = updateProfessionalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Dados inválidos para atualizar profissional.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      const nextEmail = d.email ? d.email.trim().toLowerCase() : undefined;
      if (nextEmail) {
        const dup = await db.queryOne<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = ? AND id != ?',
          [nextEmail, current.user_id]
        );
        if (dup) {
          return res.status(409).json({
            error: 'Já existe outro usuário cadastrado com este e-mail.',
            details: { email: ['E-mail já está em uso.'] },
          });
        }
      }

      const nextName = d.fullName ?? current.full_name;
      const nextSpecialty = d.specialty ?? current.specialty;
      const nextSpecializations =
        d.specializations !== undefined ? (d.specializations?.trim() || null) : current.specializations;
      const nextCouncilType = d.councilType ?? current.council_type;
      const nextCouncilNumber = d.councilNumber ?? current.council_number;
      const nextCouncilUf = (d.councilUf ?? current.council_uf).toUpperCase();
      const nextCommission = d.commissionRateBps ?? current.commission_rate_bps;
      const nextActive = d.active !== undefined ? (d.active ? 1 : 0) : current.active;

      const councilTouched =
        d.specialty !== undefined ||
        d.councilType !== undefined ||
        d.councilNumber !== undefined ||
        d.councilUf !== undefined ||
        d.councilIrregularAcknowledged !== undefined ||
        d.councilIrregularNotes !== undefined ||
        d.councilVerifiedByManager !== undefined ||
        d.councilVerifiedAtDate !== undefined;

      let nextVerificationStatus = current.verification_status;
      let nextEvidence = current.verification_evidence;
      let verifiedAtUpdate: string | null | undefined;
      let verifiedByUpdate: string | null | undefined;

      const nowIso = new Date().toISOString();
      if (councilTouched) {
        const resolved = resolveCouncilVerification({
          specialty: nextSpecialty,
          councilType: nextCouncilType,
          councilNumber: nextCouncilNumber,
          councilUf: nextCouncilUf,
          councilIrregularAcknowledged: d.councilIrregularAcknowledged,
          councilIrregularNotes: d.councilIrregularNotes,
          councilVerifiedByManager: d.councilVerifiedByManager,
          councilVerifiedAtDate: d.councilVerifiedAtDate,
          contextLabel: 'Registro validado pelo gestor ao editar profissional.',
        });
        if (!resolved.ok) {
          return res.status(400).json({
            error: resolved.error,
            code: resolved.code,
            details: resolved.details,
          });
        }
        nextVerificationStatus = resolved.status;
        nextEvidence = resolved.evidence;
        verifiedAtUpdate = resolved.verifiedAt || nowIso;
        verifiedByUpdate = auth.userId;
      }

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE professionals
           SET full_name = ?, specialty = ?, specializations = ?, council_type = ?, council_number = ?, council_uf = ?,
               verification_status = ?, verification_evidence = ?,
               verified_at = COALESCE(?, verified_at),
               verified_by_user_id = COALESCE(?, verified_by_user_id),
               commission_rate_bps = ?, active = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            nextName,
            nextSpecialty,
            nextSpecializations,
            nextCouncilType,
            nextCouncilNumber,
            nextCouncilUf,
            nextVerificationStatus,
            nextEvidence,
            verifiedAtUpdate ?? null,
            verifiedByUpdate ?? null,
            nextCommission,
            nextActive,
            current.id,
            tenantId,
          ]
        );

        const userSets: string[] = [];
        const userParams: Array<string | null> = [];
        if (d.fullName !== undefined) {
          userSets.push('name = ?');
          userParams.push(nextName);
        }
        if (nextEmail !== undefined) {
          userSets.push('email = ?');
          userParams.push(nextEmail);
        }
        if (d.phone !== undefined) {
          userSets.push('phone = ?');
          userParams.push(d.phone ? d.phone.trim() : null);
        }
        if (userSets.length > 0) {
          userParams.push(current.user_id);
          await tx.execute(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`, userParams);
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action:
            nextVerificationStatus === CouncilVerificationStatus.IRREGULAR_ACKNOWLEDGED
              ? 'PROFESSIONAL_COUNCIL_IRREGULAR_ACKNOWLEDGED'
              : 'PROFESSIONAL_UPDATED',
          resourceType: 'PROFESSIONAL',
          resourceId: current.id,
          outcome: 'ALLOWED',
          details: {
            fullName: nextName,
            specialty: nextSpecialty,
            councilType: nextCouncilType,
            councilUf: nextCouncilUf,
            verificationStatus: nextVerificationStatus,
            active: Boolean(nextActive),
          },
        });
      });

      res.json({
        message: 'Profissional atualizado com sucesso.',
        verificationStatus: nextVerificationStatus,
      });
    })
  );

  // Gestor: ativar / desativar profissional
  router.patch(
    '/professionals/:professionalId/status',
    requirePermission(db, 'professionals:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const current = await db.queryOne<{ id: string; tenant_id: string; full_name: string }>(
        'SELECT id, tenant_id, full_name FROM professionals WHERE id = ?',
        [req.params.professionalId]
      );
      if (!current || current.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Profissional não encontrado nesta clínica.' });
      }
      if (typeof req.body?.active !== 'boolean') {
        return res.status(400).json({ error: 'Informe o status ativo/inativo (boolean).' });
      }
      const nextActive = req.body.active ? 1 : 0;
      await db.execute('UPDATE professionals SET active = ? WHERE id = ? AND tenant_id = ?', [
        nextActive,
        current.id,
        tenantId,
      ]);
      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PROFESSIONAL_STATUS_CHANGED',
        resourceType: 'PROFESSIONAL',
        resourceId: current.id,
        outcome: 'ALLOWED',
        details: { active: req.body.active },
      });
      res.json({
        active: req.body.active,
        message: req.body.active ? 'Profissional ativado com sucesso.' : 'Profissional desativado com sucesso.',
      });
    })
  );

  // Gestor: excluir profissional (bloqueia se houver histórico clínico ou agendamentos)
  router.delete(
    '/professionals/:professionalId',
    requirePermission(db, 'professionals:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const current = await db.queryOne<{ id: string; tenant_id: string; user_id: string; full_name: string }>(
        'SELECT id, tenant_id, user_id, full_name FROM professionals WHERE id = ?',
        [req.params.professionalId]
      );
      if (!current || current.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Profissional não encontrado nesta clínica.' });
      }

      const [apptCount, recordCount, finCount] = await Promise.all([
        db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM appointments WHERE professional_id = ? AND tenant_id = ?', [current.id, tenantId]),
        db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM clinical_records WHERE professional_id = ? AND tenant_id = ?', [current.id, tenantId]),
        db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM financial_entries WHERE professional_id = ? AND tenant_id = ?', [current.id, tenantId]),
      ]);

      const totalLinks =
        Number(apptCount?.cnt ?? 0) +
        Number(recordCount?.cnt ?? 0) +
        Number(finCount?.cnt ?? 0);

      if (totalLinks > 0) {
        return res.status(409).json({
          error:
            'Este profissional possui agendamentos, prontuários ou lançamentos financeiros vinculados e não pode ser excluído definitivamente. Use a opção Desativar para preservar o histórico e a auditoria.',
          code: 'PROFESSIONAL_HAS_HISTORY',
        });
      }

      await withTransaction(db, async (tx) => {
        await tx.execute('DELETE FROM professionals WHERE id = ? AND tenant_id = ?', [current.id, tenantId]);
        await tx.execute('DELETE FROM user_roles WHERE user_id = ? AND tenant_id = ? AND role = ?', [
          current.user_id,
          tenantId,
          UserRole.PROFESSIONAL,
        ]);

        const remainingRoles = await tx.queryAll<{ role: string }>(
          'SELECT role FROM user_roles WHERE user_id = ? AND tenant_id = ?',
          [current.user_id, tenantId]
        );
        if (remainingRoles.length > 0) {
          await tx.execute(
            'UPDATE sessions SET active_role = ? WHERE user_id = ? AND active_role = ? AND revoked_at IS NULL',
            [remainingRoles[0].role, current.user_id, UserRole.PROFESSIONAL]
          );
        } else {
          await tx.execute('UPDATE users SET status = ? WHERE id = ?', [AccountStatus.SUSPENDED, current.user_id]);
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
            new Date().toISOString(),
            current.user_id,
          ]);
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'PROFESSIONAL_DELETED',
          resourceType: 'PROFESSIONAL',
          resourceId: current.id,
          outcome: 'ALLOWED',
          details: { fullName: current.full_name, keptUserAccount: remainingRoles.length > 0 },
        });
      });

      res.json({ message: 'Profissional excluído com sucesso.' });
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

      let resolvedProf: ReturnType<typeof resolveCouncilVerification> | null = null;
      if (d.roles.includes(UserRole.PROFESSIONAL)) {
        resolvedProf = resolveCouncilVerification({
          specialty: d.specialty,
          councilType: d.councilType,
          councilNumber: d.councilNumber,
          councilUf: d.councilUf,
          councilIrregularAcknowledged: d.councilIrregularAcknowledged,
          councilIrregularNotes: d.councilIrregularNotes,
          councilVerifiedByManager: d.councilVerifiedByManager,
          councilVerifiedAtDate: d.councilVerifiedAtDate,
          contextLabel: 'Verificado pelo gestor no cadastro administrativo.',
        });
        if (!resolvedProf.ok) {
          return res.status(400).json({
            error: resolvedProf.error,
            code: resolvedProf.code,
            details: resolvedProf.details,
          });
        }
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

        if (resolvedProf && resolvedProf.ok) {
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
              tenantId,
              userId,
              d.name,
              resolvedProf.specialty,
              d.specializations?.trim() || null,
              resolvedProf.councilType,
              resolvedProf.councilNumber,
              resolvedProf.councilUf,
              resolvedProf.status,
              auth.userId,
              resolvedProf.verifiedAt || nowIso,
              resolvedProf.evidence,
              JSON.stringify(defaultSchedule),
            ]
          );
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action:
            resolvedProf && resolvedProf.ok && resolvedProf.status === CouncilVerificationStatus.IRREGULAR_ACKNOWLEDGED
              ? 'PROFESSIONAL_COUNCIL_IRREGULAR_ACKNOWLEDGED'
              : 'USER_CREATED',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: { roles: d.roles, verificationStatus: resolvedProf && resolvedProf.ok ? resolvedProf.status : null },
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

      const existingProfOutside = await db.queryOne<{
        id: string;
        specialty: string | null;
        council_type: string | null;
        council_number: string | null;
        council_uf: string | null;
      }>(
        'SELECT id, specialty, council_type, council_number, council_uf FROM professionals WHERE user_id = ? AND tenant_id = ?',
        [target.id, tenantId]
      );

      const hasValidExistingProf =
        Boolean(existingProfOutside) &&
        Boolean(existingProfOutside?.specialty?.trim()) &&
        Boolean(existingProfOutside?.council_type?.trim()) &&
        Boolean(existingProfOutside?.council_number?.trim()) &&
        existingProfOutside!.council_number!.trim().toLowerCase() !== 'pendente' &&
        Boolean(existingProfOutside?.council_uf?.trim());

      const submittedCouncil =
        parsed.data.specialty !== undefined ||
        parsed.data.councilType !== undefined ||
        parsed.data.councilNumber !== undefined ||
        parsed.data.councilUf !== undefined ||
        parsed.data.councilIrregularAcknowledged !== undefined ||
        parsed.data.councilVerifiedByManager !== undefined ||
        parsed.data.councilVerifiedAtDate !== undefined;

      let resolvedRoleProf: ReturnType<typeof resolveCouncilVerification> | null = null;
      if (nextRoles.includes(UserRole.PROFESSIONAL) && (!hasValidExistingProf || submittedCouncil)) {
        resolvedRoleProf = resolveCouncilVerification({
          specialty: parsed.data.specialty ?? existingProfOutside?.specialty,
          councilType: parsed.data.councilType ?? existingProfOutside?.council_type,
          councilNumber: parsed.data.councilNumber ?? existingProfOutside?.council_number,
          councilUf: parsed.data.councilUf ?? existingProfOutside?.council_uf,
          councilIrregularAcknowledged: parsed.data.councilIrregularAcknowledged,
          councilIrregularNotes: parsed.data.councilIrregularNotes,
          councilVerifiedByManager: parsed.data.councilVerifiedByManager,
          councilVerifiedAtDate: parsed.data.councilVerifiedAtDate,
          contextLabel: 'Verificado pelo gestor ao atribuir função profissional.',
        });
        if (!resolvedRoleProf.ok) {
          return res.status(400).json({
            error: resolvedRoleProf.error,
            code: resolvedRoleProf.code,
            details: resolvedRoleProf.details,
          });
        }
      }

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
            if (resolvedRoleProf && resolvedRoleProf.ok) {
              await tx.execute(
                `UPDATE professionals
                 SET specialty = ?, specializations = COALESCE(?, specializations), council_type = ?, council_number = ?, council_uf = ?,
                     verification_status = ?, verified_by_user_id = ?, verified_at = ?,
                     verification_evidence = ?, active = 1
                 WHERE id = ?`,
                [
                  resolvedRoleProf.specialty,
                  parsed.data.specializations !== undefined ? (parsed.data.specializations?.trim() || null) : null,
                  resolvedRoleProf.councilType,
                  resolvedRoleProf.councilNumber,
                  resolvedRoleProf.councilUf,
                  resolvedRoleProf.status,
                  auth.userId,
                  resolvedRoleProf.verifiedAt || nowIso,
                  resolvedRoleProf.evidence,
                  existingProf.id,
                ]
              );
            } else {
              await tx.execute('UPDATE professionals SET active = 1 WHERE id = ?', [existingProf.id]);
            }
          } else if (resolvedRoleProf && resolvedRoleProf.ok) {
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
                tenantId,
                target.id,
                target.name,
                resolvedRoleProf.specialty,
                parsed.data.specializations?.trim() || null,
                resolvedRoleProf.councilType,
                resolvedRoleProf.councilNumber,
                resolvedRoleProf.councilUf,
                resolvedRoleProf.status,
                auth.userId,
                resolvedRoleProf.verifiedAt || nowIso,
                resolvedRoleProf.evidence,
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
          action:
            resolvedRoleProf && resolvedRoleProf.ok && resolvedRoleProf.status === CouncilVerificationStatus.IRREGULAR_ACKNOWLEDGED
              ? 'PROFESSIONAL_COUNCIL_IRREGULAR_ACKNOWLEDGED'
              : 'USER_ROLES_UPDATED',
          resourceType: 'USER',
          resourceId: target.id,
          outcome: 'ALLOWED',
          details: { previousRoles, newRoles: nextRoles, verificationStatus: resolvedRoleProf && resolvedRoleProf.ok ? resolvedRoleProf.status : null },
        });
      });

      res.json({ message: 'Funções do usuário atualizadas com sucesso.', roles: nextRoles });
    })
  );

  return router;
}
