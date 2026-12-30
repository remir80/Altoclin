import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Wallet,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateBR, formatDateTimeBR } from '@conectaclin/shared';
import { Button, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

export interface PlatformPlanDTO {
  id: string;
  code: string;
  name: string;
  version: number;
  description: string | null;
  billingMode: 'FIXED' | 'PER_SPECIALTY' | 'HYBRID';
  basePriceCents: number;
  pricePerSpecialtyCents: number;
  pricePerUnitCents: number;
  pricePerProfessionalCents: number;
  includesAllSpecialties: boolean;
  includedSpecialtiesCount: number;
  includedSpecialties: string[];
  maxUnits: number;
  maxProfessionals: number;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  trialDays: number;
  graceDays: number;
  isActive: boolean;
  isCurrentVersion: boolean;
  clinicsCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface BillingSummary {
  referenceMonth: string;
  mrrCents: number;
  activeSubscriptionsCount: number;
  suspendedByBillingCount: number;
  receivedMonthCents: number;
  receivedTotalCents: number;
  pendingCents: number;
  overdueCents: number;
  pendingInvoicesCount: number;
  overdueInvoicesCount: number;
  paidMonthInvoicesCount: number;
  currentPlansCount: number;
  totalPlanVersionsCount: number;
  specialtyCatalog: string[];
}

interface SubscriptionRow {
  clinicId: string;
  fantasyName: string;
  cnpj: string;
  subscriptionStatus: string;
  unitsCount: number;
  professionalsCount: number;
  specialtiesCount: number;
  overdueInvoicesCount: number;
  pendingInvoicesCount: number;
  subscriptionId: string | null;
  planId: string | null;
  planName: string | null;
  planVersion: number | null;
  billingMode: string | null;
  selectedSpecialties: string[];
  contractedSpecialtiesCount: number;
  contractedUnitsCount: number;
  contractedProfessionalsCount: number;
  customDiscountCents: number;
  agreedPriceCents: number;
  billingCycle: string;
  dueDay: number;
  graceDays: number;
  nextDueDate: string | null;
  lastPaidAt: string | null;
  autoSuspendEnabled: boolean;
  autoSuspendedAt: string | null;
  autoSuspendReason: string | null;
}

interface InvoiceRow {
  id: string;
  tenantId: string;
  clinicName: string;
  clinicCnpj: string;
  clinicSubscriptionStatus: string;
  planName: string;
  planVersion: number;
  referenceMonth: string;
  description: string;
  amountCents: number;
  dueDate: string;
  graceUntil: string;
  status: 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  paymentMethod: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  notes: string | null;
}

const BILLING_MODE_LABELS: Record<string, string> = {
  FIXED: 'Valor fixo',
  PER_SPECIALTY: 'Por especialidade',
  HYBRID: 'Híbrido (base + adicionais)',
};

const INVOICE_STATUS_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' }> = {
  PENDING: { label: 'Pendente', tone: 'warning' },
  PAID: { label: 'Pago', tone: 'success' },
  OVERDUE: { label: 'Em atraso', tone: 'error' },
  CANCELLED: { label: 'Cancelada', tone: 'neutral' },
};

const CLINIC_STATUS_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' }> = {
  ACTIVE: { label: 'Ativa', tone: 'success' },
  TRIAL: { label: 'Teste', tone: 'warning' },
  PAST_DUE: { label: 'Em atraso', tone: 'error' },
  SUSPENDED: { label: 'Suspensa', tone: 'neutral' },
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: 'PIX',
  BOLETO: 'Boleto bancário',
  CARTAO: 'Cartão',
  TRANSFERENCIA: 'Transferência / TED',
  OUTRO: 'Outro',
};

function formatBRL(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function centsToInput(cents: number): string {
  return (Number(cents || 0) / 100).toFixed(2).replace('.', ',');
}

function inputToCents(raw: string): number {
  const normalized = raw.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const num = Number.parseFloat(normalized || '0');
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

function computeClientPreviewPrice(
  plan: PlatformPlanDTO,
  opts: {
    selectedSpecialties: string[];
    unitsCount: number;
    professionalsCount: number;
    discountCents: number;
  }
): number {
  let total = plan.basePriceCents;
  const specCount = plan.includesAllSpecialties
    ? plan.includedSpecialtiesCount
    : Math.max(1, opts.selectedSpecialties.length);
  const units = Math.max(1, opts.unitsCount);
  const profs = Math.max(0, opts.professionalsCount);

  if (plan.billingMode === 'PER_SPECIALTY') {
    total += specCount * plan.pricePerSpecialtyCents;
  } else if (plan.billingMode === 'HYBRID') {
    if (!plan.includesAllSpecialties && plan.pricePerSpecialtyCents > 0) {
      const extraSpecs = Math.max(0, specCount - plan.includedSpecialtiesCount);
      total += extraSpecs * plan.pricePerSpecialtyCents;
    }
    if (plan.pricePerUnitCents > 0 && units > 1) {
      total += (units - 1) * plan.pricePerUnitCents;
    }
    if (plan.pricePerProfessionalCents > 0 && profs > 0) {
      total += profs * plan.pricePerProfessionalCents;
    }
  }
  return Math.max(0, total - Math.max(0, opts.discountCents));
}

const emptyPlanForm = () => ({
  code: '',
  name: '',
  description: '',
  billingMode: 'FIXED' as 'FIXED' | 'PER_SPECIALTY' | 'HYBRID',
  basePrice: '199,00',
  pricePerSpecialty: '0,00',
  pricePerUnit: '99,00',
  pricePerProfessional: '0,00',
  includesAllSpecialties: false,
  includedSpecialtiesCount: 1,
  maxUnits: 1,
  maxProfessionals: 5,
  billingCycle: 'MONTHLY' as 'MONTHLY' | 'ANNUAL',
  trialDays: 14,
  graceDays: 5,
  isActive: true,
});

export function PlatformBillingView({
  onToast,
}: {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [activeTab, setActiveTab] = useState<'invoices' | 'plans' | 'subscriptions'>('invoices');
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [plans, setPlans] = useState<PlatformPlanDTO[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('');
  const [invoiceMonthFilter, setInvoiceMonthFilter] = useState('');
  const [showOldVersions, setShowOldVersions] = useState(false);

  // Plan modal (create / edit / new-version)
  const [planModalMode, setPlanModalMode] = useState<'create' | 'edit' | 'version' | null>(null);
  const [planTarget, setPlanTarget] = useState<PlatformPlanDTO | null>(null);
  const [planForm, setPlanForm] = useState(emptyPlanForm());

  // Assign plan modal
  const [subTarget, setSubTarget] = useState<SubscriptionRow | null>(null);
  const [subForm, setSubForm] = useState({
    planId: '',
    selectedSpecialties: [] as string[],
    contractedUnitsCount: 1,
    contractedProfessionalsCount: 0,
    discount: '0,00',
    dueDay: 10,
    graceDays: 5,
    autoSuspendEnabled: true,
    generateInitialInvoice: false,
  });

  // New invoice modal
  const [newInvoiceOpen, setNewInvoiceOpen] = useState(false);
  const [newInvoiceForm, setNewInvoiceForm] = useState({
    tenantId: '',
    referenceMonth: new Date().toISOString().slice(0, 7),
    description: '',
    amount: '199,00',
    dueDate: new Date().toISOString().slice(0, 10),
    graceDays: 5,
    notes: '',
  });

  // Generate month batch modal
  const [genOpen, setGenOpen] = useState(false);
  const [genMonth, setGenMonth] = useState(new Date().toISOString().slice(0, 7));

  // Mark paid modal
  const [payTarget, setPayTarget] = useState<InvoiceRow | null>(null);
  const [payForm, setPayForm] = useState({
    paymentMethod: 'PIX' as 'PIX' | 'BOLETO' | 'CARTAO' | 'TRANSFERENCIA' | 'OUTRO',
    paymentReference: '',
    notes: '',
  });

  const specialtyCatalog = summary?.specialtyCatalog ?? [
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
  ];

  const loadAll = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (invoiceStatusFilter) qs.set('status', invoiceStatusFilter);
      if (invoiceMonthFilter) qs.set('referenceMonth', invoiceMonthFilter);
      const invUrl = `/api/v1/platform/billing/invoices${qs.toString() ? `?${qs.toString()}` : ''}`;

      const [sumRes, planRes, subRes, invRes] = await Promise.all([
        api.get<BillingSummary>('/api/v1/platform/billing/summary'),
        api.get<{ plans: PlatformPlanDTO[] }>('/api/v1/platform/billing/plans'),
        api.get<{ subscriptions: SubscriptionRow[] }>('/api/v1/platform/billing/subscriptions'),
        api.get<{ invoices: InvoiceRow[] }>(invUrl),
      ]);
      setSummary(sumRes);
      setPlans(planRes.plans);
      setSubscriptions(subRes.subscriptions);
      setInvoices(invRes.invoices);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar gestor financeiro.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [invoiceStatusFilter, invoiceMonthFilter]);

  const currentPlans = useMemo(() => plans.filter((p) => p.isCurrentVersion), [plans]);
  const visiblePlans = showOldVersions ? plans : currentPlans;

  const selectedPlanForSub = useMemo(
    () => plans.find((p) => p.id === subForm.planId) ?? null,
    [plans, subForm.planId]
  );

  const subPreviewPrice = useMemo(() => {
    if (!selectedPlanForSub) return 0;
    return computeClientPreviewPrice(selectedPlanForSub, {
      selectedSpecialties: subForm.selectedSpecialties,
      unitsCount: subForm.contractedUnitsCount,
      professionalsCount: subForm.contractedProfessionalsCount,
      discountCents: inputToCents(subForm.discount),
    });
  }, [selectedPlanForSub, subForm]);

  const openCreatePlan = () => {
    setPlanTarget(null);
    setPlanForm(emptyPlanForm());
    setPlanModalMode('create');
  };

  const openEditPlan = (plan: PlatformPlanDTO, mode: 'edit' | 'version') => {
    setPlanTarget(plan);
    setPlanForm({
      code: plan.code,
      name: plan.name,
      description: plan.description || '',
      billingMode: plan.billingMode,
      basePrice: centsToInput(plan.basePriceCents),
      pricePerSpecialty: centsToInput(plan.pricePerSpecialtyCents),
      pricePerUnit: centsToInput(plan.pricePerUnitCents),
      pricePerProfessional: centsToInput(plan.pricePerProfessionalCents),
      includesAllSpecialties: plan.includesAllSpecialties,
      includedSpecialtiesCount: plan.includedSpecialtiesCount,
      maxUnits: plan.maxUnits,
      maxProfessionals: plan.maxProfessionals,
      billingCycle: plan.billingCycle,
      trialDays: plan.trialDays,
      graceDays: plan.graceDays,
      isActive: plan.isActive,
    });
    setPlanModalMode(mode);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      code: planForm.code.trim().toUpperCase(),
      name: planForm.name.trim(),
      description: planForm.description.trim() || null,
      billingMode: planForm.billingMode,
      basePriceCents: inputToCents(planForm.basePrice),
      pricePerSpecialtyCents: inputToCents(planForm.pricePerSpecialty),
      pricePerUnitCents: inputToCents(planForm.pricePerUnit),
      pricePerProfessionalCents: inputToCents(planForm.pricePerProfessional),
      includesAllSpecialties: planForm.includesAllSpecialties,
      includedSpecialtiesCount: planForm.includesAllSpecialties
        ? specialtyCatalog.length
        : Math.max(0, Number(planForm.includedSpecialtiesCount || 0)),
      maxUnits: Math.max(0, Number(planForm.maxUnits || 0)),
      maxProfessionals: Math.max(0, Number(planForm.maxProfessionals || 0)),
      billingCycle: planForm.billingCycle,
      trialDays: Math.max(0, Number(planForm.trialDays || 0)),
      graceDays: Math.max(0, Number(planForm.graceDays || 0)),
      isActive: planForm.isActive,
    };

    try {
      if (planModalMode === 'create') {
        await api.post('/api/v1/platform/billing/plans', payload);
        onToast('Novo plano criado com sucesso.');
      } else if (planModalMode === 'edit' && planTarget) {
        const { code: _c, ...patch } = payload;
        await api.patch(`/api/v1/platform/billing/plans/${planTarget.id}`, patch);
        onToast('Plano atualizado com sucesso.');
      } else if (planModalMode === 'version' && planTarget) {
        const { code: _c, ...patch } = payload;
        const res = await api.post<{ message: string }>(
          `/api/v1/platform/billing/plans/${planTarget.id}/new-version`,
          patch
        );
        onToast(res.message);
      }
      setPlanModalMode(null);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar plano.', 'error');
    }
  };

  const openAssignSub = (sub: SubscriptionRow) => {
    setSubTarget(sub);
    const defaultPlanId = sub.planId || currentPlans.find((p) => p.isActive)?.id || '';
    const plan = plans.find((p) => p.id === defaultPlanId);
    setSubForm({
      planId: defaultPlanId,
      selectedSpecialties: sub.selectedSpecialties.length
        ? sub.selectedSpecialties
        : ['Psicologia'],
      contractedUnitsCount: Math.max(1, sub.contractedUnitsCount || sub.unitsCount || 1),
      contractedProfessionalsCount: sub.contractedProfessionalsCount || sub.professionalsCount || 0,
      discount: centsToInput(sub.customDiscountCents || 0),
      dueDay: sub.dueDay || 10,
      graceDays: sub.graceDays ?? plan?.graceDays ?? 5,
      autoSuspendEnabled: sub.autoSuspendEnabled,
      generateInitialInvoice: false,
    });
  };

  const handleSaveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTarget) return;
    try {
      await api.patch(`/api/v1/platform/billing/subscriptions/${subTarget.clinicId}`, {
        planId: subForm.planId,
        selectedSpecialties: subForm.selectedSpecialties,
        contractedUnitsCount: Number(subForm.contractedUnitsCount || 1),
        contractedProfessionalsCount: Number(subForm.contractedProfessionalsCount || 0),
        customDiscountCents: inputToCents(subForm.discount),
        dueDay: Number(subForm.dueDay || 10),
        graceDays: Number(subForm.graceDays || 0),
        autoSuspendEnabled: subForm.autoSuspendEnabled,
        generateInitialInvoice: subForm.generateInitialInvoice,
      });
      onToast('Plano e cobrança atribuídos à clínica com sucesso.');
      setSubTarget(null);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar assinatura.', 'error');
    }
  };

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post<{ message: string }>('/api/v1/platform/billing/invoices/generate', {
        referenceMonth: genMonth,
      });
      onToast(res.message);
      setGenOpen(false);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao gerar cobranças.', 'error');
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/platform/billing/invoices', {
        tenantId: newInvoiceForm.tenantId,
        referenceMonth: newInvoiceForm.referenceMonth,
        description: newInvoiceForm.description.trim(),
        amountCents: inputToCents(newInvoiceForm.amount),
        dueDate: newInvoiceForm.dueDate,
        graceDays: Number(newInvoiceForm.graceDays || 0),
        notes: newInvoiceForm.notes.trim() || null,
      });
      onToast('Cobrança avulsa criada.');
      setNewInvoiceOpen(false);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar cobrança.', 'error');
    }
  };

  const handleConfirmPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      const res = await api.post<{ message: string }>(
        `/api/v1/platform/billing/invoices/${payTarget.id}/mark-paid`,
        {
          paymentMethod: payForm.paymentMethod,
          paymentReference: payForm.paymentReference.trim() || null,
          notes: payForm.notes.trim() || null,
        }
      );
      onToast(res.message);
      setPayTarget(null);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.', 'error');
    }
  };

  const handleCancelInvoice = async (inv: InvoiceRow) => {
    try {
      await api.post(`/api/v1/platform/billing/invoices/${inv.id}/cancel`);
      onToast('Cobrança cancelada.');
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao cancelar cobrança.', 'error');
    }
  };

  const handleEnforceNow = async () => {
    try {
      const res = await api.post<{ message: string }>('/api/v1/platform/billing/enforce');
      onToast(res.message);
      await loadAll(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao verificar inadimplência.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-8 text-center text-xs text-[#68756F]">
        Carregando gestor financeiro do sistema...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" />
          </div>
          <div className="text-xs text-[#26332E] min-w-0">
            <p className="font-semibold">Gestor Financeiro do Sistema</p>
            <p className="text-[#68756F] truncate">
              Planos por versão, cobrança por especialidade e suspensão automática por falta de pagamento.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={handleEnforceNow}>
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Verificar inadimplência</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => loadAll(true)} disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </Button>
        </div>
      </div>

      {/* KPI counters (clickable) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setActiveTab('subscriptions')}
          className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Receita recorrente (MRR)</p>
            <CreditCard className="w-4 h-4 text-[#388D72]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {formatBRL(summary?.mrrCents ?? 0)}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {summary?.activeSubscriptionsCount ?? 0} assinatura(s) · {summary?.currentPlansCount ?? 0} planos ativos
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setInvoiceStatusFilter('PAID');
            setActiveTab('invoices');
          }}
          className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Recebido no mês</p>
            <CheckCircle2 className="w-4 h-4 text-[#388D72]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {formatBRL(summary?.receivedMonthCents ?? 0)}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {summary?.paidMonthInvoicesCount ?? 0} paga(s) · Ref. {summary?.referenceMonth ?? ''}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setInvoiceStatusFilter('OVERDUE');
            setActiveTab('invoices');
          }}
          className="text-left bg-white hover:border-[#C58A32]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Pendente / Em atraso</p>
            <Clock className="w-4 h-4 text-[#C58A32]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {formatBRL((summary?.pendingCents ?? 0) + (summary?.overdueCents ?? 0))}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {summary?.pendingInvoicesCount ?? 0} pend. · {summary?.overdueInvoicesCount ?? 0} em atraso
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('subscriptions')}
          className="text-left bg-white hover:border-[#B84141]/40 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Suspensas por pagamento</p>
            <AlertTriangle className="w-4 h-4 text-[#B84141]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {summary?.suspendedByBillingCount ?? 0}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 truncate">
            Bloqueio automático após carência
          </p>
        </button>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-1.5 flex flex-wrap gap-1.5">
        {(
          [
            { id: 'invoices', label: 'Cobranças & Faturas', icon: CreditCard, count: invoices.filter((i) => i.status === 'OVERDUE' || i.status === 'PENDING').length },
            { id: 'plans', label: 'Planos & Versões', icon: Layers, count: currentPlans.length },
            { id: 'subscriptions', label: 'Assinaturas por Clínica', icon: Wallet, count: subscriptions.length },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                active ? 'bg-[#134E52] text-white' : 'text-[#68756F] hover:bg-[#F3F7F5] hover:text-[#134E52]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-[#E8F3EE] text-[#134E52]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB: INVOICES */}
      {activeTab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF3F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#26332E]">Cobranças e Pagamentos</h2>
              <p className="text-xs text-[#68756F]">
                Ao confirmar o pagamento, clínicas suspensas por inadimplência são reativadas automaticamente.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={invoiceStatusFilter}
                onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                className="h-9 px-3 pr-8 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E]"
              >
                <option value="">Todos os status</option>
                <option value="OVERDUE">Em atraso</option>
                <option value="PENDING">Pendente</option>
                <option value="PAID">Pago</option>
                <option value="CANCELLED">Cancelada</option>
              </select>
              <input
                type="month"
                value={invoiceMonthFilter}
                onChange={(e) => setInvoiceMonthFilter(e.target.value)}
                className="h-9 px-3 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E]"
              />
              <Button variant="secondary" size="sm" onClick={() => setGenOpen(true)}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Gerar mês</span>
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setNewInvoiceForm((prev) => ({
                    ...prev,
                    tenantId: subscriptions[0]?.clinicId || '',
                  }));
                  setNewInvoiceOpen(true);
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova cobrança</span>
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold uppercase tracking-wide text-[#68756F] bg-[#FAFBFB]">
                  <th className="py-3 px-5">Clínica</th>
                  <th className="py-3 px-4">Competência / Plano</th>
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4">Valor</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-xs">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-5 text-center text-[#68756F]">
                      Nenhuma cobrança encontrada. Use <strong>Gerar mês</strong> ou <strong>Nova cobrança</strong> para registrar faturas.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const st = INVOICE_STATUS_LABELS[inv.status] ?? { label: inv.status, tone: 'neutral' as const };
                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3 px-5">
                          <p className="font-semibold text-[#26332E]">{inv.clinicName}</p>
                          <p className="text-[11px] text-[#68756F] font-mono">{inv.clinicCnpj}</p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-[#26332E]">
                            {inv.referenceMonth} · {inv.planName} (v{inv.planVersion})
                          </p>
                          <p className="text-[11px] text-[#68756F]">{inv.description}</p>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[#26332E]">
                          <p>{formatDateBR(inv.dueDate)}</p>
                          <p className="text-[10px] text-[#68756F]">Carência: {formatDateBR(inv.graceUntil)}</p>
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#134E52] tabular-nums whitespace-nowrap">
                          {formatBRL(inv.amountCents)}
                        </td>
                        <td className="py-3 px-4">
                          <StatusIndicator tone={st.tone} label={st.label} />
                          {inv.paidAt && (
                            <p className="text-[10px] text-[#68756F] mt-0.5">
                              {PAYMENT_METHOD_LABELS[inv.paymentMethod || ''] || inv.paymentMethod} · {formatDateTimeBR(inv.paidAt)}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {inv.status === 'PENDING' || inv.status === 'OVERDUE' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                onClick={() => {
                                  setPayTarget(inv);
                                  setPayForm({ paymentMethod: 'PIX', paymentReference: '', notes: '' });
                                }}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Confirmar pagamento</span>
                              </Button>
                              <button
                                type="button"
                                onClick={() => handleCancelInvoice(inv)}
                                title="Cancelar fatura"
                                className="p-2 rounded-lg text-[#68756F] hover:text-[#B84141] hover:bg-[#FDF2F2] cursor-pointer"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#68756F]">—</span>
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
      )}

      {/* TAB: PLANS & VERSIONS */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#26332E]">Planos e Versões de Preço</h2>
              <p className="text-xs text-[#68756F]">
                Edite diretamente ou publique uma <strong>nova versão</strong> para reajustar preços sem alterar contratos antigos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#26332E] cursor-pointer mr-2">
                <input
                  type="checkbox"
                  checked={showOldVersions}
                  onChange={(e) => setShowOldVersions(e.target.checked)}
                  className="rounded border-[#DCE5E0]"
                />
                <span>Mostrar histórico de versões</span>
              </label>
              <Button size="sm" onClick={openCreatePlan}>
                <Plus className="w-3.5 h-3.5" />
                <span>Novo plano</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visiblePlans.map((plan) => (
              <div
                key={plan.id}
                className={`bg-white rounded-2xl border p-5 flex flex-col gap-3 ${
                  plan.isCurrentVersion ? 'border-[#E3EAE6]' : 'border-dashed border-[#DCE5E0] opacity-85'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#134E52]">{plan.name}</h3>
                      <span className="px-2 py-0.5 rounded-md bg-[#E8F3EE] text-[#134E52] text-[10px] font-bold font-mono">
                        v{plan.version}
                      </span>
                      {!plan.isCurrentVersion && (
                        <span className="px-2 py-0.5 rounded-md bg-[#F3F6F5] text-[#68756F] text-[10px] font-semibold">
                          Versão anterior
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-[#68756F] mt-0.5">
                      {plan.code} · {BILLING_MODE_LABELS[plan.billingMode]} · {plan.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal'}
                    </p>
                  </div>
                  <StatusIndicator
                    tone={plan.isActive ? 'success' : 'neutral'}
                    label={plan.isActive ? 'Ativo' : 'Inativo'}
                  />
                </div>

                {plan.description && <p className="text-xs text-[#68756F] leading-relaxed">{plan.description}</p>}

                <div className="grid grid-cols-2 gap-2.5 bg-[#F8FAF9] border border-[#EEF3F0] rounded-xl p-3 text-xs">
                  <div>
                    <p className="text-[10px] uppercase text-[#68756F] font-semibold">Valor base</p>
                    <p className="font-bold text-[#134E52] tabular-nums">{formatBRL(plan.basePriceCents)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#68756F] font-semibold">Por especialidade</p>
                    <p className="font-bold text-[#134E52] tabular-nums">
                      {plan.includesAllSpecialties
                        ? 'Todas inclusas'
                        : plan.pricePerSpecialtyCents > 0
                        ? formatBRL(plan.pricePerSpecialtyCents)
                        : `${plan.includedSpecialtiesCount} inclusa(s)`}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#68756F] font-semibold">Unidade extra</p>
                    <p className="font-semibold text-[#26332E] tabular-nums">
                      {plan.pricePerUnitCents > 0 ? formatBRL(plan.pricePerUnitCents) : 'Inclusa'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-[#68756F] font-semibold">Carência / Teste</p>
                    <p className="font-semibold text-[#26332E] tabular-nums">
                      {plan.graceDays}d carência · {plan.trialDays}d teste
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[#68756F]">
                  <span>
                    Limites: {plan.maxUnits === 0 ? 'Unid. ilimitadas' : `${plan.maxUnits} unid.`} ·{' '}
                    {plan.maxProfessionals === 0 ? 'Prof. ilimitados' : `até ${plan.maxProfessionals} prof.`} ·{' '}
                    <strong>{plan.clinicsCount ?? 0}</strong> clínica(s)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openEditPlan(plan, 'edit')}>
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </Button>
                    {plan.isCurrentVersion && (
                      <Button size="sm" onClick={() => openEditPlan(plan, 'version')}>
                        <Layers className="w-3.5 h-3.5" />
                        <span>Nova versão</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: CLINIC SUBSCRIPTIONS */}
      {activeTab === 'subscriptions' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF3F0]">
            <h2 className="text-[15px] font-semibold text-[#26332E]">Assinaturas por Clínica</h2>
            <p className="text-xs text-[#68756F]">
              Atribua ou troque a versão do plano, especialidades contratadas, vencimento e suspensão automática de cada clínica.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold uppercase tracking-wide text-[#68756F] bg-[#FAFBFB]">
                  <th className="py-3 px-5">Clínica</th>
                  <th className="py-3 px-4">Plano / Versão</th>
                  <th className="py-3 px-4">Valor Acordado</th>
                  <th className="py-3 px-4">Vencimento / Carência</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-xs">
                {subscriptions.map((sub) => {
                  const st = CLINIC_STATUS_LABELS[sub.subscriptionStatus] ?? {
                    label: sub.subscriptionStatus,
                    tone: 'neutral' as const,
                  };
                  return (
                    <tr key={sub.clinicId} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-5">
                        <p className="font-semibold text-[#26332E]">{sub.fantasyName}</p>
                        <p className="text-[11px] text-[#68756F] font-mono">{sub.cnpj}</p>
                        {sub.autoSuspendReason && (
                          <p className="text-[11px] text-[#B84141] mt-1">{sub.autoSuspendReason}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {sub.planName ? (
                          <>
                            <p className="font-semibold text-[#134E52]">
                              {sub.planName} <span className="font-mono text-[10px]">(v{sub.planVersion})</span>
                            </p>
                            <p className="text-[11px] text-[#68756F]">
                              {sub.contractedSpecialtiesCount} espec. · {sub.contractedUnitsCount} unid. ·{' '}
                              {sub.autoSuspendEnabled ? 'Suspensão auto ativa' : 'Suspensão manual'}
                            </p>
                          </>
                        ) : (
                          <span className="text-[#68756F] italic">Sem plano atribuído</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#134E52] tabular-nums whitespace-nowrap">
                        {sub.planName ? formatBRL(sub.agreedPriceCents) : '—'}
                        {sub.customDiscountCents > 0 && (
                          <p className="text-[10px] font-normal text-[#388D72]">
                            Desconto: {formatBRL(sub.customDiscountCents)}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[#26332E]">
                        <p className="font-mono">
                          {sub.nextDueDate ? formatDateBR(sub.nextDueDate) : `Dia ${sub.dueDay}`}
                        </p>
                        <p className="text-[10px] text-[#68756F]">{sub.graceDays}d de carência</p>
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator tone={st.tone} label={st.label} />
                        {sub.overdueInvoicesCount > 0 && (
                          <p className="text-[10px] font-semibold text-[#B84141] mt-0.5">
                            {sub.overdueInvoicesCount} fatura(s) em atraso
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <Button size="sm" variant="secondary" onClick={() => openAssignSub(sub)}>
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{sub.planName ? 'Alterar plano' : 'Atribuir plano'}</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: Create / Edit / New Version Plan */}
      <Modal
        open={Boolean(planModalMode)}
        onClose={() => setPlanModalMode(null)}
        title={
          planModalMode === 'create'
            ? 'Criar novo plano do sistema'
            : planModalMode === 'version'
            ? `Publicar nova versão · ${planTarget?.name}`
            : `Editar plano · ${planTarget?.name} (v${planTarget?.version})`
        }
        subtitle={
          planModalMode === 'version'
            ? `A versão anterior (v${planTarget?.version}) será preservada para clínicas já contratadas.`
            : 'Defina preços, cobrança por especialidade e prazo de carência antes da suspensão automática.'
        }
        maxWidth="lg"
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Código do plano" required>
              <input
                type="text"
                required
                disabled={planModalMode !== 'create'}
                value={planForm.code}
                onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                className={`${inputClassName} font-mono uppercase`}
                placeholder="Ex: ESPECIALIDADE_PRO"
              />
            </FormField>
            <FormField label="Nome comercial" required>
              <input
                type="text"
                required
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Modelo de cobrança">
              <select
                value={planForm.billingMode}
                onChange={(e) =>
                  setPlanForm({
                    ...planForm,
                    billingMode: e.target.value as 'FIXED' | 'PER_SPECIALTY' | 'HYBRID',
                  })
                }
                className={inputClassName}
              >
                <option value="FIXED">Valor fixo</option>
                <option value="PER_SPECIALTY">Por especialidade</option>
                <option value="HYBRID">Híbrido (base + adicionais)</option>
              </select>
            </FormField>
          </div>
          <FormField label="Descrição">
            <input
              type="text"
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Valor base (R$)" required>
              <input
                type="text"
                required
                value={planForm.basePrice}
                onChange={(e) => setPlanForm({ ...planForm, basePrice: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Por especialidade (R$)">
              <input
                type="text"
                value={planForm.pricePerSpecialty}
                onChange={(e) => setPlanForm({ ...planForm, pricePerSpecialty: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Unidade extra (R$)">
              <input
                type="text"
                value={planForm.pricePerUnit}
                onChange={(e) => setPlanForm({ ...planForm, pricePerUnit: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Por profissional (R$)">
              <input
                type="text"
                value={planForm.pricePerProfessional}
                onChange={(e) => setPlanForm({ ...planForm, pricePerProfessional: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Ciclo">
              <select
                value={planForm.billingCycle}
                onChange={(e) =>
                  setPlanForm({ ...planForm, billingCycle: e.target.value as 'MONTHLY' | 'ANNUAL' })
                }
                className={inputClassName}
              >
                <option value="MONTHLY">Mensal</option>
                <option value="ANNUAL">Anual</option>
              </select>
            </FormField>
            <FormField label="Máx. unidades (0=ilimit.)">
              <input
                type="number"
                min={0}
                value={planForm.maxUnits}
                onChange={(e) => setPlanForm({ ...planForm, maxUnits: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Máx. prof. (0=ilimit.)">
              <input
                type="number"
                min={0}
                value={planForm.maxProfessionals}
                onChange={(e) => setPlanForm({ ...planForm, maxProfessionals: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Carência (dias)" hint="Até suspensão auto">
              <input
                type="number"
                min={0}
                max={60}
                value={planForm.graceDays}
                onChange={(e) => setPlanForm({ ...planForm, graceDays: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-[#26332E]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={planForm.includesAllSpecialties}
                onChange={(e) => setPlanForm({ ...planForm, includesAllSpecialties: e.target.checked })}
              />
              <span>Inclui todas as especialidades</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={planForm.isActive}
                onChange={(e) => setPlanForm({ ...planForm, isActive: e.target.checked })}
              />
              <span>Disponível para novas contratações</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPlanModalMode(null)}>
              Cancelar
            </Button>
            <Button type="submit">
              {planModalMode === 'version' ? 'Publicar nova versão' : 'Salvar plano'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Assign plan to clinic */}
      <Modal
        open={Boolean(subTarget)}
        onClose={() => setSubTarget(null)}
        title={`Plano e cobrança · ${subTarget?.fantasyName}`}
        subtitle="A suspensão automática bloqueia o acesso da clínica caso o pagamento não seja identificado após a carência."
        maxWidth="lg"
      >
        <form onSubmit={handleSaveSub} className="space-y-4">
          <FormField label="Versão do plano" required>
            <select
              required
              value={subForm.planId}
              onChange={(e) => {
                const nextId = e.target.value;
                const p = plans.find((x) => x.id === nextId);
                setSubForm({
                  ...subForm,
                  planId: nextId,
                  graceDays: p ? p.graceDays : subForm.graceDays,
                });
              }}
              className={inputClassName}
            >
              <option value="">Selecione um plano...</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (v{p.version}) — {BILLING_MODE_LABELS[p.billingMode]} · Base {formatBRL(p.basePriceCents)}
                  {!p.isCurrentVersion ? ' [Versão anterior]' : ''}
                </option>
              ))}
            </select>
          </FormField>

          {selectedPlanForSub && !selectedPlanForSub.includesAllSpecialties && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#26332E]">
                Especialidades contratadas ({subForm.selectedSpecialties.length})
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-[#F8FAF9] border border-[#EEF3F0] rounded-xl p-3">
                {specialtyCatalog.map((spec) => {
                  const checked = subForm.selectedSpecialties.includes(spec);
                  return (
                    <label key={spec} className="inline-flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...subForm.selectedSpecialties, spec]
                            : subForm.selectedSpecialties.filter((s) => s !== spec);
                          setSubForm({ ...subForm, selectedSpecialties: next });
                        }}
                      />
                      <span>{spec}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Unidades">
              <input
                type="number"
                min={1}
                value={subForm.contractedUnitsCount}
                onChange={(e) => setSubForm({ ...subForm, contractedUnitsCount: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Desconto (R$)">
              <input
                type="text"
                value={subForm.discount}
                onChange={(e) => setSubForm({ ...subForm, discount: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Dia de vencimento">
              <input
                type="number"
                min={1}
                max={28}
                value={subForm.dueDay}
                onChange={(e) => setSubForm({ ...subForm, dueDay: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Carência (dias)">
              <input
                type="number"
                min={0}
                max={60}
                value={subForm.graceDays}
                onChange={(e) => setSubForm({ ...subForm, graceDays: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#E8F3EE] border border-[#388D72]/20 rounded-xl px-4 py-3 text-xs">
            <div>
              <p className="font-semibold text-[#134E52]">Valor mensal estimado</p>
              <p className="text-[#68756F]">
                {selectedPlanForSub?.includesAllSpecialties
                  ? 'Todas as especialidades inclusas'
                  : `${Math.max(1, subForm.selectedSpecialties.length)} especialidade(s) selecionada(s)`}
              </p>
            </div>
            <p className="font-display text-xl font-bold text-[#134E52] tabular-nums">
              {formatBRL(subPreviewPrice)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#26332E]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={subForm.autoSuspendEnabled}
                onChange={(e) => setSubForm({ ...subForm, autoSuspendEnabled: e.target.checked })}
              />
              <span>Suspender automaticamente se não houver pagamento</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={subForm.generateInitialInvoice}
                onChange={(e) => setSubForm({ ...subForm, generateInitialInvoice: e.target.checked })}
              />
              <span>Gerar cobrança da competência atual</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSubTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!subForm.planId}>
              Salvar assinatura
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Generate batch invoices */}
      <Modal
        open={genOpen}
        onClose={() => setGenOpen(false)}
        title="Gerar cobranças do mês"
        subtitle="Cria faturas pendentes para todas as clínicas ativas/teste/atraso com plano atribuído."
        maxWidth="sm"
      >
        <form onSubmit={handleGenerateBatch} className="space-y-4">
          <FormField label="Mês de referência" required>
            <input
              type="month"
              required
              value={genMonth}
              onChange={(e) => setGenMonth(e.target.value)}
              className={inputClassName}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setGenOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Gerar cobranças</Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Manual invoice */}
      <Modal
        open={newInvoiceOpen}
        onClose={() => setNewInvoiceOpen(false)}
        title="Nova cobrança avulsa"
        subtitle="Registre mensalidade, implantação ou adicional de especialidade."
        maxWidth="md"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <FormField label="Clínica" required>
            <select
              required
              value={newInvoiceForm.tenantId}
              onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, tenantId: e.target.value })}
              className={inputClassName}
            >
              <option value="">Selecione...</option>
              {subscriptions.map((s) => (
                <option key={s.clinicId} value={s.clinicId}>
                  {s.fantasyName}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Competência" required>
              <input
                type="month"
                required
                value={newInvoiceForm.referenceMonth}
                onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, referenceMonth: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Valor (R$)" required>
              <input
                type="text"
                required
                value={newInvoiceForm.amount}
                onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, amount: e.target.value })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
          </div>
          <FormField label="Descrição" required>
            <input
              type="text"
              required
              value={newInvoiceForm.description}
              onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, description: e.target.value })}
              className={inputClassName}
              placeholder="Ex: Mensalidade Completa · Ref. 2026-12"
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Vencimento" required>
              <input
                type="date"
                required
                value={newInvoiceForm.dueDate}
                onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, dueDate: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Carência (dias)">
              <input
                type="number"
                min={0}
                max={60}
                value={newInvoiceForm.graceDays}
                onChange={(e) => setNewInvoiceForm({ ...newInvoiceForm, graceDays: Number(e.target.value) })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setNewInvoiceOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Registrar cobrança</Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Confirm payment */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title="Confirmar pagamento"
        subtitle={payTarget ? `${payTarget.clinicName} · ${formatBRL(payTarget.amountCents)}` : ''}
        maxWidth="sm"
      >
        <form onSubmit={handleConfirmPaid} className="space-y-4">
          <FormField label="Forma de pagamento" required>
            <select
              value={payForm.paymentMethod}
              onChange={(e) =>
                setPayForm({
                  ...payForm,
                  paymentMethod: e.target.value as 'PIX' | 'BOLETO' | 'CARTAO' | 'TRANSFERENCIA' | 'OUTRO',
                })
              }
              className={inputClassName}
            >
              <option value="PIX">PIX</option>
              <option value="BOLETO">Boleto bancário</option>
              <option value="CARTAO">Cartão</option>
              <option value="TRANSFERENCIA">Transferência / TED</option>
              <option value="OUTRO">Outro</option>
            </select>
          </FormField>
          <FormField label="Comprovante / Referência (opcional)">
            <input
              type="text"
              value={payForm.paymentReference}
              onChange={(e) => setPayForm({ ...payForm, paymentReference: e.target.value })}
              className={inputClassName}
              placeholder="Ex: TXID, NSU ou nº do comprovante"
            />
          </FormField>
          <FormField label="Observações">
            <input
              type="text"
              value={payForm.notes}
              onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <p className="text-[11px] text-[#388D72] bg-[#E8F3EE] px-3 py-2 rounded-lg">
            Se a clínica estiver suspensa por atraso e não restarem outras faturas vencidas após carência, ela será reativada automaticamente.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit">Confirmar recebimento</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
