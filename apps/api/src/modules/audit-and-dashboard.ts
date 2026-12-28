import { Router } from 'express';
import type { AppDatabase, SqlParam } from '../db/database.ts';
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
        const counts = (await db.queryOne<Record<string, number>>(
          `SELECT COUNT(*) AS "totalClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS "activeClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'TRIAL' THEN 1 ELSE 0 END), 0) AS "trialClinics",
                  COALESCE(SUM(CASE WHEN subscription_status = 'SUSPENDED' THEN 1 ELSE 0 END), 0) AS "suspendedClinics"
           FROM clinics`
        ))!;
        const usersRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
        return res.json({ role: auth.activeRole, metrics: { ...counts, totalUsers: Number(usersRow?.cnt ?? 0) } });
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
      const page = Math.max(1, Number(req.query.page || 1));
      const pageSize = Math.min(50, Math.max(5, Number(req.query.pageSize || 20)));
      const offset = (page - 1) * pageSize;
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : '';
      const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim().toUpperCase() : '';

      const conditions: string[] = [];
      const params: SqlParam[] = [];

      if (auth.activeRole !== UserRole.PLATFORM_ADMIN) {
        conditions.push('al.tenant_id = ?');
        params.push(auth.tenantId ?? null);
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
      const totalRow = await db.queryOne<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM audit_logs al ${whereSql}`, params);
      const total = Number(totalRow?.cnt ?? 0);

      const logs = await db.queryAll(
        `SELECT al.id, al.tenant_id AS "tenantId", al.actor_user_id AS "actorUserId", u.name AS "actorName",
                al.actor_role AS "actorRole", al.action, al.resource_type AS "resourceType",
                al.resource_id AS "resourceId", al.outcome, al.ip_address AS "ipAddress",
                al.details_json AS "detailsJson", al.created_at AS "createdAt"
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         ${whereSql}
         ORDER BY al.created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      res.json({ logs, total, page, pageSize });
    })
  );

  return router;
}
