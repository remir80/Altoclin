import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CreditCard,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateBR } from '@conectaclin/shared';
import { Button, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';
import type { PlatformPlanDTO } from './PlatformBillingView.tsx';

interface MySubscriptionResponse {
  clinic: {
    id: string;
    fantasyName: string;
    subscriptionStatus: string;
  };
  subscription: {
    id: string;
    planId: string | null;
    planName: string | null;
    planVersion: number;
    billingMode: string;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    annualDiscountPercent: number;
    selectedSpecialties: string[];
    contractedUnitsCount: number;
    contractedProfessionalsCount: number;
    customDiscountCents: number;
    agreedPriceCents: number;
    monthlyEquivalentCents: number;
    dueDay: number;
    graceDays: number;
    trialEndsAt: string | null;
    trialDaysRemaining: number | null;
    nextDueDate: string | null;
    lastPaidAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    cancelAtPeriodEnd: boolean;
    lastChangeType: string | null;
    previousPlanName: string | null;
  } | null;
  availablePlans: PlatformPlanDTO[];
  specialtyCatalog: string[];
  invoices: Array<{
    id: string;
    planName: string;
    planVersion: number;
    referenceMonth: string;
    description: string;
    amountCents: number;
    dueDate: string;
    graceUntil: string;
    status: string;
    billingCycle: string;
    warningCount: number;
    paymentMethod: string | null;
    paidAt: string | null;
  }>;
}

const STATUS_MAP: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' }> = {
  ACTIVE: { label: 'Ativa', tone: 'success' },
  TRIAL: { label: 'Trial gratuito', tone: 'warning' },
  PAST_DUE: { label: 'Em atraso', tone: 'error' },
  SUSPENDED: { label: 'Suspensa', tone: 'neutral' },
};

const INV_STATUS_MAP: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' }> = {
  PENDING: { label: 'Pendente', tone: 'warning' },
  PAID: { label: 'Paga', tone: 'success' },
  OVERDUE: { label: 'Em atraso', tone: 'error' },
  CANCELLED: { label: 'Cancelada', tone: 'neutral' },
};

function formatBRL(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function estimatePlanPrice(
  plan: PlatformPlanDTO,
  cycle: 'MONTHLY' | 'ANNUAL',
  specialties: string[],
  unitsCount: number
) {
  let monthly = plan.basePriceCents;
  const specCount = plan.includesAllSpecialties
    ? plan.includedSpecialtiesCount
    : Math.max(1, specialties.length);
  if (plan.billingMode === 'PER_SPECIALTY') {
    monthly += specCount * plan.pricePerSpecialtyCents;
  } else if (plan.billingMode === 'HYBRID') {
    if (!plan.includesAllSpecialties && plan.pricePerSpecialtyCents > 0) {
      monthly += Math.max(0, specCount - plan.includedSpecialtiesCount) * plan.pricePerSpecialtyCents;
    }
    if (plan.pricePerUnitCents > 0 && unitsCount > 1) {
      monthly += (unitsCount - 1) * plan.pricePerUnitCents;
    }
  }
  const pct = Math.min(80, Math.max(0, plan.annualDiscountPercent ?? 15));
  if (cycle === 'ANNUAL') {
    const gross = monthly * 12;
    const savings = Math.round((gross * pct) / 100);
    return { total: gross - savings, monthlyEquiv: Math.round((gross - savings) / 12), pct, savings };
  }
  return { total: monthly, monthlyEquiv: monthly, pct: 0, savings: 0 };
}

export function MySubscriptionView({
  onToast,
}: {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [data, setData] = useState<MySubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [cycleToggle, setCycleToggle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [changingPlanId, setChangingPlanId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get<MySubscriptionResponse>('/api/v1/my-subscription');
      setData(res);
      setCycleToggle(res.subscription?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar dados da assinatura.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const currentMonthly = useMemo(() => {
    const sub = data?.subscription;
    if (!sub) return 0;
    return sub.monthlyEquivalentCents || sub.agreedPriceCents;
  }, [data]);

  const handleChangePlan = async (plan: PlatformPlanDTO) => {
    setChangingPlanId(plan.id);
    try {
      const specialties = data?.subscription?.selectedSpecialties?.length
        ? data.subscription.selectedSpecialties
        : ['Psicologia'];
      const res = await api.post<{ message: string }>('/api/v1/my-subscription/change-plan', {
        planId: plan.id,
        billingCycle: cycleToggle,
        selectedSpecialties: specialties,
      });
      onToast(res.message);
      await load();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar plano.', 'error');
    } finally {
      setChangingPlanId(null);
    }
  };

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post<{ message: string }>('/api/v1/my-subscription/cancel', {
        reason: cancelReason.trim() || null,
      });
      onToast(res.message);
      setCancelOpen(false);
      setCancelReason('');
      await load();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao cancelar assinatura.', 'error');
    }
  };

  const handleReactivate = async () => {
    try {
      const res = await api.post<{ message: string }>('/api/v1/my-subscription/reactivate');
      onToast(res.message);
      await load();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao reativar assinatura.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-8 text-center text-xs text-[#68756F]">
        Carregando sua assinatura...
      </div>
    );
  }

  const sub = data?.subscription;
  const clinicStatus = data?.clinic.subscriptionStatus ?? 'ACTIVE';
  const st = STATUS_MAP[clinicStatus] ?? { label: clinicStatus, tone: 'neutral' as const };
  const units = sub?.contractedUnitsCount ?? 1;
  const specs = sub?.selectedSpecialties?.length ? sub.selectedSpecialties : ['Psicologia'];

  return (
    <div className="space-y-4">
      {/* Current plan card */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[#134E52]">
              {sub?.planName ? `${sub.planName} (v${sub.planVersion})` : 'Nenhum plano ativo ainda'}
            </h2>
            <StatusIndicator tone={st.tone} label={st.label} />
            {sub && (
              <span className="px-2 py-0.5 rounded-md bg-[#E8F3EE] text-[#134E52] text-[10px] font-semibold">
                {sub.billingCycle === 'ANNUAL'
                  ? `Plano Anual (-${sub.annualDiscountPercent}% desc.)`
                  : 'Plano Mensal'}
              </span>
            )}
          </div>
          {sub ? (
            <p className="text-xs text-[#68756F]">
              {formatBRL(sub.agreedPriceCents)}/{sub.billingCycle === 'ANNUAL' ? 'ano' : 'mês'}
              {sub.billingCycle === 'ANNUAL' && ` (equiv. ${formatBRL(sub.monthlyEquivalentCents)}/mês)`}
              {' · '}
              {sub.nextDueDate ? `Próximo vencimento: ${formatDateBR(sub.nextDueDate)}` : `Dia de vencimento: ${sub.dueDay}`}
              {' · '}
              Tolerância: {sub.graceDays} dia(s)
            </p>
          ) : (
            <p className="text-xs text-[#68756F]">
              Escolha um dos planos abaixo para ativar a cobrança mensal ou anual com desconto.
            </p>
          )}
          {clinicStatus === 'TRIAL' && sub?.trialEndsAt && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A6314] bg-[#FFF5E6] px-2.5 py-1 rounded-lg">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                Trial gratuito ativo até {formatDateBR(sub.trialEndsAt)} ({sub.trialDaysRemaining ?? 0} dia(s) restante(s)).
              </span>
            </p>
          )}
          {sub?.cancelAtPeriodEnd && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B84141] bg-[#FDF2F2] px-2.5 py-1 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Cancelamento agendado: próximas cobranças foram interrompidas.</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sub && (sub.cancelledAt || sub.cancelAtPeriodEnd) ? (
            <Button size="sm" onClick={handleReactivate}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reativar assinatura</span>
            </Button>
          ) : (
            sub && (
              <Button size="sm" variant="secondary" onClick={() => setCancelOpen(true)}>
                <Ban className="w-3.5 h-3.5" />
                <span>Cancelar assinatura</span>
              </Button>
            )
          )}
        </div>
      </div>

      {/* Plans selector (Upgrade / Downgrade / Mensal vs Anual) */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[#26332E]">Mudar de plano (Upgrade / Downgrade)</h3>
            <p className="text-xs text-[#68756F]">
              Alterne entre cobrança mensal ou anual com desconto especial.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-[#F3F6F5] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setCycleToggle('MONTHLY')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                cycleToggle === 'MONTHLY' ? 'bg-white text-[#134E52] shadow-sm' : 'text-[#68756F]'
              }`}
            >
              Mensal
            </button>
            <button
              type="button"
              onClick={() => setCycleToggle('ANNUAL')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                cycleToggle === 'ANNUAL' ? 'bg-[#134E52] text-white shadow-sm' : 'text-[#68756F]'
              }`}
            >
              Anual (com desconto)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {(data?.availablePlans ?? []).map((plan) => {
            const est = estimatePlanPrice(plan, cycleToggle, specs, units);
            const isSame = sub?.planId === plan.id && sub?.billingCycle === cycleToggle;
            const isUpgrade = Boolean(sub?.planId) && est.monthlyEquiv > currentMonthly && !isSame;
            const isDowngrade = Boolean(sub?.planId) && est.monthlyEquiv < currentMonthly && !isSame;

            return (
              <div
                key={plan.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                  isSame ? 'border-[#134E52] bg-[#F8FAF9]' : 'border-[#E3EAE6] bg-white'
                }`}
              >
                <div className="space-y-2">
                  <div>
                    <p className="text-sm font-semibold text-[#134E52]">{plan.name}</p>
                    <p className="text-[11px] text-[#68756F] mt-0.5">{plan.description}</p>
                  </div>
                  <div>
                    <p className="font-display text-xl font-bold text-[#134E52] tabular-nums">
                      {formatBRL(est.monthlyEquiv)}
                      <span className="text-xs font-normal text-[#68756F]">/mês</span>
                    </p>
                    {cycleToggle === 'ANNUAL' && (
                      <p className="text-[11px] text-[#388D72] font-medium">
                        {formatBRL(est.total)}/ano · -{est.pct}% (economize {formatBRL(est.savings)})
                      </p>
                    )}
                    <p className="text-[10px] text-[#68756F] mt-0.5">
                      {plan.trialDays}d trial grátis · {plan.includesAllSpecialties ? 'Todas especialidades' : `${plan.includedSpecialtiesCount} espec. base`}
                    </p>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant={isSame ? 'secondary' : isUpgrade ? 'primary' : 'secondary'}
                  disabled={isSame || changingPlanId === plan.id}
                  onClick={() => handleChangePlan(plan)}
                >
                  {isSame ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Plano atual</span>
                    </>
                  ) : isUpgrade ? (
                    <>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Fazer upgrade</span>
                    </>
                  ) : isDowngrade ? (
                    <>
                      <ArrowDownRight className="w-3.5 h-3.5" />
                      <span>Fazer downgrade</span>
                    </>
                  ) : (
                    <span>Selecionar plano</span>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Invoices history */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF3F0] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#134E52]" />
          <h3 className="text-[15px] font-semibold text-[#26332E]">Histórico de Cobranças</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold uppercase tracking-wide text-[#68756F] bg-[#FAFBFB]">
                <th className="py-3 px-5">Competência / Descrição</th>
                <th className="py-3 px-4">Vencimento / Tolerância</th>
                <th className="py-3 px-4">Valor</th>
                <th className="py-3 px-5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F0] text-xs">
              {(data?.invoices ?? []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[#68756F]">
                    Nenhuma cobrança registrada até o momento.
                  </td>
                </tr>
              ) : (
                data!.invoices.map((inv) => {
                  const ist = INV_STATUS_MAP[inv.status] ?? { label: inv.status, tone: 'neutral' as const };
                  return (
                    <tr key={inv.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-5">
                        <p className="font-medium text-[#26332E]">{inv.referenceMonth} · {inv.planName}</p>
                        <p className="text-[11px] text-[#68756F]">{inv.description}</p>
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <p>{formatDateBR(inv.dueDate)}</p>
                        <p className="text-[10px] text-[#68756F]">Tolerância: {formatDateBR(inv.graceUntil)}</p>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#134E52] tabular-nums whitespace-nowrap">
                        {formatBRL(inv.amountCents)}
                      </td>
                      <td className="py-3 px-5">
                        <StatusIndicator tone={ist.tone} label={ist.label} />
                        {inv.paidAt && (
                          <p className="text-[10px] text-[#68756F] mt-0.5">
                            Pago em {formatDateBR(inv.paidAt)}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancel modal */}
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancelar assinatura"
        subtitle="Interrompe as próximas cobranças recorrentes. Seu acesso continua disponível até o fim do período atual."
        maxWidth="sm"
      >
        <form onSubmit={handleCancel} className="space-y-4">
          <FormField label="Motivo (opcional)">
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className={inputClassName}
              placeholder="Conte brevemente o motivo do cancelamento"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Voltar
            </Button>
            <Button type="submit">Confirmar cancelamento</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
