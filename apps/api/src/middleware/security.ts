import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { AppDatabase } from '../db/database.ts';
import { sha256 } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  hasPermission,
  getClinicLocalDayAndTime,
  UserRole,
  AccountStatus,
  ExtraordinaryAccessStatus,
  type Permission,
  type WorkScheduleSlot,
} from '../../../../packages/shared/src/index.ts';

export interface AuthenticatedContext {
  userId: string;
  name: string;
  sessionId: string;
  tenantId: string | null;
  roles: UserRole[];
  activeRole: UserRole;
  mfaVerified: boolean;
  csrfToken: string;
  professionalId?: string | null;
  professionalSpecialty?: string | null;
  professionalCouncilType?: string | null;
  patientId?: string | null;
}

export interface AuthedRequest extends Request {
  auth?: AuthenticatedContext;
}

export function asyncRoute(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}

export function createRateLimiter(maxHits: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (current.count >= maxHits) {
      return res.status(429).json({
        error: 'Muitas tentativas em curto intervalo. Aguarde alguns instantes e tente novamente.',
        code: 'RATE_LIMITED',
      });
    }
    current.count += 1;
    return next();
  };
}

export function authenticateSession(db: AppDatabase): RequestHandler {
  return asyncRoute(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const cookieToken = req.cookies?.cc_session as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const rawToken = bearerToken || cookieToken;

    if (!rawToken) {
      return res.status(401).json({ error: 'Sessão não autenticada.', code: 'UNAUTHENTICATED' });
    }

    const tokenHash = sha256(rawToken);
    const row = await db.queryOne<{
      session_id: string;
      user_id: string;
      user_name: string;
      tenant_id: string | null;
      active_role: UserRole;
      csrf_token: string;
      mfa_verified: number;
      expires_at: string;
      revoked_at: string | null;
      user_status: string;
      locked_until: string | null;
      mfa_enabled: number;
    }>(
      `SELECT s.id AS session_id, s.user_id, s.tenant_id, s.active_role, s.csrf_token, s.mfa_verified,
              s.expires_at, s.revoked_at,
              u.name AS user_name, u.status AS user_status, u.locked_until, u.mfa_enabled
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      [tokenHash]
    );

    if (!row || row.revoked_at) {
      const revokedDevice = await db.queryOne<{ trust_status: string; remote_wipe_pending: number }>(
        `SELECT m.trust_status, m.remote_wipe_pending
         FROM mobile_devices m
         JOIN sessions s ON s.id = m.session_id
         WHERE s.token_hash = ? AND m.trust_status IN ('REVOKED', 'LOST_OR_STOLEN')
         LIMIT 1`,
        [tokenHash]
      );
      if (revokedDevice) {
        return res.status(401).json({
          error: 'Dispositivo bloqueado ou reportado como perdido/roubado. Limpe os dados locais e faça novo login.',
          code: 'DEVICE_REVOKED',
          remoteWipeRequired: Boolean(revokedDevice.remote_wipe_pending || revokedDevice.trust_status === 'LOST_OR_STOLEN'),
        });
      }
      return res.status(401).json({ error: 'Sessão inválida ou revogada.', code: 'SESSION_REVOKED' });
    }

    const activeDevice = await db.queryOne<{ id: string; trust_status: string; remote_wipe_pending: number }>(
      `SELECT id, trust_status, remote_wipe_pending
       FROM mobile_devices
       WHERE session_id = ? AND trust_status IN ('REVOKED', 'LOST_OR_STOLEN')
       LIMIT 1`,
      [row.session_id]
    );
    if (activeDevice) {
      return res.status(401).json({
        error: 'Acesso deste dispositivo foi revogado por segurança.',
        code: 'DEVICE_REVOKED',
        remoteWipeRequired: Boolean(activeDevice.remote_wipe_pending || activeDevice.trust_status === 'LOST_OR_STOLEN'),
      });
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.', code: 'SESSION_EXPIRED' });
    }

    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
      return res.status(423).json({ error: 'Conta temporariamente bloqueada.', code: 'ACCOUNT_LOCKED' });
    }

    if (row.user_status !== AccountStatus.ACTIVE) {
      return res.status(403).json({
        error:
          row.user_status === AccountStatus.PENDING_APPROVAL
            ? 'Seu cadastro ainda está pendente de aprovação.'
            : 'Conta sem permissão de acesso ativo.',
        code: 'ACCOUNT_NOT_ACTIVE',
        accountStatus: row.user_status,
      });
    }

    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (isMutating && !bearerToken && cookieToken) {
      const csrfHeader = req.headers['x-csrf-token'];
      if (!csrfHeader || csrfHeader !== row.csrf_token) {
        await recordAudit(db, {
          tenantId: row.tenant_id,
          actorUserId: row.user_id,
          actorRole: row.active_role,
          action: 'CSRF_VALIDATION_FAILED',
          resourceType: 'SESSION',
          resourceId: row.session_id,
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { path: req.path, method: req.method },
        });
        return res.status(403).json({ error: 'Token CSRF inválido ou ausente.', code: 'CSRF_INVALID' });
      }
    }

    const roleRows = await db.queryAll<{ role: UserRole }>(
      'SELECT role FROM user_roles WHERE user_id = ?',
      [row.user_id]
    );
    const roles = roleRows.map((r) => r.role);

    if (!row.active_role || !roles.includes(row.active_role)) {
      return res.status(403).json({ error: 'Papel ativo não autorizado para este usuário.', code: 'ROLE_FORBIDDEN' });
    }

    if (row.active_role !== UserRole.PLATFORM_ADMIN && row.tenant_id) {
      const clinicState = await db.queryOne<{ subscription_status: string }>(
        'SELECT subscription_status FROM clinics WHERE id = ?',
        [row.tenant_id]
      );
      if (clinicState?.subscription_status === 'SUSPENDED') {
        const allowLogout = req.path === '/logout' || req.originalUrl?.endsWith('/auth/logout');
        if (!allowLogout) {
          return res.status(403).json({
            error:
              'O acesso desta clínica está suspenso por pendência financeira ou administrativa. Regularize a assinatura para reativar.',
            code: 'CLINIC_SUSPENDED',
          });
        }
      }
    }

    const prof = await db.queryOne<{
      id: string;
      specialty: string | null;
      council_type: string | null;
    }>(
      'SELECT id, specialty, council_type FROM professionals WHERE user_id = ?',
      [row.user_id]
    );
    const pat = await db.queryOne<{ id: string }>(
      'SELECT id FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL',
      [row.user_id]
    );

    req.auth = {
      userId: row.user_id,
      name: row.user_name,
      sessionId: row.session_id,
      tenantId: row.tenant_id,
      roles,
      activeRole: row.active_role,
      mfaVerified: Boolean(row.mfa_verified),
      csrfToken: row.csrf_token,
      professionalId: prof?.id ?? null,
      professionalSpecialty: prof?.specialty ?? null,
      professionalCouncilType: prof?.council_type ?? null,
      patientId: pat?.id ?? null,
    };

    next();
  });
}

export function requirePermission(db: AppDatabase, permission: Permission): RequestHandler {
  return asyncRoute(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({ error: 'Não autenticado.' });
    }
    if (!hasPermission(auth.activeRole, permission)) {
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'ACCESS_DENIED_PERMISSION',
        resourceType: permission,
        outcome: 'DENIED',
        ipAddress: req.ip,
        details: { path: req.path, method: req.method },
      });
      return res.status(403).json({
        error: 'Você não possui permissão para executar esta operação.',
        code: 'FORBIDDEN_PERMISSION',
        requiredPermission: permission,
      });
    }
    next();
  });
}

export function requireTenantMatch(
  db: AppDatabase,
  extractTenantId: (req: AuthedRequest) => string | undefined
): RequestHandler {
  return asyncRoute(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) return res.status(401).json({ error: 'Não autenticado.' });

    const targetTenantId = extractTenantId(req);
    if (!targetTenantId) return next();

    if (auth.tenantId !== targetTenantId) {
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CROSS_TENANT_ACCESS_BLOCKED',
        resourceType: 'TENANT',
        resourceId: targetTenantId,
        outcome: 'DENIED',
        ipAddress: req.ip,
        details: { path: req.path, attemptedTenantId: targetTenantId },
      });
      return res.status(403).json({
        error: 'Acesso negado: violação de isolamento entre clínicas.',
        code: 'TENANT_ISOLATION_VIOLATION',
      });
    }
    next();
  });
}

export async function checkProfessionalScheduleAccess(
  db: AppDatabase,
  userId: string,
  tenantId: string,
  now = new Date()
): Promise<{
  allowed: boolean;
  reason: 'IN_SCHEDULE' | 'EXTRAORDINARY_ACTIVE' | 'OUTSIDE_WORK_HOURS' | 'NOT_VERIFIED';
  workWindowToday?: { startTime: string; endTime: string } | null;
  extraordinarySession?: { id: string; sessionExpiresAt: string; purpose: string } | null;
}> {
  const clinic = await db.queryOne<{ timezone: string; settings_json: string }>(
    'SELECT timezone, settings_json FROM clinics WHERE id = ?',
    [tenantId]
  );
  const prof = await db.queryOne<{ id: string; verification_status: string; work_schedule_json: string }>(
    'SELECT id, verification_status, work_schedule_json FROM professionals WHERE user_id = ? AND tenant_id = ?',
    [userId, tenantId]
  );

  if (
    !prof ||
    (prof.verification_status !== 'VERIFIED' && prof.verification_status !== 'IRREGULAR_ACKNOWLEDGED')
  ) {
    return { allowed: false, reason: 'NOT_VERIFIED' };
  }

  const timeZone = clinic?.timezone || 'America/Sao_Paulo';
  const settings = clinic ? JSON.parse(clinic.settings_json) : null;
  const inactivityTimeoutMinutes = settings?.extraordinaryAccess?.inactivityTimeoutMinutes ?? 30;
  const { dayOfWeek, timeHHmm } = getClinicLocalDayAndTime(now, timeZone);

  const schedule = JSON.parse(prof.work_schedule_json) as WorkScheduleSlot[];
  const todaySlot = schedule.find((s) => s.dayOfWeek === dayOfWeek && s.enabled);

  if (todaySlot && timeHHmm >= todaySlot.startTime && timeHHmm <= todaySlot.endTime) {
    return {
      allowed: true,
      reason: 'IN_SCHEDULE',
      workWindowToday: { startTime: todaySlot.startTime, endTime: todaySlot.endTime },
    };
  }

  const nowIso = now.toISOString();
  const activeReq = await db.queryOne<{
    id: string;
    session_expires_at: string;
    last_activity_at: string | null;
    purpose: string;
  }>(
    `SELECT id, session_expires_at, last_activity_at, purpose
     FROM extraordinary_access_requests
     WHERE tenant_id = ? AND requester_user_id = ? AND status = ?
     ORDER BY activated_at DESC LIMIT 1`,
    [tenantId, userId, ExtraordinaryAccessStatus.ACTIVE]
  );

  if (activeReq) {
    const expiresMs = new Date(activeReq.session_expires_at).getTime();
    const lastActMs = activeReq.last_activity_at
      ? new Date(activeReq.last_activity_at).getTime()
      : expiresMs;
    const idleExpired = now.getTime() - lastActMs > inactivityTimeoutMinutes * 60_000;

    if (expiresMs <= now.getTime() || idleExpired) {
      await db.execute('UPDATE extraordinary_access_requests SET status = ? WHERE id = ?', [
        ExtraordinaryAccessStatus.EXPIRED,
        activeReq.id,
      ]);
      await recordAudit(db, {
        tenantId,
        actorUserId: userId,
        actorRole: UserRole.PROFESSIONAL,
        action: 'EXTRAORDINARY_SESSION_EXPIRED',
        resourceType: 'EXTRAORDINARY_ACCESS',
        resourceId: activeReq.id,
        outcome: 'ALLOWED',
        details: { idleExpired },
      });
    } else {
      await db.execute('UPDATE extraordinary_access_requests SET last_activity_at = ? WHERE id = ?', [
        nowIso,
        activeReq.id,
      ]);
      return {
        allowed: true,
        reason: 'EXTRAORDINARY_ACTIVE',
        workWindowToday: todaySlot ? { startTime: todaySlot.startTime, endTime: todaySlot.endTime } : null,
        extraordinarySession: {
          id: activeReq.id,
          sessionExpiresAt: activeReq.session_expires_at,
          purpose: activeReq.purpose,
        },
      };
    }
  }

  return {
    allowed: false,
    reason: 'OUTSIDE_WORK_HOURS',
    workWindowToday: todaySlot ? { startTime: todaySlot.startTime, endTime: todaySlot.endTime } : null,
  };
}
