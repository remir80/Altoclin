import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronDown,
  Copy,
  FlaskConical,
  KeyRound,
  LockOpen,
  PauseCircle,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateBR, ROLE_LABELS, SubscriptionStatus, UserRole } from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator, TableSkeleton } from '@conectaclin/ui';
import { ImageUploadField } from '../components/ImageUploadField.tsx';

type AdminTab = 'clinics' | 'activations' | 'users' | 'stats';

interface ClinicManagerSummary {
  id: string;
  name: string;
  email: string;
  status: string;
}

interface ClinicRow {
  id: string;
  fantasyName: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  website?: string;
  slogan?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
  timezone: string;
  subscriptionStatus: string;
  createdAt: string;
  usersCount: number;
  activeUsersCount: number;
  pendingUsersCount: number;
  lockedUsersCount: number;
  professionalsCount: number;
  unitsCount: number;
  pendingRegistrationsCount: number;
  pendingResetsCount: number;
  planId?: string | null;
  planName?: string | null;
  planVersion?: number | null;
  agreedPriceCents?: number;
  autoSuspendEnabled?: boolean;
  autoSuspendReason?: string | null;
  overdueInvoicesCount?: number;
  managers: ClinicManagerSummary[];
}

interface BillingPlanOption {
  id: string;
  code: string;
  name: string;
  version: number;
  billingMode: 'FIXED' | 'PER_SPECIALTY' | 'HYBRID';
  basePriceCents: number;
  pricePerSpecialtyCents: number;
  pricePerUnitCents: number;
  pricePerProfessionalCents: number;
  includesAllSpecialties: boolean;
  includedSpecialtiesCount: number;
  graceDays: number;
  annualDiscountPercent?: number;
  trialDays?: number;
  isActive: boolean;
  isCurrentVersion: boolean;
}

const DEFAULT_SPECIALTIES = [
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

function formatMoneyBRL(cents: number): string {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function previewPlanPriceCents(
  plan: BillingPlanOption | null,
  opts: {
    selectedSpecialties: string[];
    contractedUnitsCount: number;
    discountReais: string;
    billingCycle?: 'MONTHLY' | 'ANNUAL';
  }
): number {
  if (!plan) return 0;
  let total = plan.basePriceCents;
  const specCount = plan.includesAllSpecialties
    ? plan.includedSpecialtiesCount
    : Math.max(1, opts.selectedSpecialties.length);
  const units = Math.max(1, Number(opts.contractedUnitsCount || 1));
  if (plan.billingMode === 'PER_SPECIALTY') {
    total += specCount * plan.pricePerSpecialtyCents;
  } else if (plan.billingMode === 'HYBRID') {
    if (!plan.includesAllSpecialties && plan.pricePerSpecialtyCents > 0) {
      total += Math.max(0, specCount - plan.includedSpecialtiesCount) * plan.pricePerSpecialtyCents;
    }
    if (plan.pricePerUnitCents > 0 && units > 1) {
      total += (units - 1) * plan.pricePerUnitCents;
    }
  }
  const normalized = (opts.discountReais || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const discCents = Math.round((Number.parseFloat(normalized || '0') || 0) * 100);
  const monthlyNet = Math.max(0, total - Math.max(0, discCents));
  if (opts.billingCycle === 'ANNUAL') {
    const pct = Math.min(80, Math.max(0, plan.annualDiscountPercent ?? 15));
    const grossAnnual = monthlyNet * 12;
    return Math.max(0, grossAnnual - Math.round((grossAnnual * pct) / 100));
  }
  return monthlyNet;
}

function parseReaisToCents(raw: string): number {
  const normalized = (raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const val = Number.parseFloat(normalized || '0');
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 100);
}

interface PlatformUserRow {
  id: string;
  tenantId: string | null;
  clinicName: string | null;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  isLocked: boolean;
  activeResetRequestedAt: string | null;
  roles: string[];
  createdAt: string;
}

interface PasswordResetRequestRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userStatus: string;
  failedLoginAttempts: number;
  isLocked: boolean;
  tenantId: string | null;
  clinicName: string;
  requestedAt: string;
  expiresAt: string;
}

interface RegistrationRow {
  id: string;
  tenantId: string;
  clinicName: string;
  clinicSubscriptionStatus: string;
  userId: string;
  userType: 'PATIENT' | 'PROFESSIONAL';
  fullName: string;
  email: string;
  phone: string;
  specialty: string | null;
  councilType: string | null;
  councilNumber: string | null;
  councilUf: string | null;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  reviewNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

interface PlatformStatsPayload {
  roleDistribution: Array<{ role: string; count: number }>;
  topClinics: Array<{
    id: string;
    fantasyName: string;
    subscriptionStatus: string;
    usersCount: number;
    professionalsCount: number;
    unitsCount: number;
    patientsCount: number;
  }>;
  activity7d: Array<{ date: string; logins: number; failed: number; resets: number }>;
  recentSecurityEvents: Array<{
    id: string;
    action: string;
    outcome: string;
    resourceType: string;
    createdAt: string;
    clinicName: string | null;
    actorName: string | null;
  }>;
}

interface ClinicDetailPayload {
  clinic: ClinicRow;
  subscription?: {
    id: string;
    planId: string | null;
    planName: string | null;
    planVersion: number;
    selectedSpecialties: string[];
    contractedUnitsCount: number;
    contractedProfessionalsCount: number;
    customDiscountCents: number;
    agreedPriceCents: number;
    billingCycle?: string;
    annualDiscountPercent?: number;
    trialEndsAt?: string | null;
    dueDay: number;
    graceDays: number;
    autoSuspendEnabled: boolean;
    autoSuspendReason: string | null;
    cancelledAt?: string | null;
    cancelAtPeriodEnd?: boolean;
  } | null;
  units: Array<{ id: string; name: string; address: string; phone: string; email: string | null; active: number }>;
  managers: Array<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    status: string;
    emailVerified: number;
    mfaEnabled: number;
    lockedUntil: string | null;
    createdAt: string;
  }>;
  roleBreakdown: Array<{ role: string; count: number }>;
}

const SUBSCRIPTION_LABELS: Record<string, string> = {
  ACTIVE: 'Ativa',
  TRIAL: 'Teste',
  PAST_DUE: 'Em atraso',
  SUSPENDED: 'Suspensa',
};

const USER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Ativo',
  PENDING_APPROVAL: 'Pendente',
  SUSPENDED: 'Suspenso',
  REJECTED: 'Rejeitado',
  LOCKED: 'Bloqueado',
};

const ACTION_LABELS: Record<string, string> = {
  CLINIC_CREATED: 'Clínica criada',
  CLINIC_UPDATED_BY_PLATFORM: 'Clínica editada',
  CLINIC_ACTIVATED_BY_PLATFORM: 'Clínica ativada',
  CLINIC_SUBSCRIPTION_UPDATED: 'Assinatura alterada',
  CLINIC_MANAGER_CREATED_BY_PLATFORM: 'Gestor adicionado',
  PASSWORD_RESET_REQUESTED: 'Redefinição solicitada',
  PASSWORD_RESET_COMPLETED: 'Senha redefinida pelo usuário',
  PASSWORD_RESET_ISSUED_BY_PLATFORM: 'Token de senha emitido',
  PASSWORD_RESET_BY_PLATFORM_ADMIN: 'Senha temporária definida',
  USER_UNLOCKED_BY_PLATFORM: 'Conta desbloqueada',
  USER_STATUS_UPDATED_BY_PLATFORM: 'Status de usuário alterado',
  REGISTRATION_APPROVED: 'Autocadastro aprovado',
  REGISTRATION_REJECTED: 'Autocadastro rejeitado',
  ACCOUNT_LOCKED_BRUTE_FORCE: 'Bloqueio automático por tentativas',
};

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function subscriptionTone(status: string): 'success' | 'warning' | 'error' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'TRIAL') return 'warning';
  return 'error';
}

function userStatusTone(status: string, isLocked?: boolean): 'success' | 'warning' | 'error' | 'neutral' {
  if (isLocked || status === 'LOCKED' || status === 'SUSPENDED' || status === 'REJECTED') return 'error';
  if (status === 'PENDING_APPROVAL') return 'warning';
  if (status === 'ACTIVE') return 'success';
  return 'neutral';
}

function emptyClinicForm() {
  return {
    fantasyName: '',
    corporateName: '',
    cnpj: '',
    address: '',
    phone: '',
    email: '',
    website: '',
    slogan: '',
    logoUrl: null as string | null,
    primaryColor: '#134E52',
    accentColor: '#388D72',
    timezone: 'America/Sao_Paulo',
    subscriptionStatus: SubscriptionStatus.TRIAL as string,
    managerName: '',
    managerEmail: '',
    planId: '',
    selectedSpecialties: ['Psicologia'] as string[],
    contractedUnitsCount: 1,
    discountReais: '0,00',
    dueDay: 10,
    graceDays: 5,
    billingCycle: 'MONTHLY' as 'MONTHLY' | 'ANNUAL',
    trialDays: 7,
    autoSuspendEnabled: true,
    generateInitialInvoice: false,
  };
}

export function PlatformAdminView({ onToast }: { onToast: (msg: string, type?: 'success' | 'error') => void }) {
  const [activeTab, setActiveTab] = useState<AdminTab>('clinics');
  const [clinics, setClinics] = useState<ClinicRow[]>([]);
  const [billingPlans, setBillingPlans] = useState<BillingPlanOption[]>([]);
  const [specialtyCatalog, setSpecialtyCatalog] = useState<string[]>(DEFAULT_SPECIALTIES);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [users, setUsers] = useState<PlatformUserRow[]>([]);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequestRow[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationRow[]>([]);
  const [stats, setStats] = useState<PlatformStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [clinicStatusFilter, setClinicStatusFilter] = useState('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [userClinicFilter, setUserClinicFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [regStatusFilter, setRegStatusFilter] = useState('PENDING_APPROVAL');

  // Create clinic modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyClinicForm());

  // Edit clinic modal
  const [editClinicId, setEditClinicId] = useState<string | null>(null);
  const [editTab, setEditTab] = useState<'data' | 'managers'>('data');
  const [editForm, setEditForm] = useState(emptyClinicForm());
  const [editDetail, setEditDetail] = useState<ClinicDetailPayload | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [newManagerForm, setNewManagerForm] = useState({ name: '', email: '', phone: '', initialPassword: '' });

  // Edit / delete clinic manager modals
  const [editManagerTarget, setEditManagerTarget] = useState<{
    clinicId: string;
    userId: string;
    name: string;
    email: string;
    phone: string;
    status: string;
  } | null>(null);
  const [savingManager, setSavingManager] = useState(false);
  const [deleteManagerTarget, setDeleteManagerTarget] = useState<{
    clinicId: string;
    userId: string;
    name: string;
    email: string;
  } | null>(null);
  const [deletingManager, setDeletingManager] = useState(false);

  // Credential display modal (one-time token / temporary password)
  const [credentialModal, setCredentialModal] = useState<{
    title: string;
    subtitle: string;
    label: string;
    value: string;
    extra?: string;
  } | null>(null);

  // Manual temporary password modal
  const [tempPasswordTarget, setTempPasswordTarget] = useState<{
    userId: string;
    name: string;
    email: string;
  } | null>(null);
  const [manualPassword, setManualPassword] = useState('');

  // Reject registration modal
  const [rejectTarget, setRejectTarget] = useState<RegistrationRow | null>(null);
  const [rejectNotes, setRejectNotes] = useState('');

  // Unified clinic action dropdown & delete modal
  const [openMenuClinicId, setOpenMenuClinicId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClinicRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!openMenuClinicId) return;
    const handleClickOutside = () => setOpenMenuClinicId(null);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuClinicId(null);
    };
    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuClinicId]);

  const loadCore = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [cRes, dRes, rRes, regRes, sRes, pRes] = await Promise.all([
        api.get<{ clinics: ClinicRow[] }>('/api/v1/platform/clinics'),
        api.get<{ metrics: Record<string, number> }>('/api/v1/dashboard'),
        api.get<{ requests: PasswordResetRequestRow[] }>('/api/v1/platform/password-resets'),
        api.get<{ registrations: RegistrationRow[] }>('/api/v1/platform/registrations'),
        api.get<PlatformStatsPayload>('/api/v1/platform/stats'),
        api.get<{ plans: BillingPlanOption[]; specialtyCatalog?: string[] }>('/api/v1/platform/billing/plans'),
      ]);
      setClinics(cRes.clinics);
      setMetrics(dRes.metrics);
      setResetRequests(rRes.requests);
      setRegistrations(regRes.registrations);
      setStats(sRes);
      setBillingPlans(pRes.plans);
      if (Array.isArray(pRes.specialtyCatalog) && pRes.specialtyCatalog.length > 0) {
        setSpecialtyCatalog(pRes.specialtyCatalog);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar painel da plataforma.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadUsers = async () => {
    try {
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set('search', userSearch.trim());
      if (userClinicFilter) params.set('clinicId', userClinicFilter);
      if (userStatusFilter) params.set('status', userStatusFilter);
      if (userRoleFilter) params.set('role', userRoleFilter);
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await api.get<{ users: PlatformUserRow[] }>(`/api/v1/platform/users${query}`);
      setUsers(res.users);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar usuários.', 'error');
    }
  };

  useEffect(() => {
    loadCore();
    loadUsers();
  }, []);

  useEffect(() => {
    if (activeTab === 'users') {
      loadUsers();
    }
  }, [activeTab, userClinicFilter, userStatusFilter, userRoleFilter]);

  const refreshAll = async () => {
    await Promise.all([loadCore(true), loadUsers()]);
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copiado.`);
    } catch {
      onToast('Não foi possível copiar automaticamente. Selecione e copie o texto.', 'error');
    }
  };

  const handleCreateClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/platform/clinics', {
        ...form,
        website: form.website.trim() || null,
        slogan: form.slogan.trim() || null,
        managerName: form.managerName.trim() || undefined,
        managerEmail: form.managerEmail.trim() || undefined,
        planId: form.planId || null,
        selectedSpecialties: form.selectedSpecialties,
        contractedUnitsCount: Number(form.contractedUnitsCount || 1),
        customDiscountCents: parseReaisToCents(form.discountReais),
        dueDay: Number(form.dueDay || 10),
        graceDays: Number(form.graceDays ?? 5),
        billingCycle: form.billingCycle,
        startTrial: form.subscriptionStatus === 'TRIAL',
        trialDays: Number(form.trialDays ?? 7),
        autoSuspendEnabled: form.autoSuspendEnabled,
        generateInitialInvoice: form.generateInitialInvoice,
      });
      onToast('Clínica criada com isolamento dedicado.');
      setCreateOpen(false);
      setForm(emptyClinicForm());
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar clínica.', 'error');
    }
  };

  const openEditClinic = async (clinic: ClinicRow, initialTab: 'data' | 'managers' = 'data') => {
    setEditClinicId(clinic.id);
    setEditTab(initialTab);
    setEditForm({
      fantasyName: clinic.fantasyName,
      corporateName: clinic.corporateName,
      cnpj: clinic.cnpj,
      address: clinic.address,
      phone: clinic.phone,
      email: clinic.email,
      website: clinic.website || '',
      slogan: clinic.slogan || '',
      logoUrl: clinic.logoUrl || null,
      primaryColor: clinic.primaryColor || '#134E52',
      accentColor: clinic.accentColor || '#388D72',
      timezone: clinic.timezone || 'America/Sao_Paulo',
      subscriptionStatus: clinic.subscriptionStatus,
      managerName: '',
      managerEmail: '',
      planId: clinic.planId || '',
      selectedSpecialties: ['Psicologia'],
      contractedUnitsCount: Math.max(1, clinic.unitsCount || 1),
      discountReais: '0,00',
      dueDay: 10,
      graceDays: 5,
      billingCycle: 'MONTHLY' as 'MONTHLY' | 'ANNUAL',
      trialDays: 7,
      autoSuspendEnabled: clinic.autoSuspendEnabled ?? true,
      generateInitialInvoice: false,
    });
    setEditDetail(null);
    setNewManagerForm({ name: '', email: '', phone: '', initialPassword: '' });
    setEditLoading(true);
    try {
      const detail = await api.get<ClinicDetailPayload>(`/api/v1/platform/clinics/${clinic.id}`);
      setEditDetail(detail);
      setEditForm((prev) => ({
        ...prev,
        fantasyName: detail.clinic.fantasyName,
        corporateName: detail.clinic.corporateName,
        cnpj: detail.clinic.cnpj,
        address: detail.clinic.address,
        phone: detail.clinic.phone,
        email: detail.clinic.email,
        website: detail.clinic.website || '',
        slogan: detail.clinic.slogan || '',
        logoUrl: detail.clinic.logoUrl || null,
        primaryColor: detail.clinic.primaryColor || '#134E52',
        accentColor: detail.clinic.accentColor || '#388D72',
        timezone: detail.clinic.timezone || 'America/Sao_Paulo',
        subscriptionStatus: detail.clinic.subscriptionStatus,
        planId: detail.subscription?.planId || '',
        selectedSpecialties: detail.subscription?.selectedSpecialties?.length
          ? detail.subscription.selectedSpecialties
          : ['Psicologia'],
        contractedUnitsCount: Math.max(1, detail.subscription?.contractedUnitsCount || detail.units.length || 1),
        discountReais: ((detail.subscription?.customDiscountCents || 0) / 100).toFixed(2).replace('.', ','),
        dueDay: detail.subscription?.dueDay || 10,
        graceDays: detail.subscription?.graceDays ?? 5,
        billingCycle: detail.subscription?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY',
        trialDays: 7,
        autoSuspendEnabled: detail.subscription ? detail.subscription.autoSuspendEnabled : true,
        generateInitialInvoice: false,
      }));
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar detalhes da clínica.', 'error');
    } finally {
      setEditLoading(false);
    }
  };

  const handleSaveEditClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editClinicId) return;
    try {
      await api.patch(`/api/v1/platform/clinics/${editClinicId}`, {
        fantasyName: editForm.fantasyName,
        corporateName: editForm.corporateName,
        cnpj: editForm.cnpj,
        address: editForm.address,
        phone: editForm.phone,
        email: editForm.email,
        website: editForm.website.trim() || null,
        slogan: editForm.slogan.trim() || null,
        logoUrl: editForm.logoUrl,
        primaryColor: editForm.primaryColor,
        accentColor: editForm.accentColor,
        timezone: editForm.timezone,
        subscriptionStatus: editForm.subscriptionStatus,
        ...(editForm.planId
          ? {
              planId: editForm.planId,
              selectedSpecialties: editForm.selectedSpecialties,
              contractedUnitsCount: Number(editForm.contractedUnitsCount || 1),
              customDiscountCents: parseReaisToCents(editForm.discountReais),
              dueDay: Number(editForm.dueDay || 10),
              graceDays: Number(editForm.graceDays ?? 5),
              billingCycle: editForm.billingCycle,
              startTrial: editForm.subscriptionStatus === 'TRIAL',
              trialDays: Number(editForm.trialDays ?? 7),
              autoSuspendEnabled: editForm.autoSuspendEnabled,
              generateInitialInvoice: editForm.generateInitialInvoice,
            }
          : {}),
      });
      onToast('Dados da clínica atualizados com sucesso.');
      setEditClinicId(null);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar alterações.', 'error');
    }
  };

  const handleAddManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editClinicId) return;
    try {
      const res = await api.post<{ id: string; message: string; temporaryPassword: string | null }>(
        `/api/v1/platform/clinics/${editClinicId}/managers`,
        {
          name: newManagerForm.name,
          email: newManagerForm.email,
          phone: newManagerForm.phone,
          initialPassword: newManagerForm.initialPassword,
        }
      );
      onToast(res.message);
      if (res.temporaryPassword) {
        setCredentialModal({
          title: 'Gestor criado com sucesso',
          subtitle: `Envie a senha inicial abaixo para ${newManagerForm.email}. Ela é exibida apenas uma vez.`,
          label: 'Senha inicial',
          value: res.temporaryPassword,
        });
      }
      setNewManagerForm({ name: '', email: '', phone: '', initialPassword: '' });
      const detail = await api.get<ClinicDetailPayload>(`/api/v1/platform/clinics/${editClinicId}`);
      setEditDetail(detail);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar gestor.', 'error');
    }
  };

  const handleSaveManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editManagerTarget) return;
    setSavingManager(true);
    try {
      const res = await api.patch<{ message: string }>(
        `/api/v1/platform/clinics/${editManagerTarget.clinicId}/managers/${editManagerTarget.userId}`,
        {
          name: editManagerTarget.name.trim(),
          email: editManagerTarget.email.trim(),
          phone: editManagerTarget.phone.trim() || null,
          status: editManagerTarget.status,
        }
      );
      onToast(res.message);
      const clinicIdToRefresh = editManagerTarget.clinicId;
      setEditManagerTarget(null);
      if (editClinicId === clinicIdToRefresh) {
        const detail = await api.get<ClinicDetailPayload>(`/api/v1/platform/clinics/${clinicIdToRefresh}`);
        setEditDetail(detail);
      }
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar gestor.', 'error');
    } finally {
      setSavingManager(false);
    }
  };

  const handleDeleteManager = async () => {
    if (!deleteManagerTarget) return;
    setDeletingManager(true);
    try {
      const res = await api.delete<{ message: string }>(
        `/api/v1/platform/clinics/${deleteManagerTarget.clinicId}/managers/${deleteManagerTarget.userId}`
      );
      onToast(res.message);
      const clinicIdToRefresh = deleteManagerTarget.clinicId;
      setDeleteManagerTarget(null);
      if (editClinicId === clinicIdToRefresh) {
        const detail = await api.get<ClinicDetailPayload>(`/api/v1/platform/clinics/${clinicIdToRefresh}`);
        setEditDetail(detail);
      }
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao excluir gestor.', 'error');
    } finally {
      setDeletingManager(false);
    }
  };

  const handleSubscriptionChange = async (clinicId: string, subscriptionStatus: string) => {
    try {
      await api.patch(`/api/v1/platform/clinics/${clinicId}/subscription`, { subscriptionStatus });
      onToast('Status da assinatura atualizado.');
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar assinatura.', 'error');
    }
  };

  const handleActivateClinic = async (clinic: ClinicRow) => {
    try {
      const res = await api.post<{ message: string }>(`/api/v1/platform/clinics/${clinic.id}/activate`, {
        activatePendingManagers: true,
      });
      onToast(res.message);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao ativar clínica.', 'error');
    }
  };

  const handleDeleteClinic = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.delete<{ message: string }>(`/api/v1/platform/clinics/${deleteTarget.id}`);
      onToast(res.message);
      setDeleteTarget(null);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao excluir clínica.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleIssueResetToken = async (userId: string, userName: string, userEmail: string) => {
    try {
      const res = await api.post<{
        message: string;
        resetToken: string;
        expiresAt: string;
      }>(`/api/v1/platform/users/${userId}/password-reset/issue`);
      onToast(res.message);
      setCredentialModal({
        title: 'Token de redefinição gerado',
        subtitle: `Envie este token para ${userName} (${userEmail}) usar em "Esqueci minha senha".`,
        label: 'Token temporário (válido por 60 min)',
        value: res.resetToken,
        extra: `Expira em ${formatDateTimeShort(res.expiresAt)}. Tokens anteriores foram invalidados.`,
      });
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao emitir token.', 'error');
    }
  };

  const handleConfirmTempPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempPasswordTarget) return;
    try {
      const res = await api.post<{
        message: string;
        temporaryPassword: string | null;
      }>(`/api/v1/platform/users/${tempPasswordTarget.userId}/password-reset/set-temp`, {
        newPassword: manualPassword.trim() || undefined,
      });
      onToast(res.message);
      const target = tempPasswordTarget;
      setTempPasswordTarget(null);
      setManualPassword('');
      if (res.temporaryPassword) {
        setCredentialModal({
          title: 'Senha temporária gerada',
          subtitle: `Envie a senha abaixo para ${target.name} (${target.email}). Todas as sessões anteriores foram encerradas.`,
          label: 'Senha temporária',
          value: res.temporaryPassword,
        });
      }
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar senha.', 'error');
    }
  };

  const handleUnlockUser = async (userId: string) => {
    try {
      const res = await api.post<{ message: string }>(`/api/v1/platform/users/${userId}/unlock`);
      onToast(res.message);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao desbloquear conta.', 'error');
    }
  };

  const handleUpdateUserStatus = async (userId: string, status: string) => {
    try {
      const res = await api.patch<{ message: string }>(`/api/v1/platform/users/${userId}/status`, { status });
      onToast(res.message);
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar status do usuário.', 'error');
    }
  };

  const handleReviewRegistration = async (reg: RegistrationRow, decision: 'APPROVE' | 'REJECT', notes = '') => {
    try {
      const res = await api.post<{ message: string }>(`/api/v1/platform/registrations/${reg.id}/review`, {
        decision,
        reviewNotes: notes,
      });
      onToast(res.message);
      setRejectTarget(null);
      setRejectNotes('');
      refreshAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao analisar autocadastro.', 'error');
    }
  };

  const filteredClinics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clinics.filter((c) => {
      if (clinicStatusFilter !== 'ALL' && c.subscriptionStatus !== clinicStatusFilter) return false;
      if (!q) return true;
      return (
        c.fantasyName.toLowerCase().includes(q) ||
        c.corporateName.toLowerCase().includes(q) ||
        c.cnpj.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.managers.some((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      );
    });
  }, [clinics, search, clinicStatusFilter]);

  const clinicsPendingActivation = useMemo(
    () => clinics.filter((c) => c.subscriptionStatus !== SubscriptionStatus.ACTIVE),
    [clinics]
  );

  const filteredRegistrations = useMemo(
    () =>
      regStatusFilter === 'ALL'
        ? registrations
        : registrations.filter((r) => r.status === regStatusFilter),
    [registrations, regStatusFilter]
  );

  const maxActivity = useMemo(() => {
    if (!stats?.activity7d?.length) return 1;
    return Math.max(1, ...stats.activity7d.map((d) => Math.max(d.logins, d.failed, d.resets)));
  }, [stats]);

  const totalPendingActivations = clinicsPendingActivation.length + Number(metrics.pendingRegistrations ?? 0);
  const totalResetsAndLocks = resetRequests.length + Number(metrics.lockedUsers ?? 0);

  return (
    <div className="space-y-4">
      {/* Privacy boundary banner */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="text-xs text-[#26332E] min-w-0">
            <p className="font-semibold">Governança com Isolamento de Prontuários</p>
            <p className="text-[#68756F] truncate">
              O administrador gerencia clínicas, assinaturas, ativações e acessos, sem acesso a prontuários ou dados clínicos.
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={refreshAll} disabled={refreshing} className="shrink-0">
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </Button>
      </div>

      {/* Interactive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setClinicStatusFilter('ALL');
            setActiveTab('clinics');
          }}
          className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Clínicas cadastradas</p>
            <Building2 className="w-4 h-4 text-[#388D72]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {metrics.totalClinics ?? clinics.length}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            +{metrics.newClinics30d ?? 0} em 30 dias · {metrics.totalUnits ?? 0} unid.
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setClinicStatusFilter('ACTIVE');
            setActiveTab('clinics');
          }}
          className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Assinaturas ativas</p>
            <CheckCircle2 className="w-4 h-4 text-[#388D72]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {metrics.activeClinics ?? 0}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {metrics.trialClinics ?? 0} teste · {metrics.pastDueClinics ?? 0} atraso · {metrics.suspendedClinics ?? 0} susp.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Usuários na plataforma</p>
            <Users className="w-4 h-4 text-[#388D72]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {metrics.totalUsers ?? users.length}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {metrics.activeUsers ?? 0} ativos · {metrics.totalProfessionals ?? 0} prof. · {metrics.mfaUsers ?? 0} MFA
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            if ((metrics.pendingRegistrations ?? 0) > 0 || clinicsPendingActivation.length > 0) {
              setActiveTab('activations');
            } else {
              setActiveTab('users');
            }
          }}
          className="text-left bg-white hover:border-[#C58A32]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#68756F]">Pendências & Acessos</p>
            <KeyRound className="w-4 h-4 text-[#C58A32]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums leading-tight">
            {(metrics.pendingRegistrations ?? 0) + (metrics.pendingPasswordResets ?? 0) + (metrics.lockedUsers ?? 0)}
          </p>
          <p className="text-[11px] text-[#68756F] mt-1 tabular-nums truncate">
            {metrics.pendingRegistrations ?? 0} cadastros · {metrics.pendingPasswordResets ?? 0} senhas · {metrics.lockedUsers ?? 0} bloq.
          </p>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-1.5 flex flex-wrap gap-1.5">
        {(
          [
            { id: 'clinics', label: 'Clínicas', icon: Building2, count: clinics.length },
            { id: 'activations', label: 'Ativação & Autocadastros', icon: UserCheck, count: totalPendingActivations },
            { id: 'users', label: 'Senhas & Usuários', icon: KeyRound, count: totalResetsAndLocks },
            { id: 'stats', label: 'Estatísticas', icon: BarChart3, count: 0 },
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
                active
                  ? 'bg-[#134E52] text-white'
                  : 'text-[#68756F] hover:bg-[#F3F7F5] hover:text-[#134E52]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-[#E8F3EE] text-[#134E52]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CLÍNICAS */}
      {activeTab === 'clinics' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E3EAE6]">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[#26332E]">Clínicas Multiempresa (Tenants)</h2>
              <p className="text-xs text-[#68756F]">Cada clínica opera com isolamento lógico garantido no backend.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative">
                <select
                  aria-label="Filtrar clínicas por assinatura"
                  value={clinicStatusFilter}
                  onChange={(e) => setClinicStatusFilter(e.target.value)}
                  className="appearance-none pl-3 pr-8 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E] focus:outline-none focus:border-[#388D72] cursor-pointer"
                >
                  <option value="ALL">Todos os status</option>
                  {Object.values(SubscriptionStatus).map((st) => (
                    <option key={st} value={st}>
                      {SUBSCRIPTION_LABELS[st] || st}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#68756F] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar por nome, CNPJ ou gestor..."
                className="px-3.5 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72] w-52"
              />
              <Button onClick={() => setCreateOpen(true)} size="sm">
                <Plus className="w-4 h-4" />
                <span>Nova clínica</span>
              </Button>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={4} cols={6} />
          ) : filteredClinics.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Building2 className="w-5 h-5" />}
                title="Nenhuma clínica encontrada"
                description="Ajuste o filtro ou cadastre uma nova clínica para iniciar um ambiente isolado."
              />
            </div>
          ) : (
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full lg:table-fixed text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold uppercase tracking-wide text-[#68756F]">
                    <th className="py-2.5 px-5 lg:w-[36%]">Clínica</th>
                    <th className="py-2.5 px-3 lg:w-[17%]">CNPJ</th>
                    <th className="py-2.5 px-3 lg:w-[15%]">Estrutura</th>
                    <th className="py-2.5 px-3 lg:w-[10%]">Cadastro</th>
                    <th className="py-2.5 px-3 lg:w-[10%]">Status</th>
                    <th className="py-2.5 px-5 lg:w-[12%] text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {filteredClinics.map((c, idx) => {
                    const firstMgr = c.managers[0];
                    const menuOpen = openMenuClinicId === c.id;
                    const openUpward = filteredClinics.length > 2 && idx >= filteredClinics.length - 1;
                    return (
                      <tr key={c.id} className="hover:bg-[#F8FAF9] transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3 min-w-0">
                            {c.logoUrl ? (
                              <img
                                src={c.logoUrl}
                                alt={c.fantasyName}
                                className="w-9 h-9 rounded-xl object-contain bg-[#F6F8F7] border border-[#E3EAE6] p-0.5 shrink-0"
                              />
                            ) : (
                              <div
                                className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold text-white shrink-0"
                                style={{ backgroundColor: c.primaryColor || '#134E52' }}
                              >
                                {c.fantasyName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-[#26332E] truncate">{c.fantasyName}</p>
                              <p className="text-xs text-[#68756F] truncate">
                                {c.corporateName} · {c.email}
                              </p>
                              {firstMgr && (
                                <p className="text-[11px] text-[#68756F] truncate">
                                  Gestor: {firstMgr.name} ({firstMgr.email})
                                  {c.managers.length > 1 ? ` +${c.managers.length - 1}` : ''}
                                </p>
                              )}
                              {c.planName && (
                                <p className="text-[11px] text-[#134E52] font-medium truncate">
                                  Plano: {c.planName} (v{c.planVersion}) · {formatMoneyBRL(c.agreedPriceCents ?? 0)}
                                </p>
                              )}
                              {c.autoSuspendReason && (
                                <p className="text-[11px] text-[#B84141] truncate">{c.autoSuspendReason}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#26332E] tabular-nums whitespace-nowrap">
                          {c.cnpj}
                        </td>
                        <td className="py-3 px-3 text-xs text-[#68756F] tabular-nums leading-snug">
                          <p className="whitespace-nowrap">
                            {c.unitsCount} unid. · {c.professionalsCount} prof.
                          </p>
                          <p className="whitespace-nowrap">
                            {c.usersCount} {c.usersCount === 1 ? 'usuário' : 'usuários'}
                          </p>
                          {(c.pendingRegistrationsCount > 0 || c.pendingResetsCount > 0 || c.lockedUsersCount > 0) && (
                            <p className="text-[11px] text-[#C58A32] font-medium truncate">
                              {[
                                c.pendingRegistrationsCount > 0 ? `${c.pendingRegistrationsCount} autocad.` : '',
                                c.pendingResetsCount > 0 ? `${c.pendingResetsCount} senha(s)` : '',
                                c.lockedUsersCount > 0 ? `${c.lockedUsersCount} bloq.` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-[#68756F] tabular-nums whitespace-nowrap">
                          {formatDateBR(c.createdAt)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StatusIndicator
                            tone={subscriptionTone(c.subscriptionStatus)}
                            label={SUBSCRIPTION_LABELS[c.subscriptionStatus] || c.subscriptionStatus}
                          />
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="relative inline-block text-left">
                            <button
                              type="button"
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              aria-label={`Ações para ${c.fantasyName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuClinicId((prev) => (prev === c.id ? null : c.id));
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#134E52] bg-white border border-[#DCE5E0] rounded-xl hover:bg-[#F3F7F5] hover:border-[#388D72] transition-colors cursor-pointer"
                            >
                              <span>Opções</span>
                              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {menuOpen && (
                              <div
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                                className={`absolute right-0 w-44 rounded-xl bg-white border border-[#DCE5E0] shadow-lg py-1 z-30 ${
                                  openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                                }`}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuClinicId(null);
                                    handleActivateClinic(c);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#26332E] hover:bg-[#E8F3EE] hover:text-[#134E52] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#388D72]" />
                                  <span>Ativar</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuClinicId(null);
                                    handleSubscriptionChange(c.id, SubscriptionStatus.SUSPENDED);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#26332E] hover:bg-[#FDF4EC] hover:text-[#B4691E] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <PauseCircle className="w-3.5 h-3.5 text-[#C58A32]" />
                                  <span>Suspender</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuClinicId(null);
                                    handleSubscriptionChange(c.id, SubscriptionStatus.TRIAL);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#26332E] hover:bg-[#F3F7F5] hover:text-[#134E52] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <FlaskConical className="w-3.5 h-3.5 text-[#388D72]" />
                                  <span>Teste</span>
                                </button>
                                <div className="my-1 border-t border-[#EEF3F0]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuClinicId(null);
                                    openEditClinic(c, 'data');
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#26332E] hover:bg-[#F3F7F5] hover:text-[#134E52] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-[#134E52]" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuClinicId(null);
                                    setDeleteTarget(c);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#C45151] hover:bg-[#FDF2F2] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-[#C45151]" />
                                  <span>Excluir</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ATIVAÇÃO & AUTOCADASTROS */}
      {activeTab === 'activations' && (
        <div className="space-y-6">
          {/* Pending clinics activation */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3EAE6]">
              <h2 className="text-base font-semibold text-[#26332E]">Clínicas aguardando ativação / revisão</h2>
              <p className="text-xs text-[#68756F]">
                Ative clínicas em período trial, atraso ou suspensas com liberação automática de gestores pendentes.
              </p>
            </div>
            {clinicsPendingActivation.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CheckCircle2 className="w-5 h-5" />}
                  title="Todas as clínicas estão ativas"
                  description="Não há clínicas em trial, atraso ou suspensão no momento."
                />
              </div>
            ) : (
              <div className="divide-y divide-[#EEF3F0]">
                {clinicsPendingActivation.map((c) => (
                  <div
                    key={c.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAF9]"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <p className="font-semibold text-sm text-[#26332E]">{c.fantasyName}</p>
                        <StatusIndicator
                          tone={subscriptionTone(c.subscriptionStatus)}
                          label={SUBSCRIPTION_LABELS[c.subscriptionStatus] || c.subscriptionStatus}
                        />
                      </div>
                      <p className="text-xs text-[#68756F] mt-0.5">
                        {c.corporateName} · CNPJ {c.cnpj} · {c.email}
                      </p>
                      <p className="text-[11px] text-[#68756F] mt-0.5">
                        Cadastrada em {formatDateBR(c.createdAt)} · {c.usersCount} usuário(s) · {c.pendingUsersCount} pendente(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => openEditClinic(c, 'data')}>
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Revisar dados</span>
                      </Button>
                      <Button size="sm" onClick={() => handleActivateClinic(c)}>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Ativar clínica</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Global self-registration queue */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-[#E3EAE6]">
              <div>
                <h2 className="text-base font-semibold text-[#26332E]">Fila global de autocadastros</h2>
                <p className="text-xs text-[#68756F]">
                  Aprove ou rejeite solicitações de autocadastro de profissionais e pacientes em qualquer clínica.
                </p>
              </div>
              <select
                aria-label="Filtrar autocadastros por status"
                value={regStatusFilter}
                onChange={(e) => setRegStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72]"
              >
                <option value="PENDING_APPROVAL">Pendentes</option>
                <option value="APPROVED">Aprovados</option>
                <option value="REJECTED">Rejeitados</option>
                <option value="ALL">Todos</option>
              </select>
            </div>
            {filteredRegistrations.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<UserCheck className="w-5 h-5" />}
                  title="Nenhum autocadastro neste filtro"
                  description="Novas solicitações feitas na tela de cadastro aparecerão aqui automaticamente."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                      <th className="py-3 px-5">Solicitante</th>
                      <th className="py-3 px-4">Clínica</th>
                      <th className="py-3 px-4">Tipo / Registro</th>
                      <th className="py-3 px-4">Data</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5 text-right">Decisão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0] text-sm">
                    {filteredRegistrations.map((reg) => (
                      <tr key={reg.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3 px-5">
                          <p className="font-semibold text-[#26332E]">{reg.fullName}</p>
                          <p className="text-xs text-[#68756F]">
                            {reg.email} · {reg.phone}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#26332E]">
                          <p className="font-medium">{reg.clinicName}</p>
                          <p className="text-[11px] text-[#68756F]">{reg.clinicSubscriptionStatus}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#68756F]">
                          <p className="font-medium text-[#26332E]">
                            {reg.userType === 'PROFESSIONAL' ? 'Profissional' : 'Paciente'}
                          </p>
                          {reg.userType === 'PROFESSIONAL' && (
                            <p>
                              {reg.specialty || '—'} · {reg.councilType || '—'} {reg.councilNumber || ''}{' '}
                              {reg.councilUf ? `/${reg.councilUf}` : ''}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#68756F] tabular-nums whitespace-nowrap">
                          {formatDateTimeShort(reg.createdAt)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusIndicator
                            tone={
                              reg.status === 'APPROVED'
                                ? 'success'
                                : reg.status === 'REJECTED'
                                ? 'error'
                                : 'warning'
                            }
                            label={
                              reg.status === 'APPROVED'
                                ? 'Aprovado'
                                : reg.status === 'REJECTED'
                                ? 'Rejeitado'
                                : 'Pendente'
                            }
                          />
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {reg.status === 'PENDING_APPROVAL' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button size="sm" onClick={() => handleReviewRegistration(reg, 'APPROVE')}>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aprovar</span>
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => {
                                  setRejectTarget(reg);
                                  setRejectNotes('');
                                }}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Rejeitar</span>
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#68756F]">{reg.reviewNotes || 'Concluído'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SENHAS & USUÁRIOS */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          {/* Open Password Reset Requests */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3EAE6]">
              <h2 className="text-base font-semibold text-[#26332E]">Solicitações abertas de redefinição de senha</h2>
              <p className="text-xs text-[#68756F]">
                Resolva pedidos de recuperação emitindo um novo token temporário ou definindo uma senha provisória segura.
              </p>
            </div>
            {resetRequests.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ShieldCheck className="w-5 h-5" />}
                  title="Nenhuma solicitação pendente"
                  description="Quando um usuário solicitar recuperação de senha, ela aparecerá aqui para acompanhamento."
                />
              </div>
            ) : (
              <div className="divide-y divide-[#EEF3F0]">
                {resetRequests.map((req) => (
                  <div
                    key={req.id}
                    className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F8FAF9]"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm text-[#26332E]">{req.userName}</p>
                        {req.isLocked && <StatusIndicator tone="error" label="Conta bloqueada" />}
                      </div>
                      <p className="text-xs text-[#68756F]">
                        {req.userEmail} · {req.clinicName}
                      </p>
                      <p className="text-[11px] text-[#68756F] tabular-nums mt-0.5">
                        Solicitado em {formatDateTimeShort(req.requestedAt)} · Expira em {formatDateTimeShort(req.expiresAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {req.isLocked && (
                        <Button variant="secondary" size="sm" onClick={() => handleUnlockUser(req.userId)}>
                          <LockOpen className="w-3.5 h-3.5" />
                          <span>Desbloquear</span>
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleIssueResetToken(req.userId, req.userName, req.userEmail)}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Gerar token</span>
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          setTempPasswordTarget({ userId: req.userId, name: req.userName, email: req.userEmail });
                          setManualPassword('');
                        }}
                      >
                        <span>Senha temporária</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Platform Users Directory */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-6 py-4 border-b border-[#E3EAE6]">
              <div>
                <h2 className="text-base font-semibold text-[#26332E]">Usuários da plataforma</h2>
                <p className="text-xs text-[#68756F]">
                  Ative, suspenda, desbloqueie contas ou redefina credenciais sem visualizar senhas ou dados clínicos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadUsers();
                  }}
                  placeholder="Nome, e-mail ou clínica..."
                  className="px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72] w-48"
                />
                <select
                  aria-label="Filtrar usuários por clínica"
                  value={userClinicFilter}
                  onChange={(e) => setUserClinicFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72]"
                >
                  <option value="">Todas as clínicas</option>
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fantasyName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar usuários por perfil"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72]"
                >
                  <option value="">Todos os perfis</option>
                  {Object.values(UserRole).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role] || role}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar usuários por status"
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72]"
                >
                  <option value="">Todos os status</option>
                  <option value="ACTIVE">Ativo</option>
                  <option value="PENDING_APPROVAL">Pendente</option>
                  <option value="SUSPENDED">Suspenso</option>
                  <option value="LOCKED">Bloqueado</option>
                  <option value="REJECTED">Rejeitado</option>
                </select>
                <Button variant="secondary" size="sm" onClick={loadUsers}>
                  Buscar
                </Button>
              </div>
            </div>

            {users.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="Nenhum usuário encontrado"
                  description="Tente outro filtro para localizar a conta desejada."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                      <th className="py-3 px-5">Usuário</th>
                      <th className="py-3 px-4">Clínica / Perfil</th>
                      <th className="py-3 px-4">Segurança</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5 text-right">Ações de acesso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0] text-sm">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3 px-5">
                          <p className="font-semibold text-[#26332E]">{u.name}</p>
                          <p className="text-xs text-[#68756F]">{u.email}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#68756F]">
                          <p className="font-medium text-[#26332E]">{u.clinicName || 'Plataforma Global'}</p>
                          <p>{u.roles.map((r) => ROLE_LABELS[r as UserRole] || r).join(', ') || '—'}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#68756F]">
                          <p>MFA: {u.mfaEnabled ? 'Ativo' : 'Inativo'}</p>
                          {u.activeResetRequestedAt && (
                            <p className="text-[#C58A32] font-medium">Reset solicitado</p>
                          )}
                          {u.failedLoginAttempts > 0 && (
                            <p className="text-[#C45151]">{u.failedLoginAttempts} falha(s) login</p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusIndicator
                            tone={userStatusTone(u.status, u.isLocked)}
                            label={u.isLocked ? 'Bloqueado' : USER_STATUS_LABELS[u.status] || u.status}
                          />
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {u.isLocked && (
                              <Button variant="secondary" size="sm" onClick={() => handleUnlockUser(u.id)}>
                                <LockOpen className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleIssueResetToken(u.id, u.name, u.email)}
                              title="Gerar token de redefinição"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Token</span>
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setTempPasswordTarget({ userId: u.id, name: u.name, email: u.email });
                                setManualPassword('');
                              }}
                              title="Definir senha temporária"
                            >
                              <span>Senha</span>
                            </Button>
                            {u.roles.includes(UserRole.CLINIC_MANAGER) &&
                              !u.roles.includes(UserRole.PLATFORM_ADMIN) &&
                              u.tenantId && (
                                <>
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() =>
                                      setEditManagerTarget({
                                        clinicId: u.tenantId!,
                                        userId: u.id,
                                        name: u.name,
                                        email: u.email,
                                        phone: u.phone || '',
                                        status: u.status,
                                      })
                                    }
                                    title="Editar gestor"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() =>
                                      setDeleteManagerTarget({
                                        clinicId: u.tenantId!,
                                        userId: u.id,
                                        name: u.name,
                                        email: u.email,
                                      })
                                    }
                                    title="Excluir gestor"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                </>
                              )}
                            {u.status === 'ACTIVE' ? (
                              !u.roles.includes(UserRole.PLATFORM_ADMIN) && (
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => handleUpdateUserStatus(u.id, 'SUSPENDED')}
                                >
                                  Suspender
                                </Button>
                              )
                            ) : (
                              <Button size="sm" onClick={() => handleUpdateUserStatus(u.id, 'ACTIVE')}>
                                Ativar
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ESTATÍSTICAS */}
      {activeTab === 'stats' && (
        <div className="space-y-6">
          {/* Quick secondary metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs text-[#68756F]">Logins (24h / 7d)</p>
              <p className="font-display text-xl font-bold text-[#134E52] mt-1 tabular-nums">
                {metrics.logins24h ?? 0} / {metrics.logins7d ?? 0}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs text-[#68756F]">Falhas / bloqueios (24h)</p>
              <p className="font-display text-xl font-bold text-[#C45151] mt-1 tabular-nums">
                {metrics.failedLogins24h ?? 0}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs text-[#68756F]">Sessões ativas agora</p>
              <p className="font-display text-xl font-bold text-[#134E52] mt-1 tabular-nums">
                {metrics.activeSessions ?? 0}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs text-[#68756F]">Volume total de pacientes*</p>
              <p className="font-display text-xl font-bold text-[#134E52] mt-1 tabular-nums">
                {metrics.totalPatientsCount ?? 0}
              </p>
              <p className="text-[10px] text-[#68756F] mt-0.5">*Apenas contagem numérica</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Subscription Breakdown */}
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#26332E]">Assinaturas por status</h3>
                <p className="text-xs text-[#68756F]">Distribuição atual das clínicas cadastradas.</p>
              </div>
              <div className="space-y-3">
                {(
                  [
                    { label: 'Ativas', count: metrics.activeClinics ?? 0, color: '#388D72' },
                    { label: 'Em período trial', count: metrics.trialClinics ?? 0, color: '#C58A32' },
                    { label: 'Em atraso (PAST_DUE)', count: metrics.pastDueClinics ?? 0, color: '#E47056' },
                    { label: 'Suspensas', count: metrics.suspendedClinics ?? 0, color: '#C45151' },
                  ] as const
                ).map((item) => {
                  const total = Math.max(1, metrics.totalClinics ?? 0);
                  const pct = Math.round((item.count / total) * 100);
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#26332E] font-medium">{item.label}</span>
                        <span className="text-[#68756F] tabular-nums">
                          {item.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#EEF3F0] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Users by Role */}
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#26332E]">Usuários por perfil</h3>
                <p className="text-xs text-[#68756F]">Totalização de contas vinculadas a cada papel.</p>
              </div>
              <div className="space-y-3">
                {(stats?.roleDistribution || []).length === 0 ? (
                  <p className="text-xs text-[#68756F]">Sem dados de perfis no momento.</p>
                ) : (
                  (stats?.roleDistribution || []).map((item) => {
                    const max = Math.max(1, ...(stats?.roleDistribution || []).map((r) => r.count));
                    const pct = Math.round((item.count / max) * 100);
                    return (
                      <div key={item.role} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#26332E] font-medium">
                            {ROLE_LABELS[item.role as UserRole] || item.role}
                          </span>
                          <span className="text-[#68756F] tabular-nums">{item.count}</span>
                        </div>
                        <div className="h-2.5 bg-[#EEF3F0] rounded-full overflow-hidden">
                          <div className="h-full rounded-full bg-[#134E52]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 7-day Access & Security Bar Chart */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#26332E]">Atividade de acesso nos últimos 7 dias</h3>
                <p className="text-xs text-[#68756F]">Logins concluídos, tentativas falhas/bloqueadas e redefinições de senha.</p>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-[#68756F]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#388D72]" /> Logins
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C45151]" /> Falhas/Bloq.
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C58A32]" /> Resets
                </span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-3 items-end h-36 pt-4">
              {(stats?.activity7d || []).map((day) => {
                const label = `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`;
                return (
                  <div key={day.date} className="flex flex-col items-center h-full justify-end gap-1.5">
                    <div className="w-full flex items-end justify-center gap-1 h-24">
                      <div
                        className="w-3 bg-[#388D72] rounded-t"
                        style={{ height: `${Math.max(day.logins > 0 ? 8 : 2, Math.round((day.logins / maxActivity) * 100))}%` }}
                        title={`Logins: ${day.logins}`}
                      />
                      <div
                        className="w-3 bg-[#C45151] rounded-t"
                        style={{ height: `${Math.max(day.failed > 0 ? 8 : 2, Math.round((day.failed / maxActivity) * 100))}%` }}
                        title={`Falhas/Bloq.: ${day.failed}`}
                      />
                      <div
                        className="w-3 bg-[#C58A32] rounded-t"
                        style={{ height: `${Math.max(day.resets > 0 ? 8 : 2, Math.round((day.resets / maxActivity) * 100))}%` }}
                        title={`Resets: ${day.resets}`}
                      />
                    </div>
                    <span className="text-[11px] text-[#68756F] tabular-nums">{label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Clinics by Structure */}
            <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3EAE6]">
                <h3 className="text-sm font-semibold text-[#26332E]">Ranking de clínicas por estrutura</h3>
                <p className="text-xs text-[#68756F]">Apenas contadores agregados, sem identificação de pacientes.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#EEF3F0] text-[#68756F]">
                      <th className="py-2.5 px-5">Clínica</th>
                      <th className="py-2.5 px-3 text-right">Unid.</th>
                      <th className="py-2.5 px-3 text-right">Prof.</th>
                      <th className="py-2.5 px-3 text-right">Usuár.</th>
                      <th className="py-2.5 px-5 text-right">Pacientes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0]">
                    {(stats?.topClinics || []).map((c) => (
                      <tr key={c.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-2.5 px-5 font-medium text-[#26332E]">{c.fantasyName}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#68756F]">{c.unitsCount}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#68756F]">{c.professionalsCount}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#134E52]">{c.usersCount}</td>
                        <td className="py-2.5 px-5 text-right tabular-nums text-[#68756F]">{c.patientsCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Governance & Security Events */}
            <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3EAE6] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#388D72]" />
                <div>
                  <h3 className="text-sm font-semibold text-[#26332E]">Eventos recentes de governança</h3>
                  <p className="text-xs text-[#68756F]">Últimas ações administrativas, ativações e senhas.</p>
                </div>
              </div>
              <div className="divide-y divide-[#EEF3F0] max-h-80 overflow-y-auto">
                {(stats?.recentSecurityEvents || []).length === 0 ? (
                  <p className="p-5 text-xs text-[#68756F]">Sem eventos registrados ainda.</p>
                ) : (
                  (stats?.recentSecurityEvents || []).map((ev) => (
                    <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#26332E] truncate">
                          {ACTION_LABELS[ev.action] || ev.action}
                        </p>
                        <p className="text-[#68756F] truncate">
                          {ev.clinicName || 'Plataforma'} · {ev.actorName || 'Sistema'}
                        </p>
                      </div>
                      <span className="text-[11px] text-[#68756F] tabular-nums shrink-0">
                        {formatDateTimeShort(ev.createdAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Clinic Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Nova Clínica"
        subtitle="Cria um novo tenant com unidade matriz e gestor inicial."
        maxWidth="lg"
      >
        <form onSubmit={handleCreateClinic} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Nome fantasia" required>
              <input
                type="text"
                required
                value={form.fantasyName}
                onChange={(e) => setForm({ ...form, fantasyName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Razão social" required>
              <input
                type="text"
                required
                value={form.corporateName}
                onChange={(e) => setForm({ ...form, corporateName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="CNPJ" required>
              <input
                type="text"
                required
                value={form.cnpj}
                onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                className={`${inputClassName} font-mono`}
                placeholder="00.000.000/0001-00"
              />
            </FormField>
            <FormField label="Telefone" required>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="E-mail institucional" required>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Endereço completo" required>
              <input
                type="text"
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Site (opcional)">
              <input
                type="url"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className={inputClassName}
                placeholder="https://..."
              />
            </FormField>
            <FormField label="Status inicial">
              <select
                value={form.subscriptionStatus}
                onChange={(e) => setForm({ ...form, subscriptionStatus: e.target.value })}
                className={inputClassName}
              >
                {Object.values(SubscriptionStatus).map((st) => (
                  <option key={st} value={st}>
                    {SUBSCRIPTION_LABELS[st] || st}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <ImageUploadField
              label="Logo da Clínica"
              value={form.logoUrl}
              onChange={(next) => setForm({ ...form, logoUrl: next })}
              hint="Opcional · PNG, JPG ou WEBP"
            />
            <FormField label="Slogan da Clínica" hint="Exibido quando sem logo">
              <input
                type="text"
                value={form.slogan}
                onChange={(e) => setForm({ ...form, slogan: e.target.value })}
                className={inputClassName}
                placeholder="Ex: Cuidando da sua saúde integral"
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EEF3F0]">
            <FormField label="Nome do Gestor Inicial" hint="Opcional · senha inicial Conecta@2026">
              <input
                type="text"
                value={form.managerName}
                onChange={(e) => setForm({ ...form, managerName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="E-mail do Gestor Inicial">
              <input
                type="email"
                value={form.managerEmail}
                onChange={(e) => setForm({ ...form, managerEmail: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          {/* Plano & Cobrança no cadastro */}
          <div className="space-y-3 pt-3 border-t border-[#EEF3F0]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#134E52]">Plano e Cobrança (Gestor Financeiro)</p>
              {form.planId && (
                <span className="text-xs font-bold text-[#134E52] tabular-nums">
                  {formatMoneyBRL(
                    previewPlanPriceCents(
                      billingPlans.find((p) => p.id === form.planId) ?? null,
                      form
                    )
                  )}
                  /{form.billingCycle === 'ANNUAL' ? 'ano' : 'mês'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <FormField label="Versão do plano">
                  <select
                    value={form.planId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const chosen = billingPlans.find((p) => p.id === nextId);
                      setForm({
                        ...form,
                        planId: nextId,
                        graceDays: chosen ? chosen.graceDays : form.graceDays,
                        trialDays: chosen?.trialDays ?? form.trialDays,
                      });
                    }}
                    className={inputClassName}
                  >
                <option value="">Definir depois</option>
                {billingPlans
                  .filter((p) => p.isActive && p.isCurrentVersion)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (v{p.version}) · Base {formatMoneyBRL(p.basePriceCents)}
                      {p.pricePerSpecialtyCents > 0 ? ` + ${formatMoneyBRL(p.pricePerSpecialtyCents)}/espec.` : ''}
                    </option>
                  ))}
                  </select>
                </FormField>
              </div>
              <FormField label="Ciclo">
                <select
                  value={form.billingCycle}
                  onChange={(e) =>
                    setForm({ ...form, billingCycle: e.target.value as 'MONTHLY' | 'ANNUAL' })
                  }
                  className={inputClassName}
                >
                  <option value="MONTHLY">Mensal</option>
                  <option value="ANNUAL">
                    Anual (-{billingPlans.find((p) => p.id === form.planId)?.annualDiscountPercent ?? 15}%)
                  </option>
                </select>
              </FormField>
            </div>
            {form.planId && form.subscriptionStatus === 'TRIAL' && (
              <div className="flex items-center gap-2 text-xs text-[#9A6314] bg-[#FFF5E6] border border-[#E0A84B]/30 rounded-xl px-3 py-2">
                <span>Trial gratuito de</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={form.trialDays}
                  onChange={(e) => setForm({ ...form, trialDays: Number(e.target.value) })}
                  className="w-16 h-7 px-2 text-xs bg-white border border-[#DCE5E0] rounded-lg text-[#26332E]"
                />
                <span>dias sem cobrança imediata.</span>
              </div>
            )}
            {form.planId && (() => {
              const selectedPlan = billingPlans.find((p) => p.id === form.planId);
              if (!selectedPlan) return null;
              return (
                <div className="space-y-2.5 bg-[#F8FAF9] border border-[#EEF3F0] rounded-xl p-3">
                  {!selectedPlan.includesAllSpecialties && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-[#26332E]">
                        Especialidades contratadas ({form.selectedSpecialties.length})
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {specialtyCatalog.map((spec) => (
                          <label key={spec} className="inline-flex items-center gap-1.5 text-[11px] text-[#26332E] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.selectedSpecialties.includes(spec)}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...form.selectedSpecialties, spec]
                                  : form.selectedSpecialties.filter((s) => s !== spec);
                                setForm({ ...form, selectedSpecialties: next });
                              }}
                            />
                            <span>{spec}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <FormField label="Unidades">
                      <input
                        type="number"
                        min={1}
                        value={form.contractedUnitsCount}
                        onChange={(e) => setForm({ ...form, contractedUnitsCount: Number(e.target.value) })}
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField label="Desconto (R$)">
                      <input
                        type="text"
                        value={form.discountReais}
                        onChange={(e) => setForm({ ...form, discountReais: e.target.value })}
                        className={`${inputClassName} font-mono`}
                      />
                    </FormField>
                    <FormField label="Dia venc.">
                      <input
                        type="number"
                        min={1}
                        max={28}
                        value={form.dueDay}
                        onChange={(e) => setForm({ ...form, dueDay: Number(e.target.value) })}
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField label="Carência (d)">
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={form.graceDays}
                        onChange={(e) => setForm({ ...form, graceDays: Number(e.target.value) })}
                        className={inputClassName}
                      />
                    </FormField>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#26332E]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.autoSuspendEnabled}
                        onChange={(e) => setForm({ ...form, autoSuspendEnabled: e.target.checked })}
                      />
                      <span>Suspensão automática sem pagamento</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.generateInitialInvoice}
                        onChange={(e) => setForm({ ...form, generateInitialInvoice: e.target.checked })}
                      />
                      <span>Gerar 1ª cobrança agora</span>
                    </label>
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Criar clínica</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Clinic Modal */}
      <Modal
        open={Boolean(editClinicId)}
        onClose={() => setEditClinicId(null)}
        title={`Gerenciar clínica · ${editForm.fantasyName}`}
        subtitle="Edite dados cadastrais, identidade visual, assinatura e gestores da clínica."
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-[#EEF3F0] pb-2">
            <button
              type="button"
              onClick={() => setEditTab('data')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                editTab === 'data' ? 'bg-[#E8F3EE] text-[#134E52]' : 'text-[#68756F] hover:text-[#134E52]'
              }`}
            >
              Dados & Identidade
            </button>
            <button
              type="button"
              onClick={() => setEditTab('managers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                editTab === 'managers' ? 'bg-[#E8F3EE] text-[#134E52]' : 'text-[#68756F] hover:text-[#134E52]'
              }`}
            >
              Gestores & Unidades ({editDetail?.managers.length ?? 0})
            </button>
          </div>

          {editTab === 'data' ? (
            <form onSubmit={handleSaveEditClinic} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Nome fantasia" required>
                  <input
                    type="text"
                    required
                    value={editForm.fantasyName}
                    onChange={(e) => setEditForm({ ...editForm, fantasyName: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
                <FormField label="Razão social" required>
                  <input
                    type="text"
                    required
                    value={editForm.corporateName}
                    onChange={(e) => setEditForm({ ...editForm, corporateName: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <FormField label="CNPJ" required>
                  <input
                    type="text"
                    required
                    value={editForm.cnpj}
                    onChange={(e) => setEditForm({ ...editForm, cnpj: e.target.value })}
                    className={`${inputClassName} font-mono`}
                  />
                </FormField>
                <FormField label="Telefone" required>
                  <input
                    type="text"
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
                <FormField label="E-mail institucional" required>
                  <input
                    type="email"
                    required
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Endereço completo" required>
                  <input
                    type="text"
                    required
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
                <FormField label="Website">
                  <input
                    type="url"
                    value={editForm.website}
                    onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                    className={inputClassName}
                    placeholder="https://..."
                  />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <FormField label="Status da assinatura">
                  <select
                    value={editForm.subscriptionStatus}
                    onChange={(e) => setEditForm({ ...editForm, subscriptionStatus: e.target.value })}
                    className={inputClassName}
                  >
                    {Object.values(SubscriptionStatus).map((st) => (
                      <option key={st} value={st}>
                        {SUBSCRIPTION_LABELS[st] || st}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Fuso horário">
                  <select
                    value={editForm.timezone}
                    onChange={(e) => setEditForm({ ...editForm, timezone: e.target.value })}
                    className={inputClassName}
                  >
                    <option value="America/Sao_Paulo">America/Sao_Paulo</option>
                    <option value="America/Fortaleza">America/Fortaleza</option>
                    <option value="America/Manaus">America/Manaus</option>
                    <option value="America/Belem">America/Belem</option>
                    <option value="America/Cuiaba">America/Cuiaba</option>
                    <option value="America/Recife">America/Recife</option>
                  </select>
                </FormField>
                <FormField label="Cores da marca">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Cor primária"
                      value={editForm.primaryColor}
                      onChange={(e) => setEditForm({ ...editForm, primaryColor: e.target.value })}
                      className="h-9 w-12 rounded-lg border border-[#DCE5E0] cursor-pointer"
                    />
                    <input
                      type="color"
                      aria-label="Cor de destaque"
                      value={editForm.accentColor}
                      onChange={(e) => setEditForm({ ...editForm, accentColor: e.target.value })}
                      className="h-9 w-12 rounded-lg border border-[#DCE5E0] cursor-pointer"
                    />
                  </div>
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <ImageUploadField
                  label="Logo da Clínica"
                  value={editForm.logoUrl}
                  onChange={(next) => setEditForm({ ...editForm, logoUrl: next })}
                  hint="PNG, JPG ou WEBP"
                />
                <FormField label="Slogan">
                  <input
                    type="text"
                    value={editForm.slogan}
                    onChange={(e) => setEditForm({ ...editForm, slogan: e.target.value })}
                    className={inputClassName}
                  />
                </FormField>
              </div>
              {/* Plano & Cobrança na edição */}
              <div className="space-y-3 pt-3 border-t border-[#EEF3F0]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#134E52]">Plano e Cobrança (Gestor Financeiro)</p>
                  {editForm.planId && (
                    <span className="text-xs font-bold text-[#134E52] tabular-nums">
                      {formatMoneyBRL(
                        previewPlanPriceCents(
                          billingPlans.find((p) => p.id === editForm.planId) ?? null,
                          editForm
                        )
                      )}
                      /{editForm.billingCycle === 'ANNUAL' ? 'ano' : 'mês'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <FormField label="Versão do plano">
                      <select
                        value={editForm.planId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const chosen = billingPlans.find((p) => p.id === nextId);
                          setEditForm({
                            ...editForm,
                            planId: nextId,
                            graceDays: chosen ? chosen.graceDays : editForm.graceDays,
                            trialDays: chosen?.trialDays ?? editForm.trialDays,
                          });
                        }}
                        className={inputClassName}
                      >
                    <option value="">Sem plano atribuído</option>
                    {billingPlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (v{p.version}) · Base {formatMoneyBRL(p.basePriceCents)}
                        {!p.isCurrentVersion ? ' [Versão anterior]' : ''}
                      </option>
                    ))}
                      </select>
                    </FormField>
                  </div>
                  <FormField label="Ciclo">
                    <select
                      value={editForm.billingCycle}
                      onChange={(e) =>
                        setEditForm({ ...editForm, billingCycle: e.target.value as 'MONTHLY' | 'ANNUAL' })
                      }
                      className={inputClassName}
                    >
                      <option value="MONTHLY">Mensal</option>
                      <option value="ANNUAL">
                        Anual (-{billingPlans.find((p) => p.id === editForm.planId)?.annualDiscountPercent ?? 15}%)
                      </option>
                    </select>
                  </FormField>
                </div>
                {editForm.planId && editForm.subscriptionStatus === 'TRIAL' && (
                  <div className="flex items-center gap-2 text-xs text-[#9A6314] bg-[#FFF5E6] border border-[#E0A84B]/30 rounded-xl px-3 py-2">
                    <span>Trial gratuito de</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={editForm.trialDays}
                      onChange={(e) => setEditForm({ ...editForm, trialDays: Number(e.target.value) })}
                      className="w-16 h-7 px-2 text-xs bg-white border border-[#DCE5E0] rounded-lg text-[#26332E]"
                    />
                    <span>dias sem cobrança imediata.</span>
                  </div>
                )}
                {editForm.planId && (() => {
                  const selectedPlan = billingPlans.find((p) => p.id === editForm.planId);
                  if (!selectedPlan) return null;
                  return (
                    <div className="space-y-2.5 bg-[#F8FAF9] border border-[#EEF3F0] rounded-xl p-3">
                      {!selectedPlan.includesAllSpecialties && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium text-[#26332E]">
                            Especialidades contratadas ({editForm.selectedSpecialties.length})
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {specialtyCatalog.map((spec) => (
                              <label key={spec} className="inline-flex items-center gap-1.5 text-[11px] text-[#26332E] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editForm.selectedSpecialties.includes(spec)}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? [...editForm.selectedSpecialties, spec]
                                      : editForm.selectedSpecialties.filter((s) => s !== spec);
                                    setEditForm({ ...editForm, selectedSpecialties: next });
                                  }}
                                />
                                <span>{spec}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <FormField label="Unidades">
                          <input
                            type="number"
                            min={1}
                            value={editForm.contractedUnitsCount}
                            onChange={(e) => setEditForm({ ...editForm, contractedUnitsCount: Number(e.target.value) })}
                            className={inputClassName}
                          />
                        </FormField>
                        <FormField label="Desconto (R$)">
                          <input
                            type="text"
                            value={editForm.discountReais}
                            onChange={(e) => setEditForm({ ...editForm, discountReais: e.target.value })}
                            className={`${inputClassName} font-mono`}
                          />
                        </FormField>
                        <FormField label="Dia venc.">
                          <input
                            type="number"
                            min={1}
                            max={28}
                            value={editForm.dueDay}
                            onChange={(e) => setEditForm({ ...editForm, dueDay: Number(e.target.value) })}
                            className={inputClassName}
                          />
                        </FormField>
                        <FormField label="Carência (d)">
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={editForm.graceDays}
                            onChange={(e) => setEditForm({ ...editForm, graceDays: Number(e.target.value) })}
                            className={inputClassName}
                          />
                        </FormField>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#26332E]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.autoSuspendEnabled}
                            onChange={(e) => setEditForm({ ...editForm, autoSuspendEnabled: e.target.checked })}
                          />
                          <span>Suspensão automática sem pagamento</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.generateInitialInvoice}
                            onChange={(e) => setEditForm({ ...editForm, generateInitialInvoice: e.target.checked })}
                          />
                          <span>Gerar cobrança da competência atual</span>
                        </label>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setEditClinicId(null)}>
                  Cancelar
                </Button>
                <Button type="submit">Salvar alterações</Button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {editLoading ? (
                <p className="text-xs text-[#68756F]">Carregando detalhes...</p>
              ) : (
                <>
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-[#26332E]">Gestores vinculados</h4>
                    {(editDetail?.managers || []).length === 0 ? (
                      <p className="text-xs text-[#68756F]">Nenhum gestor vinculado a esta clínica.</p>
                    ) : (
                      <div className="divide-y divide-[#EEF3F0] border border-[#E3EAE6] rounded-xl overflow-hidden">
                        {(editDetail?.managers || []).map((m) => (
                          <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                            <div>
                              <p className="font-semibold text-[#26332E]">{m.name}</p>
                              <p className="text-[#68756F]">{m.email}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusIndicator
                                tone={userStatusTone(m.status)}
                                label={USER_STATUS_LABELS[m.status] || m.status}
                              />
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleIssueResetToken(m.id, m.name, m.email)}
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Token</span>
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  editClinicId &&
                                  setEditManagerTarget({
                                    clinicId: editClinicId,
                                    userId: m.id,
                                    name: m.name,
                                    email: m.email,
                                    phone: m.phone || '',
                                    status: m.status,
                                  })
                                }
                                title="Editar gestor"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() =>
                                  editClinicId &&
                                  setDeleteManagerTarget({
                                    clinicId: editClinicId,
                                    userId: m.id,
                                    name: m.name,
                                    email: m.email,
                                  })
                                }
                                title="Excluir gestor"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir</span>
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <form onSubmit={handleAddManager} className="space-y-3 pt-3 border-t border-[#EEF3F0]">
                    <h4 className="text-xs font-semibold text-[#26332E]">Adicionar novo gestor</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Nome completo" required>
                        <input
                          type="text"
                          required
                          value={newManagerForm.name}
                          onChange={(e) => setNewManagerForm({ ...newManagerForm, name: e.target.value })}
                          className={inputClassName}
                        />
                      </FormField>
                      <FormField label="E-mail" required>
                        <input
                          type="email"
                          required
                          value={newManagerForm.email}
                          onChange={(e) => setNewManagerForm({ ...newManagerForm, email: e.target.value })}
                          className={inputClassName}
                        />
                      </FormField>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Telefone (opcional)">
                        <input
                          type="text"
                          value={newManagerForm.phone}
                          onChange={(e) => setNewManagerForm({ ...newManagerForm, phone: e.target.value })}
                          className={inputClassName}
                        />
                      </FormField>
                      <FormField label="Senha inicial (opcional)" hint="Vazio gera senha forte automaticamente">
                        <input
                          type="text"
                          value={newManagerForm.initialPassword}
                          onChange={(e) => setNewManagerForm({ ...newManagerForm, initialPassword: e.target.value })}
                          className={inputClassName}
                          placeholder="Mínimo 8 caracteres"
                        />
                      </FormField>
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm">
                        <UserPlus className="w-4 h-4" />
                        <span>Adicionar gestor</span>
                      </Button>
                    </div>
                  </form>

                  <div className="space-y-2 pt-3 border-t border-[#EEF3F0]">
                    <h4 className="text-xs font-semibold text-[#26332E]">
                      Unidades ({editDetail?.units.length ?? 0})
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(editDetail?.units || []).map((u) => (
                        <div key={u.id} className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-xs">
                          <p className="font-semibold text-[#26332E]">{u.name}</p>
                          <p className="text-[#68756F]">{u.address}</p>
                          <p className="text-[#68756F]">{u.phone}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Temporary Password Modal */}
      <Modal
        open={Boolean(tempPasswordTarget)}
        onClose={() => setTempPasswordTarget(null)}
        title="Redefinir senha do usuário"
        subtitle={
          tempPasswordTarget
            ? `${tempPasswordTarget.name} (${tempPasswordTarget.email}) — sessões ativas serão encerradas.`
            : ''
        }
        maxWidth="sm"
      >
        <form onSubmit={handleConfirmTempPassword} className="space-y-4">
          <FormField
            label="Nova senha temporária (opcional)"
            hint="Deixe em branco para gerar automaticamente uma senha forte e aleatória."
          >
            <input
              type="text"
              value={manualPassword}
              onChange={(e) => setManualPassword(e.target.value)}
              className={inputClassName}
              placeholder="Mínimo 8 caracteres ou vazio para gerar"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setTempPasswordTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit">Aplicar senha</Button>
          </div>
        </form>
      </Modal>

      {/* One-time Credential Display Modal */}
      <Modal
        open={Boolean(credentialModal)}
        onClose={() => setCredentialModal(null)}
        title={credentialModal?.title || ''}
        subtitle={credentialModal?.subtitle || ''}
        maxWidth="sm"
      >
        {credentialModal && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#F3F7F5] border border-[#DCE5E0]">
              <p className="text-[11px] font-medium text-[#68756F] mb-1">{credentialModal.label}</p>
              <div className="flex items-center justify-between gap-2">
                <code className="text-sm font-mono font-semibold text-[#134E52] break-all">
                  {credentialModal.value}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleCopy(credentialModal.value, credentialModal.label)}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </Button>
              </div>
            </div>
            {credentialModal.extra && <p className="text-xs text-[#68756F]">{credentialModal.extra}</p>}
            <div className="flex justify-end">
              <Button type="button" onClick={() => setCredentialModal(null)}>
                Concluir
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reject Registration Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Rejeitar autocadastro"
        subtitle={rejectTarget ? `${rejectTarget.fullName} · ${rejectTarget.clinicName}` : ''}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <FormField label="Motivo / observação (opcional)">
            <textarea
              rows={3}
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              className={inputClassName}
              placeholder="Informe brevemente o motivo da recusa..."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => rejectTarget && handleReviewRegistration(rejectTarget, 'REJECT', rejectNotes)}
            >
              Confirmar rejeição
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Clinic Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Excluir clínica"
        subtitle={deleteTarget ? `${deleteTarget.fantasyName} · CNPJ ${deleteTarget.cnpj}` : ''}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#26332E] leading-relaxed">
            Esta ação é <strong>permanente</strong> e removerá a clínica, suas unidades, usuários vinculados e todos os dados isolados deste ambiente. Deseja realmente excluir?
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancelar
            </Button>
            <Button type="button" variant="danger" onClick={handleDeleteClinic} disabled={deleting}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'Excluindo...' : 'Excluir clínica'}</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Clinic Manager Modal */}
      <Modal
        open={Boolean(editManagerTarget)}
        onClose={() => !savingManager && setEditManagerTarget(null)}
        title="Editar gestor"
        subtitle={editManagerTarget ? editManagerTarget.email : ''}
        maxWidth="sm"
      >
        {editManagerTarget && (
          <form onSubmit={handleSaveManager} className="space-y-4">
            <FormField label="Nome completo" required>
              <input
                type="text"
                required
                minLength={3}
                value={editManagerTarget.name}
                onChange={(e) => setEditManagerTarget({ ...editManagerTarget, name: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="E-mail" required>
              <input
                type="email"
                required
                value={editManagerTarget.email}
                onChange={(e) => setEditManagerTarget({ ...editManagerTarget, email: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Telefone (opcional)">
                <input
                  type="text"
                  value={editManagerTarget.phone}
                  onChange={(e) => setEditManagerTarget({ ...editManagerTarget, phone: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Status">
                <select
                  value={editManagerTarget.status}
                  onChange={(e) => setEditManagerTarget({ ...editManagerTarget, status: e.target.value })}
                  className={inputClassName}
                >
                  <option value="ACTIVE">Ativo</option>
                  <option value="SUSPENDED">Suspenso</option>
                  <option value="PENDING_APPROVAL">Pendente</option>
                </select>
              </FormField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditManagerTarget(null)}
                disabled={savingManager}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingManager}>
                {savingManager ? 'Salvando...' : 'Salvar alterações'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Clinic Manager Confirmation Modal */}
      <Modal
        open={Boolean(deleteManagerTarget)}
        onClose={() => !deletingManager && setDeleteManagerTarget(null)}
        title="Excluir gestor"
        subtitle={
          deleteManagerTarget ? `${deleteManagerTarget.name} · ${deleteManagerTarget.email}` : ''
        }
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#26332E] leading-relaxed">
            Se este usuário possuir apenas o perfil de <strong>Gestor da Clínica</strong>, a conta será excluída permanentemente. Caso possua outros papéis na clínica, apenas o papel de gestor será removido.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteManagerTarget(null)}
              disabled={deletingManager}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteManager}
              disabled={deletingManager}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deletingManager ? 'Excluindo...' : 'Excluir gestor'}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
