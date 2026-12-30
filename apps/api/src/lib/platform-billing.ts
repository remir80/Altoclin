import crypto from 'node:crypto';
import type { AppDatabase, AppDbClient } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from './audit.ts';
import { notifyTenantRoles } from './notifications.ts';
import { SubscriptionStatus, UserRole } from '../../../../packages/shared/src/index.ts';

export type PlanBillingMode = 'FIXED' | 'PER_SPECIALTY' | 'HYBRID';
export type PlanBillingCycle = 'MONTHLY' | 'ANNUAL';
export type InvoiceStatus = 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export type PlanChangeType = 'ASSIGNED' | 'UPGRADE' | 'DOWNGRADE' | 'CYCLE_CHANGE' | 'UPDATED' | 'CANCELLED' | 'REACTIVATED';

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
  annualDiscountPercent: number;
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
  annualDiscountPercent: number;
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
    annualDiscountPercent: 15,
    trialDays: 7,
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
    annualDiscountPercent: 15,
    trialDays: 7,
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
    annualDiscountPercent: 20,
    trialDays: 7,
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
    annualDiscountPercent: 20,
    trialDays: 7,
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
    annualDiscountPercent: Math.min(80, Math.max(0, Number(row.annual_discount_percent ?? row.annualDiscountPercent ?? 15))),
    trialDays: Math.max(0, Number(row.trial_days ?? row.trialDays ?? 7)),
    graceDays: Math.max(0, Number(row.grace_days ?? row.graceDays ?? 5)),
    isActive: Boolean(Number(row.is_active ?? row.isActive ?? 1)),
    isCurrentVersion: Boolean(Number(row.is_current_version ?? row.isCurrentVersion ?? 1)),
    createdAt: String(row.created_at ?? row.createdAt ?? ''),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ''),
  };
}

export function addDaysIsoDate(baseDateStr: string, days: number): string {
  const clean = baseDateStr.slice(0, 10);
  const dt = new Date(`${clean}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenIsoDates(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T12:00:00.000Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T12:00:00.000Z`).getTime();
  return Math.round((b - a) / 86_400_000);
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

export interface CalculatedPricing {
  monthlyListCents: number;
  monthlyAfterCustomDiscountCents: number;
  billingCycle: PlanBillingCycle;
  annualDiscountPercent: number;
  annualSavingsCents: number;
  monthlyEquivalentCents: number;
  agreedPriceCents: number;
}

export function calculateSubscriptionPricing(
  plan: Pick<
    PlatformPlanRecord,
    | 'billingMode'
    | 'basePriceCents'
    | 'pricePerSpecialtyCents'
    | 'pricePerUnitCents'
    | 'pricePerProfessionalCents'
    | 'includesAllSpecialties'
    | 'includedSpecialtiesCount'
  > & { annualDiscountPercent?: number },
  opts: {
    contractedSpecialtiesCount: number;
    contractedUnitsCount: number;
    contractedProfessionalsCount: number;
    customDiscountCents?: number;
    billingCycle?: PlanBillingCycle;
  }
): CalculatedPricing {
  const specCount = Math.max(0, Math.trunc(opts.contractedSpecialtiesCount || 0));
  const unitCount = Math.max(1, Math.trunc(opts.contractedUnitsCount || 1));
  const profCount = Math.max(0, Math.trunc(opts.contractedProfessionalsCount || 0));
  const customDiscount = Math.max(0, Math.trunc(opts.customDiscountCents || 0));
  const billingCycle: PlanBillingCycle = opts.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
  const planAnnualDiscount = Math.min(80, Math.max(0, Math.trunc(plan.annualDiscountPercent ?? 15)));

  let monthlyListCents = Math.max(0, plan.basePriceCents);

  if (plan.billingMode === 'PER_SPECIALTY') {
    monthlyListCents += specCount * Math.max(0, plan.pricePerSpecialtyCents);
  } else if (plan.billingMode === 'HYBRID') {
    if (!plan.includesAllSpecialties && plan.pricePerSpecialtyCents > 0) {
      const extraSpecs = Math.max(0, specCount - Math.max(0, plan.includedSpecialtiesCount));
      monthlyListCents += extraSpecs * plan.pricePerSpecialtyCents;
    }
    if (plan.pricePerUnitCents > 0 && unitCount > 1) {
      monthlyListCents += (unitCount - 1) * plan.pricePerUnitCents;
    }
    if (plan.pricePerProfessionalCents > 0 && profCount > 0) {
      monthlyListCents += profCount * plan.pricePerProfessionalCents;
    }
  }

  const monthlyAfterCustomDiscountCents = Math.max(0, monthlyListCents - customDiscount);

  if (billingCycle === 'ANNUAL') {
    const grossAnnual = monthlyAfterCustomDiscountCents * 12;
    const annualSavingsCents = Math.round((grossAnnual * planAnnualDiscount) / 100);
    const agreedPriceCents = Math.max(0, grossAnnual - annualSavingsCents);
    const monthlyEquivalentCents = Math.round(agreedPriceCents / 12);
    return {
      monthlyListCents,
      monthlyAfterCustomDiscountCents,
      billingCycle,
      annualDiscountPercent: planAnnualDiscount,
      annualSavingsCents,
      monthlyEquivalentCents,
      agreedPriceCents,
    };
  }

  return {
    monthlyListCents,
    monthlyAfterCustomDiscountCents,
    billingCycle,
    annualDiscountPercent: 0,
    annualSavingsCents: 0,
    monthlyEquivalentCents: monthlyAfterCustomDiscountCents,
    agreedPriceCents: monthlyAfterCustomDiscountCents,
  };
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
  > & { annualDiscountPercent?: number },
  opts: {
    contractedSpecialtiesCount: number;
    contractedUnitsCount: number;
    contractedProfessionalsCount: number;
    customDiscountCents?: number;
    billingCycle?: PlanBillingCycle;
  }
): number {
  return calculateSubscriptionPricing(plan, opts).agreedPriceCents;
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
         max_units, max_professionals, billing_cycle, annual_discount_percent, trial_days, grace_days,
         is_active, is_current_version, created_by_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'system', ?, ?)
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
        p.annualDiscountPercent,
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
  billingCycle?: PlanBillingCycle;
  selectedSpecialties?: string[];
  contractedSpecialtiesCount?: number;
  contractedUnitsCount?: number;
  contractedProfessionalsCount?: number;
  customDiscountCents?: number;
  dueDay?: number;
  graceDays?: number;
  autoSuspendEnabled?: boolean;
  startTrial?: boolean;
  trialDays?: number;
  nextDueDate?: string | null;
  generateInitialInvoice?: boolean;
  actorUserId: string;
  actorRole: UserRole;
}

export async function assignPlanToClinicTx(
  tx: AppDbClient,
  input: AssignClinicPlanInput
): Promise<{
  subscriptionId: string;
  agreedPriceCents: number;
  monthlyEquivalentCents: number;
  billingCycle: PlanBillingCycle;
  annualDiscountPercent: number;
  changeType: PlanChangeType;
  previousPlanName: string | null;
  previousPriceCents: number | null;
  trialEndsAt: string | null;
  invoiceId: string | null;
} | null> {
  if (!input.planId) return null;

  const planRow = await tx.queryOne<Record<string, unknown>>(
    'SELECT * FROM platform_plans WHERE id = ?',
    [input.planId]
  );
  if (!planRow) return null;

  const plan = mapPlanRow(planRow);
  const nowIso = new Date().toISOString();
  const today = todayIsoDate();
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

  const existingSub = await tx.queryOne<{
    id: string;
    plan_id: string | null;
    plan_name: string | null;
    agreed_price_cents: number;
    monthly_equivalent_cents: number;
    billing_cycle: PlanBillingCycle;
    trial_ends_at: string | null;
    next_due_date: string | null;
    cancelled_at: string | null;
  }>(
    `SELECT id, plan_id, plan_name, agreed_price_cents, monthly_equivalent_cents,
            billing_cycle, trial_ends_at, next_due_date, cancelled_at
     FROM clinic_subscriptions WHERE tenant_id = ?`,
    [input.tenantId]
  );

  const resolvedCycle: PlanBillingCycle =
    input.billingCycle ?? existingSub?.billing_cycle ?? plan.billingCycle ?? 'MONTHLY';

  const pricing = calculateSubscriptionPricing(plan, {
    contractedSpecialtiesCount,
    contractedUnitsCount,
    contractedProfessionalsCount,
    customDiscountCents,
    billingCycle: resolvedCycle,
  });

  const clinicRow = await tx.queryOne<{ subscription_status: string }>(
    'SELECT subscription_status FROM clinics WHERE id = ?',
    [input.tenantId]
  );

  // Detect Upgrade / Downgrade / Cycle Change
  let changeType: PlanChangeType = 'ASSIGNED';
  let previousPlanId: string | null = null;
  let previousPlanName: string | null = null;
  let previousPriceCents: number | null = null;

  if (existingSub) {
    const prevMonthly =
      Number(existingSub.monthly_equivalent_cents || 0) > 0
        ? Number(existingSub.monthly_equivalent_cents)
        : existingSub.billing_cycle === 'ANNUAL'
          ? Math.round(Number(existingSub.agreed_price_cents || 0) / 12)
          : Number(existingSub.agreed_price_cents || 0);

    previousPlanId = existingSub.plan_id;
    previousPlanName = existingSub.plan_name;
    previousPriceCents = Number(existingSub.agreed_price_cents || 0);

    if (existingSub.plan_id !== plan.id) {
      if (pricing.monthlyEquivalentCents > prevMonthly) changeType = 'UPGRADE';
      else if (pricing.monthlyEquivalentCents < prevMonthly) changeType = 'DOWNGRADE';
      else changeType = 'UPDATED';
    } else if (existingSub.billing_cycle !== resolvedCycle) {
      changeType = 'CYCLE_CHANGE';
    } else {
      changeType = 'UPDATED';
    }
  }

  // Trial gratuito (ex.: 7 dias)
  const shouldStartTrial =
    input.startTrial === true ||
    (!existingSub && input.startTrial !== false && clinicRow?.subscription_status === SubscriptionStatus.TRIAL);
  const effectiveTrialDays = Math.max(
    0,
    Math.trunc(input.trialDays !== undefined ? input.trialDays : plan.trialDays || 7)
  );
  const trialEndsAt = shouldStartTrial && effectiveTrialDays > 0
    ? addDaysIsoDate(today, effectiveTrialDays)
    : existingSub?.trial_ends_at ?? null;

  const defaultDueDate = (() => {
    if (shouldStartTrial && effectiveTrialDays > 0 && trialEndsAt) {
      return trialEndsAt;
    }
    const now = new Date();
    const candidate = buildDueDateForMonth(now.getUTCFullYear(), now.getUTCMonth(), dueDay);
    return candidate >= today ? candidate : nextDueDateFrom(dueDay, resolvedCycle, candidate);
  })();
  const resolvedDueDate =
    input.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.nextDueDate)
      ? input.nextDueDate
      : shouldStartTrial && trialEndsAt
        ? trialEndsAt
        : existingSub?.next_due_date || defaultDueDate;

  const subscriptionId = existingSub?.id ?? `sub-${crypto.randomUUID().slice(0, 10)}`;

  if (existingSub) {
    await tx.execute(
      `UPDATE clinic_subscriptions
       SET plan_id = ?, plan_name = ?, plan_version = ?, billing_mode = ?,
           selected_specialties_json = ?, contracted_specialties_count = ?,
           contracted_units_count = ?, contracted_professionals_count = ?,
           custom_discount_cents = ?, agreed_price_cents = ?,
           billing_cycle = ?, annual_discount_percent = ?, monthly_equivalent_cents = ?,
           due_day = ?, grace_days = ?, trial_ends_at = ?, next_due_date = ?,
           auto_suspend_enabled = ?,
           cancelled_at = NULL, cancel_reason = NULL, cancel_at_period_end = 0,
           previous_plan_id = ?, previous_plan_name = ?, previous_price_cents = ?,
           last_change_type = ?, last_plan_changed_at = ?,
           updated_at = ?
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
        pricing.agreedPriceCents,
        resolvedCycle,
        pricing.annualDiscountPercent,
        pricing.monthlyEquivalentCents,
        dueDay,
        graceDays,
        trialEndsAt,
        resolvedDueDate,
        autoSuspendEnabled ? 1 : 0,
        previousPlanId,
        previousPlanName,
        previousPriceCents,
        changeType,
        nowIso,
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
         custom_discount_cents, agreed_price_cents,
         billing_cycle, annual_discount_percent, monthly_equivalent_cents,
         due_day, grace_days, trial_ends_at, next_due_date, last_paid_at,
         auto_suspend_enabled, auto_suspended_at, auto_suspend_reason,
         cancelled_at, cancel_reason, cancel_at_period_end,
         last_change_type, last_plan_changed_at,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, NULL, NULL, 0, ?, ?, ?, ?)`,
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
        pricing.agreedPriceCents,
        resolvedCycle,
        pricing.annualDiscountPercent,
        pricing.monthlyEquivalentCents,
        dueDay,
        graceDays,
        trialEndsAt,
        resolvedDueDate,
        autoSuspendEnabled ? 1 : 0,
        changeType,
        nowIso,
        nowIso,
        nowIso,
      ]
    );
  }

  if (shouldStartTrial && effectiveTrialDays > 0) {
    await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
      SubscriptionStatus.TRIAL,
      input.tenantId,
    ]);
  }

  let invoiceId: string | null = null;
  if (input.generateInitialInvoice && pricing.agreedPriceCents > 0) {
    const referenceMonth = resolvedDueDate.slice(0, 7);
    const existingInv = await tx.queryOne<{ id: string }>(
      `SELECT id FROM platform_invoices WHERE tenant_id = ? AND reference_month = ? AND status <> 'CANCELLED'`,
      [input.tenantId, referenceMonth]
    );
    if (!existingInv) {
      invoiceId = `inv-${crypto.randomUUID().slice(0, 10)}`;
      const graceUntil = addDaysIsoDate(resolvedDueDate, graceDays);
      const description =
        resolvedCycle === 'ANNUAL'
          ? `Plano anual ${plan.name} (v${plan.version}) · 12 meses${pricing.annualDiscountPercent > 0 ? ` (${pricing.annualDiscountPercent}% desc.)` : ''}`
          : `Mensalidade ${plan.name} (v${plan.version}) · Ref. ${referenceMonth}`;

      await tx.execute(
        `INSERT INTO platform_invoices (
           id, tenant_id, subscription_id, plan_id, plan_name, plan_version,
           reference_month, description, amount_cents, due_date, grace_until,
           status, billing_cycle, warning_count, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, 0, ?, ?)`,
        [
          invoiceId,
          input.tenantId,
          subscriptionId,
          plan.id,
          plan.name,
          plan.version,
          referenceMonth,
          description,
          pricing.agreedPriceCents,
          resolvedDueDate,
          graceUntil,
          resolvedCycle,
          nowIso,
          nowIso,
        ]
      );
    }
  }

  const auditAction =
    changeType === 'UPGRADE'
      ? 'CLINIC_PLAN_UPGRADED'
      : changeType === 'DOWNGRADE'
        ? 'CLINIC_PLAN_DOWNGRADED'
        : changeType === 'CYCLE_CHANGE'
          ? 'CLINIC_BILLING_CYCLE_CHANGED'
          : existingSub
            ? 'CLINIC_PLAN_UPDATED'
            : 'CLINIC_PLAN_ASSIGNED';

  if (changeType === 'UPGRADE' || changeType === 'DOWNGRADE' || changeType === 'CYCLE_CHANGE') {
    await notifyTenantRoles(tx, input.tenantId, [UserRole.CLINIC_MANAGER], {
      type: auditAction,
      title:
        changeType === 'UPGRADE'
          ? 'Upgrade de plano confirmado'
          : changeType === 'DOWNGRADE'
            ? 'Downgrade de plano registrado'
            : 'Ciclo de cobrança atualizado',
      message:
        resolvedCycle === 'ANNUAL'
          ? `Seu plano agora é ${plan.name} no ciclo Anual (${pricing.annualDiscountPercent}% de desconto).`
          : `Seu plano agora é ${plan.name} no ciclo Mensal.`,
    });
  }

  await recordAudit(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: auditAction,
    resourceType: 'CLINIC_SUBSCRIPTION',
    resourceId: subscriptionId,
    outcome: 'ALLOWED',
    details: {
      changeType,
      previousPlanName,
      previousPriceCents,
      planId: plan.id,
      planName: plan.name,
      planVersion: plan.version,
      billingCycle: resolvedCycle,
      annualDiscountPercent: pricing.annualDiscountPercent,
      agreedPriceCents: pricing.agreedPriceCents,
      monthlyEquivalentCents: pricing.monthlyEquivalentCents,
      dueDay,
      graceDays,
      trialEndsAt,
      autoSuspendEnabled,
    },
  });

  return {
    subscriptionId,
    agreedPriceCents: pricing.agreedPriceCents,
    monthlyEquivalentCents: pricing.monthlyEquivalentCents,
    billingCycle: resolvedCycle,
    annualDiscountPercent: pricing.annualDiscountPercent,
    changeType,
    previousPlanName,
    previousPriceCents,
    trialEndsAt,
    invoiceId,
  };
}

export async function cancelClinicSubscriptionTx(
  tx: AppDbClient,
  input: {
    tenantId: string;
    immediate: boolean;
    cancelPendingInvoices: boolean;
    reason?: string | null;
    actorUserId: string;
    actorRole: UserRole;
  }
): Promise<{ cancelledInvoicesCount: number; suspendedImmediately: boolean; endsAt: string | null }> {
  const nowIso = new Date().toISOString();
  const reason = input.reason?.trim() || 'Cancelamento solicitado pela clínica/administração.';

  const sub = await tx.queryOne<{ id: string; next_due_date: string | null; trial_ends_at: string | null }>(
    'SELECT id, next_due_date, trial_ends_at FROM clinic_subscriptions WHERE tenant_id = ?',
    [input.tenantId]
  );

  let cancelledInvoicesCount = 0;
  if (input.cancelPendingInvoices) {
    const invRes = await tx.execute(
      `UPDATE platform_invoices
       SET status = 'CANCELLED', notes = COALESCE(notes, ?), updated_at = ?
       WHERE tenant_id = ? AND status = 'PENDING'`,
      [`Cancelada junto com a assinatura: ${reason}`, nowIso, input.tenantId]
    );
    cancelledInvoicesCount = invRes.rowCount;
  }

  const endsAt = input.immediate ? todayIsoDate() : sub?.next_due_date || sub?.trial_ends_at || todayIsoDate();

  if (sub) {
    await tx.execute(
      `UPDATE clinic_subscriptions
       SET cancelled_at = ?,
           cancel_reason = ?,
           cancel_at_period_end = ?,
           auto_suspend_enabled = ?,
           auto_suspended_at = CASE WHEN ? = 1 THEN ? ELSE auto_suspended_at END,
           auto_suspend_reason = CASE WHEN ? = 1 THEN ? ELSE auto_suspend_reason END,
           last_change_type = 'CANCELLED',
           last_plan_changed_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        nowIso,
        reason,
        input.immediate ? 0 : 1,
        0,
        input.immediate ? 1 : 0,
        nowIso,
        input.immediate ? 1 : 0,
        `Assinatura cancelada: ${reason}`,
        nowIso,
        nowIso,
        sub.id,
      ]
    );
  }

  if (input.immediate) {
    await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
      SubscriptionStatus.SUSPENDED,
      input.tenantId,
    ]);
  }

  await notifyTenantRoles(tx, input.tenantId, [UserRole.CLINIC_MANAGER], {
    type: 'SUBSCRIPTION_CANCELLED',
    title: input.immediate ? 'Assinatura cancelada' : 'Cancelamento agendado',
    message: input.immediate
      ? `Sua assinatura foi cancelada e as próximas cobranças foram interrompidas.`
      : `As próximas cobranças foram interrompidas. O acesso permanece disponível até ${endsAt}.`,
  });

  await recordAudit(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'CLINIC_SUBSCRIPTION_CANCELLED',
    resourceType: 'CLINIC_SUBSCRIPTION',
    resourceId: sub?.id ?? input.tenantId,
    outcome: 'ALLOWED',
    details: { immediate: input.immediate, cancelPendingInvoices: input.cancelPendingInvoices, cancelledInvoicesCount, endsAt, reason },
  });

  return { cancelledInvoicesCount, suspendedImmediately: input.immediate, endsAt };
}

export async function reactivateClinicSubscriptionTx(
  tx: AppDbClient,
  input: {
    tenantId: string;
    actorUserId: string;
    actorRole: UserRole;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  await tx.execute(
    `UPDATE clinic_subscriptions
     SET cancelled_at = NULL,
         cancel_reason = NULL,
         cancel_at_period_end = 0,
         auto_suspend_enabled = 1,
         auto_suspended_at = NULL,
         auto_suspend_reason = NULL,
         last_change_type = 'REACTIVATED',
         last_plan_changed_at = ?,
         updated_at = ?
     WHERE tenant_id = ?`,
    [nowIso, nowIso, input.tenantId]
  );
  await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
    SubscriptionStatus.ACTIVE,
    input.tenantId,
  ]);
  await notifyTenantRoles(tx, input.tenantId, [UserRole.CLINIC_MANAGER], {
    type: 'SUBSCRIPTION_REACTIVATED',
    title: 'Assinatura reativada',
    message: 'Sua assinatura foi reativada e o acesso ao sistema está normalizado.',
  });
  await recordAudit(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: 'CLINIC_SUBSCRIPTION_REACTIVATED',
    resourceType: 'CLINIC_SUBSCRIPTION',
    resourceId: input.tenantId,
    outcome: 'ALLOWED',
  });
}

export interface EnforcementResult {
  markedOverdueInvoices: number;
  markedPastDueClinics: number;
  autoSuspendedClinics: string[];
  warningsSent: number;
  trialsEndingSoon: number;
  trialsExpired: number;
  finalizedCancellations: string[];
  checkedAt: string;
}

let enforcementInFlight: Promise<EnforcementResult> | null = null;

export async function enforceOverdueSubscriptions(db: AppDatabase): Promise<EnforcementResult> {
  if (enforcementInFlight) return enforcementInFlight;

  enforcementInFlight = (async () => {
    const today = todayIsoDate();
    const soonDate = addDaysIsoDate(today, 3);
    const trialSoonDate = addDaysIsoDate(today, 2);
    const nowIso = new Date().toISOString();
    let markedOverdueInvoices = 0;
    let markedPastDueClinics = 0;
    let warningsSent = 0;
    let trialsEndingSoon = 0;
    let trialsExpired = 0;
    const autoSuspendedClinics: string[] = [];
    const finalizedCancellations: string[] = [];

    // 1. Marcar faturas vencidas (PENDING -> OVERDUE) apenas para assinaturas não canceladas
    const overdueRes = await db.execute(
      `UPDATE platform_invoices
       SET status = 'OVERDUE', updated_at = ?
       WHERE status = 'PENDING' AND due_date < ?`,
      [nowIso, today]
    );
    markedOverdueInvoices = overdueRes.rowCount;

    // 2. Avaliar todas as clínicas com assinatura configurada
    const subs = await db.queryAll<{
      subId: string;
      tenantId: string;
      fantasyName: string;
      subscriptionStatus: string;
      autoSuspendEnabled: number;
      graceDays: number;
      planId: string | null;
      planName: string | null;
      planVersion: number;
      agreedPriceCents: number;
      billingCycle: PlanBillingCycle;
      trialEndsAt: string | null;
      nextDueDate: string | null;
      cancelledAt: string | null;
      cancelAtPeriodEnd: number;
      lastTrialWarningAt: string | null;
    }>(
      `SELECT cs.id AS "subId", cs.tenant_id AS "tenantId", c.fantasy_name AS "fantasyName",
              c.subscription_status AS "subscriptionStatus",
              cs.auto_suspend_enabled AS "autoSuspendEnabled", cs.grace_days AS "graceDays",
              cs.plan_id AS "planId", cs.plan_name AS "planName", cs.plan_version AS "planVersion",
              cs.agreed_price_cents AS "agreedPriceCents", cs.billing_cycle AS "billingCycle",
              cs.trial_ends_at AS "trialEndsAt", cs.next_due_date AS "nextDueDate",
              cs.cancelled_at AS "cancelledAt", cs.cancel_at_period_end AS "cancelAtPeriodEnd",
              cs.last_trial_warning_at AS "lastTrialWarningAt"
       FROM clinic_subscriptions cs
       INNER JOIN clinics c ON c.id = cs.tenant_id`
    );

    for (const sub of subs) {
      // 2a. Finalizar cancelamentos agendados ao fim do período
      if (sub.cancelAtPeriodEnd && sub.nextDueDate && sub.nextDueDate < today) {
        if (sub.subscriptionStatus !== SubscriptionStatus.SUSPENDED) {
          await withTransaction(db, async (tx) => {
            await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
              SubscriptionStatus.SUSPENDED,
              sub.tenantId,
            ]);
            await tx.execute(
              `UPDATE clinic_subscriptions
               SET cancel_at_period_end = 0, auto_suspended_at = ?,
                   auto_suspend_reason = ?, updated_at = ?
               WHERE id = ?`,
              [nowIso, 'Período contratado encerrado após cancelamento da assinatura.', nowIso, sub.subId]
            );
            await recordAudit(tx, {
              tenantId: sub.tenantId,
              actorRole: UserRole.PLATFORM_ADMIN,
              action: 'SUBSCRIPTION_CANCEL_FINALIZED',
              resourceType: 'CLINIC',
              resourceId: sub.tenantId,
              outcome: 'ALLOWED',
              details: { clinicName: sub.fantasyName, endedAt: sub.nextDueDate },
            });
          });
          finalizedCancellations.push(sub.tenantId);
        }
        continue;
      }

      // Não cobrar/avisar assinaturas já canceladas
      if (sub.cancelledAt) continue;

      // 2b. Avisos e expiração do Trial gratuito
      if (sub.subscriptionStatus === SubscriptionStatus.TRIAL && sub.trialEndsAt) {
        const trialEndDate = sub.trialEndsAt;
        if (trialEndDate < today) {
          // Trial expirado: gera primeira cobrança se ainda não houver e entra em PAST_DUE com carência
          const existingInv = await db.queryOne<{ id: string }>(
            `SELECT id FROM platform_invoices WHERE tenant_id = ? AND status IN ('PENDING', 'OVERDUE', 'PAID') LIMIT 1`,
            [sub.tenantId]
          );
          await withTransaction(db, async (tx) => {
            if (!existingInv && Number(sub.agreedPriceCents) > 0) {
              const refMonth = trialEndDate.slice(0, 7);
              const invId = `inv-${crypto.randomUUID().slice(0, 10)}`;
              const graceUntil = addDaysIsoDate(trialEndDate, Number(sub.graceDays || 5));
              const desc =
                sub.billingCycle === 'ANNUAL'
                  ? `Plano anual ${sub.planName || 'GestorClin'} (v${Number(sub.planVersion || 1)}) · Pós-trial`
                  : `Mensalidade ${sub.planName || 'GestorClin'} (v${Number(sub.planVersion || 1)}) · Pós-trial`;
              await tx.execute(
                `INSERT INTO platform_invoices (
                   id, tenant_id, subscription_id, plan_id, plan_name, plan_version,
                   reference_month, description, amount_cents, due_date, grace_until,
                   status, billing_cycle, warning_count, last_warning_at, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OVERDUE', ?, 1, ?, ?, ?)`,
                [
                  invId,
                  sub.tenantId,
                  sub.subId,
                  sub.planId,
                  sub.planName || 'GestorClin',
                  Number(sub.planVersion || 1),
                  refMonth,
                  desc,
                  Number(sub.agreedPriceCents),
                  trialEndDate,
                  graceUntil,
                  sub.billingCycle || 'MONTHLY',
                  nowIso,
                  nowIso,
                  nowIso,
                ]
              );
              await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
                SubscriptionStatus.PAST_DUE,
                sub.tenantId,
              ]);
              await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
                type: 'TRIAL_ENDED',
                title: 'Período de teste gratuito encerrado',
                message: `Seu período gratuito encerrou em ${sub.trialEndsAt}. Uma cobrança foi gerada com tolerância até ${graceUntil}.`,
              });
              warningsSent += 1;
            }
          });
          trialsExpired += 1;
        } else if (
          sub.trialEndsAt <= trialSoonDate &&
          (!sub.lastTrialWarningAt || sub.lastTrialWarningAt.slice(0, 10) !== today)
        ) {
          const daysLeft = Math.max(0, daysBetweenIsoDates(today, sub.trialEndsAt));
          await withTransaction(db, async (tx) => {
            await tx.execute(
              'UPDATE clinic_subscriptions SET last_trial_warning_at = ?, updated_at = ? WHERE id = ?',
              [nowIso, nowIso, sub.subId]
            );
            await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
              type: 'TRIAL_ENDING_SOON',
              title: 'Seu teste gratuito está terminando',
              message:
                daysLeft === 0
                  ? 'Hoje é o último dia do seu período de teste gratuito. Escolha ou confirme seu plano para evitar interrupções.'
                  : `Faltam ${daysLeft} dia(s) para encerrar o seu teste gratuito (${sub.trialEndsAt}).`,
            });
          });
          trialsEndingSoon += 1;
          warningsSent += 1;
        }
      }

      if (!sub.autoSuspendEnabled) continue;
      if (sub.subscriptionStatus === SubscriptionStatus.SUSPENDED) continue;

      // 2c. Aviso prévio (3 dias antes do vencimento) — deduplicado por dia
      const upcoming = await db.queryAll<{
        id: string;
        reference_month: string;
        due_date: string;
        warning_count: number;
        last_warning_at: string | null;
      }>(
        `SELECT id, reference_month, due_date, warning_count, last_warning_at
         FROM platform_invoices
         WHERE tenant_id = ? AND status = 'PENDING' AND due_date >= ? AND due_date <= ?
         ORDER BY due_date ASC`,
        [sub.tenantId, today, soonDate]
      );
      for (const inv of upcoming) {
        if (inv.last_warning_at && inv.last_warning_at.slice(0, 10) === today) continue;
        const daysLeft = Math.max(0, daysBetweenIsoDates(today, inv.due_date));
        await withTransaction(db, async (tx) => {
          await tx.execute(
            `UPDATE platform_invoices
             SET warning_count = COALESCE(warning_count, 0) + 1, last_warning_at = ?, updated_at = ?
             WHERE id = ?`,
            [nowIso, nowIso, inv.id]
          );
          await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
            type: 'SUBSCRIPTION_DUE_SOON',
            title: daysLeft === 0 ? 'Cobrança vence hoje' : 'Lembrete de vencimento',
            message:
              daysLeft === 0
                ? `A cobrança ${inv.reference_month} vence hoje (${inv.due_date}).`
                : `A cobrança ${inv.reference_month} vence em ${daysLeft} dia(s) (${inv.due_date}).`,
          });
        });
        warningsSent += 1;
      }

      // 2d. Faturas vencidas (inadimplência + período de tolerância + suspensão automática)
      const unpaidOverdue = await db.queryAll<{
        id: string;
        reference_month: string;
        due_date: string;
        grace_until: string;
        amount_cents: number;
        warning_count: number;
        last_warning_at: string | null;
      }>(
        `SELECT id, reference_month, due_date, grace_until, amount_cents, warning_count, last_warning_at
         FROM platform_invoices
         WHERE tenant_id = ? AND status = 'OVERDUE'
         ORDER BY due_date ASC`,
        [sub.tenantId]
      );

      if (unpaidOverdue.length === 0) continue;

      const severelyOverdue = unpaidOverdue.find((inv) => inv.grace_until < today);
      if (severelyOverdue) {
        const reason = `Suspensão automática: pagamento da competência ${severelyOverdue.reference_month} (venc. ${severelyOverdue.due_date}) não identificado até ${severelyOverdue.grace_until}.`;
        await withTransaction(db, async (tx) => {
          await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
            SubscriptionStatus.SUSPENDED,
            sub.tenantId,
          ]);
          await tx.execute(
            `UPDATE clinic_subscriptions
             SET auto_suspended_at = ?, auto_suspend_reason = ?, updated_at = ?
             WHERE id = ?`,
            [nowIso, reason, nowIso, sub.subId]
          );
          await tx.execute(
            `UPDATE platform_invoices
             SET warning_count = COALESCE(warning_count, 0) + 1, last_warning_at = ?, updated_at = ?
             WHERE id = ?`,
            [nowIso, nowIso, severelyOverdue.id]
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
        warningsSent += 1;
      } else {
        const earliest = unpaidOverdue[0];
        const graceDaysLeft = Math.max(0, daysBetweenIsoDates(today, earliest.grace_until));
        const shouldMarkPastDue = sub.subscriptionStatus === SubscriptionStatus.ACTIVE;
        const alreadyWarnedToday =
          earliest.last_warning_at && earliest.last_warning_at.slice(0, 10) === today;
        const shouldSendFinalWarning = !alreadyWarnedToday && graceDaysLeft <= 1;

        if (shouldMarkPastDue || shouldSendFinalWarning) {
          await withTransaction(db, async (tx) => {
            if (shouldMarkPastDue) {
              await tx.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [
                SubscriptionStatus.PAST_DUE,
                sub.tenantId,
              ]);
            }
            await tx.execute(
              `UPDATE platform_invoices
               SET warning_count = COALESCE(warning_count, 0) + 1, last_warning_at = ?, updated_at = ?
               WHERE id = ?`,
              [nowIso, nowIso, earliest.id]
            );
            await notifyTenantRoles(tx, sub.tenantId, [UserRole.CLINIC_MANAGER], {
              type: shouldSendFinalWarning ? 'SUBSCRIPTION_FINAL_WARNING' : 'SUBSCRIPTION_PAST_DUE',
              title: shouldSendFinalWarning
                ? 'Aviso final antes da suspensão automática'
                : 'Cobrança em atraso (período de tolerância)',
              message: shouldSendFinalWarning
                ? `A fatura ${earliest.reference_month} segue em aberto. O prazo de tolerância encerra em ${earliest.grace_until}; após esta data o acesso será suspenso automaticamente.`
                : `A fatura ${earliest.reference_month} (venc. ${earliest.due_date}) está em atraso. Regularize até ${earliest.grace_until} para evitar suspensão automática.`,
            });
            await recordAudit(tx, {
              tenantId: sub.tenantId,
              actorRole: UserRole.PLATFORM_ADMIN,
              action: shouldSendFinalWarning
                ? 'SUBSCRIPTION_FINAL_WARNING_SENT'
                : 'SUBSCRIPTION_MARKED_PAST_DUE',
              resourceType: 'CLINIC',
              resourceId: sub.tenantId,
              outcome: 'ALLOWED',
              details: {
                clinicName: sub.fantasyName,
                invoiceId: earliest.id,
                graceUntil: earliest.grace_until,
                graceDaysLeft,
              },
            });
          });
          if (shouldMarkPastDue) markedPastDueClinics += 1;
          warningsSent += 1;
        }
      }
    }

    return {
      markedOverdueInvoices,
      markedPastDueClinics,
      autoSuspendedClinics,
      warningsSent,
      trialsEndingSoon,
      trialsExpired,
      finalizedCancellations,
      checkedAt: nowIso,
    };
  })().finally(() => {
    enforcementInFlight = null;
  });

  return enforcementInFlight;
}
