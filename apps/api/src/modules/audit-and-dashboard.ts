import { Router } from 'express';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { enforceOverdueSubscriptions } from '../lib/platform-billing.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import { hasPermission, UserRole } from '../../../../packages/shared/src/index.ts';

export function createDashboardAndAuditRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  router.get(
    '/dashboard',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (auth.activeRole === UserRole.PLATFORM_ADMIN) {
        await enforceOverdueSubscriptions(db).catch(() => {});
        const nowIso = new Date().toISOString();
        const last24hIso = new Date(Date.now() - 24 * 3600_000).toISOString();
        const last7dIso = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
        const last30dIso = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();

        const counts = (await db.queryOne<Record<string, number>>(
          `SELECT COUNT(*) AS "totalClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS "activeClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'TRIAL' THEN 1 ELSE 0 END), 0) AS "trialClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'PAST_DUE' THEN 1 ELSE 0 END), 0) AS "pastDueClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'SUSPENDED' THEN 1 ELSE 0 END), 0) AS "suspendedClinics",
                  COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS "newClinics30d"
           FROM clinics`,
          [last30dIso]
        ))!;

        const userCounts = (await db.queryOne<Record<string, number>>(
          `SELECT COUNT(*) AS "totalUsers",
                  COALESCE(SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS "activeUsers",
                  COALESCE(SUM(CASE WHEN status = 'PENDING_APPROVAL' THEN 1 ELSE 0 END), 0) AS "pendingUsers",
                  COALESCE(SUM(CASE WHEN status = 'SUSPENDED' THEN 1 ELSE 0 END), 0) AS "suspendedUsers",
                  COALESCE(SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END), 0) AS "rejectedUsers",
                  COALESCE(SUM(CASE WHEN mfa_enabled = 1 THEN 1 ELSE 0 END), 0) AS "mfaUsers",
                  COALESCE(SUM(CASE WHEN locked_until IS NOT NULL AND locked_until > ? THEN 1 ELSE 0 END), 0) AS "lockedUsers",
                  COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS "newUsers30d"
           FROM users`,
          [nowIso, last30dIso]
        ))!;

        const structureCounts = await Promise.all([
          db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM clinic_units'),
          db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM clinic_rooms'),
          db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM professionals'),
          db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM patients WHERE merged_into_patient_id IS NULL'),
          db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM self_registrations WHERE status = 'PENDING_APPROVAL'`
          ),
          db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM password_reset_tokens WHERE used_at IS NULL AND expires_at > ?`,
            [nowIso]
          ),
          db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM sessions WHERE revoked_at IS NULL AND expires_at > ?`,
            [nowIso]
          ),
        ]);

        const auditStats = (await db.queryOne<Record<string, number>>(
          `SELECT COALESCE(SUM(CASE WHEN action = 'LOGIN_SUCCESS' AND created_at >= ? THEN 1 ELSE 0 END), 0) AS "logins24h",
                  COALESCE(SUM(CASE WHEN action = 'LOGIN_SUCCESS' AND created_at >= ? THEN 1 ELSE 0 END), 0) AS "logins7d",
                  COALESCE(SUM(CASE WHEN (action LIKE 'LOGIN_FAILED_%' OR action LIKE 'LOGIN_BLOCKED_%') AND created_at >= ? THEN 1 ELSE 0 END), 0) AS "failedLogins24h",
                  COALESCE(SUM(CASE WHEN action LIKE 'PASSWORD_RESET_%' AND created_at >= ? THEN 1 ELSE 0 END), 0) AS "passwordResets7d",
                  COALESCE(SUM(CASE WHEN outcome = 'DENIED' AND created_at >= ? THEN 1 ELSE 0 END), 0) AS "deniedEvents24h"
           FROM audit_logs`,
          [last24hIso, last7dIso, last24hIso, last7dIso, last24hIso]
        ))!;

        const toNum = (v: unknown) => Number(v ?? 0);

        return res.json({
          role: auth.activeRole,
          metrics: {
            totalClinics: toNum(counts?.totalClinics),
            activeClinics: toNum(counts?.activeClinics),
            trialClinics: toNum(counts?.trialClinics),
            pastDueClinics: toNum(counts?.pastDueClinics),
            suspendedClinics: toNum(counts?.suspendedClinics),
            newClinics30d: toNum(counts?.newClinics30d),
            totalUsers: toNum(userCounts?.totalUsers),
            activeUsers: toNum(userCounts?.activeUsers),
            pendingUsers: toNum(userCounts?.pendingUsers),
            suspendedUsers: toNum(userCounts?.suspendedUsers),
            rejectedUsers: toNum(userCounts?.rejectedUsers),
            mfaUsers: toNum(userCounts?.mfaUsers),
            lockedUsers: toNum(userCounts?.lockedUsers),
            newUsers30d: toNum(userCounts?.newUsers30d),
            totalUnits: toNum(structureCounts[0]?.cnt),
            totalRooms: toNum(structureCounts[1]?.cnt),
            totalProfessionals: toNum(structureCounts[2]?.cnt),
            totalPatientsCount: toNum(structureCounts[3]?.cnt),
            pendingRegistrations: toNum(structureCounts[4]?.cnt),
            pendingPasswordResets: toNum(structureCounts[5]?.cnt),
            activeSessions: toNum(structureCounts[6]?.cnt),
            logins24h: toNum(auditStats?.logins24h),
            logins7d: toNum(auditStats?.logins7d),
            failedLogins24h: toNum(auditStats?.failedLogins24h),
            passwordResets7d: toNum(auditStats?.passwordResets7d),
            deniedEvents24h: toNum(auditStats?.deniedEvents24h),
          },
        });
      }

      const tenantId = auth.tenantId!;
      const todayPrefix = new Date().toISOString().slice(0, 10);

      const apptStats = (await db.queryOne<Record<string, number>>(
        `SELECT COUNT(*) AS "totalToday",
                COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS "completedToday",
                COALESCE(SUM(CASE WHEN status IN ('CANCELLED', 'NO_SHOW') THEN 1 ELSE 0 END), 0) AS "cancelledToday",
                COALESCE(SUM(CASE WHEN status = 'CHECKED_IN' THEN 1 ELSE 0 END), 0) AS "waitingQueue"
         FROM appointments
         WHERE tenant_id = ? AND substr(start_at_utc, 1, 10) = ?`,
        [tenantId, todayPrefix]
      ))!;

      const activeProfessionals = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM professionals WHERE tenant_id = ? AND active = 1 AND verification_status = 'VERIFIED'`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const pendingApprovals = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM self_registrations WHERE tenant_id = ? AND status = 'PENDING_APPROVAL'`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const pendingExtraordinary = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM extraordinary_access_requests WHERE tenant_id = ? AND status = 'PENDING'`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const activePatients = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM patients WHERE tenant_id = ? AND merged_into_patient_id IS NULL`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const totalUnits = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM clinic_units WHERE tenant_id = ? AND active = 1`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const totalRooms = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM clinic_rooms WHERE tenant_id = ? AND active = 1`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const activeServices = Number(
        (
          await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM services WHERE tenant_id = ? AND active = 1`,
            [tenantId]
          )
        )?.cnt ?? 0
      );

      const finStats = hasPermission(auth.activeRole, 'financial:read')
        ? await db.queryOne<Record<string, number>>(
            `SELECT
              COALESCE(SUM(CASE WHEN type = 'RECEIVABLE' AND status = 'PAID' THEN net_amount_cents ELSE 0 END), 0) AS "paidReceivablesCents",
              COALESCE(SUM(CASE WHEN type = 'RECEIVABLE' AND status IN ('PLANNED', 'ELIGIBLE') THEN net_amount_cents ELSE 0 END), 0) AS "openReceivablesCents",
              COALESCE(SUM(CASE WHEN type = 'PAYABLE' AND status = 'PAID' THEN net_amount_cents ELSE 0 END), 0) AS "paidPayablesCents"
             FROM financial_entries WHERE tenant_id = ?`,
            [tenantId]
          )
        : null;

      res.json({
        role: auth.activeRole,
        metrics: {
          ...apptStats,
          activeProfessionals,
          activePatients,
          totalUnits,
          totalRooms,
          activeServices,
          pendingApprovals,
          pendingExtraordinary,
          occupancyPercent: Math.min(
            100,
            Math.round((Number(apptStats.totalToday || 0) / Math.max(1, activeProfessionals * 6)) * 100)
          ),
          financial: finStats,
        },
      });
    })
  );

  router.get(
    '/search',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const q = String(req.query.q || '').trim().toLowerCase();
      if (q.length < 2) return res.json({ results: [] });

      const results: Array<{ type: string; id: string; title: string; subtitle: string; targetTab: string }> = [];

      if (auth.activeRole === UserRole.PLATFORM_ADMIN) {
        const clinics = await db.queryAll<{ id: string; fantasy_name: string; cnpj: string }>(
          'SELECT id, fantasy_name, cnpj FROM clinics WHERE LOWER(fantasy_name) LIKE ? OR cnpj LIKE ? LIMIT 8',
          [`%${q}%`, `%${q}%`]
        );
        for (const c of clinics) {
          results.push({ type: 'CLINIC', id: c.id, title: c.fantasy_name, subtitle: c.cnpj, targetTab: 'clinics' });
        }
        return res.json({ results });
      }

      const tenantId = auth.tenantId!;
      if (hasPermission(auth.activeRole, 'patients:read') && auth.activeRole !== UserRole.PATIENT) {
        if (auth.activeRole === UserRole.PROFESSIONAL) {
          if (auth.professionalId) {
            const nowIso = new Date().toISOString();
            const patients = await db.queryAll<{ id: string; full_name: string; phone: string }>(
              `SELECT DISTINCT p.id, p.full_name, p.phone
               FROM patients p
               WHERE p.tenant_id = ? AND p.merged_into_patient_id IS NULL AND LOWER(p.full_name) LIKE ?
                 AND (
                   EXISTS (SELECT 1 FROM appointments a WHERE a.tenant_id = p.tenant_id AND a.patient_id = p.id AND a.professional_id = ?)
                   OR EXISTS (SELECT 1 FROM clinical_shares cs WHERE cs.tenant_id = p.tenant_id AND cs.patient_id = p.id AND cs.target_professional_id = ? AND cs.status = 'ACTIVE' AND cs.valid_until > ?)
                 )
               LIMIT 6`,
              [tenantId, `%${q}%`, auth.professionalId, auth.professionalId, nowIso]
            );
            for (const p of patients) {
              results.push({ type: 'PATIENT', id: p.id, title: p.full_name, subtitle: p.phone, targetTab: 'patients' });
            }
          }
        } else {
          const patients = await db.queryAll<{ id: string; full_name: string; phone: string }>(
            `SELECT id, full_name, phone FROM patients
             WHERE tenant_id = ? AND merged_into_patient_id IS NULL AND LOWER(full_name) LIKE ? LIMIT 6`,
            [tenantId, `%${q}%`]
          );
          for (const p of patients) {
            results.push({ type: 'PATIENT', id: p.id, title: p.full_name, subtitle: p.phone, targetTab: 'patients' });
          }
        }
      }

      if (hasPermission(auth.activeRole, 'professionals:read')) {
        const profs = await db.queryAll<{
          id: string;
          full_name: string;
          specialty: string;
          council_type: string;
          council_number: string;
        }>(
          `SELECT id, full_name, specialty, council_type, council_number
           FROM professionals WHERE tenant_id = ? AND (LOWER(full_name) LIKE ? OR LOWER(specialty) LIKE ?) LIMIT 6`,
          [tenantId, `%${q}%`, `%${q}%`]
        );
        for (const p of profs) {
          results.push({
            type: 'PROFESSIONAL',
            id: p.id,
            title: p.full_name,
            subtitle: `${p.specialty} · ${p.council_type} ${p.council_number}`,
            targetTab: auth.activeRole === UserRole.PATIENT ? 'professionals' : 'scheduling',
          });
        }
      }

      res.json({ results });
    })
  );

  router.get(
    '/notifications',
    asyncRoute(async (req: AuthedRequest, res) => {
      const rows = await db.queryAll(
        `SELECT id, type, title, message, read_at AS "readAt", created_at AS "createdAt"
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`,
        [req.auth!.userId]
      );
      res.json({ notifications: rows });
    })
  );

  router.post(
    '/notifications/read-all',
    asyncRoute(async (req: AuthedRequest, res) => {
      await db.execute('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [
        new Date().toISOString(),
        req.auth!.userId,
      ]);
      res.json({ message: 'Notificações marcadas como lidas.' });
    })
  );

  router.get(
    '/audit-logs',
    requirePermission(db, 'audit:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const page = Math.max(1, Math.trunc(Number(req.query.page || 1)) || 1);
      const pageSize = Math.min(50, Math.max(5, Math.trunc(Number(req.query.pageSize || 20)) || 20));
      const offset = (page - 1) * pageSize;
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim().toUpperCase() : '';
      const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim().toUpperCase() : '';
      const clinicFilter = typeof req.query.clinicId === 'string' ? req.query.clinicId.trim() : '';

      const conditions: string[] = [];
      const params: SqlParam[] = [];

      if (auth.activeRole !== UserRole.PLATFORM_ADMIN) {
        conditions.push('al.tenant_id = ?');
        params.push(auth.tenantId ?? null);
      } else if (clinicFilter) {
        conditions.push('al.tenant_id = ?');
        params.push(clinicFilter);
      }
      if (outcome) {
        conditions.push('al.outcome = ?');
        params.push(outcome);
      }
      if (actionFilter) {
        conditions.push('UPPER(al.action) LIKE ?');
        params.push(`%${actionFilter}%`);
      }

      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const totalRow = await db.queryOne<{ cnt: number; allowedCount: number; deniedCount: number }>(
        `SELECT COUNT(*) AS cnt,
                COALESCE(SUM(CASE WHEN al.outcome = 'ALLOWED' THEN 1 ELSE 0 END), 0) AS "allowedCount",
                COALESCE(SUM(CASE WHEN al.outcome = 'DENIED' THEN 1 ELSE 0 END), 0) AS "deniedCount"
         FROM audit_logs al ${whereSql}`,
        params
      );
      const total = Number(totalRow?.cnt ?? 0);
      const allowedCount = Number(totalRow?.allowedCount ?? 0);
      const deniedCount = Number(totalRow?.deniedCount ?? 0);

      // Usa inteiros validados para compatibilidade estrita com prepared statements do MySQL
      const safeLimit = Math.min(50, Math.max(5, Math.trunc(pageSize)));
      const safeOffset = Math.max(0, Math.trunc(offset));

      const logs = await db.queryAll(
        `SELECT al.id, al.tenant_id AS "tenantId", c.fantasy_name AS "clinicName",
                al.actor_user_id AS "actorUserId", u.name AS "actorName",
                al.actor_role AS "actorRole", al.action, al.resource_type AS "resourceType",
                al.resource_id AS "resourceId", al.outcome, al.ip_address AS "ipAddress",
                al.details_json AS "detailsJson", al.created_at AS "createdAt"
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         LEFT JOIN clinics c ON c.id = al.tenant_id
         ${whereSql}
         ORDER BY al.created_at DESC
         LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        params
      );

      res.json({ logs, total, allowedCount, deniedCount, page: Math.trunc(page), pageSize: safeLimit });
    })
  );

  return router;
}
