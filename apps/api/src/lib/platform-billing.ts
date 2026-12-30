import crypto from 'node:crypto';
import type { AppDatabase, AppDbClient } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from './audit.ts';
import { notifyTenantRoles } from './notifications.ts';
import { SubscriptionStatus, UserRole } from '../../../../packages/shared/src/index.ts';

export type PlanBillingMode = 'FIXED' | 'PER_SPECIALTY' | 'HYBRID';
export type PlanBillingCycle = 'MONTHLY' | 'ANNUAL';
export type InvoiceStatus = 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';

export interface PlatformPlanRecord {
  id: string;
  code: string;
  name: string;
  version: number;
  description: string | null;
  billingMode: PlanBillingMode;
  basePriceCents: number;
  pricePerSpecialtyCents: number;
  pricePerUnitCents: number;
  pricePerProfessionalCents: number;
  includesAllSpecialties: boolean;
  includedSpecialtiesCount: number;
  includedSpecialties: string[];
  maxUnits: number;
  maxProfessionals: number;
  billingCycle: PlanBillingCycle;
  trialDays: number;
  graceDays: number;
  isActive: boolean;
  isCurrentVersion: boolean;
  createdAt: string;
  updatedAt: string;
}

export const SYSTEM_SPECIALTY_CATALOG = [
  'Medicina',
  'Psiquiatria',
  'Psicologia',
  'Nutrição',
  'Fisioterapia',
  'Fonoaudiologia',
  'Enfermagem',
  'Terapia Ocupacional',
  'Odontologia',
  'Neuropsicologia',
  'Psicopedagogia',
  'Acupuntura',
] as const;

export const DEFAULT_PLATFORM_PLANS: Array<{
  id: string;
  code: string;
  name: string;
  version: number;
  description: string;
  billingMode: PlanBillingMode;
  basePriceCents: number;
  pricePerSpecialtyCents: number;
  pricePerUnitCents: number;
  pricePerProfessionalCents: number;
  includesAllSpecialties: boolean;
  includedSpecialtiesCount: number;
  includedSpecialties: string[];
  maxUnits: number;
  maxProfessionals: number;
  billingCycle: PlanBillingCycle;
  trialDays: number;
  graceDays: number;
}> = [
  {
    id: 'plan-essencial-v1',
    code: 'ESSENCIAL',
    name: 'Essencial · Clínica Inicial',
    version: 1,
    description: 'Ideal para consultórios e clínicas com 1 especialidade e 1 unidade.',
    billingMode: 'FIXED',
    basePriceCents: 19900,
    pricePerSpecialtyCents: 0,
    pricePerUnitCents: 9900,
    pricePerProfessionalCents: 0,
    includesAllSpecialties: false,
    includedSpecialtiesCount: 1,
    includedSpecialties: [],
    maxUnits: 1,
    maxProfessionals: 3,
    billingCycle: 'MONTHLY',
    trialDays: 14,
    graceDays: 5,
  },
  {
    id: 'plan-por-especialidade-v1',
    code: 'POR_ESPECIALIDADE',
    name: 'Modular · Por Especialidade',
    version: 1,
    description: 'Valor base acessível somado apenas às especialidades ativas na clínica.',
    billingMode: 'PER_SPECIALTY',
    basePriceCents: 9900,
    pricePerSpecialtyCents: 6900,
    pricePerUnitCents: 9900,
    pricePerProfessionalCents: 0,
    includesAllSpecialties: false,
    includedSpecialtiesCount: 1,
    includedSpecialties: [],
    maxUnits: 2,
    maxProfessionals: 10,
    billingCycle: 'MONTHLY',
    trialDays: 14,
    graceDays: 5,
  },
  {
    id: 'plan-completa-v1',
    code: 'COMPLETA',
    name: 'Completa · Todas as Especialidades',
    version: 1,
    description: 'Acesso completo a todas as especialidades, prontuários personalizados e até 3 unidades.',
    billingMode: 'FIXED',
    basePriceCents: 49900,
    pricePerSpecialtyCents: 0,
    pricePerUnitCents: 12900,
    pricePerProfessionalCents: 0,
    includesAllSpecialties: true,
    includedSpecialtiesCount: SYSTEM_SPECIALTY_CATALOG.length,
    includedSpecialties: [...SYSTEM_SPECIALTY_CATALOG],
    maxUnits: 3,
    maxProfessionals: 20,
    billingCycle: 'MONTHLY',
    trialDays: 14,
    graceDays: 5,
  },
  {
    id: 'plan-enterprise-v1',
    code: 'ENTERPRISE',
    name: 'Enterprise · Multiunidade Ilimitada',
    version: 1,
    description: 'Todas as especialidades, profissionais ilimitados e cobrança adicional apenas por unidade extra.',
    billingMode: 'HYBRID',
    basePriceCents: 89900,
    pricePerSpecialtyCents: 0,
    pricePerUnitCents: 14900,
    pricePerProfessionalCents: 0,
    includesAllSpecialties: true,
    includedSpecialtiesCount: SYSTEM_SPECIALTY_CATALOG.length,
    includedSpecialties: [...SYSTEM_SPECIALTY_CATALOG],
    maxUnits: 0,
    maxProfessionals: 0,
    billingCycle: 'MONTHLY',
    trialDays: 30,
    graceDays: 7,
  },
];

export function parseJsonArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((item) => String(item).trim()).filter(Boolean);
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function mapPlanRow(row: Record<string, unknown>): PlatformPlanRecord {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    version: Number(row.version ?? 1),
    description: row.description ? String(row.description) : null,
    billingMode: (String(row.billing_mode || row.billingMode || 'FIXED') as PlanBillingMode),
    basePriceCents: Number(row.base_price_cents ?? row.basePriceCents ?? 0),
    pricePerSpecialtyCents: Number(row.price_per_specialty_cents ?? row.pricePerSpecialtyCents ?? 0),
    pricePerUnitCents: Number(row.price_per_unit_cents ?? row.pricePerUnitCents ?? 0),
    pricePerProfessionalCents: Number(row.price_per_professional_cents ?? row.pricePerProfessionalCents ?? 0),
    includesAllSpecialties: Boolean(Number(row.includes_all_specialties ?? row.includesAllSpecialties ?? 0)),
    includedSpecialtiesCount: Number(row.included_specialties_count ?? row.includedSpecialtiesCount ?? 1),
    includedSpecialties: parseJsonArray(row.included_specialties_json ?? row.includedSpecialtiesJson),
    maxUnits: Number(row.max_units ?? row.maxUnits ?? 1),
    maxProfessionals: Number(row.max_professionals ?? row.maxProfessionals ?? 5),
    billingCycle: (String(row.billing_cycle || row.billingCycle || 'MONTHLY') as PlanBillingCycle),
    trialDays: Number(row.trial_days ?? row.trialDays ?? 14),
    graceDays: Number(row.grace_days ?? row.graceDays ?? 5),
    isActive: Boolean(Number(row.is_active ?? row.isActive ?? 1)),
    isCurrentVersion: Boolean(Number(row.is_current_version ?? row.isCurrentVersion ?? 1)),
    createdAt: String(row.created_at ?? row.createdAt ?? ''),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ''),
  };
}

export function addDaysIsoDate(baseDateStr: string, days: number): string {
  const clean = baseDateStr.slice(0, 10);
  const dt = new Date(`${clean}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + Math.max(0, Math.trunc(days)));
  return dt.toISOString().slice(0, 10);
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function buildDueDateForMonth(year: number, monthIndex0: number, dueDay: number): string {
  const lastDay = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const safeDay = Math.min(Math.max(1, Math.trunc(dueDay || 10)), lastDay);
  const y = String(year);
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(safeDay).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nextDueDateFrom(dueDay: number, billingCycle: PlanBillingCycle, referenceIsoDate?: string): string {
  const base = referenceIsoDate ? new Date(`${referenceIsoDate.slice(0, 10)}T12:00:00.000Z`) : new Date();
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const monthsToAdd = billingCycle === 'ANNUAL' ? 12 : 1;
  const target = new Date(Date.UTC(year, month + monthsToAdd, 1, 12, 0, 0));
  return buildDueDateForMonth(target.getUTCFullYear(), target.getUTCMonth(), dueDay);
}

export function calculateSubscriptionPriceCents(
  plan: Pick<
    PlatformPlanRecord,
    | 'billingMode'
    | 'basePriceCents'
    | 'pricePerSpecialtyCents'
    | 'pricePerUnitCents'
    | 'pricePerProfessionalCents'
    | 'includesAllSpecialties'
    | 'includedSpecialtiesCount'
  >,
  opts: {
    contractedSpecialtiesCount: number;
    contractedUnitsCount: number;
    contractedProfessionalsCount: number;
    customDiscountCents?: number;
  }
): number {
  const specCount = Math.max(0, Math.trunc(opts.contractedSpecialtiesCount || 0));
  const unitCount = Math.max(1, Math.trunc(opts.contractedUnitsCount || 1));
  const profCount = Math.max(0, Math.trunc(opts.contractedProfessionalsCount || 0));
  const discount = Math.max(0, Math.trunc(opts.customDiscountCents || 0));

  let total = Math.max(0, plan.basePriceCents);

  if (plan.billingMode === 'PER_SPECIALTY') {
    total += specCount * Math.max(0, plan.pricePerSpecialtyCents);
  } else if (plan.billingMode === 'HYBRID') {
    if (!plan.includesAllSpecialties && plan.pricePerSpecialtyCents > 0) {
      const extraSpecs = Math.max(0, specCount - Math.max(0, plan.includedSpecialtiesCount));
      total += extraSpecs * plan.pricePerSpecialtyCents;
    }
    if (plan.pricePerUnitCents > 0 && unitCount > 1) {
      total += (unitCount - 1) * plan.pricePerUnitCents;
    }
    if (plan.pricePerProfessionalCents > 0 && profCount > 0) {
      total += profCount * plan.pricePerProfessionalCents;
    }
  }

  return Math.max(0, total - discount);
}

export async function ensureDefaultPlatformPlans(db: AppDatabase): Promise<void> {
  const existing = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM platform_plans');
  if (Number(existing?.cnt ?? 0) > 0) return;

  const nowIso = new Date().toISOString();
  for (const p of DEFAULT_PLATFORM_PLANS) {
    await db.execute(
      `INSERT INTO platform_plans (
         id, code, name, version, description, billing_mode,
         base_price_cents, price_per_specialty_cents, price_per_unit_cents, price_per_professional_cents,
         includes_all_specialties, included_specialties_count, included_specialties_json,
         max_units, max_professionals, billing_cycle, trial_days, grace_days,
         is_active, is_current_version, created_by_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'system', ?, ?)
       ON CONFLICT (id) DO NOTHING`,
      [
        p.id,
        p.code,
        p.name,
        p.version,
        p.description,
        p.billingMode,
        p.basePriceCents,
        p.pricePerSpecialtyCents,
        p.pricePerUnitCents,
        p.pricePerProfessionalCents,
        p.includesAllSpecialties ? 1 : 0,
        p.includedSpecialtiesCount,
        JSON.stringify(p.includedSpecialties),
        p.maxUnits,
        p.maxProfessionals,
        p.billingCycle,
        p.trialDays,
        p.graceDays,
        nowIso,
        nowIso,
      ]
    );
  }
}

export interface AssignClinicPlanInput {
  tenantId: string;
  planId?: string | null;
  selectedSpecialties?: string[];
  contractedSpecialtiesCount?: number;
  contractedUnitsCount?: number;
  contractedProfessionalsCount?: number;
  customDiscountCents?: number;
  dueDay?: number;
  graceDays?: number;
  autoSuspendEnabled?: boolean;
  nextDueDate?: string | null;
  generateInitialInvoice?: boolean;
  actorUserId: string;
  actorRole: UserRole;
}

export async function assignPlanToClinicTx(
  tx: AppDbClient,
  input: AssignClinicPlanInput
): Promise<{ subscriptionId: string; agreedPriceCents: number; invoiceId: string | null } | null> {
  if (!input.planId) return null;

  const planRow = await tx.queryOne<Record<string, unknown>>(
    'SELECT * FROM platform_plans WHERE id = ?',
    [input.planId]
  );
  if (!planRow) return null;

  const plan = mapPlanRow(planRow);
  const nowIso = new Date().toISOString();
  const selectedSpecialties = plan.includesAllSpecialties
    ? [...SYSTEM_SPECIALTY_CATALOG]
    : Array.from(new Set((input.selectedSpecialties ?? []).map((s) => s.trim()).filter(Boolean)));

  const contractedSpecialtiesCount = plan.includesAllSpecialties
    ? SYSTEM_SPECIALTY_CATALOG.length
    : Math.max(
        selectedSpecialties.length > 0 ? selectedSpecialties.length : 1,
        Math.trunc(input.contractedSpecialtiesCount ?? selectedSpecialties.length ?? plan.includedSpecialtiesCount)
      );
  const contractedUnitsCount = Math.max(1, Math.trunc(input.contractedUnitsCount ?? 1));
  const contractedProfessionalsCount = Math.max(0, Math.trunc(input.contractedProfessionalsCount ?? 0));
  const customDiscountCents = Math.max(0, Math.trunc(input.customDiscountCents ?? 0));
  const dueDay = Math.min(28, Math.max(1, Math.trunc(input.dueDay ?? 10)));
  const graceDays = Math.min(60, Math.max(0, Math.trunc(input.graceDays ?? plan.graceDays)));
  const autoSuspendEnabled = input.autoSuspendEnabled === undefined ? true : Boolean(input.autoSuspendEnabled);

  const agreedPriceCents = calculateSubscriptionPriceCents(plan, {
    contractedSpecialtiesCount,
    contractedUnitsCount,
    contractedProfessionalsCount,
    customDiscountCents,
  });

  const existingSub = await tx.queryOne<{ id: string; next_due_date: string | null }>(
    'SELECT id, next_due_date FROM clinic_subscriptions WHERE tenant_id = ?',
    [input.tenantId]
  );

  const defaultDueDate = (() => {
    const now = new Date();
    const candidate = buildDueDateForMonth(now.getUTCFullYear(), now.getUTCMonth(), dueDay);
    return candidate >= todayIsoDate() ? candidate : nextDueDateFrom(dueDay, plan.billingCycle, candidate);
  })();
  const resolvedDueDate =
    input.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.nextDueDate)
      ? input.nextDueDate
      : existingSub?.next_due_date || defaultDueDate;

  const trialEndsAt = addDaysIsoDate(todayIsoDate(), plan.trialDays);
  const subscriptionId = existingSub?.id ?? `sub-${crypto.randomUUID().slice(0, 10)}`;

  if (existingSub) {
    await tx.execute(
      `UPDATE clinic_subscriptions
       SET plan_id = ?, plan_name = ?, plan_version = ?, billing_mode = ?,
           selected_specialties_json = ?, contracted_specialties_count = ?,
           contracted_units_count = ?, contracted_professionals_count = ?,
           custom_discount_cents = ?, agreed_price_cents = ?, billing_cycle = ?,
           due_day = ?, grace_days = ?, next_due_date = ?,
           auto_suspend_enabled = ?, updated_at = ?
       WHERE id = ?`,
      [
        plan.id,
        plan.name,
        plan.version,
        plan.billingMode,
        JSON.stringify(selectedSpecialties),
        contractedSpecialtiesCount,
        contractedUnitsCount,
        contractedProfessionalsCount,
        customDiscountCents,
        agreedPriceCents,
        plan.billingCycle,
        dueDay,
        graceDays,
        resolvedDueDate,
        autoSuspendEnabled ? 1 : 0,
        nowIso,
        subscriptionId,
      ]
    );
  } else {
    await tx.execute(
      `INSERT INTO clinic_subscriptions (
         id, tenant_id, plan_id, plan_name, plan_version, billing_mode,
         selected_specialties_json, contracted_specialties_count,
         contracted_units_count, contracted_professionals_count,
         custom_discount_cents, agreed_price_cents, billing_cycle,
         due_day, grace_days, trial_ends_at, next_due_date, last_paid_at,
         auto_suspend_enabled, auto_suspended_at, auto_suspend_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, ?, ?)`,
      [
        subscriptionId,
        input.tenantId,
        plan.id,
        plan.name,
        plan.version,
        plan.billingMode,
        JSON.stringify(selectedSpecialties),
        contractedSpecialtiesCount,
        contractedUnitsCount,
        contractedProfessionalsCount,
        customDiscountCents,
        agreedPriceCents,
        plan.billingCycle,
        dueDay,
        graceDays,
        trialEndsAt,
        resolvedDueDate,
        autoSuspendEnabled ? 1 : 0,
        nowIso,
        nowIso,
      ]
    );
  }

  let invoiceId: string | null = null;
  if (input.generateInitialInvoice && agreedPriceCents > 0) {
    const referenceMonth = resolvedDueDate.slice(0, 7);
    const existingInv = await tx.queryOne<{ id: string }>(
      `SELECT id FROM platform_invoices WHERE tenant_id = ? AND reference_month = ? AND status <> 'CANCELLED'`,
      [input.tenantId, referenceMonth]
    );
    if (!existingInv) {
      invoiceId = `inv-${crypto.randomUUID().slice(0, 10)}`;
      const graceUntil = addDaysIsoDate(resolvedDueDate, graceDays);
      await tx.execute(
        `INSERT INTO platform_invoices (
           id, tenant_id, subscription_id, plan_id, plan_name, plan_version,
           reference_month, description, amount_cents, due_date, grace_until,
           status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
        [
          invoiceId,
          input.tenantId,
          subscriptionId,
          plan.id,
          plan.name,
          plan.version,
          referenceMonth,
          `Mensalidade ${plan.name} (v${plan.version}) · Ref. ${referenceMonth}`,
          agreedPriceCents,
          resolvedDueDate,
          graceUntil,
          nowIso,
          nowIso,
        ]
      );
    }
  }

  await recordAudit(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: existingSub ? 'CLINIC_PLAN_UPDATED' : 'CLINIC_PLAN_ASSIGNED',
    resourceType: 'CLINIC_SUBSCRIPTION',
    resourceId: subscriptionId,
    outcome: 'ALLOWED',
    details: {
      planId: plan.id,
      planName: plan.name,
      planVersion: plan.version,
      agreedPriceCents,
      dueDay,
      graceDays,
      autoSuspendEnabled,
    },
  });

  return { subscriptionId, agreedPriceCents, invoiceId };
}

export interface EnforcementResult {
  markedOverdueInvoices: number;
  markedPastDueClinics: number;
  autoSuspendedClinics: string[];
  checkedAt: string;
}

let enforcementInFlight: Promise<EnforcementResult> | null = null;

export async function enforceOverdueSubscriptions(db: AppDatabase): Promise<EnforcementResult> {
  if (enforcementInFlight) return enforcementInFlight;

  enforcementInFlight = (async () => {
    const today = todayIsoDate();
    const nowIso = new Date().toISOString();
    let markedOverdueInvoices = 0;
    let markedPastDueClinics = 0;
    const autoSuspendedClinics: string[] = [];

    // 1. Marcar faturas vencidas (PENDING -> OVERDUE)
    const overdueRes = await db.execute(
      `UPDATE platform_invoices
       SET status = 'OVERDUE', updated_at = ?
       WHERE status = 'PENDING' AND due_date < ?`,
      [nowIso, today]
    );
    markedOverdueInvoices = overdueRes.rowCount;

    // 2. Avaliar todas as clínicas com assinatura configurada e suspensão automática habilitada
    const subs = await db.queryAll<{
      subId: string;
      tenantId: string;
      fantasyName: string;
      subscriptionStatus: string;
      autoSuspendEnabled: number;
      graceDays: number;
    }>(
      `SELECT cs.id AS "subId", cs.tenant_id AS "tenantId", c.fantasy_name AS "fantasyName",
              c.subscription_status AS "subscriptionStatus",
              cs.auto_suspend_enabled AS "autoSuspendEnabled", cs.grace_days AS "graceDays"
       FROM clinic_subscriptions cs
       INNER JOIN clinics c ON c.id = cs.tenant_id`
    );

    for (const sub of subs) {
      if (!sub.autoSuspendEnabled) continue;
      if (sub.subscriptionStatus === SubscriptionStatus.SUSPENDED) continue;

      const unpaidOverdue = await db.queryAll<{
        id: string;
        reference_month: string;
        due_date: string;
        grace_until: string;
        amount_cents: number;
      }>(
        `SELECT id, reference_month, due_date, grace_until, amount_cents
         FROM platform_invoices
         WHERE tenant_id = ? AND status = 'OVERDUE'
         ORDER BY due_date ASC`,
        [sub.tenantId]
      );

      if (unpaidOverdue.length === 0) continue;

      // Garantir que nenhuma fatura paga exista para o mesmo mês de referência
      const severelyOverdue = unpaidOverdue.find((inv) => inv.grace_until < today);
      if (severelyOverdue) {
        const reason = `Suspensão automática: pagamento da competência ${severelyOverdue.reference_month} (venc. ${severelyOverdue.due_date}) não identificado até ${severelyOverdue.grace_until}.`;
        await withTransaction(db, async (tx) => {
          await tx.execute(
            'UPDATE clinics SET subscription_status = ? WHERE id = ?',
            [SubscriptionStatus.SUSPENDED, sub.tenantId]
          );
          await tx.execute(
            `UPDATE clinic_subscriptions
             SET auto_suspended_at = ?, auto_suspend_reason = ?, updated_at = ?
             WHERE id = ?`,
            [nowIso, reason, nowIso, sub.subId]
          );
          await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
            type: 'SUBSCRIPTION_AUTO_SUSPENDED',
            title: 'Acesso suspenso por pendência financeira',
            message: reason,
          });
          await recordAudit(tx, {
            tenantId: sub.tenantId,
            actorRole: UserRole.PLATFORM_ADMIN,
            action: 'SUBSCRIPTION_AUTO_SUSPENDED',
            resourceType: 'CLINIC',
            resourceId: sub.tenantId,
            outcome: 'ALLOWED',
            details: {
              clinicName: sub.fantasyName,
              invoiceId: severelyOverdue.id,
              referenceMonth: severelyOverdue.reference_month,
              dueDate: severelyOverdue.due_date,
              graceUntil: severelyOverdue.grace_until,
              amountCents: Number(severelyOverdue.amount_cents),
            },
          });
        });
        autoSuspendedClinics.push(sub.tenantId);
      } else if (sub.subscriptionStatus === SubscriptionStatus.ACTIVE) {
        const earliest = unpaidOverdue[0];
        await withTransaction(db, async (tx) => {
          await tx.execute(
            'UPDATE clinics SET subscription_status = ? WHERE id = ?',
            [SubscriptionStatus.PAST_DUE, sub.tenantId]
          );
          await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
            type: 'SUBSCRIPTION_PAST_DUE',
            title: 'Mensalidade em atraso',
            message: `A fatura da competência ${earliest.reference_month} (venc. ${earliest.due_date}) está em atraso. Regularize até ${earliest.grace_until} para evitar suspensão automática.`,
          });
          await recordAudit(tx, {
            tenantId: sub.tenantId,
            actorRole: UserRole.PLATFORM_ADMIN,
            action: 'SUBSCRIPTION_MARKED_PAST_DUE',
            resourceType: 'CLINIC',
            resourceId: sub.tenantId,
            outcome: 'ALLOWED',
            details: {
              clinicName: sub.fantasyName,
              invoiceId: earliest.id,
              graceUntil: earliest.grace_until,
            },
          });
        });
        markedPastDueClinics += 1;
      }
    }

    return {
      markedOverdueInvoices,
      markedPastDueClinics,
      autoSuspendedClinics,
      checkedAt: nowIso,
    };
  })().finally(() => {
    enforcementInFlight = null;
  });

  return enforcementInFlight;
}
