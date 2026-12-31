import { Router } from 'express';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { SECURITY_DEFAULTS } from '../config/env.ts';
import {
  buildOtpAuthUri,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  sha256,
  verifyPassword,
  verifyTotpCode,
} from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { notifyTenantRoles } from '../lib/notifications.ts';
import { checkCouncilRegistrationOnline } from '../lib/council-verification.ts';
import {
  asyncRoute,
  authenticateSession,
  createRateLimiter,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  AccountStatus,
  BRAND_CONFIG,
  inferCouncilTypeFromSpecialty,
  loginSchema,
  maskCPF,
  normalizeDigits,
  registrationStatusCheckSchema,
  selfRegisterSchema,
  SPECIALTY_COUNCIL_MAP,
  updateProfileSchema,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

export interface AuthRouterConfig {
  sessionTtlHours?: number;
  emailVerificationTtlHours?: number;
  passwordResetTtlMinutes?: number;
  accountLockoutAttempts?: number;
  accountLockoutMinutes?: number;
  smtpConfigured?: boolean;
  isProduction?: boolean;
}

export function createAuthRouter(db: AppDatabase, cfg: AuthRouterConfig = {}): Router {
  const router = Router();
  const authLimiter = createRateLimiter(SECURITY_DEFAULTS.authRateLimitMax, SECURITY_DEFAULTS.rateLimitWindowMs);

  const sessionTtlHours = cfg.sessionTtlHours ?? SECURITY_DEFAULTS.sessionTtlHours;
  const emailVerificationTtlHours = cfg.emailVerificationTtlHours ?? SECURITY_DEFAULTS.emailVerificationTtlHours;
  const passwordResetTtlMinutes = cfg.passwordResetTtlMinutes ?? SECURITY_DEFAULTS.passwordResetTtlMinutes;
  const lockoutAttempts = cfg.accountLockoutAttempts ?? SECURITY_DEFAULTS.accountLockoutAttempts;
  const lockoutMinutes = cfg.accountLockoutMinutes ?? SECURITY_DEFAULTS.accountLockoutMinutes;
  const smtpConfigured = cfg.smtpConfigured ?? Boolean(process.env.SMTP_HOST);
  const isProduction = cfg.isProduction ?? process.env.NODE_ENV === 'production';

  // Lista pública mínima de clínicas ativas para seleção no autocadastro
  router.get(
    '/public/clinics',
    asyncRoute(async (_req, res) => {
      const clinics = await db.queryAll(
        `SELECT id, fantasy_name AS "fantasyName", address, phone
         FROM clinics WHERE subscription_status IN ('ACTIVE', 'TRIAL')
         ORDER BY fantasy_name ASC`
      );
      res.json({ clinics });
    })
  );

  // Lista pública mínima de convênios ativos aceitos pela clínica selecionada no autocadastro
  router.get(
    '/public/clinics/:clinicId/insurances',
    asyncRoute(async (req, res) => {
      const clinic = await db.queryOne<{ id: string }>(
        `SELECT id FROM clinics WHERE id = ? AND subscription_status IN ('ACTIVE', 'TRIAL')`,
        [req.params.clinicId]
      );
      if (!clinic) {
        return res.status(404).json({ error: 'Clínica não encontrada ou indisponível.' });
      }
      const insurances = await db.queryAll<{ id: string; name: string }>(
        `SELECT id, name FROM clinic_insurances WHERE tenant_id = ? AND active = 1 ORDER BY LOWER(name) ASC`,
        [clinic.id]
      );
      res.json({ insurances });
    })
  );

  // Lista pública mínima de especialidades ativas da clínica para seleção no autocadastro
  router.get(
    '/public/clinics/:clinicId/specialties',
    asyncRoute(async (req, res) => {
      const clinic = await db.queryOne<{ id: string }>(
        `SELECT id FROM clinics WHERE id = ? AND subscription_status IN ('ACTIVE', 'TRIAL')`,
        [req.params.clinicId]
      );
      if (!clinic) {
        return res.status(404).json({ error: 'Clínica não encontrada ou indisponível.' });
      }
      const rows = await db.queryAll<{ id: string; name: string; councilType: string | null }>(
        `SELECT id, name, council_type AS "councilType"
         FROM specialties
         WHERE tenant_id = ? AND active = 1
         ORDER BY LOWER(name) ASC`,
        [clinic.id]
      );
      const specialties =
        rows.length > 0
          ? rows.map((r) => ({
              id: r.id,
              name: r.name,
              councilType: r.councilType || inferCouncilTypeFromSpecialty(r.name),
            }))
          : SPECIALTY_COUNCIL_MAP.map((s) => ({
              id: `default-${s.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
              name: s.name,
              councilType: s.councilType,
            }));
      res.json({ specialties });
    })
  );

  // Verificação pública de registro profissional no conselho (rate-limited)
  router.post(
    '/public/validate-council',
    authLimiter,
    asyncRoute(async (req, res) => {
      const tenantId = typeof req.body?.tenantId === 'string' ? req.body.tenantId.trim() : '';
      const specialty = typeof req.body?.specialty === 'string' ? req.body.specialty.trim() : '';
      const councilType = typeof req.body?.councilType === 'string' ? req.body.councilType.trim() : '';
      const councilNumber = typeof req.body?.councilNumber === 'string' ? req.body.councilNumber.trim() : '';
      const councilUf = typeof req.body?.councilUf === 'string' ? req.body.councilUf.trim().toUpperCase() : '';

      let customSpecialties: Array<{ name: string; councilType: string | null }> = [];
      let clinicName: string | null = null;
      if (tenantId) {
        const clinic = await db.queryOne<{ id: string; fantasy_name: string }>(
          `SELECT id, fantasy_name FROM clinics WHERE id = ? AND subscription_status IN ('ACTIVE', 'TRIAL')`,
          [tenantId]
        );
        if (clinic) {
          clinicName = clinic.fantasy_name;
          customSpecialties = await db.queryAll<{ name: string; councilType: string | null }>(
            'SELECT name, council_type AS "councilType" FROM specialties WHERE tenant_id = ? AND active = 1',
            [clinic.id]
          );
        }
      }

      const result = await checkCouncilRegistrationOnline({
        specialty,
        councilType: councilType || undefined,
        councilNumber,
        councilUf,
        customSpecialties,
      });

      const pendingMessage = !result.validated
        ? `Seu registro não pode ser validado pelo sistema e aparecerá como pendente para a gestão da ${clinicName || 'clínica'}. Verifique se está regular e fale com a gestão.`
        : null;

      res.json({ ...result, pendingMessage });
    })
  );

  // Autocadastro: Sou Paciente ou Sou Profissional -> sempre PENDING_APPROVAL
  router.post(
    '/register',
    authLimiter,
    asyncRoute(async (req, res) => {
      const parsed = selfRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados de cadastro inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const data = parsed.data;

      const clinic = await db.queryOne<{ id: string; fantasy_name: string; subscription_status: string }>(
        'SELECT id, fantasy_name, subscription_status FROM clinics WHERE id = ?',
        [data.tenantId]
      );

      if (!clinic || clinic.subscription_status === 'SUSPENDED') {
        return res.status(400).json({ error: 'Clínica selecionada não encontrada ou indisponível.' });
      }

      const emailLower = data.email.trim().toLowerCase();
      const exists = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = ?', [emailLower]);
      if (exists) {
        return res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
      }

      const userId = crypto.randomUUID();
      const regId = crypto.randomUUID();
      const role = data.userType === 'PROFESSIONAL' ? UserRole.PROFESSIONAL : UserRole.PATIENT;
      const nowIso = new Date().toISOString();
      const cpfMasked = data.cpf ? maskCPF(data.cpf) : null;
      const verifyToken = generateOpaqueToken(16);

      let resolvedCouncilType: string | null = data.councilType || null;
      let councilValidation: {
        validated: boolean;
        status: string;
        message: string;
        pendingMessage: string | null;
      } | null = null;

      if (data.userType === 'PROFESSIONAL') {
        const clinicSpecs = await db.queryAll<{ name: string; councilType: string | null }>(
          'SELECT name, council_type AS "councilType" FROM specialties WHERE tenant_id = ? AND active = 1',
          [clinic.id]
        );
        resolvedCouncilType =
          data.councilType || inferCouncilTypeFromSpecialty(data.specialty, clinicSpecs);
        const lookup = await checkCouncilRegistrationOnline({
          specialty: data.specialty,
          councilType: resolvedCouncilType,
          councilNumber: data.councilNumber,
          councilUf: data.councilUf,
          customSpecialties: clinicSpecs,
        });
        resolvedCouncilType = lookup.councilType;
        councilValidation = {
          validated: lookup.validated,
          status: lookup.status,
          message: lookup.message,
          pendingMessage: lookup.validated
            ? null
            : `Seu registro não pode ser validado pelo sistema e aparecerá como pendente para a gestão da ${clinic.fantasy_name}. Verifique se está regular e fale com a gestão.`,
        };
      }

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, tenant_id, name, email, password_hash, phone, status, email_verified, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [
            userId,
            clinic.id,
            data.fullName.trim(),
            emailLower,
            hashPassword(data.password),
            data.phone.trim(),
            AccountStatus.PENDING_APPROVAL,
            nowIso,
          ]
        );

        await tx.execute(
          'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), userId, clinic.id, role, 'self-register', nowIso]
        );

        await tx.execute(
          `INSERT INTO self_registrations (
             id, tenant_id, user_id, user_type, full_name, email, phone, cpf_masked, birth_date,
             insurance_info, specialty, specializations, council_type, council_number, council_uf, status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)`,
          [
            regId,
            clinic.id,
            userId,
            data.userType,
            data.fullName.trim(),
            emailLower,
            data.phone.trim(),
            cpfMasked,
            data.birthDate || null,
            data.userType === 'PATIENT' ? data.insuranceInfo?.trim() || null : null,
            data.specialty?.trim() || null,
            data.userType === 'PROFESSIONAL' ? data.specializations?.trim() || null : null,
            resolvedCouncilType,
            data.councilNumber?.trim() || null,
            data.councilUf?.toUpperCase() || null,
            nowIso,
          ]
        );

        await tx.execute(
          `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            sha256(verifyToken),
            new Date(Date.now() + emailVerificationTtlHours * 3600_000).toISOString(),
            nowIso,
          ]
        );

        if (data.userType === 'PROFESSIONAL') {
          await notifyTenantRoles(tx, clinic.id, [UserRole.CLINIC_MANAGER], {
            type: 'PROFESSIONAL_PENDING_APPROVAL',
            title: 'Novo profissional aguardando aprovação',
            message: `${data.fullName} (${resolvedCouncilType}/${data.councilUf} ${data.councilNumber} · ${data.specialty}) solicitou vínculo.`,
          });
        } else {
          await notifyTenantRoles(tx, clinic.id, [UserRole.CLINIC_MANAGER, UserRole.RECEPTION], {
            type: 'PATIENT_PENDING_APPROVAL',
            title: 'Novo paciente aguardando aprovação',
            message: `${data.fullName} solicitou cadastro na clínica ${clinic.fantasy_name}.`,
          });
        }

        await recordAudit(tx, {
          tenantId: clinic.id,
          actorUserId: userId,
          actorRole: role,
          action: 'SELF_REGISTRATION_SUBMITTED',
          resourceType: 'SELF_REGISTRATION',
          resourceId: regId,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
          details: {
            userType: data.userType,
            clinicName: clinic.fantasy_name,
            councilValidated: councilValidation?.validated ?? null,
          },
        });
      });

      return res.status(201).json({
        message: 'Cadastro enviado com sucesso. Seu acesso permanecerá pendente até a aprovação da clínica.',
        registrationId: regId,
        status: AccountStatus.PENDING_APPROVAL,
        clinicName: clinic.fantasy_name,
        emailVerificationRequired: true,
        councilValidation,
        devEmailVerificationToken: smtpConfigured ? undefined : verifyToken,
      });
    })
  );

  router.post(
    '/verify-email',
    asyncRoute(async (req, res) => {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) return res.status(400).json({ error: 'Token de verificação obrigatório.' });

      const row = await db.queryOne<{
        id: string;
        user_id: string;
        expires_at: string;
        used_at: string | null;
      }>('SELECT id, user_id, expires_at, used_at FROM email_verification_tokens WHERE token_hash = ?', [
        sha256(token),
      ]);

      if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Token inválido ou expirado.' });
      }

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE email_verification_tokens SET used_at = ? WHERE id = ?', [
          new Date().toISOString(),
          row.id,
        ]);
        await tx.execute('UPDATE users SET email_verified = 1 WHERE id = ?', [row.user_id]);
      });

      res.json({ message: 'E-mail verificado com sucesso.' });
    })
  );

  // Login com bloqueio após tentativas, MFA TOTP e auditoria
  router.post(
    '/login',
    authLimiter,
    asyncRoute(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Informe e-mail e senha válidos.' });
      }
      const { email, password, totpCode } = parsed.data;
      const emailLower = email.trim().toLowerCase();

      const user = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        clinic_name: string | null;
        clinic_logo_url: string | null;
        clinic_slogan: string | null;
        name: string;
        email: string;
        password_hash: string;
        phone: string | null;
        avatar_url: string | null;
        status: string;
        email_verified: number;
        mfa_enabled: number;
        mfa_secret: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
        clinic_subscription_status: string | null;
      }>(
        `SELECT u.*, c.fantasy_name AS clinic_name, c.logo_url AS clinic_logo_url, c.slogan AS clinic_slogan,
                c.subscription_status AS clinic_subscription_status
         FROM users u
         LEFT JOIN clinics c ON c.id = u.tenant_id
         WHERE LOWER(u.email) = ?`,
        [emailLower]
      );

      if (!user) {
        await recordAudit(db, {
          action: 'LOGIN_FAILED_UNKNOWN_USER',
          resourceType: 'AUTH',
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { email: emailLower },
        });
        return res.status(401).json({ error: 'Credenciais inválidas.' });
      }

      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: 'LOGIN_BLOCKED_LOCKED_ACCOUNT',
          resourceType: 'AUTH',
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(423).json({
          error: `Conta temporariamente bloqueada por excesso de tentativas. Tente novamente em ${lockoutMinutes} minutos.`,
          code: 'ACCOUNT_LOCKED',
        });
      }

      if (!verifyPassword(password, user.password_hash)) {
        const nextFails = (user.failed_login_attempts || 0) + 1;
        const lockUntil =
          nextFails >= lockoutAttempts ? new Date(Date.now() + lockoutMinutes * 60_000).toISOString() : null;
        await db.execute('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?', [
          nextFails,
          lockUntil,
          user.id,
        ]);
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: lockUntil ? 'ACCOUNT_LOCKED_BRUTE_FORCE' : 'LOGIN_FAILED_BAD_PASSWORD',
          resourceType: 'AUTH',
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { failedAttempts: nextFails },
        });
        return res.status(401).json({
          error: lockUntil
            ? `Muitas tentativas incorretas. Conta bloqueada por ${lockoutMinutes} minutos.`
            : 'Credenciais inválidas.',
        });
      }

      if (user.status === AccountStatus.PENDING_APPROVAL) {
        const reg = await db.queryOne<{ created_at: string; user_type: string }>(
          'SELECT created_at, user_type FROM self_registrations WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
          [user.id]
        );
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: 'LOGIN_BLOCKED_PENDING_APPROVAL',
          resourceType: 'AUTH',
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({
          error: 'Seu cadastro está pendente de aprovação pela clínica. Aguarde a confirmação para acessar o sistema.',
          code: 'PENDING_APPROVAL',
          accountStatus: AccountStatus.PENDING_APPROVAL,
          clinicName: user.clinic_name,
          userType: reg?.user_type ?? null,
          submittedAt: reg?.created_at ?? null,
        });
      }

      if (user.status !== AccountStatus.ACTIVE) {
        const reg = await db.queryOne<{ review_notes: string | null; reviewed_at: string | null; user_type: string }>(
          'SELECT review_notes, reviewed_at, user_type FROM self_registrations WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
          [user.id]
        );
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: 'LOGIN_BLOCKED_INACTIVE_ACCOUNT',
          resourceType: 'AUTH',
          outcome: 'DENIED',
          ipAddress: req.ip,
          details: { status: user.status },
        });
        return res.status(403).json({
          error:
            user.status === AccountStatus.REJECTED && reg?.review_notes
              ? `Cadastro não aprovado: ${reg.review_notes}`
              : 'Conta recusada ou suspensa. Entre em contato com o gestor da clínica.',
          code: 'ACCOUNT_INACTIVE',
          accountStatus: user.status,
          clinicName: user.clinic_name,
          reviewNotes: reg?.review_notes ?? null,
          reviewedAt: reg?.reviewed_at ?? null,
        });
      }

      if (user.mfa_enabled && user.mfa_secret) {
        if (!totpCode) {
          return res.status(200).json({
            mfaRequired: true,
            message: 'Informe o código de 6 dígitos do seu aplicativo autenticador.',
          });
        }
        if (!verifyTotpCode(user.mfa_secret, totpCode)) {
          await recordAudit(db, {
            tenantId: user.tenant_id,
            actorUserId: user.id,
            action: 'LOGIN_FAILED_INVALID_MFA',
            resourceType: 'AUTH',
            outcome: 'DENIED',
            ipAddress: req.ip,
          });
          return res.status(401).json({ error: 'Código MFA inválido.', code: 'INVALID_MFA' });
        }
      }

      const roleRows = await db.queryAll<{ role: UserRole }>('SELECT role FROM user_roles WHERE user_id = ?', [
        user.id,
      ]);
      const roles = roleRows.map((r) => r.role);
      const activeRole = roles[0];

      if (
        !roles.includes(UserRole.PLATFORM_ADMIN) &&
        user.tenant_id &&
        user.clinic_subscription_status === 'SUSPENDED'
      ) {
        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          actorRole: activeRole,
          action: 'LOGIN_BLOCKED_CLINIC_SUSPENDED',
          resourceType: 'CLINIC',
          resourceId: user.tenant_id,
          outcome: 'DENIED',
          ipAddress: req.ip,
        });
        return res.status(403).json({
          error:
            'O acesso desta clínica está temporariamente suspenso por pendência financeira ou administrativa. Entre em contato com a administração do GestorClin.',
          code: 'CLINIC_SUSPENDED',
        });
      }

      const sessionToken = generateOpaqueToken(32);
      const csrfToken = generateOpaqueToken(24);
      const sessionId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + sessionTtlHours * 3600_000).toISOString();
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [user.id]);
        await tx.execute(
          `INSERT INTO sessions (id, user_id, tenant_id, active_role, token_hash, csrf_token, mfa_verified, user_agent, ip_address, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sessionId,
            user.id,
            user.tenant_id,
            activeRole,
            sha256(sessionToken),
            csrfToken,
            user.mfa_enabled ? 1 : 0,
            String(req.headers['user-agent'] || '').slice(0, 180),
            req.ip || null,
            expiresAt,
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          actorRole: activeRole,
          action: 'LOGIN_SUCCESS',
          resourceType: 'SESSION',
          resourceId: sessionId,
          outcome: 'ALLOWED',
          ipAddress: req.ip,
        });
      });

      const prof = await db.queryOne<{ id: string; verification_status: string }>(
        'SELECT id, verification_status FROM professionals WHERE user_id = ?',
        [user.id]
      );
      const pat = await db.queryOne<{ id: string }>(
        'SELECT id FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL',
        [user.id]
      );

      res.cookie('cc_session', sessionToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
        maxAge: sessionTtlHours * 3600_000,
      });

      return res.json({
        mfaRequired: false,
        csrfToken,
        accessToken: sessionToken,
        user: {
          id: user.id,
          tenantId: user.tenant_id,
          clinicName: user.clinic_name,
          clinicLogoUrl: user.clinic_logo_url ?? null,
          clinicSlogan: user.clinic_slogan ?? null,
          name: user.name,
          email: user.email,
          phone: user.phone,
          avatarUrl: user.avatar_url,
          status: user.status,
          emailVerified: Boolean(user.email_verified),
          mfaEnabled: Boolean(user.mfa_enabled),
          roles,
          activeRole,
          professionalId: prof?.id ?? null,
          patientId: pat?.id ?? null,
          verificationStatus: prof?.verification_status ?? null,
        },
      });
    })
  );

  // Consulta segura de status de aprovação (ex.: no app mobile para cadastros pendentes ou recusados)
  router.post(
    '/registration-status',
    authLimiter,
    asyncRoute(async (req, res) => {
      const parsed = registrationStatusCheckSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Informe e-mail e senha válidos.' });
      }
      const emailLower = parsed.data.email.trim().toLowerCase();
      const user = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        clinic_name: string | null;
        name: string;
        password_hash: string;
        status: string;
        email_verified: number;
      }>(
        `SELECT u.id, u.tenant_id, c.fantasy_name AS clinic_name, u.name, u.password_hash, u.status, u.email_verified
         FROM users u
         LEFT JOIN clinics c ON c.id = u.tenant_id
         WHERE LOWER(u.email) = ?`,
        [emailLower]
      );

      if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
        return res.status(401).json({ error: 'Credenciais inválidas para consulta de status.' });
      }

      const reg = await db.queryOne<{
        id: string;
        user_type: string;
        status: string;
        reviewed_at: string | null;
        review_notes: string | null;
        created_at: string;
      }>(
        `SELECT id, user_type, status, reviewed_at, review_notes, created_at
         FROM self_registrations WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      );

      return res.json({
        registrationStatus: {
          accountStatus: user.status,
          registrationId: reg?.id ?? null,
          approvalStatus: reg?.status ?? (user.status === AccountStatus.ACTIVE ? 'APPROVED' : user.status),
          userType: reg?.user_type ?? null,
          fullName: user.name,
          clinicName: user.clinic_name,
          emailVerified: Boolean(user.email_verified),
          submittedAt: reg?.created_at ?? null,
          reviewedAt: reg?.reviewed_at ?? null,
          reviewNotes: reg?.review_notes ?? null,
        },
      });
    })
  );

  router.post(
    '/password-reset/request',
    authLimiter,
    asyncRoute(async (req, res) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email) return res.status(400).json({ error: 'Informe o e-mail.' });

      const user = await db.queryOne<{ id: string; tenant_id: string | null }>(
        'SELECT id, tenant_id FROM users WHERE LOWER(email) = ?',
        [email]
      );

      let devResetToken: string | undefined;
      if (user) {
        const token = generateOpaqueToken(16);
        const nowIso = new Date().toISOString();
        await db.execute(
          'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
          [
            crypto.randomUUID(),
            user.id,
            sha256(token),
            new Date(Date.now() + passwordResetTtlMinutes * 60_000).toISOString(),
            nowIso,
          ]
        );

        await recordAudit(db, {
          tenantId: user.tenant_id,
          actorUserId: user.id,
          action: 'PASSWORD_RESET_REQUESTED',
          resourceType: 'AUTH',
          outcome: 'ALLOWED',
          ipAddress: req.ip,
        });

        if (!smtpConfigured) {
          devResetToken = token;
        }
      }

      res.json({
        message: 'Se o e-mail existir na plataforma, enviamos as instruções de recuperação de senha.',
        devResetToken,
      });
    })
  );

  router.post(
    '/password-reset/confirm',
    authLimiter,
    asyncRoute(async (req, res) => {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!token || newPassword.length < 8) {
        return res.status(400).json({ error: 'Token válido e nova senha (mínimo 8 caracteres) são obrigatórios.' });
      }

      const row = await db.queryOne<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
        'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?',
        [sha256(token)]
      );

      if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Token de recuperação inválido ou expirado.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [nowIso, row.id]);
        await tx.execute('UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [
          hashPassword(newPassword),
          row.user_id,
        ]);
        await tx.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
          nowIso,
          row.user_id,
        ]);
        await recordAudit(tx, {
          actorUserId: row.user_id,
          action: 'PASSWORD_RESET_COMPLETED',
          resourceType: 'AUTH',
          outcome: 'ALLOWED',
          ipAddress: req.ip,
        });
      });

      res.json({ message: 'Senha atualizada com sucesso. Faça login novamente.' });
    })
  );

  router.get(
    '/me',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const user = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        clinic_name: string | null;
        clinic_logo_url: string | null;
        clinic_slogan: string | null;
        name: string;
        email: string;
        phone: string | null;
        avatar_url: string | null;
        status: string;
        email_verified: number;
        mfa_enabled: number;
      }>(
        `SELECT u.id, u.tenant_id, c.fantasy_name AS clinic_name, c.logo_url AS clinic_logo_url, c.slogan AS clinic_slogan,
                u.name, u.email, u.phone, u.avatar_url, u.status, u.email_verified, u.mfa_enabled
         FROM users u LEFT JOIN clinics c ON c.id = u.tenant_id
         WHERE u.id = ?`,
        [auth.userId]
      );
      if (!user) {
        return res.status(401).json({ error: 'Sessão inválida ou usuário não encontrado.', code: 'UNAUTHENTICATED' });
      }
      const prof = await db.queryOne<{ id: string; verification_status: string }>(
        'SELECT id, verification_status FROM professionals WHERE user_id = ?',
        [auth.userId]
      );

      res.json({
        csrfToken: auth.csrfToken,
        user: {
          id: user.id,
          tenantId: user.tenant_id,
          clinicName: user.clinic_name,
          clinicLogoUrl: user.clinic_logo_url ?? null,
          clinicSlogan: user.clinic_slogan ?? null,
          name: user.name,
          email: user.email,
          phone: user.phone,
          avatarUrl: user.avatar_url,
          status: user.status,
          emailVerified: Boolean(user.email_verified),
          mfaEnabled: Boolean(user.mfa_enabled),
          roles: auth.roles,
          activeRole: auth.activeRole,
          professionalId: prof?.id ?? null,
          patientId: auth.patientId ?? null,
          verificationStatus: prof?.verification_status ?? null,
        },
      });
    })
  );

  router.get(
    '/profile',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const user = await db.queryOne<{
        id: string;
        tenant_id: string | null;
        clinic_name: string | null;
        name: string;
        email: string;
        phone: string | null;
        avatar_url: string | null;
      }>(
        `SELECT u.id, u.tenant_id, c.fantasy_name AS clinic_name, u.name, u.email, u.phone, u.avatar_url
         FROM users u
         LEFT JOIN clinics c ON c.id = u.tenant_id
         WHERE u.id = ?`,
        [auth.userId]
      );
      if (!user) {
        return res.status(401).json({ error: 'Sessão inválida ou usuário não encontrado.' });
      }

      const prof = await db.queryOne<{
        id: string;
        specialty: string;
        councilType: string;
        councilNumber: string;
        councilUf: string;
        verificationStatus: string;
      }>(
        `SELECT id, specialty, council_type AS "councilType", council_number AS "councilNumber",
                council_uf AS "councilUf", verification_status AS "verificationStatus"
         FROM professionals WHERE user_id = ?`,
        [auth.userId]
      );

      const pat = await db.queryOne<{
        id: string;
        socialName: string | null;
        birthDate: string;
        cpfMasked: string | null;
        address: string | null;
        emergencyContact: string | null;
        legalGuardian: string | null;
        contactPreference: string;
        communicationConsent: number;
        insuranceInfo: string | null;
      }>(
        `SELECT id, social_name AS "socialName", birth_date AS "birthDate", cpf_masked AS "cpfMasked",
                address, emergency_contact AS "emergencyContact", legal_guardian AS "legalGuardian",
                contact_preference AS "contactPreference", communication_consent AS "communicationConsent",
                insurance_info AS "insuranceInfo"
         FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL`,
        [auth.userId]
      );

      res.json({
        profile: {
          id: user.id,
          tenantId: user.tenant_id,
          clinicName: user.clinic_name,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
          avatarUrl: user.avatar_url,
          roles: auth.roles,
          activeRole: auth.activeRole,
        },
        professional: prof || null,
        patient: pat
          ? {
              ...pat,
              communicationConsent: Boolean(pat.communicationConsent),
            }
          : null,
      });
    })
  );

  router.patch(
    '/profile',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const parsed = updateProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados de perfil inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }
      const d = parsed.data;
      const nextName = d.name.trim();
      const nextEmail = d.email ? d.email.trim().toLowerCase() : undefined;

      if (nextEmail) {
        const dup = await db.queryOne<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = ? AND id != ?',
          [nextEmail, auth.userId]
        );
        if (dup) {
          return res.status(409).json({
            error: 'Já existe outro usuário cadastrado com este e-mail.',
            details: { email: ['E-mail já está em uso por outra conta.'] },
          });
        }
      }

      await withTransaction(db, async (tx) => {
        const current = await tx.queryOne<{
          email: string;
          phone: string | null;
          avatar_url: string | null;
          password_hash: string;
        }>('SELECT email, phone, avatar_url, password_hash FROM users WHERE id = ?', [auth.userId]);

        const finalEmail = nextEmail || current!.email;
        const finalPhone = d.phone !== undefined ? (d.phone ? d.phone.trim() : null) : current?.phone ?? null;
        const finalAvatar = d.avatarUrl !== undefined ? (d.avatarUrl || null) : current?.avatar_url ?? null;
        const finalPasswordHash =
          d.newPassword && d.newPassword.length >= 8 ? hashPassword(d.newPassword) : current!.password_hash;

        await tx.execute(
          'UPDATE users SET name = ?, email = ?, phone = ?, avatar_url = ?, password_hash = ? WHERE id = ?',
          [nextName, finalEmail, finalPhone, finalAvatar, finalPasswordHash, auth.userId]
        );

        const prof = await tx.queryOne<{
          id: string;
          specialty: string;
          council_type: string;
          council_number: string;
          council_uf: string;
        }>('SELECT id, specialty, council_type, council_number, council_uf FROM professionals WHERE user_id = ?', [
          auth.userId,
        ]);

        if (prof) {
          await tx.execute(
            `UPDATE professionals SET
               full_name = ?,
               avatar_url = ?,
               specialty = ?,
               council_type = ?,
               council_number = ?,
               council_uf = ?
             WHERE id = ?`,
            [
              nextName,
              finalAvatar,
              d.specialty !== undefined ? d.specialty?.trim() || prof.specialty : prof.specialty,
              d.councilType !== undefined ? d.councilType || prof.council_type : prof.council_type,
              d.councilNumber !== undefined ? d.councilNumber?.trim() || prof.council_number : prof.council_number,
              d.councilUf !== undefined ? d.councilUf?.trim().toUpperCase() || prof.council_uf : prof.council_uf,
              prof.id,
            ]
          );
        }

        const pat = await tx.queryOne<{
          id: string;
          social_name: string | null;
          birth_date: string;
          cpf_masked: string | null;
          cpf_hash: string | null;
          phone: string;
          address: string | null;
          emergency_contact: string | null;
          legal_guardian: string | null;
          contact_preference: string;
          communication_consent: number;
          insurance_info: string | null;
        }>(
          'SELECT * FROM patients WHERE user_id = ? AND merged_into_patient_id IS NULL',
          [auth.userId]
        );

        if (pat) {
          const digitsCpf = d.cpf ? normalizeDigits(d.cpf) : '';
          const nextCpfMasked = digitsCpf.length >= 11 ? maskCPF(digitsCpf) : pat.cpf_masked;
          const nextCpfHash = digitsCpf.length >= 11 ? sha256(digitsCpf) : pat.cpf_hash;

          await tx.execute(
            `UPDATE patients SET
               full_name = ?,
               social_name = ?,
               birth_date = ?,
               cpf_masked = ?,
               cpf_hash = ?,
               phone = ?,
               email = ?,
               address = ?,
               emergency_contact = ?,
               legal_guardian = ?,
               contact_preference = ?,
               communication_consent = ?,
               insurance_info = ?
             WHERE id = ?`,
            [
              nextName,
              d.socialName !== undefined ? (d.socialName ? d.socialName.trim() : null) : pat.social_name,
              d.birthDate !== undefined ? d.birthDate || pat.birth_date : pat.birth_date,
              nextCpfMasked,
              nextCpfHash,
              finalPhone || pat.phone,
              finalEmail,
              d.address !== undefined ? (d.address ? d.address.trim() : null) : pat.address,
              d.emergencyContact !== undefined
                ? d.emergencyContact
                  ? d.emergencyContact.trim()
                  : null
                : pat.emergency_contact,
              d.legalGuardian !== undefined
                ? d.legalGuardian
                  ? d.legalGuardian.trim()
                  : null
                : pat.legal_guardian,
              d.contactPreference || pat.contact_preference,
              d.communicationConsent !== undefined ? (d.communicationConsent ? 1 : 0) : pat.communication_consent,
              d.insuranceInfo !== undefined
                ? d.insuranceInfo
                  ? d.insuranceInfo.trim()
                  : null
                : pat.insurance_info,
              pat.id,
            ]
          );
        }

        await recordAudit(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'USER_PROFILE_UPDATED',
          resourceType: 'USER',
          resourceId: auth.userId,
          outcome: 'ALLOWED',
        });
      });

      res.json({ message: 'Perfil atualizado com sucesso.' });
    })
  );

  router.post(
    '/switch-role',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const role = req.body?.role as UserRole;
      if (!auth.roles.includes(role)) {
        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'ROLE_SWITCH_DENIED',
          resourceType: 'SESSION',
          outcome: 'DENIED',
          details: { attemptedRole: role },
        });
        return res.status(403).json({ error: 'Papel não atribuído a este usuário.' });
      }
      if (role === UserRole.PROFESSIONAL) {
        const prof = await db.queryOne<{
          id: string;
          specialty: string | null;
          council_type: string | null;
          council_number: string | null;
          council_uf: string | null;
          active: number;
        }>(
          'SELECT id, specialty, council_type, council_number, council_uf, active FROM professionals WHERE user_id = ?',
          [auth.userId]
        );
        const hasValidReg =
          Boolean(prof) &&
          Boolean(prof?.specialty?.trim()) &&
          Boolean(prof?.council_type?.trim()) &&
          Boolean(prof?.council_number?.trim()) &&
          prof!.council_number!.trim().toLowerCase() !== 'pendente' &&
          Boolean(prof?.council_uf?.trim());
        if (!hasValidReg) {
          return res.status(400).json({
            error:
              'Para atuar como Profissional de Saúde, preencha primeiro os dados obrigatórios do registro profissional (especialidade, conselho, número e UF) em Configurações → Funções de Usuários.',
            code: 'PROFESSIONAL_REGISTRATION_REQUIRED',
          });
        }
        if (!prof!.active) {
          return res.status(403).json({
            error: 'Seu cadastro profissional está desativado nesta clínica.',
            code: 'PROFESSIONAL_INACTIVE',
          });
        }
      }
      await db.execute('UPDATE sessions SET active_role = ? WHERE id = ?', [role, auth.sessionId]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: role,
        action: 'ROLE_SWITCHED',
        resourceType: 'SESSION',
        resourceId: auth.sessionId,
        outcome: 'ALLOWED',
      });
      res.json({ activeRole: role });
    })
  );

  router.post(
    '/logout',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      await db.execute('UPDATE sessions SET revoked_at = ? WHERE id = ?', [
        new Date().toISOString(),
        auth.sessionId,
      ]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'LOGOUT',
        resourceType: 'SESSION',
        resourceId: auth.sessionId,
        outcome: 'ALLOWED',
        ipAddress: req.ip,
      });
      res.clearCookie('cc_session');
      res.json({ message: 'Sessão encerrada com segurança.' });
    })
  );

  router.get(
    '/sessions',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const rows = await db.queryAll<{
        id: string;
        activeRole: string;
        mfaVerified: number;
        userAgent: string | null;
        ipAddress: string | null;
        expiresAt: string;
        revokedAt: string | null;
        createdAt: string;
      }>(
        `SELECT id, active_role AS "activeRole", mfa_verified AS "mfaVerified", user_agent AS "userAgent",
                ip_address AS "ipAddress", expires_at AS "expiresAt", revoked_at AS "revokedAt", created_at AS "createdAt"
         FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`,
        [auth.userId]
      );

      res.json({
        sessions: rows.map((s) => ({
          ...s,
          mfaVerified: Boolean(s.mfaVerified),
          isCurrent: s.id === auth.sessionId,
        })),
      });
    })
  );

  router.post(
    '/sessions/:sessionId/revoke',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const { sessionId } = req.params;
      const target = await db.queryOne<{ id: string; user_id: string }>(
        'SELECT id, user_id FROM sessions WHERE id = ?',
        [sessionId]
      );

      if (!target || target.user_id !== auth.userId) {
        return res.status(404).json({ error: 'Sessão não encontrada.' });
      }
      const nowIso = new Date().toISOString();
      await db.execute('UPDATE sessions SET revoked_at = ? WHERE id = ?', [nowIso, sessionId]);
      await db.execute(
        `UPDATE mobile_devices SET trust_status = 'REVOKED', revoked_at = ?, revoked_by_user_id = ?, revoked_reason = 'Sessão revogada pelo usuário'
         WHERE session_id = ? AND trust_status = 'ACTIVE'`,
        [nowIso, auth.userId, sessionId]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'SESSION_REVOKED',
        resourceType: 'SESSION',
        resourceId: sessionId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Sessão revogada.' });
    })
  );

  router.post(
    '/mfa/setup',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const user = (await db.queryOne<{ email: string }>('SELECT email FROM users WHERE id = ?', [auth.userId]))!;
      const secret = generateTotpSecret();
      await db.execute('UPDATE users SET mfa_secret = ? WHERE id = ?', [secret, auth.userId]);
      const otpauthUri = buildOtpAuthUri(user.email, BRAND_CONFIG.appName, secret);
      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri);
      res.json({ secret, otpauthUri, qrCodeDataUrl });
    })
  );

  router.post(
    '/mfa/verify-enable',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const code = typeof req.body?.code === 'string' ? normalizeDigits(req.body.code) : '';
      const user = await db.queryOne<{ mfa_secret: string | null }>('SELECT mfa_secret FROM users WHERE id = ?', [
        auth.userId,
      ]);
      if (!user?.mfa_secret || !verifyTotpCode(user.mfa_secret, code)) {
        return res.status(400).json({ error: 'Código TOTP inválido. Verifique o aplicativo autenticador.' });
      }
      await db.execute('UPDATE users SET mfa_enabled = 1 WHERE id = ?', [auth.userId]);
      await db.execute('UPDATE sessions SET mfa_verified = 1 WHERE id = ?', [auth.sessionId]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'MFA_ENABLED',
        resourceType: 'USER',
        resourceId: auth.userId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Autenticação multifator (MFA) ativada com sucesso.' });
    })
  );

  router.post(
    '/mfa/disable',
    authenticateSession(db),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const user = (await db.queryOne<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [
        auth.userId,
      ]))!;
      if (!verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Senha atual incorreta.' });
      }
      await db.execute('UPDATE users SET mfa_enabled = 0, mfa_secret = NULL WHERE id = ?', [auth.userId]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'MFA_DISABLED',
        resourceType: 'USER',
        resourceId: auth.userId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'MFA desativado.' });
    })
  );

  return router;
}
