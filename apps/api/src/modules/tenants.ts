import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { generateOneTimeToken, generateOpaqueToken, hashPassword, sha256 } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { assignPlanToClinicTx, enforceOverdueSubscriptions, parseJsonArray } from '../lib/platform-billing.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  AccountStatus,
  clinicUnitSchema,
  CouncilType,
  CouncilVerificationStatus,
  createClinicSchema,
  DEFAULT_SPECIALTY_TEMPLATES,
  imageDataOrUrlSchema,
  socialLinksSchema,
  SubscriptionStatus,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createTenantsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  // Platform Admin: listar todas as clínicas (sem dados clínicos!)
  router.get(
    '/platform/clinics',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (_req, res) => {
      await enforceOverdueSubscriptions(db).catch(() => {});
      const nowIso = new Date().toISOString();
      const rawClinics = await db.queryAll<Record<string, unknown>>(
        `SELECT c.id, c.fantasy_name AS "fantasyName", c.corporate_name AS "corporateName", c.cnpj,
                c.address, c.phone, c.email, c.website, c.social_links_json AS "socialLinksJson",
                c.logo_url AS "logoUrl", c.slogan, c.primary_color AS "primaryColor",
                c.accent_color AS "accentColor", c.timezone,
                c.subscription_status AS "subscriptionStatus", c.created_at AS "createdAt",
                cs.plan_id AS "planId", cs.plan_name AS "planName", cs.plan_version AS "planVersion",
                cs.billing_mode AS "billingMode", cs.billing_cycle AS "billingCycle",
                cs.annual_discount_percent AS "annualDiscountPercent",
                cs.agreed_price_cents AS "agreedPriceCents",
                cs.monthly_equivalent_cents AS "monthlyEquivalentCents",
                cs.trial_ends_at AS "trialEndsAt",
                cs.next_due_date AS "nextDueDate", cs.due_day AS "dueDay", cs.grace_days AS "graceDays",
                cs.auto_suspend_enabled AS "autoSuspendEnabled", cs.auto_suspended_at AS "autoSuspendedAt",
                cs.auto_suspend_reason AS "autoSuspendReason",
                cs.cancelled_at AS "cancelledAt", cs.cancel_at_period_end AS "cancelAtPeriodEnd",
                cs.last_change_type AS "lastChangeType",
                (SELECT COUNT(*) FROM platform_invoices pi WHERE pi.tenant_id = c.id AND pi.status = 'OVERDUE') AS "overdueInvoicesCount",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id) AS "usersCount",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id AND u.status = 'ACTIVE') AS "activeUsersCount",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id AND u.status = 'PENDING_APPROVAL') AS "pendingUsersCount",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id AND u.locked_until IS NOT NULL AND u.locked_until > ?) AS "lockedUsersCount",
                (SELECT COUNT(*) FROM professionals p WHERE p.tenant_id = c.id) AS "professionalsCount",
                (SELECT COUNT(*) FROM clinic_units cu WHERE cu.tenant_id = c.id) AS "unitsCount",
                (SELECT COUNT(*) FROM self_registrations sr WHERE sr.tenant_id = c.id AND sr.status = 'PENDING_APPROVAL') AS "pendingRegistrationsCount",
                (SELECT COUNT(*) FROM password_reset_tokens prt INNER JOIN users u ON u.id = prt.user_id WHERE u.tenant_id = c.id AND prt.used_at IS NULL AND prt.expires_at > ?) AS "pendingResetsCount"
         FROM clinics c
         LEFT JOIN clinic_subscriptions cs ON cs.tenant_id = c.id
         ORDER BY c.created_at DESC`,
        [nowIso, nowIso]
      );

      const managerRows = await db.queryAll<{
        tenant_id: string;
        user_id: string;
        name: string;
        email: string;
        status: string;
      }>(
        `SELECT ur.tenant_id, u.id AS user_id, u.name, u.email, u.status
         FROM user_roles ur
         INNER JOIN users u ON u.id = ur.user_id
         WHERE ur.role = 'CLINIC_MANAGER' AND ur.tenant_id IS NOT NULL
         ORDER BY u.created_at ASC`
      );

      const managersByTenant = new Map<string, Array<{ id: string; name: string; email: string; status: string }>>();
      for (const m of managerRows) {
        const list = managersByTenant.get(m.tenant_id) ?? [];
        list.push({ id: m.user_id, name: m.name, email: m.email, status: m.status });
        managersByTenant.set(m.tenant_id, list);
      }

      const clinics = rawClinics.map((c) => {
        const id = String(c.id);
        return {
          id,
          fantasyName: String(c.fantasyName),
          corporateName: String(c.corporateName),
          cnpj: String(c.cnpj),
          address: String(c.address),
          phone: String(c.phone),
          email: String(c.email),
          website: c.website ? String(c.website) : '',
          socialLinks: safeParseJson(c.socialLinksJson, {}),
          logoUrl: c.logoUrl ? String(c.logoUrl) : null,
          slogan: c.slogan ? String(c.slogan) : '',
          primaryColor: c.primaryColor ? String(c.primaryColor) : '#134E52',
          accentColor: c.accentColor ? String(c.accentColor) : '#388D72',
          timezone: String(c.timezone),
          subscriptionStatus: String(c.subscriptionStatus),
          createdAt: String(c.createdAt),
          planId: c.planId ? String(c.planId) : null,
          planName: c.planName ? String(c.planName) : null,
          planVersion: c.planVersion ? Number(c.planVersion) : null,
          billingMode: c.billingMode ? String(c.billingMode) : null,
          billingCycle: c.billingCycle ? String(c.billingCycle) : 'MONTHLY',
          annualDiscountPercent: Number(c.annualDiscountPercent ?? 0),
          agreedPriceCents: Number(c.agreedPriceCents ?? 0),
          monthlyEquivalentCents: Number(c.monthlyEquivalentCents ?? c.agreedPriceCents ?? 0),
          trialEndsAt: c.trialEndsAt ? String(c.trialEndsAt) : null,
          nextDueDate: c.nextDueDate ? String(c.nextDueDate) : null,
          dueDay: c.dueDay ? Number(c.dueDay) : 10,
          graceDays: c.graceDays !== null && c.graceDays !== undefined ? Number(c.graceDays) : 5,
          autoSuspendEnabled: c.planId ? Boolean(Number(c.autoSuspendEnabled ?? 1)) : true,
          autoSuspendedAt: c.autoSuspendedAt ? String(c.autoSuspendedAt) : null,
          autoSuspendReason: c.autoSuspendReason ? String(c.autoSuspendReason) : null,
          cancelledAt: c.cancelledAt ? String(c.cancelledAt) : null,
          cancelAtPeriodEnd: Boolean(Number(c.cancelAtPeriodEnd ?? 0)),
          lastChangeType: c.lastChangeType ? String(c.lastChangeType) : null,
          overdueInvoicesCount: Number(c.overdueInvoicesCount ?? 0),
          usersCount: Number(c.usersCount ?? 0),
          activeUsersCount: Number(c.activeUsersCount ?? 0),
          pendingUsersCount: Number(c.pendingUsersCount ?? 0),
          lockedUsersCount: Number(c.lockedUsersCount ?? 0),
          professionalsCount: Number(c.professionalsCount ?? 0),
          unitsCount: Number(c.unitsCount ?? 0),
          pendingRegistrationsCount: Number(c.pendingRegistrationsCount ?? 0),
          pendingResetsCount: Number(c.pendingResetsCount ?? 0),
          managers: managersByTenant.get(id) ?? [],
        };
      });

      res.json({ clinics });
    })
  );

  // Platform Admin: cadastrar nova clínica
  router.post(
    '/platform/clinics',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const parsed = createClinicSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da clínica inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const dup = await db.queryOne('SELECT id FROM clinics WHERE cnpj = ?', [d.cnpj]);
      if (dup) return res.status(409).json({ error: 'CNPJ já cadastrado na plataforma.' });

      const clinicId = `tenant-${crypto.randomUUID().slice(0, 8)}`;
      const unitId = `unit-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      const defaultSchedule = [
        { dayOfWeek: 0, startTime: '00:00', endTime: '00:00', enabled: false },
        { dayOfWeek: 1, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 2, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 3, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 4, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 5, startTime: '08:00', endTime: '17:00', enabled: true },
        { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', enabled: false },
      ];
      const defaultSettings = {
        cancellationPolicyHours: 24,
        noShowFeePercent: 50,
        allowPatientSelfSchedule: true,
        extraordinaryAccess: {
          receptionCanApprove: true,
          receptionMaxMinutes: 60,
          managerMaxMinutes: 240,
          activationDeadlineMinutes: 15,
          maxActivationAttempts: 5,
          inactivityTimeoutMinutes: 30,
          requireMfaWhenEnabled: true,
        },
        retentionPolicyDays: 1825,
        voiceAudioRetentionHours: 24,
        backupSchedule: 'Diário às 02:00 UTC',
      };
      const socialJson = JSON.stringify(d.socialLinks || {});

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinics (
             id, fantasy_name, corporate_name, cnpj, address, phone, email,
             website, social_links_json, slogan, logo_url, primary_color, accent_color,
             timezone, business_hours_json, settings_json, subscription_status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            clinicId,
            d.fantasyName,
            d.corporateName,
            d.cnpj,
            d.address,
            d.phone,
            d.email,
            d.website || null,
            socialJson,
            d.slogan || null,
            d.logoUrl || null,
            d.primaryColor || '#134E52',
            d.accentColor || '#388D72',
            d.timezone,
            JSON.stringify(defaultSchedule),
            JSON.stringify(defaultSettings),
            d.subscriptionStatus,
            nowIso,
          ]
        );

        await tx.execute(
          `INSERT INTO clinic_units (
             id, tenant_id, name, corporate_name, cnpj, address, phone, email, website, social_links_json, active
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            unitId,
            clinicId,
            'Unidade Matriz',
            d.corporateName,
            d.cnpj,
            d.address,
            d.phone,
            d.email,
            d.website || null,
            socialJson,
          ]
        );

        if (d.managerEmail && d.managerName) {
          const mgrId = crypto.randomUUID();
          await tx.execute(
            `INSERT INTO users (id, tenant_id, name, email, password_hash, status, email_verified, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
            [mgrId, clinicId, d.managerName, d.managerEmail.toLowerCase(), hashPassword('Conecta@2026'), AccountStatus.ACTIVE, nowIso]
          );
          await tx.execute(
            'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [crypto.randomUUID(), mgrId, clinicId, UserRole.CLINIC_MANAGER, req.auth!.userId, nowIso]
          );
        }

        for (const tpl of DEFAULT_SPECIALTY_TEMPLATES) {
          await tx.execute(
            `INSERT INTO clinical_specialty_templates (
               id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, created_by, updated_at, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
            [
              `tpl-${clinicId.replace(/^tenant-/, '')}-${tpl.specialtyName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
              clinicId,
              tpl.specialtyName,
              tpl.title,
              tpl.description,
              JSON.stringify(tpl.fields),
              req.auth!.userId,
              nowIso,
              nowIso,
            ]
          );
        }

        if (d.planId) {
          await assignPlanToClinicTx(tx, {
            tenantId: clinicId,
            planId: d.planId,
            billingCycle: d.billingCycle,
            selectedSpecialties: d.selectedSpecialties,
            contractedUnitsCount: d.contractedUnitsCount ?? 1,
            contractedProfessionalsCount: d.contractedProfessionalsCount ?? 0,
            customDiscountCents: d.customDiscountCents ?? 0,
            dueDay: d.dueDay ?? 10,
            graceDays: d.graceDays,
            startTrial: d.startTrial ?? d.subscriptionStatus === SubscriptionStatus.TRIAL,
            trialDays: d.trialDays ?? 7,
            autoSuspendEnabled: d.autoSuspendEnabled ?? true,
            generateInitialInvoice: d.generateInitialInvoice ?? false,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.activeRole,
          });
        }

        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_CREATED',
          resourceType: 'CLINIC',
          resourceId: clinicId,
          outcome: 'ALLOWED',
          details: { fantasyName: d.fantasyName, cnpj: d.cnpj, planId: d.planId ?? null },
        });
      });

      res.status(201).json({ id: clinicId, message: 'Clínica criada com isolamento dedicado.' });
    })
  );

  // Platform Admin: atualizar status SaaS da assinatura
  router.patch(
    '/platform/clinics/:clinicId/subscription',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const status = req.body?.subscriptionStatus;
      if (!Object.values(SubscriptionStatus).includes(status)) {
        return res.status(400).json({ error: 'Status de assinatura inválido.' });
      }
      await db.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [status, clinicId]);
      await recordAudit(db, {
        tenantId: clinicId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_SUBSCRIPTION_UPDATED',
        resourceType: 'CLINIC',
        resourceId: clinicId,
        outcome: 'ALLOWED',
        details: { subscriptionStatus: status },
      });
      res.json({ message: 'Assinatura atualizada.' });
    })
  );

  // Platform Admin: detalhes administrativos de uma clínica (sem dados clínicos)
  router.get(
    '/platform/clinics/:clinicId',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req, res) => {
      const { clinicId } = req.params;
      const clinic = await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [clinicId]);
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const units = await db.queryAll(
        `SELECT id, name, address, phone, email, active FROM clinic_units WHERE tenant_id = ? ORDER BY name`,
        [clinicId]
      );
      const managers = await db.queryAll(
        `SELECT u.id, u.name, u.email, u.phone, u.status, u.email_verified AS "emailVerified",
                u.mfa_enabled AS "mfaEnabled", u.locked_until AS "lockedUntil", u.created_at AS "createdAt"
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.tenant_id = ? AND ur.role = 'CLINIC_MANAGER'
         ORDER BY u.created_at ASC`,
        [clinicId]
      );
      const roleBreakdown = await db.queryAll<{ role: string; cnt: number }>(
        `SELECT ur.role, COUNT(*) AS cnt
         FROM user_roles ur
         INNER JOIN users u ON u.id = ur.user_id
         WHERE u.tenant_id = ?
         GROUP BY ur.role`,
        [clinicId]
      );

      const subscriptionRow = await db.queryOne<Record<string, unknown>>(
        `SELECT * FROM clinic_subscriptions WHERE tenant_id = ?`,
        [clinicId]
      );

      res.json({
        clinic: {
          id: String(clinic.id),
          fantasyName: String(clinic.fantasy_name),
          corporateName: String(clinic.corporate_name),
          cnpj: String(clinic.cnpj),
          address: String(clinic.address),
          phone: String(clinic.phone),
          email: String(clinic.email),
          website: clinic.website ? String(clinic.website) : '',
          socialLinks: safeParseJson(clinic.social_links_json, {}),
          slogan: clinic.slogan ? String(clinic.slogan) : '',
          logoUrl: clinic.logo_url ? String(clinic.logo_url) : null,
          primaryColor: String(clinic.primary_color || '#134E52'),
          accentColor: String(clinic.accent_color || '#388D72'),
          timezone: String(clinic.timezone || 'America/Sao_Paulo'),
          subscriptionStatus: String(clinic.subscription_status),
          createdAt: String(clinic.created_at),
        },
        subscription: subscriptionRow
          ? {
              id: String(subscriptionRow.id),
              planId: subscriptionRow.plan_id ? String(subscriptionRow.plan_id) : null,
              planName: subscriptionRow.plan_name ? String(subscriptionRow.plan_name) : null,
              planVersion: Number(subscriptionRow.plan_version ?? 1),
              billingMode: String(subscriptionRow.billing_mode || 'FIXED'),
              selectedSpecialties: parseJsonArray(subscriptionRow.selected_specialties_json),
              contractedSpecialtiesCount: Number(subscriptionRow.contracted_specialties_count ?? 1),
              contractedUnitsCount: Number(subscriptionRow.contracted_units_count ?? 1),
              contractedProfessionalsCount: Number(subscriptionRow.contracted_professionals_count ?? 0),
              customDiscountCents: Number(subscriptionRow.custom_discount_cents ?? 0),
              agreedPriceCents: Number(subscriptionRow.agreed_price_cents ?? 0),
              monthlyEquivalentCents: Number(subscriptionRow.monthly_equivalent_cents ?? subscriptionRow.agreed_price_cents ?? 0),
              billingCycle: String(subscriptionRow.billing_cycle || 'MONTHLY'),
              annualDiscountPercent: Number(subscriptionRow.annual_discount_percent ?? 0),
              dueDay: Number(subscriptionRow.due_day ?? 10),
              graceDays: Number(subscriptionRow.grace_days ?? 5),
              trialEndsAt: subscriptionRow.trial_ends_at ? String(subscriptionRow.trial_ends_at) : null,
              nextDueDate: subscriptionRow.next_due_date ? String(subscriptionRow.next_due_date) : null,
              lastPaidAt: subscriptionRow.last_paid_at ? String(subscriptionRow.last_paid_at) : null,
              autoSuspendEnabled: Boolean(Number(subscriptionRow.auto_suspend_enabled ?? 1)),
              autoSuspendedAt: subscriptionRow.auto_suspended_at ? String(subscriptionRow.auto_suspended_at) : null,
              autoSuspendReason: subscriptionRow.auto_suspend_reason ? String(subscriptionRow.auto_suspend_reason) : null,
              cancelledAt: subscriptionRow.cancelled_at ? String(subscriptionRow.cancelled_at) : null,
              cancelReason: subscriptionRow.cancel_reason ? String(subscriptionRow.cancel_reason) : null,
              cancelAtPeriodEnd: Boolean(Number(subscriptionRow.cancel_at_period_end ?? 0)),
              lastChangeType: subscriptionRow.last_change_type ? String(subscriptionRow.last_change_type) : null,
            }
          : null,
        units,
        managers,
        roleBreakdown: roleBreakdown.map((r) => ({ role: r.role, count: Number(r.cnt ?? 0) })),
      });
    })
  );

  // Platform Admin: editar completamente os dados cadastrais/visuais de uma clínica
  router.patch(
    '/platform/clinics/:clinicId',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const current = await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [clinicId]);
      if (!current) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const body = req.body || {};
      const nextFantasy =
        body.fantasyName !== undefined ? String(body.fantasyName).trim() : String(current.fantasy_name);
      const nextCorporate =
        body.corporateName !== undefined ? String(body.corporateName).trim() : String(current.corporate_name);
      const nextCnpj = body.cnpj !== undefined ? String(body.cnpj).trim() : String(current.cnpj);
      const nextAddress = body.address !== undefined ? String(body.address).trim() : String(current.address);
      const nextPhone = body.phone !== undefined ? String(body.phone).trim() : String(current.phone);
      const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() : String(current.email);
      const nextWebsite =
        body.website !== undefined
          ? String(body.website || '').trim() || null
          : current.website
          ? String(current.website)
          : null;
      const nextSlogan =
        body.slogan !== undefined
          ? String(body.slogan || '').trim() || null
          : current.slogan
          ? String(current.slogan)
          : null;
      const nextTimezone =
        body.timezone !== undefined ? String(body.timezone).trim() : String(current.timezone || 'America/Sao_Paulo');
      const nextPrimaryColor =
        body.primaryColor !== undefined ? String(body.primaryColor).trim() : String(current.primary_color || '#134E52');
      const nextAccentColor =
        body.accentColor !== undefined ? String(body.accentColor).trim() : String(current.accent_color || '#388D72');
      const nextStatus =
        body.subscriptionStatus !== undefined ? String(body.subscriptionStatus) : String(current.subscription_status);

      if (nextFantasy.length < 2 || nextCorporate.length < 2) {
        return res.status(400).json({ error: 'Nome fantasia e razão social devem ter ao menos 2 caracteres.' });
      }
      if (nextCnpj.length < 14 || nextCnpj.length > 20) {
        return res.status(400).json({ error: 'Informe um CNPJ válido.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail institucional válido.' });
      }
      if (nextAddress.length < 5) {
        return res.status(400).json({ error: 'Informe o endereço completo da clínica.' });
      }
      if (nextPhone.length < 8) {
        return res.status(400).json({ error: 'Informe um telefone válido.' });
      }
      if (!/^#[0-9A-Fa-f]{6}$/.test(nextPrimaryColor) || !/^#[0-9A-Fa-f]{6}$/.test(nextAccentColor)) {
        return res.status(400).json({ error: 'As cores da marca devem estar no formato hexadecimal (#RRGGBB).' });
      }
      if (!Object.values(SubscriptionStatus).includes(nextStatus as SubscriptionStatus)) {
        return res.status(400).json({ error: 'Status de assinatura inválido.' });
      }
      if (body.logoUrl !== undefined) {
        const logoValidation = imageDataOrUrlSchema.safeParse(body.logoUrl);
        if (!logoValidation.success) {
          return res.status(400).json({ error: logoValidation.error.issues[0]?.message || 'Logo inválida.' });
        }
      }
      if (body.socialLinks !== undefined) {
        const socialValidation = socialLinksSchema.safeParse(body.socialLinks);
        if (!socialValidation.success) {
          return res.status(400).json({ error: 'Redes sociais inválidas.' });
        }
      }
      if (nextWebsite && !/^https?:\/\//i.test(nextWebsite)) {
        return res.status(400).json({ error: 'O website deve começar com http:// ou https://.' });
      }

      const dup = await db.queryOne<{ id: string }>('SELECT id FROM clinics WHERE cnpj = ? AND id <> ?', [
        nextCnpj,
        clinicId,
      ]);
      if (dup) {
        return res.status(409).json({ error: 'Já existe outra clínica cadastrada com este CNPJ.' });
      }

      const nextSocialJson =
        body.socialLinks !== undefined
          ? JSON.stringify(body.socialLinks || {})
          : current.social_links_json
          ? String(current.social_links_json)
          : '{}';
      const nextLogoUrl =
        body.logoUrl !== undefined
          ? body.logoUrl || null
          : current.logo_url
          ? String(current.logo_url)
          : null;

      await db.execute(
        `UPDATE clinics SET
           fantasy_name = ?,
           corporate_name = ?,
           cnpj = ?,
           address = ?,
           phone = ?,
           email = ?,
           website = ?,
           social_links_json = ?,
           slogan = ?,
           logo_url = ?,
           primary_color = ?,
           accent_color = ?,
           timezone = ?,
           subscription_status = ?
         WHERE id = ?`,
        [
          nextFantasy,
          nextCorporate,
          nextCnpj,
          nextAddress,
          nextPhone,
          nextEmail,
          nextWebsite,
          nextSocialJson,
          nextSlogan,
          nextLogoUrl,
          nextPrimaryColor,
          nextAccentColor,
          nextTimezone,
          nextStatus,
          clinicId,
        ]
      );

      if (body.planId) {
        await withTransaction(db, async (tx) => {
          await assignPlanToClinicTx(tx, {
            tenantId: clinicId,
            planId: String(body.planId),
            billingCycle: body.billingCycle === 'ANNUAL' ? 'ANNUAL' : body.billingCycle === 'MONTHLY' ? 'MONTHLY' : undefined,
            selectedSpecialties: Array.isArray(body.selectedSpecialties)
              ? body.selectedSpecialties.map((s: unknown) => String(s))
              : undefined,
            contractedUnitsCount:
              body.contractedUnitsCount !== undefined ? Number(body.contractedUnitsCount) : undefined,
            contractedProfessionalsCount:
              body.contractedProfessionalsCount !== undefined ? Number(body.contractedProfessionalsCount) : undefined,
            customDiscountCents:
              body.customDiscountCents !== undefined ? Number(body.customDiscountCents) : undefined,
            dueDay: body.dueDay !== undefined ? Number(body.dueDay) : undefined,
            graceDays: body.graceDays !== undefined ? Number(body.graceDays) : undefined,
            startTrial: body.startTrial !== undefined ? Boolean(body.startTrial) : undefined,
            trialDays: body.trialDays !== undefined ? Number(body.trialDays) : undefined,
            autoSuspendEnabled:
              body.autoSuspendEnabled !== undefined ? Boolean(body.autoSuspendEnabled) : undefined,
            generateInitialInvoice: Boolean(body.generateInitialInvoice),
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.activeRole,
          });
        });
      }

      await recordAudit(db, {
        tenantId: clinicId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_UPDATED_BY_PLATFORM',
        resourceType: 'CLINIC',
        resourceId: clinicId,
        outcome: 'ALLOWED',
        details: { fantasyName: nextFantasy, cnpj: nextCnpj, subscriptionStatus: nextStatus, planId: body.planId ?? null },
      });

      res.json({ message: 'Dados da clínica atualizados com sucesso.' });
    })
  );

  // Platform Admin: excluir clínica permanentemente (com auditoria prévia e proteção a admins globais)
  router.delete(
    '/platform/clinics/:clinicId',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const clinic = await db.queryOne<{ id: string; fantasy_name: string; cnpj: string }>(
        'SELECT id, fantasy_name, cnpj FROM clinics WHERE id = ?',
        [clinicId]
      );
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      await withTransaction(db, async (tx) => {
        const tenantUsers = await tx.queryAll<{ id: string }>(
          'SELECT id FROM users WHERE tenant_id = ?',
          [clinicId]
        );
        const platformAdminRows = await tx.queryAll<{ user_id: string }>(
          `SELECT user_id FROM user_roles WHERE role = 'PLATFORM_ADMIN'`
        );
        const platformAdminIds = new Set(platformAdminRows.map((r) => r.user_id));

        // 1. Limpar filhos dependentes em ordem estrita (seguro para MySQL/PostgreSQL/SQLite com FKs ativas)
        const tenantTablesInDeleteOrder = [
          'document_signatures',
          'issued_documents',
          'document_template_versions',
          'document_templates',
          'documents',
          'clinical_voice_sessions',
          'clinical_voice_consents',
          'clinical_record_versions',
          'clinical_record_addenda',
          'clinical_records',
          'clinical_shares',
          'clinical_specialty_templates',
          'professional_repasses',
          'financial_entries',
          'financial_categories',
          'cost_centers',
          'notification_dispatches',
          'notification_preferences',
          'clinic_notification_channels',
          'mobile_devices',
          'extraordinary_access_requests',
          'professional_blocks',
          'waiting_list',
          'appointments',
          'self_registrations',
          'professionals',
          'patients',
          'clinic_rooms',
          'clinic_units',
          'services',
          'specialties',
          'platform_invoices',
          'clinic_subscriptions',
          'sessions',
          'user_roles',
        ] as const;

        for (const table of tenantTablesInDeleteOrder) {
          await tx.execute(`DELETE FROM ${table} WHERE tenant_id = ?`, [clinicId]);
        }

        // 2. Excluir a clínica somente após remover todos os registros vinculados
        await tx.execute('DELETE FROM clinics WHERE id = ?', [clinicId]);

        // 3. Remover contas exclusivas da clínica (preservando sempre PLATFORM_ADMIN)
        for (const u of tenantUsers) {
          if (platformAdminIds.has(u.id)) continue;
          await tx.execute('DELETE FROM notifications WHERE user_id = ?', [u.id]);
          await tx.execute('DELETE FROM sessions WHERE user_id = ?', [u.id]);
          await tx.execute('DELETE FROM password_reset_tokens WHERE user_id = ?', [u.id]);
          await tx.execute('DELETE FROM email_verification_tokens WHERE user_id = ?', [u.id]);
          await tx.execute('DELETE FROM user_roles WHERE user_id = ?', [u.id]);
          await tx.execute('DELETE FROM users WHERE id = ?', [u.id]);
        }

        await recordAudit(tx, {
          tenantId: null,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_DELETED_BY_PLATFORM',
          resourceType: 'CLINIC',
          resourceId: clinicId,
          outcome: 'ALLOWED',
          details: { fantasyName: clinic.fantasy_name, cnpj: clinic.cnpj },
        });
      });

      res.json({ message: `Clínica "${clinic.fantasy_name}" excluída com sucesso.` });
    })
  );

  // Platform Admin: ativar clínica em 1 clique (e opcionalmente liberar gestores pendentes)
  router.post(
    '/platform/clinics/:clinicId/activate',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const activatePendingManagers = Boolean(req.body?.activatePendingManagers ?? true);
      const clinic = await db.queryOne<{ id: string; fantasy_name: string }>(
        'SELECT id, fantasy_name FROM clinics WHERE id = ?',
        [clinicId]
      );
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
          SubscriptionStatus.ACTIVE,
          clinicId,
        ]);

        if (activatePendingManagers) {
          const pendingMgrs = await tx.queryAll<{ id: string }>(
            `SELECT u.id FROM users u
             INNER JOIN user_roles ur ON ur.user_id = u.id
             WHERE u.tenant_id = ? AND ur.role = 'CLINIC_MANAGER' AND u.status IN ('PENDING_APPROVAL', 'SUSPENDED')`,
            [clinicId]
          );
          for (const mgr of pendingMgrs) {
            await tx.execute(
              'UPDATE users SET status = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?',
              [AccountStatus.ACTIVE, mgr.id]
            );
          }
        }

        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_ACTIVATED_BY_PLATFORM',
          resourceType: 'CLINIC',
          resourceId: clinicId,
          outcome: 'ALLOWED',
          details: { fantasyName: clinic.fantasy_name, activatePendingManagers },
        });
      });

      res.json({ message: `Clínica "${clinic.fantasy_name}" ativada com sucesso.` });
    })
  );

  // Platform Admin: adicionar gestor a uma clínica
  router.post(
    '/platform/clinics/:clinicId/managers',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const clinic = await db.queryOne<{ id: string; fantasy_name: string }>(
        'SELECT id, fantasy_name FROM clinics WHERE id = ?',
        [clinicId]
      );
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const phone = String(req.body?.phone || '').trim() || null;
      const suppliedPassword = typeof req.body?.initialPassword === 'string' ? req.body.initialPassword.trim() : '';

      if (name.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Informe nome completo (mín. 3 letras) e e-mail válido.' });
      }
      if (suppliedPassword && suppliedPassword.length < 8) {
        return res.status(400).json({ error: 'A senha inicial deve ter ao menos 8 caracteres.' });
      }

      const existing = await db.queryOne<{ id: string }>('SELECT id FROM users WHERE LOWER(email) = ?', [email]);
      if (existing) {
        return res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
      }

      const generated = !suppliedPassword;
      const tempPassword = suppliedPassword || `Gc@${generateOneTimeToken(8)}`;
      const mgrId = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, tenant_id, name, email, password_hash, phone, status, email_verified, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [mgrId, clinicId, name, email, hashPassword(tempPassword), phone, AccountStatus.ACTIVE, nowIso]
        );
        await tx.execute(
          'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), mgrId, clinicId, UserRole.CLINIC_MANAGER, req.auth!.userId, nowIso]
        );
        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_MANAGER_CREATED_BY_PLATFORM',
          resourceType: 'USER',
          resourceId: mgrId,
          outcome: 'ALLOWED',
          details: { clinicName: clinic.fantasy_name, email },
        });
      });

      res.status(201).json({
        id: mgrId,
        message: 'Gestor criado com sucesso.',
        temporaryPassword: generated ? tempPassword : null,
      });
    })
  );

  // Platform Admin: editar dados de um gestor vinculado à clínica
  router.patch(
    '/platform/clinics/:clinicId/managers/:userId',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId, userId } = req.params;
      const clinic = await db.queryOne<{ id: string; fantasy_name: string }>(
        'SELECT id, fantasy_name FROM clinics WHERE id = ?',
        [clinicId]
      );
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const manager = await db.queryOne<{
        id: string;
        name: string;
        email: string;
        phone: string | null;
        status: string;
      }>(
        `SELECT u.id, u.name, u.email, u.phone, u.status
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.id = ? AND u.tenant_id = ? AND ur.role = ?`,
        [userId, clinicId, UserRole.CLINIC_MANAGER]
      );
      if (!manager) return res.status(404).json({ error: 'Gestor não encontrado nesta clínica.' });

      const isPlatformAdmin = await db.queryOne<{ id: string }>(
        'SELECT id FROM user_roles WHERE user_id = ? AND role = ?',
        [userId, UserRole.PLATFORM_ADMIN]
      );
      if (isPlatformAdmin) {
        return res.status(403).json({ error: 'Não é permitido alterar uma conta de Administrador da Plataforma por esta área.' });
      }

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : manager.name;
      const email = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : manager.email;
      const phone = req.body?.phone !== undefined ? (String(req.body.phone).trim() || null) : manager.phone;
      const allowedStatuses = new Set<string>([
        AccountStatus.ACTIVE,
        AccountStatus.SUSPENDED,
        AccountStatus.PENDING_APPROVAL,
      ]);
      const nextStatus = req.body?.status !== undefined ? String(req.body.status).trim() : manager.status;

      if (name.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Informe nome completo (mín. 3 letras) e e-mail válido.' });
      }
      if (!allowedStatuses.has(nextStatus)) {
        return res.status(400).json({ error: 'Status de conta inválido.' });
      }

      const emailConflict = await db.queryOne<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ?',
        [email, userId]
      );
      if (emailConflict) {
        return res.status(409).json({ error: 'Já existe outro usuário cadastrado com este e-mail.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        if (nextStatus === AccountStatus.ACTIVE) {
          await tx.execute(
            `UPDATE users
             SET name = ?, email = ?, phone = ?, status = ?, failed_login_attempts = 0, locked_until = NULL
             WHERE id = ? AND tenant_id = ?`,
            [name, email, phone, nextStatus, userId, clinicId]
          );
        } else {
          await tx.execute(
            `UPDATE users
             SET name = ?, email = ?, phone = ?, status = ?
             WHERE id = ? AND tenant_id = ?`,
            [name, email, phone, nextStatus, userId, clinicId]
          );
        }

        if (nextStatus === AccountStatus.SUSPENDED) {
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
            nowIso,
            userId,
          ]);
        }

        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_MANAGER_UPDATED_BY_PLATFORM',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: {
            clinicName: clinic.fantasy_name,
            previousEmail: manager.email,
            email,
            previousStatus: manager.status,
            status: nextStatus,
          },
        });
      });

      res.json({
        message: 'Gestor atualizado com sucesso.',
        manager: { id: userId, name, email, phone, status: nextStatus },
      });
    })
  );

  // Platform Admin: excluir gestor vinculado à clínica (ou remover apenas o papel se possuir outros perfis)
  router.delete(
    '/platform/clinics/:clinicId/managers/:userId',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId, userId } = req.params;
      if (userId === req.auth!.userId) {
        return res.status(403).json({ error: 'Você não pode excluir sua própria conta.' });
      }

      const clinic = await db.queryOne<{ id: string; fantasy_name: string }>(
        'SELECT id, fantasy_name FROM clinics WHERE id = ?',
        [clinicId]
      );
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const manager = await db.queryOne<{ id: string; name: string; email: string }>(
        `SELECT u.id, u.name, u.email
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.id = ? AND u.tenant_id = ? AND ur.role = ?`,
        [userId, clinicId, UserRole.CLINIC_MANAGER]
      );
      if (!manager) return res.status(404).json({ error: 'Gestor não encontrado nesta clínica.' });

      const allRoles = await db.queryAll<{ role: string }>(
        'SELECT role FROM user_roles WHERE user_id = ?',
        [userId]
      );
      if (allRoles.some((r) => r.role === UserRole.PLATFORM_ADMIN)) {
        return res.status(403).json({ error: 'Não é permitido excluir uma conta de Administrador da Plataforma.' });
      }

      const otherRoles = allRoles.filter((r) => r.role !== UserRole.CLINIC_MANAGER);
      const profRow = await db.queryOne<{ id: string }>(
        'SELECT id FROM professionals WHERE user_id = ?',
        [userId]
      );
      const nowIso = new Date().toISOString();
      const onlyRemoveRole = otherRoles.length > 0 || Boolean(profRow);

      await withTransaction(db, async (tx) => {
        if (onlyRemoveRole) {
          await tx.execute('DELETE FROM user_roles WHERE user_id = ? AND role = ?', [
            userId,
            UserRole.CLINIC_MANAGER,
          ]);
          await tx.execute(
            'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND active_role = ? AND revoked_at IS NULL',
            [nowIso, userId, UserRole.CLINIC_MANAGER]
          );
        } else {
          await tx.execute('DELETE FROM notification_dispatches WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM notification_preferences WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM mobile_devices WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM notifications WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM extraordinary_access_requests WHERE requester_user_id = ?', [userId]);
          await tx.execute('DELETE FROM self_registrations WHERE user_id = ?', [userId]);
          await tx.execute('UPDATE patients SET user_id = NULL WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM password_reset_tokens WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM email_verification_tokens WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM user_roles WHERE user_id = ?', [userId]);
          await tx.execute('DELETE FROM users WHERE id = ?', [userId]);
        }

        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: onlyRemoveRole
            ? 'CLINIC_MANAGER_ROLE_REMOVED_BY_PLATFORM'
            : 'CLINIC_MANAGER_DELETED_BY_PLATFORM',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: {
            clinicName: clinic.fantasy_name,
            name: manager.name,
            email: manager.email,
            mode: onlyRemoveRole ? 'ROLE_REMOVED' : 'USER_DELETED',
          },
        });
      });

      res.json({
        message: onlyRemoveRole
          ? `Papel de gestor removido de "${manager.name}". Os demais perfis vinculados foram preservados.`
          : `Gestor "${manager.name}" excluído com sucesso.`,
        mode: onlyRemoveRole ? 'ROLE_REMOVED' : 'USER_DELETED',
      });
    })
  );

  // Platform Admin: estatísticas agregadas não clínicas da plataforma
  router.get(
    '/platform/stats',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (_req, res) => {
      const roles = await db.queryAll<{ role: string; cnt: number }>(
        `SELECT role, COUNT(*) AS cnt FROM user_roles GROUP BY role ORDER BY cnt DESC`
      );
      const topClinics = await db.queryAll<Record<string, unknown>>(
        `SELECT c.id, c.fantasy_name AS "fantasyName", c.subscription_status AS "subscriptionStatus",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id) AS "usersCount",
                (SELECT COUNT(*) FROM professionals p WHERE p.tenant_id = c.id) AS "professionalsCount",
                (SELECT COUNT(*) FROM clinic_units cu WHERE cu.tenant_id = c.id) AS "unitsCount",
                (SELECT COUNT(*) FROM patients pt WHERE pt.tenant_id = c.id AND pt.merged_into_patient_id IS NULL) AS "patientsCount"
         FROM clinics c
         ORDER BY (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id) DESC, c.created_at DESC
         LIMIT 8`
      );

      const since7dIso = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
      const recentAudit = await db.queryAll<{ action: string; outcome: string; created_at: string }>(
        `SELECT action, outcome, created_at FROM audit_logs
         WHERE created_at >= ?
           AND (action LIKE 'LOGIN_%' OR action LIKE 'PASSWORD_RESET_%' OR action LIKE 'CLINIC_%' OR action LIKE 'REGISTRATION_%' OR action LIKE 'USER_%')
         ORDER BY created_at DESC LIMIT 2000`,
        [since7dIso]
      );

      const days: Array<{ date: string; logins: number; failed: number; resets: number }> = [];
      const dayMap = new Map<string, { date: string; logins: number; failed: number; resets: number }>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 24 * 3600_000).toISOString().slice(0, 10);
        const entry = { date: d, logins: 0, failed: 0, resets: 0 };
        days.push(entry);
        dayMap.set(d, entry);
      }

      for (const row of recentAudit) {
        const d = String(row.created_at || '').slice(0, 10);
        const bucket = dayMap.get(d);
        if (!bucket) continue;
        if (row.action === 'LOGIN_SUCCESS') bucket.logins += 1;
        else if (row.action.startsWith('LOGIN_FAILED_') || row.action.startsWith('LOGIN_BLOCKED_')) bucket.failed += 1;
        else if (row.action.startsWith('PASSWORD_RESET_')) bucket.resets += 1;
      }

      const recentSecurityEvents = await db.queryAll<Record<string, unknown>>(
        `SELECT al.id, al.action, al.outcome, al.resource_type AS "resourceType",
                al.created_at AS "createdAt", c.fantasy_name AS "clinicName", u.name AS "actorName"
         FROM audit_logs al
         LEFT JOIN clinics c ON c.id = al.tenant_id
         LEFT JOIN users u ON u.id = al.actor_user_id
         WHERE al.action IN (
           'CLINIC_CREATED', 'CLINIC_UPDATED_BY_PLATFORM', 'CLINIC_ACTIVATED_BY_PLATFORM',
           'CLINIC_SUBSCRIPTION_UPDATED', 'CLINIC_MANAGER_CREATED_BY_PLATFORM',
           'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED',
           'PASSWORD_RESET_ISSUED_BY_PLATFORM', 'PASSWORD_RESET_BY_PLATFORM_ADMIN',
           'USER_UNLOCKED_BY_PLATFORM', 'USER_STATUS_UPDATED_BY_PLATFORM',
           'REGISTRATION_APPROVED', 'REGISTRATION_REJECTED', 'ACCOUNT_LOCKED_BRUTE_FORCE'
         )
         ORDER BY al.created_at DESC
         LIMIT 20`
      );

      res.json({
        roleDistribution: roles.map((r) => ({ role: r.role, count: Number(r.cnt ?? 0) })),
        topClinics: topClinics.map((c) => ({
          id: String(c.id),
          fantasyName: String(c.fantasyName),
          subscriptionStatus: String(c.subscriptionStatus),
          usersCount: Number(c.usersCount ?? 0),
          professionalsCount: Number(c.professionalsCount ?? 0),
          unitsCount: Number(c.unitsCount ?? 0),
          patientsCount: Number(c.patientsCount ?? 0),
        })),
        activity7d: days,
        recentSecurityEvents,
      });
    })
  );

  // Platform Admin: diretório administrativo de usuários (sem hashes ou segredos)
  router.get(
    '/platform/users',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req, res) => {
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const clinicId = typeof req.query.clinicId === 'string' ? req.query.clinicId.trim() : '';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim() : '';
      const nowIso = new Date().toISOString();

      const where: string[] = [];
      const params: Array<string | number | null> = [nowIso];

      if (search) {
        where.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(c.fantasy_name, \'\')) LIKE ?)');
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (clinicId) {
        where.push('u.tenant_id = ?');
        params.push(clinicId);
      }
      if (statusFilter === 'LOCKED') {
        where.push('u.locked_until IS NOT NULL AND u.locked_until > ?');
        params.push(nowIso);
      } else if (statusFilter) {
        where.push('u.status = ?');
        params.push(statusFilter);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const rawUsers = await db.queryAll<Record<string, unknown>>(
        `SELECT u.id, u.tenant_id AS "tenantId", c.fantasy_name AS "clinicName",
                u.name, u.email, u.phone, u.status, u.email_verified AS "emailVerified",
                u.mfa_enabled AS "mfaEnabled", u.failed_login_attempts AS "failedLoginAttempts",
                u.locked_until AS "lockedUntil", u.created_at AS "createdAt",
                (SELECT MAX(prt.created_at) FROM password_reset_tokens prt
                 WHERE prt.user_id = u.id AND prt.used_at IS NULL AND prt.expires_at > ?) AS "activeResetRequestedAt"
         FROM users u
         LEFT JOIN clinics c ON c.id = u.tenant_id
         ${whereSql}
         ORDER BY u.created_at DESC
         LIMIT 200`,
        params
      );

      const allRoles = await db.queryAll<{ user_id: string; role: string }>(
        'SELECT user_id, role FROM user_roles'
      );
      const rolesByUser = new Map<string, string[]>();
      for (const r of allRoles) {
        const list = rolesByUser.get(r.user_id) ?? [];
        list.push(r.role);
        rolesByUser.set(r.user_id, list);
      }

      let users = rawUsers.map((u) => {
        const id = String(u.id);
        const lockedUntil = u.lockedUntil ? String(u.lockedUntil) : null;
        return {
          id,
          tenantId: u.tenantId ? String(u.tenantId) : null,
          clinicName: u.clinicName ? String(u.clinicName) : null,
          name: String(u.name),
          email: String(u.email),
          phone: u.phone ? String(u.phone) : null,
          status: String(u.status),
          emailVerified: Boolean(u.emailVerified),
          mfaEnabled: Boolean(u.mfaEnabled),
          failedLoginAttempts: Number(u.failedLoginAttempts ?? 0),
          lockedUntil,
          isLocked: Boolean(lockedUntil && lockedUntil > nowIso),
          activeResetRequestedAt: u.activeResetRequestedAt ? String(u.activeResetRequestedAt) : null,
          roles: rolesByUser.get(id) ?? [],
          createdAt: String(u.createdAt),
        };
      });

      if (roleFilter) {
        users = users.filter((u) => u.roles.includes(roleFilter));
      }

      res.json({ users });
    })
  );

  // Platform Admin: alterar status ou liberar conta de usuário
  router.patch(
    '/platform/users/:userId/status',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { userId } = req.params;
      const nextStatus = String(req.body?.status || '').trim();
      const allowedStatuses = new Set<string>([
        AccountStatus.ACTIVE,
        AccountStatus.SUSPENDED,
        AccountStatus.REJECTED,
        AccountStatus.PENDING_APPROVAL,
      ]);
      if (!allowedStatuses.has(nextStatus)) {
        return res.status(400).json({ error: 'Status de usuário inválido.' });
      }
      if (userId === req.auth!.userId && nextStatus !== AccountStatus.ACTIVE) {
        return res.status(400).json({ error: 'Você não pode suspender ou desativar sua própria conta de administrador.' });
      }

      const target = await db.queryOne<{ id: string; tenant_id: string | null; email: string }>(
        'SELECT id, tenant_id, email FROM users WHERE id = ?',
        [userId]
      );
      if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        if (nextStatus === AccountStatus.ACTIVE) {
          await tx.execute(
            'UPDATE users SET status = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?',
            [nextStatus, userId]
          );
        } else {
          await tx.execute('UPDATE users SET status = ? WHERE id = ?', [nextStatus, userId]);
          await tx.execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
            nowIso,
            userId,
          ]);
        }

        await recordAudit(tx, {
          tenantId: target.tenant_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'USER_STATUS_UPDATED_BY_PLATFORM',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: { status: nextStatus, targetEmail: target.email },
        });
      });

      res.json({ message: 'Status do usuário atualizado.' });
    })
  );

  // Platform Admin: desbloquear usuário bloqueado por tentativas inválidas
  router.post(
    '/platform/users/:userId/unlock',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { userId } = req.params;
      const target = await db.queryOne<{ id: string; tenant_id: string | null; email: string; status: string }>(
        'SELECT id, tenant_id, email, status FROM users WHERE id = ?',
        [userId]
      );
      if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const nextStatus = target.status === AccountStatus.LOCKED ? AccountStatus.ACTIVE : target.status;
      await db.execute(
        'UPDATE users SET status = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?',
        [nextStatus, userId]
      );

      await recordAudit(db, {
        tenantId: target.tenant_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'USER_UNLOCKED_BY_PLATFORM',
        resourceType: 'USER',
        resourceId: userId,
        outcome: 'ALLOWED',
        details: { targetEmail: target.email },
      });

      res.json({ message: 'Conta desbloqueada com sucesso.' });
    })
  );

  // Platform Admin: listar solicitações abertas de redefinição de senha (sem token_hash)
  router.get(
    '/platform/password-resets',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (_req, res) => {
      const nowIso = new Date().toISOString();
      const requests = await db.queryAll<Record<string, unknown>>(
        `SELECT prt.id, prt.user_id AS "userId", prt.created_at AS "requestedAt", prt.expires_at AS "expiresAt",
                u.name AS "userName", u.email AS "userEmail", u.status AS "userStatus",
                u.failed_login_attempts AS "failedLoginAttempts", u.locked_until AS "lockedUntil",
                u.tenant_id AS "tenantId", c.fantasy_name AS "clinicName"
         FROM password_reset_tokens prt
         INNER JOIN users u ON u.id = prt.user_id
         LEFT JOIN clinics c ON c.id = u.tenant_id
         WHERE prt.used_at IS NULL AND prt.expires_at > ?
         ORDER BY prt.created_at DESC
         LIMIT 100`,
        [nowIso]
      );

      res.json({
        requests: requests.map((r) => ({
          id: String(r.id),
          userId: String(r.userId),
          userName: String(r.userName),
          userEmail: String(r.userEmail),
          userStatus: String(r.userStatus),
          failedLoginAttempts: Number(r.failedLoginAttempts ?? 0),
          isLocked: Boolean(r.lockedUntil && String(r.lockedUntil) > nowIso),
          tenantId: r.tenantId ? String(r.tenantId) : null,
          clinicName: r.clinicName ? String(r.clinicName) : 'Plataforma',
          requestedAt: String(r.requestedAt),
          expiresAt: String(r.expiresAt),
        })),
      });
    })
  );

  // Platform Admin: emitir novo token temporário de redefinição de senha para um usuário
  router.post(
    '/platform/users/:userId/password-reset/issue',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { userId } = req.params;
      const target = await db.queryOne<{ id: string; tenant_id: string | null; name: string; email: string }>(
        'SELECT id, tenant_id, name, email FROM users WHERE id = ?',
        [userId]
      );
      if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const rawToken = generateOpaqueToken(16);
      const nowIso = new Date().toISOString();
      const expiresAtIso = new Date(Date.now() + 60 * 60_000).toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
          [nowIso, userId]
        );
        await tx.execute(
          'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
          [crypto.randomUUID(), userId, sha256(rawToken), expiresAtIso, nowIso]
        );
        await tx.execute('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [userId]);
        await recordAudit(tx, {
          tenantId: target.tenant_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'PASSWORD_RESET_ISSUED_BY_PLATFORM',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: { targetEmail: target.email, expiresAt: expiresAtIso },
        });
      });

      res.json({
        message: 'Token de redefinição gerado (válido por 60 minutos).',
        resetToken: rawToken,
        expiresAt: expiresAtIso,
        userEmail: target.email,
        userName: target.name,
      });
    })
  );

  // Platform Admin: definir ou gerar senha temporária e revogar sessões ativas do usuário
  router.post(
    '/platform/users/:userId/password-reset/set-temp',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { userId } = req.params;
      const target = await db.queryOne<{ id: string; tenant_id: string | null; name: string; email: string }>(
        'SELECT id, tenant_id, name, email FROM users WHERE id = ?',
        [userId]
      );
      if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const provided = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
      if (provided && provided.length < 8) {
        return res.status(400).json({ error: 'A senha temporária deve ter ao menos 8 caracteres.' });
      }
      const autoGenerated = !provided;
      const tempPassword = provided || `Gc@${generateOneTimeToken(8)}`;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          'UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?',
          [hashPassword(tempPassword), userId]
        );
        await tx.execute(
          'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
          [nowIso, userId]
        );
        await tx.execute(
          'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
          [nowIso, userId]
        );
        await recordAudit(tx, {
          tenantId: target.tenant_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'PASSWORD_RESET_BY_PLATFORM_ADMIN',
          resourceType: 'USER',
          resourceId: userId,
          outcome: 'ALLOWED',
          details: { targetEmail: target.email, autoGenerated },
        });
      });

      res.json({
        message: 'Senha atualizada e sessões anteriores encerradas com segurança.',
        temporaryPassword: autoGenerated ? tempPassword : null,
        userEmail: target.email,
        userName: target.name,
      });
    })
  );

  // Platform Admin: fila global de autocadastros (pacientes e profissionais)
  router.get(
    '/platform/registrations',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req, res) => {
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const params: Array<string> = [];
      let whereSql = '';
      if (status) {
        whereSql = 'WHERE sr.status = ?';
        params.push(status);
      }

      const registrations = await db.queryAll<Record<string, unknown>>(
        `SELECT sr.id, sr.tenant_id AS "tenantId", c.fantasy_name AS "clinicName",
                c.subscription_status AS "clinicSubscriptionStatus",
                sr.user_id AS "userId", sr.user_type AS "userType",
                sr.full_name AS "fullName", sr.email, sr.phone,
                sr.specialty, sr.council_type AS "councilType", sr.council_number AS "councilNumber",
                sr.council_uf AS "councilUf", sr.status, sr.review_notes AS "reviewNotes",
                sr.created_at AS "createdAt", sr.reviewed_at AS "reviewedAt"
         FROM self_registrations sr
         INNER JOIN clinics c ON c.id = sr.tenant_id
         ${whereSql}
         ORDER BY CASE WHEN sr.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END, sr.created_at DESC
         LIMIT 150`,
        params
      );

      res.json({ registrations });
    })
  );

  // Platform Admin: aprovar ou rejeitar autocadastro pendente
  router.post(
    '/platform/registrations/:registrationId/review',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { registrationId } = req.params;
      const decision = req.body?.decision === 'APPROVE' ? 'APPROVE' : req.body?.decision === 'REJECT' ? 'REJECT' : null;
      const reviewNotes = typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.trim().slice(0, 500) : '';
      if (!decision) {
        return res.status(400).json({ error: 'Decisão inválida (use APPROVE ou REJECT).' });
      }

      const reg = await db.queryOne<{
        id: string;
        tenant_id: string;
        user_id: string;
        user_type: string;
        full_name: string;
        email: string;
        phone: string;
        cpf_masked: string | null;
        birth_date: string | null;
        specialty: string | null;
        council_type: string | null;
        council_number: string | null;
        council_uf: string | null;
        status: string;
      }>('SELECT * FROM self_registrations WHERE id = ?', [registrationId]);

      if (!reg) return res.status(404).json({ error: 'Autocadastro não encontrado.' });
      if (reg.status !== 'PENDING_APPROVAL') {
        return res.status(409).json({ error: 'Este autocadastro já foi analisado anteriormente.' });
      }

      const nextRegStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const nextUserStatus = decision === 'APPROVE' ? AccountStatus.ACTIVE : AccountStatus.REJECTED;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE self_registrations
           SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_notes = ?
           WHERE id = ?`,
          [nextRegStatus, req.auth!.userId, nowIso, reviewNotes || null, reg.id]
        );
        await tx.execute('UPDATE users SET status = ? WHERE id = ?', [nextUserStatus, reg.user_id]);

        if (decision === 'APPROVE') {
          if (reg.user_type === 'PATIENT') {
            const existingPatient = await tx.queryOne('SELECT id FROM patients WHERE user_id = ?', [reg.user_id]);
            if (!existingPatient) {
              await tx.execute(
                `INSERT INTO patients (
                   id, tenant_id, user_id, full_name, birth_date, cpf_masked, phone, email,
                   contact_preference, communication_consent, created_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'WHATSAPP', 1, ?)`,
                [
                  `pat-${crypto.randomUUID().slice(0, 8)}`,
                  reg.tenant_id,
                  reg.user_id,
                  reg.full_name,
                  reg.birth_date || '1990-01-01',
                  reg.cpf_masked,
                  reg.phone,
                  reg.email,
                  nowIso,
                ]
              );
            }
          } else {
            const existingProf = await tx.queryOne('SELECT id FROM professionals WHERE user_id = ?', [reg.user_id]);
            if (!existingProf) {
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
                  reg.tenant_id,
                  reg.user_id,
                  reg.full_name,
                  reg.specialty || 'Multiprofissional',
                  reg.council_type || 'OUTRO',
                  reg.council_number || 'N/A',
                  reg.council_uf || 'SP',
                  CouncilVerificationStatus.VERIFIED,
                  req.auth!.userId,
                  nowIso,
                  reviewNotes || 'Aprovado pela administração da plataforma.',
                  JSON.stringify(defaultSchedule),
                ]
              );
            }
          }
        }

        await recordAudit(tx, {
          tenantId: reg.tenant_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: decision === 'APPROVE' ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED',
          resourceType: 'SELF_REGISTRATION',
          resourceId: reg.id,
          outcome: 'ALLOWED',
          details: { userType: reg.user_type, targetUserId: reg.user_id, approvedByPlatform: true },
        });
      });

      res.json({
        message: decision === 'APPROVE' ? 'Cadastro aprovado e acesso liberado.' : 'Cadastro rejeitado.',
      });
    })
  );

  // Clínica atual: ler configurações, unidades, salas, especialidades e serviços
  router.get(
    '/clinic/overview',
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Usuário de plataforma não está vinculado a uma clínica específica.' });
      }
      const clinic = (await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]))!;
      const rawUnits = await db.queryAll<Record<string, unknown>>(
        `SELECT id, name, corporate_name AS "corporateName", cnpj, address, phone, email, website,
                social_links_json AS "socialLinksJson", active
         FROM clinic_units WHERE tenant_id = ? ORDER BY name`,
        [tenantId]
      );
      const clinicSocialLinks = safeParseJson(clinic.social_links_json, {});
      const units = rawUnits.map((u) => ({
        id: String(u.id),
        name: String(u.name),
        corporateName: u.corporateName ? String(u.corporateName) : String(clinic.corporate_name || ''),
        cnpj: u.cnpj ? String(u.cnpj) : String(clinic.cnpj || ''),
        address: String(u.address),
        phone: String(u.phone),
        email: u.email ? String(u.email) : String(clinic.email || ''),
        website: u.website !== null && u.website !== undefined ? String(u.website) : (clinic.website ? String(clinic.website) : ''),
        socialLinks: u.socialLinksJson ? safeParseJson(u.socialLinksJson, clinicSocialLinks) : clinicSocialLinks,
        active: Boolean(u.active),
      }));

      const rooms = await db.queryAll(
        'SELECT id, unit_id AS "unitId", name, resource, active FROM clinic_rooms WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );
      const specialties = await db.queryAll(
        'SELECT id, name, council_type AS "councilType", active FROM specialties WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );
      const services = await db.queryAll(
        'SELECT id, specialty_name AS "specialtyName", name, duration_minutes AS "durationMinutes", price_cents AS "priceCents", active FROM services WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );

      res.json({
        clinic: {
          id: clinic.id,
          fantasyName: clinic.fantasy_name,
          corporateName: clinic.corporate_name,
          cnpj: clinic.cnpj,
          address: clinic.address,
          phone: clinic.phone,
          email: clinic.email,
          website: clinic.website ?? '',
          socialLinks: clinicSocialLinks,
          slogan: clinic.slogan ?? '',
          logoUrl: clinic.logo_url ?? null,
          primaryColor: clinic.primary_color,
          accentColor: clinic.accent_color,
          timezone: clinic.timezone,
          businessHours: JSON.parse(String(clinic.business_hours_json)),
          settings: JSON.parse(String(clinic.settings_json)),
          subscriptionStatus: clinic.subscription_status,
        },
        units,
        rooms,
        specialties,
        services,
      });
    })
  );

  router.patch(
    '/clinic/settings',
    requirePermission(db, 'clinic:settings:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const current = (await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]))!;
      const body = req.body || {};

      if (body.logoUrl !== undefined) {
        const logoValidation = imageDataOrUrlSchema.safeParse(body.logoUrl);
        if (!logoValidation.success) {
          return res.status(400).json({ error: logoValidation.error.issues[0]?.message || 'Logo inválida.' });
        }
      }
      if (body.socialLinks !== undefined) {
        const socialValidation = socialLinksSchema.safeParse(body.socialLinks);
        if (!socialValidation.success) {
          return res.status(400).json({ error: 'Redes sociais inválidas.' });
        }
      }

      const rawSettings = {
        ...JSON.parse(String(current.settings_json)),
        ...(body.settings || {}),
      };
      if (rawSettings.voiceAudioRetentionHours !== undefined) {
        const hrs = Number(rawSettings.voiceAudioRetentionHours);
        if (!Number.isFinite(hrs) || hrs < 1 || hrs > 720) {
          return res.status(400).json({ error: 'A retenção temporária de áudio deve estar entre 1 e 720 horas.' });
        }
        rawSettings.voiceAudioRetentionHours = Math.trunc(hrs);
      }
      const nextSettings = rawSettings;
      const nextSocial =
        body.socialLinks !== undefined
          ? JSON.stringify(body.socialLinks || {})
          : (current.social_links_json ? String(current.social_links_json) : '{}');

      await db.execute(
        `UPDATE clinics SET
           fantasy_name = ?,
           corporate_name = ?,
           cnpj = ?,
           address = ?,
           phone = ?,
           email = ?,
           website = ?,
           social_links_json = ?,
           slogan = ?,
           logo_url = ?,
           timezone = ?,
           primary_color = ?,
           accent_color = ?,
           settings_json = ?
         WHERE id = ?`,
        [
          body.fantasyName !== undefined ? String(body.fantasyName).trim() || String(current.fantasy_name) : String(current.fantasy_name),
          body.corporateName !== undefined ? String(body.corporateName).trim() || String(current.corporate_name) : String(current.corporate_name),
          body.cnpj !== undefined ? String(body.cnpj).trim() || String(current.cnpj) : String(current.cnpj),
          body.address !== undefined ? String(body.address).trim() || String(current.address) : String(current.address),
          body.phone !== undefined ? String(body.phone).trim() || String(current.phone) : String(current.phone),
          body.email !== undefined ? String(body.email).trim() || String(current.email) : String(current.email),
          body.website !== undefined ? (body.website ? String(body.website).trim() : null) : (current.website ? String(current.website) : null),
          nextSocial,
          body.slogan !== undefined ? (body.slogan ? String(body.slogan).trim() : null) : (current.slogan ? String(current.slogan) : null),
          body.logoUrl !== undefined ? (body.logoUrl || null) : (current.logo_url ? String(current.logo_url) : null),
          body.timezone || String(current.timezone),
          body.primaryColor || String(current.primary_color),
          body.accentColor || String(current.accent_color),
          JSON.stringify(nextSettings),
          tenantId,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_SETTINGS_UPDATED',
        resourceType: 'CLINIC',
        resourceId: tenantId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Configurações da clínica atualizadas.' });
    })
  );

  router.post(
    '/clinic/units',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const parsed = clinicUnitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados da unidade inválidos.' });
      }
      const d = parsed.data;
      const clinic = await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]);
      const id = `unit-${crypto.randomUUID().slice(0, 8)}`;

      await db.execute(
        `INSERT INTO clinic_units (
           id, tenant_id, name, corporate_name, cnpj, address, phone, email, website, social_links_json, active
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tenantId,
          d.name.trim(),
          d.corporateName?.trim() || (clinic?.corporate_name ? String(clinic.corporate_name) : null),
          d.cnpj?.trim() || (clinic?.cnpj ? String(clinic.cnpj) : null),
          d.address.trim(),
          d.phone.trim(),
          d.email?.trim() || (clinic?.email ? String(clinic.email) : null),
          d.website?.trim() || (clinic?.website ? String(clinic.website) : null),
          JSON.stringify(d.socialLinks || safeParseJson(clinic?.social_links_json, {})),
          d.active === false ? 0 : 1,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_UNIT_CREATED',
        resourceType: 'CLINIC_UNIT',
        resourceId: id,
        outcome: 'ALLOWED',
      });
      res.status(201).json({ id });
    })
  );

  router.patch(
    '/clinic/units/:unitId',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { unitId } = req.params;
      const existing = await db.queryOne<{ id: string; tenant_id: string }>(
        'SELECT id, tenant_id FROM clinic_units WHERE id = ?',
        [unitId]
      );
      if (!existing || existing.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Unidade não encontrada nesta clínica.' });
      }
      const parsed = clinicUnitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados da unidade inválidos.' });
      }
      const d = parsed.data;

      await db.execute(
        `UPDATE clinic_units SET
           name = ?,
           corporate_name = ?,
           cnpj = ?,
           address = ?,
           phone = ?,
           email = ?,
           website = ?,
           social_links_json = ?,
           active = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          d.name.trim(),
          d.corporateName?.trim() || null,
          d.cnpj?.trim() || null,
          d.address.trim(),
          d.phone.trim(),
          d.email?.trim() || null,
          d.website?.trim() || null,
          JSON.stringify(d.socialLinks || {}),
          d.active === false ? 0 : 1,
          unitId,
          tenantId,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_UNIT_UPDATED',
        resourceType: 'CLINIC_UNIT',
        resourceId: unitId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Unidade atualizada com sucesso.' });
    })
  );

  router.post(
    '/clinic/rooms',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { unitId, name, resource } = req.body || {};
      const unit = await db.queryOne('SELECT id FROM clinic_units WHERE id = ? AND tenant_id = ?', [unitId, tenantId]);
      if (!unit) return res.status(404).json({ error: 'Unidade não encontrada nesta clínica.' });
      const id = `room-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO clinic_rooms (id, tenant_id, unit_id, name, resource, active) VALUES (?, ?, ?, ?, ?, 1)',
        [id, tenantId, unitId, name, resource || null]
      );
      res.status(201).json({ id });
    })
  );

  router.post(
    '/clinic/specialties',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const name = String(req.body?.name || '').trim();
      const rawCouncil = String(req.body?.councilType || '').trim();
      const allowedCouncils = new Set<string>(Object.values(CouncilType));
      const councilType = rawCouncil ? (allowedCouncils.has(rawCouncil) ? rawCouncil : null) : CouncilType.OUTRO;
      if (name.length < 2) return res.status(400).json({ error: 'Informe o nome da especialização.' });
      if (!councilType) return res.status(400).json({ error: 'Tipo de registro profissional inválido.' });
      const existing = await db.queryOne<{ id: string }>(
        'SELECT id FROM specialties WHERE tenant_id = ? AND LOWER(name) = LOWER(?)',
        [tenantId, name]
      );
      if (existing) {
        return res.status(409).json({ error: 'Esta especialização já está cadastrada nesta clínica.' });
      }
      const id = `spec-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO specialties (id, tenant_id, name, council_type, active) VALUES (?, ?, ?, ?, 1)',
        [id, tenantId, name, councilType]
      );
      res.status(201).json({ id, name, councilType, active: true });
    })
  );

  router.patch(
    '/clinic/specialties/:id',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { id } = req.params;
      const current = await db.queryOne<{ id: string; name: string; council_type: string | null; active: number }>(
        'SELECT id, name, council_type, active FROM specialties WHERE id = ? AND tenant_id = ?',
        [id, tenantId]
      );
      if (!current) return res.status(404).json({ error: 'Especialização não encontrada nesta clínica.' });

      const nextName = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
      if (nextName.length < 2) return res.status(400).json({ error: 'Informe o nome da especialização.' });

      const allowedCouncils = new Set<string>(Object.values(CouncilType));
      let nextCouncil = current.council_type || CouncilType.OUTRO;
      if (req.body?.councilType !== undefined) {
        const candidate = String(req.body.councilType || '').trim();
        if (!allowedCouncils.has(candidate)) {
          return res.status(400).json({ error: 'Tipo de registro profissional inválido.' });
        }
        nextCouncil = candidate;
      }

      const duplicate = await db.queryOne<{ id: string }>(
        'SELECT id FROM specialties WHERE tenant_id = ? AND LOWER(name) = LOWER(?) AND id <> ?',
        [tenantId, nextName, id]
      );
      if (duplicate) {
        return res.status(409).json({ error: 'Já existe outra especialização com este nome nesta clínica.' });
      }

      const nextActive = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(current.active);
      await db.execute(
        'UPDATE specialties SET name = ?, council_type = ?, active = ? WHERE id = ? AND tenant_id = ?',
        [nextName, nextCouncil, nextActive, id, tenantId]
      );
      res.json({ id, name: nextName, councilType: nextCouncil, active: Boolean(nextActive) });
    })
  );

  router.post(
    '/clinic/services',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { specialtyName, name, durationMinutes, priceCents } = req.body || {};
      if (!specialtyName || !name || !durationMinutes || priceCents == null) {
        return res.status(400).json({ error: 'Dados do serviço incompletos.' });
      }
      const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO services (id, tenant_id, specialty_name, name, duration_minutes, price_cents, active) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [id, tenantId, specialtyName, name, Number(durationMinutes), Number(priceCents)]
      );
      res.status(201).json({ id });
    })
  );

  return router;
}
