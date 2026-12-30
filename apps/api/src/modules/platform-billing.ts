import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  addDaysIsoDate,
  assignPlanToClinicTx,
  buildDueDateForMonth,
  enforceOverdueSubscriptions,
  mapPlanRow,
  nextDueDateFrom,
  parseJsonArray,
  SYSTEM_SPECIALTY_CATALOG,
  todayIsoDate,
  type PlanBillingCycle,
} from '../lib/platform-billing.ts';
import {
  asyncRoute,
  authenticateSession,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import { SubscriptionStatus } from '../../../../packages/shared/src/index.ts';

const planBodySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use apenas letras, números, _ ou - no código.'),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().nullable(),
  billingMode: z.enum(['FIXED', 'PER_SPECIALTY', 'HYBRID']).default('FIXED'),
  basePriceCents: z.number().int().min(0).max(100_000_000),
  pricePerSpecialtyCents: z.number().int().min(0).max(100_000_000).default(0),
  pricePerUnitCents: z.number().int().min(0).max(100_000_000).default(0),
  pricePerProfessionalCents: z.number().int().min(0).max(100_000_000).default(0),
  includesAllSpecialties: z.boolean().default(false),
  includedSpecialtiesCount: z.number().int().min(0).max(100).default(1),
  includedSpecialties: z.array(z.string().trim().min(1).max(80)).max(50).optional().default([]),
  maxUnits: z.number().int().min(0).max(1000).default(1),
  maxProfessionals: z.number().int().min(0).max(10000).default(5),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  trialDays: z.number().int().min(0).max(180).default(14),
  graceDays: z.number().int().min(0).max(60).default(5),
  isActive: z.boolean().default(true),
});

const patchPlanSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional().nullable(),
  billingMode: z.enum(['FIXED', 'PER_SPECIALTY', 'HYBRID']).optional(),
  basePriceCents: z.number().int().min(0).max(100_000_000).optional(),
  pricePerSpecialtyCents: z.number().int().min(0).max(100_000_000).optional(),
  pricePerUnitCents: z.number().int().min(0).max(100_000_000).optional(),
  pricePerProfessionalCents: z.number().int().min(0).max(100_000_000).optional(),
  includesAllSpecialties: z.boolean().optional(),
  includedSpecialtiesCount: z.number().int().min(0).max(100).optional(),
  includedSpecialties: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  maxUnits: z.number().int().min(0).max(1000).optional(),
  maxProfessionals: z.number().int().min(0).max(10000).optional(),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  trialDays: z.number().int().min(0).max(180).optional(),
  graceDays: z.number().int().min(0).max(60).optional(),
  isActive: z.boolean().optional(),
});

const assignSubscriptionSchema = z.object({
  planId: z.string().trim().min(1),
  selectedSpecialties: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  contractedSpecialtiesCount: z.number().int().min(0).max(100).optional(),
  contractedUnitsCount: z.number().int().min(1).max(1000).optional(),
  contractedProfessionalsCount: z.number().int().min(0).max(10000).optional(),
  customDiscountCents: z.number().int().min(0).max(100_000_000).optional(),
  dueDay: z.number().int().min(1).max(28).optional(),
  graceDays: z.number().int().min(0).max(60).optional(),
  autoSuspendEnabled: z.boolean().optional(),
  nextDueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  generateInitialInvoice: z.boolean().optional(),
});

const createInvoiceSchema = z.object({
  tenantId: z.string().trim().min(1),
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/),
  description: z.string().trim().min(3).max(200),
  amountCents: z.number().int().min(1).max(100_000_000),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  graceDays: z.number().int().min(0).max(60).default(5),
  notes: z.string().trim().max(400).optional().nullable(),
});

const markPaidSchema = z.object({
  paymentMethod: z.enum(['PIX', 'BOLETO', 'CARTAO', 'TRANSFERENCIA', 'OUTRO']).default('PIX'),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
  paidAt: z.string().trim().max(40).optional().nullable(),
});

export function createPlatformBillingRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));
  router.use(requirePermission(db, 'platform:tenants:manage'));

  // Resumo financeiro global da plataforma (sem dados clínicos)
  router.get(
    '/summary',
    asyncRoute(async (_req, res) => {
      const enforcement = await enforceOverdueSubscriptions(db);
      const currentMonth = todayIsoDate().slice(0, 7);

      const mrrRow = await db.queryOne<{ mrrCents: number; activeSubs: number; suspendedByBilling: number }>(
        `SELECT COALESCE(SUM(
                  CASE
                    WHEN c.subscription_status IN ('ACTIVE', 'PAST_DUE') THEN
                      CASE WHEN cs.billing_cycle = 'ANNUAL' THEN ROUND(cs.agreed_price_cents / 12) ELSE cs.agreed_price_cents END
                    ELSE 0
                  END
                ), 0) AS "mrrCents",
                COALESCE(SUM(CASE WHEN c.subscription_status IN ('ACTIVE', 'TRIAL', 'PAST_DUE') THEN 1 ELSE 0 END), 0) AS "activeSubs",
                COALESCE(SUM(CASE WHEN c.subscription_status = 'SUSPENDED' AND cs.auto_suspended_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS "suspendedByBilling"
         FROM clinic_subscriptions cs
         INNER JOIN clinics c ON c.id = cs.tenant_id`
      );

      const invRow = await db.queryOne<{
        receivedMonthCents: number;
        receivedTotalCents: number;
        pendingCents: number;
        overdueCents: number;
        pendingCount: number;
        overdueCount: number;
        paidMonthCount: number;
      }>(
        `SELECT COALESCE(SUM(CASE WHEN status = 'PAID' AND substr(COALESCE(paid_at, updated_at), 1, 7) = ? THEN amount_cents ELSE 0 END), 0) AS "receivedMonthCents",
                COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount_cents ELSE 0 END), 0) AS "receivedTotalCents",
                COALESCE(SUM(CASE WHEN status = 'PENDING' THEN amount_cents ELSE 0 END), 0) AS "pendingCents",
                COALESCE(SUM(CASE WHEN status = 'OVERDUE' THEN amount_cents ELSE 0 END), 0) AS "overdueCents",
                COALESCE(SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END), 0) AS "pendingCount",
                COALESCE(SUM(CASE WHEN status = 'OVERDUE' THEN 1 ELSE 0 END), 0) AS "overdueCount",
                COALESCE(SUM(CASE WHEN status = 'PAID' AND substr(COALESCE(paid_at, updated_at), 1, 7) = ? THEN 1 ELSE 0 END), 0) AS "paidMonthCount"
         FROM platform_invoices`,
        [currentMonth, currentMonth]
      );

      const plansRow = await db.queryOne<{ currentPlans: number; totalVersions: number }>(
        `SELECT COALESCE(SUM(CASE WHEN is_current_version = 1 AND is_active = 1 THEN 1 ELSE 0 END), 0) AS "currentPlans",
                COUNT(*) AS "totalVersions"
         FROM platform_plans`
      );

      res.json({
        referenceMonth: currentMonth,
        mrrCents: Number(mrrRow?.mrrCents ?? 0),
        activeSubscriptionsCount: Number(mrrRow?.activeSubs ?? 0),
        suspendedByBillingCount: Number(mrrRow?.suspendedByBilling ?? 0),
        receivedMonthCents: Number(invRow?.receivedMonthCents ?? 0),
        receivedTotalCents: Number(invRow?.receivedTotalCents ?? 0),
        pendingCents: Number(invRow?.pendingCents ?? 0),
        overdueCents: Number(invRow?.overdueCents ?? 0),
        pendingInvoicesCount: Number(invRow?.pendingCount ?? 0),
        overdueInvoicesCount: Number(invRow?.overdueCount ?? 0),
        paidMonthInvoicesCount: Number(invRow?.paidMonthCount ?? 0),
        currentPlansCount: Number(plansRow?.currentPlans ?? 0),
        totalPlanVersionsCount: Number(plansRow?.totalVersions ?? 0),
        specialtyCatalog: [...SYSTEM_SPECIALTY_CATALOG],
        lastEnforcement: enforcement,
      });
    })
  );

  // Listar planos e versões
  router.get(
    '/plans',
    asyncRoute(async (req, res) => {
      const currentOnly = req.query.currentOnly === 'true';
      const activeOnly = req.query.activeOnly === 'true';
      const conditions: string[] = [];
      if (currentOnly) conditions.push('is_current_version = 1');
      if (activeOnly) conditions.push('is_active = 1');
      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT * FROM platform_plans ${whereSql} ORDER BY code ASC, version DESC`
      );
      const usageRows = await db.queryAll<{ plan_id: string; cnt: number }>(
        `SELECT plan_id, COUNT(*) AS cnt FROM clinic_subscriptions WHERE plan_id IS NOT NULL GROUP BY plan_id`
      );
      const usageMap = new Map<string, number>();
      for (const u of usageRows) usageMap.set(String(u.plan_id), Number(u.cnt ?? 0));

      const plans = rows.map((row) => {
        const mapped = mapPlanRow(row);
        return { ...mapped, clinicsCount: usageMap.get(mapped.id) ?? 0 };
      });

      res.json({ plans, specialtyCatalog: [...SYSTEM_SPECIALTY_CATALOG] });
    })
  );

  // Criar novo plano (v1)
  router.post(
    '/plans',
    asyncRoute(async (req: AuthedRequest, res) => {
      const parsed = planBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do plano inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const code = d.code.toUpperCase();

      const existing = await db.queryOne<{ maxVer: number | null }>(
        'SELECT MAX(version) AS "maxVer" FROM platform_plans WHERE code = ?',
        [code]
      );
      if (existing?.maxVer !== null && existing?.maxVer !== undefined && Number(existing.maxVer) > 0) {
        return res.status(409).json({
          error: 'Já existe um plano com este código. Use "Nova versão" para alterar preços preservando o histórico.',
        });
      }

      const id = `plan-${code.toLowerCase().replace(/[^a-z0-9]/g, '-')}-v1-${crypto.randomUUID().slice(0, 4)}`;
      const nowIso = new Date().toISOString();
      const specs = d.includesAllSpecialties ? [...SYSTEM_SPECIALTY_CATALOG] : d.includedSpecialties;

      await db.execute(
        `INSERT INTO platform_plans (
           id, code, name, version, description, billing_mode,
           base_price_cents, price_per_specialty_cents, price_per_unit_cents, price_per_professional_cents,
           includes_all_specialties, included_specialties_count, included_specialties_json,
           max_units, max_professionals, billing_cycle, trial_days, grace_days,
           is_active, is_current_version, created_by_user_id, created_at, updated_at
         ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          id,
          code,
          d.name,
          d.description || null,
          d.billingMode,
          d.basePriceCents,
          d.pricePerSpecialtyCents,
          d.pricePerUnitCents,
          d.pricePerProfessionalCents,
          d.includesAllSpecialties ? 1 : 0,
          d.includesAllSpecialties ? SYSTEM_SPECIALTY_CATALOG.length : d.includedSpecialtiesCount,
          JSON.stringify(specs),
          d.maxUnits,
          d.maxProfessionals,
          d.billingCycle,
          d.trialDays,
          d.graceDays,
          d.isActive ? 1 : 0,
          req.auth!.userId,
          nowIso,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId: null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'PLATFORM_PLAN_CREATED',
        resourceType: 'PLATFORM_PLAN',
        resourceId: id,
        outcome: 'ALLOWED',
        details: { code, name: d.name, version: 1, basePriceCents: d.basePriceCents },
      });

      res.status(201).json({ id, message: 'Plano criado com sucesso.' });
    })
  );

  // Editar plano existente (ajuste direto)
  router.patch(
    '/plans/:planId',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { planId } = req.params;
      const current = await db.queryOne<Record<string, unknown>>('SELECT * FROM platform_plans WHERE id = ?', [planId]);
      if (!current) return res.status(404).json({ error: 'Plano não encontrado.' });

      const parsed = patchPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const cur = mapPlanRow(current);
      const includesAll = d.includesAllSpecialties ?? cur.includesAllSpecialties;
      const specs = includesAll
        ? [...SYSTEM_SPECIALTY_CATALOG]
        : d.includedSpecialties ?? cur.includedSpecialties;
      const nowIso = new Date().toISOString();

      await db.execute(
        `UPDATE platform_plans
         SET name = ?, description = ?, billing_mode = ?,
             base_price_cents = ?, price_per_specialty_cents = ?,
             price_per_unit_cents = ?, price_per_professional_cents = ?,
             includes_all_specialties = ?, included_specialties_count = ?, included_specialties_json = ?,
             max_units = ?, max_professionals = ?, billing_cycle = ?,
             trial_days = ?, grace_days = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
        [
          d.name ?? cur.name,
          d.description !== undefined ? d.description || null : cur.description,
          d.billingMode ?? cur.billingMode,
          d.basePriceCents ?? cur.basePriceCents,
          d.pricePerSpecialtyCents ?? cur.pricePerSpecialtyCents,
          d.pricePerUnitCents ?? cur.pricePerUnitCents,
          d.pricePerProfessionalCents ?? cur.pricePerProfessionalCents,
          includesAll ? 1 : 0,
          includesAll ? SYSTEM_SPECIALTY_CATALOG.length : d.includedSpecialtiesCount ?? cur.includedSpecialtiesCount,
          JSON.stringify(specs),
          d.maxUnits ?? cur.maxUnits,
          d.maxProfessionals ?? cur.maxProfessionals,
          d.billingCycle ?? cur.billingCycle,
          d.trialDays ?? cur.trialDays,
          d.graceDays ?? cur.graceDays,
          (d.isActive ?? cur.isActive) ? 1 : 0,
          nowIso,
          planId,
        ]
      );

      await recordAudit(db, {
        tenantId: null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'PLATFORM_PLAN_UPDATED',
        resourceType: 'PLATFORM_PLAN',
        resourceId: planId,
        outcome: 'ALLOWED',
        details: { code: cur.code, version: cur.version },
      });

      res.json({ message: 'Plano atualizado com sucesso.' });
    })
  );

  // Publicar nova versão de preço preservando versões anteriores
  router.post(
    '/plans/:planId/new-version',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { planId } = req.params;
      const current = await db.queryOne<Record<string, unknown>>('SELECT * FROM platform_plans WHERE id = ?', [planId]);
      if (!current) return res.status(404).json({ error: 'Plano base não encontrado.' });

      const parsed = patchPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da nova versão inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const cur = mapPlanRow(current);
      const d = parsed.data;
      const maxRow = await db.queryOne<{ maxVer: number }>(
        'SELECT COALESCE(MAX(version), 0) AS "maxVer" FROM platform_plans WHERE code = ?',
        [cur.code]
      );
      const nextVersion = Number(maxRow?.maxVer ?? cur.version) + 1;
      const newId = `plan-${cur.code.toLowerCase().replace(/[^a-z0-9]/g, '-')}-v${nextVersion}-${crypto.randomUUID().slice(0, 4)}`;
      const nowIso = new Date().toISOString();
      const includesAll = d.includesAllSpecialties ?? cur.includesAllSpecialties;
      const specs = includesAll
        ? [...SYSTEM_SPECIALTY_CATALOG]
        : d.includedSpecialties ?? cur.includedSpecialties;

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE platform_plans SET is_current_version = 0, updated_at = ? WHERE code = ?', [
          nowIso,
          cur.code,
        ]);
        await tx.execute(
          `INSERT INTO platform_plans (
             id, code, name, version, description, billing_mode,
             base_price_cents, price_per_specialty_cents, price_per_unit_cents, price_per_professional_cents,
             includes_all_specialties, included_specialties_count, included_specialties_json,
             max_units, max_professionals, billing_cycle, trial_days, grace_days,
             is_active, is_current_version, created_by_user_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          [
            newId,
            cur.code,
            d.name ?? cur.name,
            nextVersion,
            d.description !== undefined ? d.description || null : cur.description,
            d.billingMode ?? cur.billingMode,
            d.basePriceCents ?? cur.basePriceCents,
            d.pricePerSpecialtyCents ?? cur.pricePerSpecialtyCents,
            d.pricePerUnitCents ?? cur.pricePerUnitCents,
            d.pricePerProfessionalCents ?? cur.pricePerProfessionalCents,
            includesAll ? 1 : 0,
            includesAll ? SYSTEM_SPECIALTY_CATALOG.length : d.includedSpecialtiesCount ?? cur.includedSpecialtiesCount,
            JSON.stringify(specs),
            d.maxUnits ?? cur.maxUnits,
            d.maxProfessionals ?? cur.maxProfessionals,
            d.billingCycle ?? cur.billingCycle,
            d.trialDays ?? cur.trialDays,
            d.graceDays ?? cur.graceDays,
            (d.isActive ?? true) ? 1 : 0,
            req.auth!.userId,
            nowIso,
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId: null,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'PLATFORM_PLAN_VERSION_CREATED',
          resourceType: 'PLATFORM_PLAN',
          resourceId: newId,
          outcome: 'ALLOWED',
          details: { code: cur.code, previousVersion: cur.version, newVersion: nextVersion },
        });
      });

      res.status(201).json({
        id: newId,
        version: nextVersion,
        message: `Nova versão v${nextVersion} publicada com sucesso.`,
      });
    })
  );

  // Listar assinaturas das clínicas
  router.get(
    '/subscriptions',
    asyncRoute(async (_req, res) => {
      await enforceOverdueSubscriptions(db);
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT c.id AS "clinicId", c.fantasy_name AS "fantasyName", c.cnpj,
                c.subscription_status AS "subscriptionStatus", c.created_at AS "clinicCreatedAt",
                (SELECT COUNT(*) FROM clinic_units cu WHERE cu.tenant_id = c.id) AS "unitsCount",
                (SELECT COUNT(*) FROM professionals p WHERE p.tenant_id = c.id) AS "professionalsCount",
                (SELECT COUNT(*) FROM specialties sp WHERE sp.tenant_id = c.id AND sp.active = 1) AS "specialtiesCount",
                (SELECT COUNT(*) FROM platform_invoices pi WHERE pi.tenant_id = c.id AND pi.status = 'OVERDUE') AS "overdueInvoicesCount",
                (SELECT COUNT(*) FROM platform_invoices pi WHERE pi.tenant_id = c.id AND pi.status = 'PENDING') AS "pendingInvoicesCount",
                cs.id AS "subscriptionId", cs.plan_id AS "planId", cs.plan_name AS "planName",
                cs.plan_version AS "planVersion", cs.billing_mode AS "billingMode",
                cs.selected_specialties_json AS "selectedSpecialtiesJson",
                cs.contracted_specialties_count AS "contractedSpecialtiesCount",
                cs.contracted_units_count AS "contractedUnitsCount",
                cs.contracted_professionals_count AS "contractedProfessionalsCount",
                cs.custom_discount_cents AS "customDiscountCents",
                cs.agreed_price_cents AS "agreedPriceCents",
                cs.billing_cycle AS "billingCycle",
                cs.due_day AS "dueDay",
                cs.grace_days AS "graceDays",
                cs.trial_ends_at AS "trialEndsAt",
                cs.next_due_date AS "nextDueDate",
                cs.last_paid_at AS "lastPaidAt",
                cs.auto_suspend_enabled AS "autoSuspendEnabled",
                cs.auto_suspended_at AS "autoSuspendedAt",
                cs.auto_suspend_reason AS "autoSuspendReason"
         FROM clinics c
         LEFT JOIN clinic_subscriptions cs ON cs.tenant_id = c.id
         ORDER BY c.fantasy_name ASC`
      );

      const subscriptions = rows.map((r) => ({
        clinicId: String(r.clinicId),
        fantasyName: String(r.fantasyName),
        cnpj: String(r.cnpj),
        subscriptionStatus: String(r.subscriptionStatus),
        unitsCount: Number(r.unitsCount ?? 0),
        professionalsCount: Number(r.professionalsCount ?? 0),
        specialtiesCount: Number(r.specialtiesCount ?? 0),
        overdueInvoicesCount: Number(r.overdueInvoicesCount ?? 0),
        pendingInvoicesCount: Number(r.pendingInvoicesCount ?? 0),
        subscriptionId: r.subscriptionId ? String(r.subscriptionId) : null,
        planId: r.planId ? String(r.planId) : null,
        planName: r.planName ? String(r.planName) : null,
        planVersion: r.planVersion ? Number(r.planVersion) : null,
        billingMode: r.billingMode ? String(r.billingMode) : null,
        selectedSpecialties: parseJsonArray(r.selectedSpecialtiesJson),
        contractedSpecialtiesCount: Number(r.contractedSpecialtiesCount ?? 0),
        contractedUnitsCount: Number(r.contractedUnitsCount ?? 1),
        contractedProfessionalsCount: Number(r.contractedProfessionalsCount ?? 0),
        customDiscountCents: Number(r.customDiscountCents ?? 0),
        agreedPriceCents: Number(r.agreedPriceCents ?? 0),
        billingCycle: r.billingCycle ? String(r.billingCycle) : 'MONTHLY',
        dueDay: Number(r.dueDay ?? 10),
        graceDays: Number(r.graceDays ?? 5),
        trialEndsAt: r.trialEndsAt ? String(r.trialEndsAt) : null,
        nextDueDate: r.nextDueDate ? String(r.nextDueDate) : null,
        lastPaidAt: r.lastPaidAt ? String(r.lastPaidAt) : null,
        autoSuspendEnabled: r.subscriptionId ? Boolean(Number(r.autoSuspendEnabled ?? 1)) : true,
        autoSuspendedAt: r.autoSuspendedAt ? String(r.autoSuspendedAt) : null,
        autoSuspendReason: r.autoSuspendReason ? String(r.autoSuspendReason) : null,
      }));

      res.json({ subscriptions });
    })
  );

  // Atribuir / atualizar plano de uma clínica
  router.patch(
    '/subscriptions/:clinicId',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const clinic = await db.queryOne<{ id: string }>('SELECT id FROM clinics WHERE id = ?', [clinicId]);
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const parsed = assignSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da assinatura inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      const out = await withTransaction(db, async (tx) => {
        return assignPlanToClinicTx(tx, {
          tenantId: clinicId,
          planId: d.planId,
          selectedSpecialties: d.selectedSpecialties,
          contractedSpecialtiesCount: d.contractedSpecialtiesCount,
          contractedUnitsCount: d.contractedUnitsCount,
          contractedProfessionalsCount: d.contractedProfessionalsCount,
          customDiscountCents: d.customDiscountCents,
          dueDay: d.dueDay,
          graceDays: d.graceDays,
          autoSuspendEnabled: d.autoSuspendEnabled,
          nextDueDate: d.nextDueDate,
          generateInitialInvoice: d.generateInitialInvoice,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
        });
      });

      if (!out) return res.status(404).json({ error: 'Plano selecionado não encontrado.' });

      res.json({
        ...out,
        message: 'Plano e cobrança da clínica atualizados com sucesso.',
      });
    })
  );

  // Listar faturas / cobranças da plataforma
  router.get(
    '/invoices',
    asyncRoute(async (req, res) => {
      await enforceOverdueSubscriptions(db);
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
      const clinicId = typeof req.query.clinicId === 'string' ? req.query.clinicId.trim() : '';
      const referenceMonth = typeof req.query.referenceMonth === 'string' ? req.query.referenceMonth.trim() : '';

      const conditions: string[] = [];
      const params: Array<string | number | null> = [];
      if (statusFilter) {
        conditions.push('pi.status = ?');
        params.push(statusFilter);
      }
      if (clinicId) {
        conditions.push('pi.tenant_id = ?');
        params.push(clinicId);
      }
      if (referenceMonth) {
        conditions.push('pi.reference_month = ?');
        params.push(referenceMonth);
      }
      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT pi.id, pi.tenant_id AS "tenantId", c.fantasy_name AS "clinicName", c.cnpj AS "clinicCnpj",
                c.subscription_status AS "clinicSubscriptionStatus",
                pi.subscription_id AS "subscriptionId", pi.plan_id AS "planId",
                pi.plan_name AS "planName", pi.plan_version AS "planVersion",
                pi.reference_month AS "referenceMonth", pi.description,
                pi.amount_cents AS "amountCents", pi.due_date AS "dueDate",
                pi.grace_until AS "graceUntil", pi.status,
                pi.payment_method AS "paymentMethod", pi.payment_reference AS "paymentReference",
                pi.paid_at AS "paidAt", pi.notes, pi.created_at AS "createdAt", pi.updated_at AS "updatedAt"
         FROM platform_invoices pi
         INNER JOIN clinics c ON c.id = pi.tenant_id
         ${whereSql}
         ORDER BY
           CASE pi.status WHEN 'OVERDUE' THEN 0 WHEN 'PENDING' THEN 1 WHEN 'PAID' THEN 2 ELSE 3 END,
           pi.due_date DESC
         LIMIT 200`,
        params
      );

      res.json({
        invoices: rows.map((r) => ({
          id: String(r.id),
          tenantId: String(r.tenantId),
          clinicName: String(r.clinicName),
          clinicCnpj: String(r.clinicCnpj),
          clinicSubscriptionStatus: String(r.clinicSubscriptionStatus),
          subscriptionId: r.subscriptionId ? String(r.subscriptionId) : null,
          planId: r.planId ? String(r.planId) : null,
          planName: String(r.planName),
          planVersion: Number(r.planVersion ?? 1),
          referenceMonth: String(r.referenceMonth),
          description: String(r.description),
          amountCents: Number(r.amountCents ?? 0),
          dueDate: String(r.dueDate),
          graceUntil: String(r.graceUntil),
          status: String(r.status),
          paymentMethod: r.paymentMethod ? String(r.paymentMethod) : null,
          paymentReference: r.paymentReference ? String(r.paymentReference) : null,
          paidAt: r.paidAt ? String(r.paidAt) : null,
          notes: r.notes ? String(r.notes) : null,
          createdAt: String(r.createdAt),
          updatedAt: String(r.updatedAt),
        })),
      });
    })
  );

  // Gerar cobranças mensais em lote ou para 1 clínica
  router.post(
    '/invoices/generate',
    asyncRoute(async (req: AuthedRequest, res) => {
      const referenceMonth =
        typeof req.body?.referenceMonth === 'string' && /^\d{4}-\d{2}$/.test(req.body.referenceMonth)
          ? req.body.referenceMonth
          : todayIsoDate().slice(0, 7);
      const targetClinicId =
        typeof req.body?.clinicId === 'string' && req.body.clinicId.trim() ? req.body.clinicId.trim() : null;

      const [yearStr, monthStr] = referenceMonth.split('-');
      const year = Number(yearStr);
      const monthIdx = Number(monthStr) - 1;

      const subs = await db.queryAll<{
        id: string;
        tenant_id: string;
        plan_id: string | null;
        plan_name: string | null;
        plan_version: number;
        agreed_price_cents: number;
        due_day: number;
        grace_days: number;
      }>(
        targetClinicId
          ? `SELECT cs.id, cs.tenant_id, cs.plan_id, cs.plan_name, cs.plan_version, cs.agreed_price_cents, cs.due_day, cs.grace_days
             FROM clinic_subscriptions cs
             INNER JOIN clinics c ON c.id = cs.tenant_id
             WHERE cs.tenant_id = ? AND cs.agreed_price_cents > 0`
          : `SELECT cs.id, cs.tenant_id, cs.plan_id, cs.plan_name, cs.plan_version, cs.agreed_price_cents, cs.due_day, cs.grace_days
             FROM clinic_subscriptions cs
             INNER JOIN clinics c ON c.id = cs.tenant_id
             WHERE cs.agreed_price_cents > 0 AND c.subscription_status IN ('ACTIVE', 'TRIAL', 'PAST_DUE')`,
        targetClinicId ? [targetClinicId] : []
      );

      let created = 0;
      let skipped = 0;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        for (const sub of subs) {
          const exists = await tx.queryOne<{ id: string }>(
            `SELECT id FROM platform_invoices WHERE tenant_id = ? AND reference_month = ? AND status <> 'CANCELLED'`,
            [sub.tenant_id, referenceMonth]
          );
          if (exists) {
            skipped += 1;
            continue;
          }
          const dueDate = buildDueDateForMonth(year, monthIdx, Number(sub.due_day || 10));
          const graceUntil = addDaysIsoDate(dueDate, Number(sub.grace_days || 5));
          const invId = `inv-${crypto.randomUUID().slice(0, 10)}`;
          const initialStatus = dueDate < todayIsoDate() ? 'OVERDUE' : 'PENDING';
          await tx.execute(
            `INSERT INTO platform_invoices (
               id, tenant_id, subscription_id, plan_id, plan_name, plan_version,
               reference_month, description, amount_cents, due_date, grace_until,
               status, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              invId,
              sub.tenant_id,
              sub.id,
              sub.plan_id,
              sub.plan_name || 'Assinatura GestorClin',
              Number(sub.plan_version || 1),
              referenceMonth,
              `Mensalidade ${sub.plan_name || 'GestorClin'} (v${Number(sub.plan_version || 1)}) · Ref. ${referenceMonth}`,
              Number(sub.agreed_price_cents),
              dueDate,
              graceUntil,
              initialStatus,
              nowIso,
              nowIso,
            ]
          );
          created += 1;
        }
        if (created > 0) {
          await recordAudit(tx, {
            tenantId: targetClinicId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.activeRole,
            action: 'PLATFORM_INVOICES_GENERATED',
            resourceType: 'PLATFORM_INVOICE',
            outcome: 'ALLOWED',
            details: { referenceMonth, created, skipped },
          });
        }
      });

      const enforcement = await enforceOverdueSubscriptions(db);
      res.status(201).json({
        created,
        skipped,
        referenceMonth,
        enforcement,
        message:
          created > 0
            ? `${created} cobrança(s) gerada(s) para ${referenceMonth}.`
            : `Nenhuma nova cobrança criada (${skipped} já existente(s) para ${referenceMonth}).`,
      });
    })
  );

  // Criar cobrança avulsa / manual
  router.post(
    '/invoices',
    asyncRoute(async (req: AuthedRequest, res) => {
      const parsed = createInvoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da cobrança inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const clinic = await db.queryOne<{ id: string }>('SELECT id FROM clinics WHERE id = ?', [d.tenantId]);
      if (!clinic) return res.status(404).json({ error: 'Clínica não encontrada.' });

      const sub = await db.queryOne<{ id: string; plan_id: string | null; plan_name: string | null; plan_version: number }>(
        'SELECT id, plan_id, plan_name, plan_version FROM clinic_subscriptions WHERE tenant_id = ?',
        [d.tenantId]
      );
      const id = `inv-${crypto.randomUUID().slice(0, 10)}`;
      const nowIso = new Date().toISOString();
      const graceUntil = addDaysIsoDate(d.dueDate, d.graceDays);
      const initialStatus = d.dueDate < todayIsoDate() ? 'OVERDUE' : 'PENDING';

      await db.execute(
        `INSERT INTO platform_invoices (
           id, tenant_id, subscription_id, plan_id, plan_name, plan_version,
           reference_month, description, amount_cents, due_date, grace_until,
           status, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          d.tenantId,
          sub?.id ?? null,
          sub?.plan_id ?? null,
          sub?.plan_name ?? 'Cobrança Avulsa',
          Number(sub?.plan_version ?? 1),
          d.referenceMonth,
          d.description,
          d.amountCents,
          d.dueDate,
          graceUntil,
          initialStatus,
          d.notes || null,
          nowIso,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId: d.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'PLATFORM_INVOICE_CREATED',
        resourceType: 'PLATFORM_INVOICE',
        resourceId: id,
        outcome: 'ALLOWED',
        details: { referenceMonth: d.referenceMonth, amountCents: d.amountCents, dueDate: d.dueDate },
      });

      await enforceOverdueSubscriptions(db);
      res.status(201).json({ id, status: initialStatus, message: 'Cobrança registrada com sucesso.' });
    })
  );

  // Confirmar pagamento (reativa automaticamente se suspensa por inadimplência e quitada)
  router.post(
    '/invoices/:invoiceId/mark-paid',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { invoiceId } = req.params;
      const parsed = markPaidSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do pagamento inválidos.' });
      }
      const d = parsed.data;
      const inv = await db.queryOne<{
        id: string;
        tenant_id: string;
        subscription_id: string | null;
        reference_month: string;
        due_date: string;
        amount_cents: number;
        status: string;
      }>('SELECT * FROM platform_invoices WHERE id = ?', [invoiceId]);
      if (!inv) return res.status(404).json({ error: 'Fatura não encontrada.' });
      if (inv.status === 'PAID') return res.status(400).json({ error: 'Esta fatura já está paga.' });
      if (inv.status === 'CANCELLED') return res.status(400).json({ error: 'Não é possível pagar uma fatura cancelada.' });

      const nowIso = new Date().toISOString();
      const paidAt = d.paidAt && d.paidAt.length >= 10 ? d.paidAt : nowIso;
      const today = todayIsoDate();
      let reactivated = false;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE platform_invoices
           SET status = 'PAID', payment_method = ?, payment_reference = ?,
               paid_at = ?, confirmed_by_user_id = ?, notes = COALESCE(?, notes), updated_at = ?
           WHERE id = ?`,
          [d.paymentMethod, d.paymentReference || null, paidAt, req.auth!.userId, d.notes || null, nowIso, invoiceId]
        );

        const sub = await tx.queryOne<{
          id: string;
          due_day: number;
          billing_cycle: PlanBillingCycle;
          auto_suspended_at: string | null;
        }>('SELECT id, due_day, billing_cycle, auto_suspended_at FROM clinic_subscriptions WHERE tenant_id = ?', [
          inv.tenant_id,
        ]);

        if (sub) {
          const nextDue = nextDueDateFrom(sub.due_day, sub.billing_cycle, inv.due_date);
          await tx.execute(
            `UPDATE clinic_subscriptions SET last_paid_at = ?, next_due_date = ?, updated_at = ? WHERE id = ?`,
            [paidAt, nextDue, nowIso, sub.id]
          );
        }

        const remainingSevere = await tx.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM platform_invoices
           WHERE tenant_id = ? AND status = 'OVERDUE' AND grace_until < ? AND id <> ?`,
          [inv.tenant_id, today, invoiceId]
        );

        const clinic = await tx.queryOne<{ subscription_status: string }>(
          'SELECT subscription_status FROM clinics WHERE id = ?',
          [inv.tenant_id]
        );

        if (
          Number(remainingSevere?.cnt ?? 0) === 0 &&
          clinic &&
          (clinic.subscription_status === SubscriptionStatus.PAST_DUE ||
            (clinic.subscription_status === SubscriptionStatus.SUSPENDED && sub?.auto_suspended_at))
        ) {
          await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
            SubscriptionStatus.ACTIVE,
            inv.tenant_id,
          ]);
          if (sub) {
            await tx.execute(
              `UPDATE clinic_subscriptions SET auto_suspended_at = NULL, auto_suspend_reason = NULL, updated_at = ? WHERE id = ?`,
              [nowIso, sub.id]
            );
          }
          reactivated = true;
          await recordAudit(tx, {
            tenantId: inv.tenant_id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.activeRole,
            action: 'SUBSCRIPTION_REACTIVATED_ON_PAYMENT',
            resourceType: 'CLINIC',
            resourceId: inv.tenant_id,
            outcome: 'ALLOWED',
            details: { invoiceId, referenceMonth: inv.reference_month },
          });
        }

        await recordAudit(tx, {
          tenantId: inv.tenant_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'PLATFORM_INVOICE_PAID',
          resourceType: 'PLATFORM_INVOICE',
          resourceId: invoiceId,
          outcome: 'ALLOWED',
          details: {
            referenceMonth: inv.reference_month,
            amountCents: Number(inv.amount_cents),
            paymentMethod: d.paymentMethod,
            reactivated,
          },
        });
      });

      res.json({
        reactivated,
        message: reactivated
          ? 'Pagamento confirmado e clínica reativada automaticamente!'
          : 'Pagamento confirmado com sucesso.',
      });
    })
  );

  // Cancelar fatura não paga
  router.post(
    '/invoices/:invoiceId/cancel',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { invoiceId } = req.params;
      const inv = await db.queryOne<{ id: string; tenant_id: string; status: string }>(
        'SELECT id, tenant_id, status FROM platform_invoices WHERE id = ?',
        [invoiceId]
      );
      if (!inv) return res.status(404).json({ error: 'Fatura não encontrada.' });
      if (inv.status === 'PAID') return res.status(400).json({ error: 'Não é possível cancelar uma fatura já paga.' });

      await db.execute(
        `UPDATE platform_invoices SET status = 'CANCELLED', updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), invoiceId]
      );
      await recordAudit(db, {
        tenantId: inv.tenant_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'PLATFORM_INVOICE_CANCELLED',
        resourceType: 'PLATFORM_INVOICE',
        resourceId: invoiceId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Fatura cancelada.' });
    })
  );

  // Executar verificação imediata de inadimplência e suspensão automática
  router.post(
    '/enforce',
    asyncRoute(async (req: AuthedRequest, res) => {
      const result = await enforceOverdueSubscriptions(db);
      await recordAudit(db, {
        tenantId: null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'PLATFORM_BILLING_ENFORCED',
        resourceType: 'PLATFORM_BILLING',
        outcome: 'ALLOWED',
        details: {
          markedOverdueInvoices: result.markedOverdueInvoices,
          markedPastDueClinics: result.markedPastDueClinics,
          autoSuspendedCount: result.autoSuspendedClinics.length,
        },
      });
      res.json({
        ...result,
        message:
          result.autoSuspendedClinics.length > 0
            ? `${result.autoSuspendedClinics.length} clínica(s) suspensa(s) automaticamente por falta de pagamento.`
            : result.markedOverdueInvoices > 0 || result.markedPastDueClinics > 0
            ? `${result.markedOverdueInvoices} fatura(s) vencida(s) e ${result.markedPastDueClinics} clínica(s) em atraso.`
            : 'Nenhuma nova inadimplência encontrada no momento.',
      });
    })
  );

  return router;
}
