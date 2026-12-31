import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Globe,
  MapPin,
  MessageSquare,
  Palette,
  Pencil,
  Plus,
  Power,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  BRAZILIAN_UFS,
  CouncilType,
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  ROLE_LABELS,
  selfRegisterSchema,
  UserRole,
  validateCouncilRegistration,
  type Clinic,
  type ClinicNotificationChannelConfigDTO,
  type ClinicUnit,
  type NotificationDispatchDTO,
  type SelfRegistrationItem,
} from '@conectaclin/shared';
import { Button, ConfirmDialog, EmptyState, FormField, inputClassName, Modal, selectClassName, StatusIndicator } from '@conectaclin/ui';
import { ImageUploadField } from '../components/ImageUploadField.tsx';

export type ManagerSection =
  | 'dashboard'
  | 'clinic-profile'
  | 'clinic-general'
  | 'clinic-identity'
  | 'clinic-config'
  | 'clinic-rules'
  | 'user-roles'
  | 'clinic-units'
  | 'clinic-specialties'
  | 'professionals'
  | 'register-professional'
  | 'approvals'
  | 'users';

interface ManagerProps {
  section: ManagerSection;
  activeRole: UserRole;
  onNavigate: (tab: string) => void;
  onClinicUpdated?: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

interface UnitFormState {
  id: string | null;
  name: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  instagram: string;
  facebook: string;
  linkedin: string;
  whatsapp: string;
  active: boolean;
}

const EMPTY_UNIT_FORM: UnitFormState = {
  id: null,
  name: '',
  corporateName: '',
  cnpj: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  instagram: '',
  facebook: '',
  linkedin: '',
  whatsapp: '',
  active: true,
};

export function ManagerAndApprovalsView({
  section,
  activeRole,
  onNavigate,
  onClinicUpdated,
  onToast,
}: ManagerProps) {
  const [metrics, setMetrics] = useState<Record<string, any>>({});
  const [registrations, setRegistrations] = useState<SelfRegistrationItem[]>([]);
  const [regFilter, setRegFilter] = useState<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | ''>('PENDING_APPROVAL');
  const [overview, setOverview] = useState<{
    clinic: Clinic;
    units: ClinicUnit[];
    rooms: Array<{ id: string; unitId: string; name: string; resource: string }>;
    specialties: Array<{ id: string; name: string; councilType?: string | null; active?: boolean | number }>;
    services: Array<{ id: string; specialtyName: string; name: string; durationMinutes: number; priceCents: number }>;
  } | null>(null);
  const [users, setUsers] = useState<
    Array<{
      id: string;
      name: string;
      email: string;
      status: string;
      roles: string[];
      mfaEnabled: boolean;
      professional?: {
        id: string;
        specialty: string;
        councilType: string;
        councilNumber: string;
        councilUf: string;
        verificationStatus: string;
        verificationEvidence?: string | null;
        active: boolean;
      } | null;
    }>
  >([]);
  const [professionals, setProfessionals] = useState<
    Array<{
      id: string;
      userId?: string;
      fullName: string;
      specialty: string;
      councilType: string;
      councilNumber: string;
      councilUf: string;
      verificationStatus: string;
      verificationEvidence?: string | null;
      email?: string;
      phone?: string | null;
      active?: boolean;
    }>
  >([]);
  const [profSearch, setProfSearch] = useState('');

  // Edit / Delete Professional modal state
  const [editProfTarget, setEditProfTarget] = useState<(typeof professionals)[number] | null>(null);
  const [editProfForm, setEditProfForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    specialty: '',
    councilType: CouncilType.CRP as string,
    councilNumber: '',
    councilUf: 'SP',
    councilIrregularAcknowledged: false,
    councilIrregularNotes: '',
    active: true,
  });
  const [savingEditProf, setSavingEditProf] = useState(false);
  const [editProfError, setEditProfError] = useState<string | null>(null);
  const [deleteProfTarget, setDeleteProfTarget] = useState<(typeof professionals)[number] | null>(null);
  const [deletingProf, setDeletingProf] = useState(false);

  // Review modal state
  const [reviewTarget, setReviewTarget] = useState<SelfRegistrationItem | null>(null);
  const [councilChecked, setCouncilChecked] = useState(false);
  const [verificationEvidence, setVerificationEvidence] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Quick creation modals
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    roles: [UserRole.RECEPTION] as string[],
    specialty: '',
    councilType: 'CRP',
    councilNumber: '',
    councilUf: 'SP',
    councilIrregularAcknowledged: false,
    councilIrregularNotes: '',
  });

  // Edit user roles modal
  const [editRolesTarget, setEditRolesTarget] = useState<(typeof users)[number] | null>(null);
  const [editRolesForm, setEditRolesForm] = useState({
    roles: [] as string[],
    specialty: '',
    councilType: 'CRP',
    councilNumber: '',
    councilUf: 'SP',
    councilIrregularAcknowledged: false,
    councilIrregularNotes: '',
  });
  const [editRolesError, setEditRolesError] = useState<string | null>(null);
  const [savingRoles, setSavingRoles] = useState(false);

  // Register Professional form
  const [profForm, setProfForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    specialty: '',
    councilType: CouncilType.CRP as string,
    councilNumber: '',
    councilUf: 'SP',
    councilIrregularAcknowledged: false,
    councilIrregularNotes: '',
  });
  const [profSubmitting, setProfSubmitting] = useState(false);
  const [profError, setProfError] = useState<string | null>(null);
  const [profFieldErrors, setProfFieldErrors] = useState<Record<string, string[]>>({});

  // Unit create / edit modal
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [unitForm, setUnitForm] = useState<UnitFormState>(EMPTY_UNIT_FORM);
  const [savingUnit, setSavingUnit] = useState(false);

  // Room modal
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ unitId: '', name: '', resource: '' });

  // Specialty create / edit modal
  const [specialtyModalOpen, setSpecialtyModalOpen] = useState(false);
  const [specialtyForm, setSpecialtyForm] = useState<{
    id: string | null;
    name: string;
    councilType: string;
    active: boolean;
    applyToProfForm: boolean;
  }>({
    id: null,
    name: '',
    councilType: CouncilType.CRP,
    active: true,
    applyToProfForm: false,
  });
  const [savingSpecialty, setSavingSpecialty] = useState(false);

  const openNewSpecialtyModal = (applyToProfForm = false) => {
    setSpecialtyForm({
      id: null,
      name: '',
      councilType: CouncilType.CRP,
      active: true,
      applyToProfForm,
    });
    setSpecialtyModalOpen(true);
  };

  const openEditSpecialtyModal = (spec: { id: string; name: string; councilType?: string | null; active?: boolean | number }) => {
    setSpecialtyForm({
      id: spec.id,
      name: spec.name,
      councilType: spec.councilType || CouncilType.OUTRO,
      active: spec.active === undefined ? true : Boolean(spec.active),
      applyToProfForm: false,
    });
    setSpecialtyModalOpen(true);
  };

  const handleSaveSpecialty = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = specialtyForm.name.trim();
    if (trimmedName.length < 2) {
      onToast('Informe o nome da especialização.', 'error');
      return;
    }
    setSavingSpecialty(true);
    try {
      if (specialtyForm.id) {
        await api.patch(`/api/v1/clinic/specialties/${specialtyForm.id}`, {
          name: trimmedName,
          councilType: specialtyForm.councilType,
          active: specialtyForm.active,
        });
        onToast('Especialização atualizada.');
      } else {
        const created = await api.post<{ id: string; name: string; councilType: string }>(
          '/api/v1/clinic/specialties',
          {
            name: trimmedName,
            councilType: specialtyForm.councilType,
          }
        );
        onToast('Especialização cadastrada.');
        if (specialtyForm.applyToProfForm) {
          setProfForm((prev) => ({
            ...prev,
            specialty: created.name || trimmedName,
            councilType: created.councilType || specialtyForm.councilType,
          }));
          clearProfFieldError('specialty');
          clearProfFieldError('councilType');
        }
      }
      setSpecialtyModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar especialização.', 'error');
    } finally {
      setSavingSpecialty(false);
    }
  };

  const handleToggleSpecialtyActive = async (spec: {
    id: string;
    name: string;
    councilType?: string | null;
    active?: boolean | number;
  }) => {
    const nextActive = !(spec.active === undefined ? true : Boolean(spec.active));
    try {
      await api.patch(`/api/v1/clinic/specialties/${spec.id}`, { active: nextActive });
      onToast(nextActive ? 'Especialização ativada.' : 'Especialização desativada.');
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar status da especialização.', 'error');
    }
  };

  const specialtyModal = (
    <Modal
      open={specialtyModalOpen}
      onClose={() => setSpecialtyModalOpen(false)}
      title={specialtyForm.id ? 'Editar Especialização' : 'Nova Especialização'}
      subtitle="Defina o nome da especialização oferecida pela clínica e o tipo de registro profissional."
      maxWidth="sm"
    >
      <form onSubmit={handleSaveSpecialty} className="space-y-4">
        <FormField label="Nome da especialização" required>
          <input
            type="text"
            required
            value={specialtyForm.name}
            onChange={(e) => setSpecialtyForm((prev) => ({ ...prev, name: e.target.value }))}
            className={inputClassName}
            placeholder="Ex: Psicologia, Cardiologia, Nutrição..."
          />
        </FormField>
        <FormField label="Tipo de registro profissional (conselho)" required>
          <select
            value={specialtyForm.councilType}
            onChange={(e) => setSpecialtyForm((prev) => ({ ...prev, councilType: e.target.value }))}
            className={selectClassName}
          >
            {Object.values(CouncilType).map((ct) => (
              <option key={ct} value={ct}>
                {ct}
              </option>
            ))}
          </select>
        </FormField>
        {specialtyForm.id && (
          <label className="flex items-center gap-2 text-xs font-medium text-[#26332E] cursor-pointer">
            <input
              type="checkbox"
              checked={specialtyForm.active}
              onChange={(e) => setSpecialtyForm((prev) => ({ ...prev, active: e.target.checked }))}
            />
            <span>Especialização ativa para novos cadastros</span>
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => setSpecialtyModalOpen(false)}>
            Cancelar
          </Button>
          <Button type="submit" loading={savingSpecialty}>
            {specialtyForm.id ? 'Salvar alterações' : 'Cadastrar especialização'}
          </Button>
        </div>
      </form>
    </Modal>
  );

  // Dados Gerais form
  const [generalForm, setGeneralForm] = useState({
    fantasyName: '',
    corporateName: '',
    cnpj: '',
    address: '',
    phone: '',
    email: '',
    website: '',
    instagram: '',
    facebook: '',
    linkedin: '',
    whatsapp: '',
    timezone: 'America/Sao_Paulo',
  });

  // Identidade form
  const [identityForm, setIdentityForm] = useState({
    logoUrl: null as string | null,
    slogan: '',
    primaryColor: '#134E52',
    accentColor: '#388D72',
  });

  // Configurações form
  const [settingsForm, setSettingsForm] = useState({
    fantasyName: '',
    timezone: 'America/Sao_Paulo',
    cancellationPolicyHours: 24,
    noShowFeePercent: 50,
    receptionCanApprove: true,
    receptionMaxMinutes: 60,
    managerMaxMinutes: 240,
    voiceAudioRetentionHours: 24,
  });

  // Parte 5: Canais de notificação, lembretes & backup verificável
  const [notifChannels, setNotifChannels] = useState<ClinicNotificationChannelConfigDTO | null>(null);
  const [notifDispatches, setNotifDispatches] = useState<NotificationDispatchDTO[]>([]);
  const [channelSaving, setChannelSaving] = useState(false);
  const [dispatchingReminders, setDispatchingReminders] = useState(false);
  const [lastBackupSnapshot, setLastBackupSnapshot] = useState<{
    exportedAtUtc: string;
    checksumSha256: string;
    counts: Record<string, number>;
    verified?: boolean;
    raw?: Record<string, unknown>;
  } | null>(null);
  const [backupLoading, setBackupLoading] = useState(false);

  const loadAll = async () => {
    try {
      const effectiveRegStatus = section === 'dashboard' ? 'PENDING_APPROVAL' : regFilter;
      const [dashRes, ovRes, regRes] = await Promise.all([
        api.get<{ metrics: Record<string, any> }>('/api/v1/dashboard'),
        api.get<typeof overview>('/api/v1/clinic/overview'),
        api.get<{ registrations: SelfRegistrationItem[] }>(
          `/api/v1/approvals/registrations${effectiveRegStatus ? `?status=${effectiveRegStatus}` : ''}`
        ),
      ]);
      setMetrics(dashRes.metrics);
      setOverview(ovRes);
      if (ovRes?.clinic) {
        const c = ovRes.clinic;
        setGeneralForm({
          fantasyName: c.fantasyName || '',
          corporateName: c.corporateName || '',
          cnpj: c.cnpj || '',
          address: c.address || '',
          phone: c.phone || '',
          email: c.email || '',
          website: c.website || '',
          instagram: c.socialLinks?.instagram || '',
          facebook: c.socialLinks?.facebook || '',
          linkedin: c.socialLinks?.linkedin || '',
          whatsapp: c.socialLinks?.whatsapp || '',
          timezone: c.timezone || 'America/Sao_Paulo',
        });
        setIdentityForm({
          logoUrl: c.logoUrl || null,
          slogan: c.slogan || '',
          primaryColor: c.primaryColor || '#134E52',
          accentColor: c.accentColor || '#388D72',
        });
        setSettingsForm({
          fantasyName: c.fantasyName,
          timezone: c.timezone,
          cancellationPolicyHours: c.settings.cancellationPolicyHours,
          noShowFeePercent: c.settings.noShowFeePercent,
          receptionCanApprove: c.settings.extraordinaryAccess.receptionCanApprove,
          receptionMaxMinutes: c.settings.extraordinaryAccess.receptionMaxMinutes,
          managerMaxMinutes: c.settings.extraordinaryAccess.managerMaxMinutes,
          voiceAudioRetentionHours: c.settings.voiceAudioRetentionHours ?? 24,
        });
      }
      setRegistrations(regRes.registrations);

      if (activeRole === UserRole.CLINIC_MANAGER) {
        const [uRes, pRes, chRes, dispRes] = await Promise.all([
          api.get<{ users: typeof users }>('/api/v1/users'),
          api.get<{ professionals: typeof professionals }>('/api/v1/professionals'),
          api.get<{ channels: ClinicNotificationChannelConfigDTO }>('/api/v1/notifications/channels'),
          api.get<{ dispatches: NotificationDispatchDTO[] }>('/api/v1/notifications/dispatches'),
        ]);
        setUsers(uRes.users);
        setProfessionals(pRes.professionals);
        setNotifChannels(chRes.channels);
        setNotifDispatches(dispRes.dispatches);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar dados da clínica.', 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [section, regFilter]);

  const openReviewModal = (item: SelfRegistrationItem) => {
    setReviewTarget(item);
    setCouncilChecked(false);
    setVerificationEvidence('');
    setReviewNotes('');
    setReviewError(null);
  };

  const handleReviewSubmit = async (decision: 'APPROVE' | 'REJECT') => {
    if (!reviewTarget) return;
    setReviewError(null);
    setReviewSubmitting(true);
    try {
      await api.post(`/api/v1/approvals/registrations/${reviewTarget.id}/review`, {
        decision,
        reviewNotes,
        verificationEvidence: reviewTarget.userType === 'PROFESSIONAL' ? verificationEvidence : undefined,
        councilCheckedManually: reviewTarget.userType === 'PROFESSIONAL' ? councilChecked : undefined,
      });
      onToast(decision === 'APPROVE' ? 'Cadastro aprovado com sucesso.' : 'Cadastro recusado.');
      setReviewTarget(null);
      setCouncilChecked(false);
      setVerificationEvidence('');
      setReviewNotes('');
      setReviewError(null);
      loadAll();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar revisão.';
      setReviewError(msg);
      onToast(msg, 'error');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/users', newUserForm);
      onToast('Usuário criado com papéis atribuídos.');
      setNewUserOpen(false);
      setNewUserForm({
        name: '',
        email: '',
        password: '',
        phone: '',
        roles: [UserRole.RECEPTION],
        specialty: '',
        councilType: 'CRP',
        councilNumber: '',
        councilUf: 'SP',
        councilIrregularAcknowledged: false,
        councilIrregularNotes: '',
      });
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar usuário.', 'error');
    }
  };

  const openEditProfessional = (p: (typeof professionals)[number]) => {
    setEditProfTarget(p);
    setEditProfError(null);
    setEditProfForm({
      fullName: p.fullName,
      email: p.email || '',
      phone: p.phone || '',
      specialty: p.specialty,
      councilType: p.councilType,
      councilNumber: p.councilNumber,
      councilUf: p.councilUf,
      councilIrregularAcknowledged: p.verificationStatus === 'IRREGULAR_ACKNOWLEDGED',
      councilIrregularNotes: '',
      active: p.active !== false,
    });
  };

  const handleSaveEditProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProfTarget) return;
    setEditProfError(null);
    const check = validateCouncilRegistration(
      editProfForm.councilType,
      editProfForm.councilNumber,
      editProfForm.councilUf
    );
    if (!check.valid && !editProfForm.councilIrregularAcknowledged) {
      setEditProfError(
        `${check.error} Caso o registro não esteja regular no conselho, marque a caixa de ciência abaixo para salvar com alerta.`
      );
      return;
    }
    setSavingEditProf(true);
    try {
      await api.patch(`/api/v1/professionals/${editProfTarget.id}`, {
        fullName: editProfForm.fullName.trim(),
        email: editProfForm.email.trim() || undefined,
        phone: editProfForm.phone.trim() || null,
        specialty: editProfForm.specialty.trim(),
        councilType: editProfForm.councilType,
        councilNumber: editProfForm.councilNumber.trim(),
        councilUf: editProfForm.councilUf.trim().toUpperCase(),
        councilIrregularAcknowledged: editProfForm.councilIrregularAcknowledged,
        councilIrregularNotes: editProfForm.councilIrregularNotes.trim() || null,
        active: editProfForm.active,
      });
      onToast('Profissional atualizado com sucesso.');
      setEditProfTarget(null);
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar profissional.';
      setEditProfError(msg);
      onToast(msg, 'error');
    } finally {
      setSavingEditProf(false);
    }
  };

  const handleToggleProfessionalStatus = async (p: (typeof professionals)[number]) => {
    const nextActive = !(p.active !== false);
    try {
      await api.patch(`/api/v1/professionals/${p.id}/status`, { active: nextActive });
      onToast(nextActive ? 'Profissional ativado com sucesso.' : 'Profissional desativado com sucesso.');
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar status do profissional.', 'error');
    }
  };

  const handleDeleteProfessional = async () => {
    if (!deleteProfTarget) return;
    setDeletingProf(true);
    try {
      await api.delete(`/api/v1/professionals/${deleteProfTarget.id}`);
      onToast('Profissional excluído com sucesso.');
      setDeleteProfTarget(null);
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao excluir profissional.', 'error');
    } finally {
      setDeletingProf(false);
    }
  };

  const PROF_FIELD_LABELS: Record<string, string> = {
    fullName: 'Nome completo',
    phone: 'Telefone / WhatsApp',
    email: 'E-mail',
    password: 'Senha',
    specialty: 'Especialidade',
    councilType: 'Conselho profissional',
    councilNumber: 'Número de registro',
    councilUf: 'UF',
  };

  const clearProfFieldError = (field: string) => {
    setProfFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleRegisterProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfError(null);
    setProfFieldErrors({});

    const parsed = selfRegisterSchema.safeParse({
      userType: 'PROFESSIONAL',
      tenantId: overview?.clinic.id || 'clinic',
      fullName: profForm.fullName,
      phone: profForm.phone,
      email: profForm.email,
      password: profForm.password,
      specialty: profForm.specialty,
      councilType: profForm.councilType,
      councilNumber: profForm.councilNumber,
      councilUf: profForm.councilUf,
    });

    if (!parsed.success) {
      setProfFieldErrors(parsed.error.flatten().fieldErrors as Record<string, string[]>);
      setProfError('Dados de cadastro inválidos.');
      return;
    }

    const councilCheck = validateCouncilRegistration(
      profForm.councilType,
      profForm.councilNumber,
      profForm.councilUf
    );
    if (!councilCheck.valid && !profForm.councilIrregularAcknowledged) {
      setProfFieldErrors({ councilNumber: [councilCheck.error || 'Registro profissional inválido.'] });
      setProfError(
        `${councilCheck.error} Se o registro ainda não estiver regular, marque a caixa de ciência para cadastrar com alerta.`
      );
      return;
    }

    setProfSubmitting(true);
    try {
      await api.post('/api/v1/users', {
        name: profForm.fullName.trim(),
        email: profForm.email.trim(),
        password: profForm.password,
        phone: profForm.phone.trim(),
        roles: [UserRole.PROFESSIONAL],
        specialty: profForm.specialty.trim(),
        councilType: profForm.councilType,
        councilNumber: profForm.councilNumber.trim(),
        councilUf: profForm.councilUf.trim().toUpperCase(),
        councilIrregularAcknowledged: profForm.councilIrregularAcknowledged,
        councilIrregularNotes: profForm.councilIrregularNotes.trim() || undefined,
      });
      onToast(
        profForm.councilIrregularAcknowledged
          ? 'Profissional cadastrado com alerta de regularização pendente.'
          : 'Profissional cadastrado e ativado com sucesso.'
      );
      setProfForm({
        fullName: '',
        phone: '',
        email: '',
        password: '',
        specialty: '',
        councilType: CouncilType.CRP,
        councilNumber: '',
        councilUf: 'SP',
        councilIrregularAcknowledged: false,
        councilIrregularNotes: '',
      });
      loadAll();
    } catch (err: unknown) {
      const apiErr = err as Error & { details?: Record<string, string[]> };
      if (apiErr.details && typeof apiErr.details === 'object') {
        const mapped: Record<string, string[]> = { ...apiErr.details };
        if (mapped.name && !mapped.fullName) {
          mapped.fullName = mapped.name;
          delete mapped.name;
        }
        setProfFieldErrors(mapped);
      }
      setProfError(err instanceof Error ? err.message : 'Erro ao cadastrar profissional.');
    } finally {
      setProfSubmitting(false);
    }
  };

  const handleToggleUserStatus = async (userId: string, currentStatus: string) => {
    try {
      const nextStatus = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
      await api.patch(`/api/v1/users/${userId}/status`, { status: nextStatus });
      onToast(`Usuário ${nextStatus === 'ACTIVE' ? 'reativado' : 'suspenso'} e sessões atualizadas.`);
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao alterar status.', 'error');
    }
  };

  const openEditRolesModal = (u: (typeof users)[number]) => {
    setEditRolesTarget(u);
    setEditRolesError(null);
    setEditRolesForm({
      roles: u.roles.length ? [...u.roles] : [UserRole.RECEPTION],
      specialty: u.professional?.specialty || '',
      councilType: u.professional?.councilType || 'CRP',
      councilNumber:
        u.professional?.councilNumber && u.professional.councilNumber.toLowerCase() !== 'pendente'
          ? u.professional.councilNumber
          : '',
      councilUf: u.professional?.councilUf || 'SP',
      councilIrregularAcknowledged: u.professional?.verificationStatus === 'IRREGULAR_ACKNOWLEDGED',
      councilIrregularNotes: '',
    });
  };

  const handleSaveUserRoles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRolesTarget) return;
    setEditRolesError(null);

    const wantsProf = editRolesForm.roles.includes(UserRole.PROFESSIONAL);
    if (wantsProf) {
      if (
        editRolesForm.specialty.trim().length < 2 ||
        editRolesForm.councilType.trim().length < 2 ||
        editRolesForm.councilNumber.trim().length < 3 ||
        editRolesForm.councilUf.trim().length !== 2
      ) {
        setEditRolesError(
          'Para adicionar ou manter a função de Profissional de Saúde, preencha obrigatoriamente especialidade, conselho, número de registro e UF.'
        );
        return;
      }
      const check = validateCouncilRegistration(
        editRolesForm.councilType,
        editRolesForm.councilNumber,
        editRolesForm.councilUf
      );
      if (!check.valid && !editRolesForm.councilIrregularAcknowledged) {
        setEditRolesError(
          `${check.error} Se o registro ainda não estiver regular no conselho, marque a caixa de ciência abaixo para salvar com alerta.`
        );
        return;
      }
    }

    setSavingRoles(true);
    try {
      await api.patch(`/api/v1/users/${editRolesTarget.id}/roles`, {
        roles: editRolesForm.roles,
        ...(wantsProf
          ? {
              specialty: editRolesForm.specialty.trim(),
              councilType: editRolesForm.councilType.trim(),
              councilNumber: editRolesForm.councilNumber.trim(),
              councilUf: editRolesForm.councilUf.trim().toUpperCase(),
              councilIrregularAcknowledged: editRolesForm.councilIrregularAcknowledged,
              councilIrregularNotes: editRolesForm.councilIrregularNotes.trim() || undefined,
            }
          : {}),
      });
      onToast(
        wantsProf && editRolesForm.councilIrregularAcknowledged
          ? 'Funções atualizadas. O cadastro profissional ficará com alerta até a regularização.'
          : 'Funções do usuário atualizadas com sucesso.'
      );
      setEditRolesTarget(null);
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar funções do usuário.';
      setEditRolesError(msg);
      onToast(msg, 'error');
    } finally {
      setSavingRoles(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch('/api/v1/clinic/settings', {
        fantasyName: generalForm.fantasyName,
        corporateName: generalForm.corporateName,
        cnpj: generalForm.cnpj,
        address: generalForm.address,
        phone: generalForm.phone,
        email: generalForm.email,
        website: generalForm.website,
        timezone: generalForm.timezone,
        socialLinks: {
          instagram: generalForm.instagram,
          facebook: generalForm.facebook,
          linkedin: generalForm.linkedin,
          whatsapp: generalForm.whatsapp,
        },
      });
      onToast('Dados gerais da clínica salvos com sucesso.');
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar dados gerais.', 'error');
    }
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.patch('/api/v1/clinic/settings', {
        logoUrl: identityForm.logoUrl,
        slogan: identityForm.slogan,
        primaryColor: identityForm.primaryColor,
        accentColor: identityForm.accentColor,
      });
      onToast('Identidade visual da clínica atualizada.');
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar identidade.', 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview) return;
    try {
      await api.patch('/api/v1/clinic/settings', {
        fantasyName: settingsForm.fantasyName,
        timezone: settingsForm.timezone,
        settings: {
          ...overview.clinic.settings,
          cancellationPolicyHours: Number(settingsForm.cancellationPolicyHours),
          noShowFeePercent: Number(settingsForm.noShowFeePercent),
          voiceAudioRetentionHours: Number(settingsForm.voiceAudioRetentionHours || 24),
          extraordinaryAccess: {
            ...overview.clinic.settings.extraordinaryAccess,
            receptionCanApprove: settingsForm.receptionCanApprove,
            receptionMaxMinutes: Number(settingsForm.receptionMaxMinutes),
            managerMaxMinutes: Number(settingsForm.managerMaxMinutes),
          },
        },
      });
      onToast('Políticas e configurações da clínica salvas.');
      await loadAll();
      onClinicUpdated?.();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar configurações.', 'error');
    }
  };

  const openNewUnitModal = () => {
    const c = overview?.clinic;
    setUnitForm({
      id: null,
      name: '',
      corporateName: c?.corporateName || '',
      cnpj: c?.cnpj || '',
      address: c?.address || '',
      phone: c?.phone || '',
      email: c?.email || '',
      website: c?.website || '',
      instagram: c?.socialLinks?.instagram || '',
      facebook: c?.socialLinks?.facebook || '',
      linkedin: c?.socialLinks?.linkedin || '',
      whatsapp: c?.socialLinks?.whatsapp || '',
      active: true,
    });
    setUnitModalOpen(true);
  };

  const openEditUnitModal = (unit: ClinicUnit) => {
    const c = overview?.clinic;
    setUnitForm({
      id: unit.id,
      name: unit.name,
      corporateName: unit.corporateName || c?.corporateName || '',
      cnpj: unit.cnpj || c?.cnpj || '',
      address: unit.address || c?.address || '',
      phone: unit.phone || c?.phone || '',
      email: unit.email || c?.email || '',
      website: unit.website ?? c?.website ?? '',
      instagram: unit.socialLinks?.instagram ?? c?.socialLinks?.instagram ?? '',
      facebook: unit.socialLinks?.facebook ?? c?.socialLinks?.facebook ?? '',
      linkedin: unit.socialLinks?.linkedin ?? c?.socialLinks?.linkedin ?? '',
      whatsapp: unit.socialLinks?.whatsapp ?? c?.socialLinks?.whatsapp ?? '',
      active: unit.active,
    });
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUnit(true);
    try {
      const payload = {
        name: unitForm.name,
        corporateName: unitForm.corporateName,
        cnpj: unitForm.cnpj,
        address: unitForm.address,
        phone: unitForm.phone,
        email: unitForm.email,
        website: unitForm.website,
        socialLinks: {
          instagram: unitForm.instagram,
          facebook: unitForm.facebook,
          linkedin: unitForm.linkedin,
          whatsapp: unitForm.whatsapp,
        },
        active: unitForm.active,
      };
      if (unitForm.id) {
        await api.patch(`/api/v1/clinic/units/${unitForm.id}`, payload);
        onToast('Unidade atualizada com sucesso.');
      } else {
        await api.post('/api/v1/clinic/units', payload);
        onToast('Unidade cadastrada com sucesso.');
      }
      setUnitModalOpen(false);
      setUnitForm(EMPTY_UNIT_FORM);
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar unidade.', 'error');
    } finally {
      setSavingUnit(false);
    }
  };

  const reviewModal = (
    <Modal
      open={Boolean(reviewTarget)}
      onClose={() => setReviewTarget(null)}
      title={
        reviewTarget?.userType === 'PROFESSIONAL'
          ? 'Verificação Manual de Conselho e Aprovação'
          : 'Aprovação de Cadastro de Paciente'
      }
      subtitle={reviewTarget ? `${reviewTarget.fullName} · ${reviewTarget.email}` : undefined}
      maxWidth="md"
    >
      {reviewTarget && (
        <div className="space-y-4">
          {reviewError && (
            <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141]">
              {reviewError}
            </div>
          )}
          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1.5 text-xs">
            <p>
              <span className="text-[#68756F]">Clínica:</span> <strong>{reviewTarget.clinicName}</strong>
            </p>
            <p>
              <span className="text-[#68756F]">Telefone:</span> {reviewTarget.phone}
            </p>
            {reviewTarget.userType === 'PROFESSIONAL' ? (
              <>
                <p>
                  <span className="text-[#68756F]">Especialidade:</span> {reviewTarget.specialty}
                </p>
                <p>
                  <span className="text-[#68756F]">Registro informado:</span>{' '}
                  <strong className="font-mono">
                    {reviewTarget.councilType}/{reviewTarget.councilUf} {reviewTarget.councilNumber}
                  </strong>
                </p>
              </>
            ) : (
              <p>
                <span className="text-[#68756F]">Nascimento:</span>{' '}
                {reviewTarget.birthDate ? formatDateBR(reviewTarget.birthDate) : '—'}
              </p>
            )}
          </div>

          {reviewTarget.userType === 'PROFESSIONAL' && (
            <div className="p-4 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-3">
              <div className="flex items-start gap-2 text-xs text-[#7D5718]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  Não há integração automática ativa com conselhos de classe. Realize a consulta oficial no portal do{' '}
                  <strong>
                    {reviewTarget.councilType}/{reviewTarget.councilUf}
                  </strong>{' '}
                  e registre a evidência abaixo antes de aprovar.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#26332E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={councilChecked}
                  onChange={(e) => setCouncilChecked(e.target.checked)}
                  className="mt-0.5 rounded border-[#D8E2DD]"
                />
                <span>
                  Confirmo que conferi manualmente a autenticidade e a situação ativa deste registro no portal oficial do conselho.
                </span>
              </label>

              <FormField
                label="Evidência / Protocolo da conferência manual"
                required
                hint="Ex: Consultado site CRP-SP em 12/11/2026 — situação Ativa, protocolo #..."
              >
                <textarea
                  rows={2}
                  value={verificationEvidence}
                  onChange={(e) => setVerificationEvidence(e.target.value)}
                  className={inputClassName}
                  placeholder="Descreva a conferência realizada no portal do conselho..."
                />
              </FormField>
            </div>
          )}

          <FormField label="Observações / Motivo (obrigatório em caso de recusa)">
            <input
              type="text"
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              className={inputClassName}
              placeholder="Observação administrativa..."
            />
          </FormField>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="danger"
              loading={reviewSubmitting}
              onClick={() => handleReviewSubmit('REJECT')}
            >
              Recusar cadastro
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={reviewSubmitting}
              onClick={() => handleReviewSubmit('APPROVE')}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Aprovar e ativar</span>
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );

  const newUserModal = (
    <Modal open={newUserOpen} onClose={() => setNewUserOpen(false)} title="Cadastrar Usuário Interno" maxWidth="md">
      <form onSubmit={handleCreateUser} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Nome completo" required>
            <input
              type="text"
              required
              value={newUserForm.name}
              onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <FormField label="E-mail" required>
            <input
              type="email"
              required
              value={newUserForm.email}
              onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
              className={inputClassName}
            />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Senha inicial" required>
            <input
              type="password"
              required
              minLength={8}
              value={newUserForm.password}
              onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <FormField label="Telefone">
            <input
              type="text"
              value={newUserForm.phone}
              onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
              className={inputClassName}
            />
          </FormField>
        </div>
        <FormField label="Papéis autorizados" required>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {[UserRole.CLINIC_MANAGER, UserRole.RECEPTION, UserRole.FINANCIAL, UserRole.PROFESSIONAL].map((r) => (
              <label key={r} className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newUserForm.roles.includes(r)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...newUserForm.roles, r]
                      : newUserForm.roles.filter((x) => x !== r);
                    setNewUserForm({ ...newUserForm, roles: next.length ? next : [r] });
                  }}
                />
                <span>{ROLE_LABELS[r]}</span>
              </label>
            ))}
          </div>
        </FormField>
        {newUserForm.roles.includes(UserRole.PROFESSIONAL) && (() => {
          const check = validateCouncilRegistration(
            newUserForm.councilType,
            newUserForm.councilNumber,
            newUserForm.councilUf
          );
          return (
            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Especialidade" required>
                  <input
                    type="text"
                    required
                    value={newUserForm.specialty}
                    onChange={(e) => setNewUserForm({ ...newUserForm, specialty: e.target.value })}
                    className={inputClassName}
                    placeholder="Ex: Fonoaudiologia, Psicologia..."
                  />
                </FormField>
                <FormField label="Conselho profissional" required>
                  <select
                    required
                    value={newUserForm.councilType}
                    onChange={(e) => setNewUserForm({ ...newUserForm, councilType: e.target.value })}
                    className={selectClassName}
                  >
                    {Object.values(CouncilType).map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <FormField
                    label="Número de registro"
                    required
                    error={
                      newUserForm.councilNumber.trim().length > 0 && !check.valid
                        ? check.error
                        : undefined
                    }
                  >
                    <input
                      type="text"
                      required
                      value={newUserForm.councilNumber}
                      onChange={(e) => setNewUserForm({ ...newUserForm, councilNumber: e.target.value })}
                      className={`${inputClassName} font-mono`}
                      placeholder="Ex: 2-12345 ou 06/123456"
                    />
                  </FormField>
                </div>
                <FormField label="UF" required>
                  <select
                    required
                    value={newUserForm.councilUf}
                    onChange={(e) => setNewUserForm({ ...newUserForm, councilUf: e.target.value })}
                    className={`${selectClassName} font-mono`}
                  >
                    {BRAZILIAN_UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[#7D5718] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUserForm.councilIrregularAcknowledged}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        councilIrregularAcknowledged: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-[#D8C29B]"
                  />
                  <span>
                    <strong>Registro ainda não está regular/validado no conselho</strong> — estou ciente e quero salvar com um alerta visível no cadastro até a regularização.
                  </span>
                </label>
                {newUserForm.councilIrregularAcknowledged && (
                  <input
                    type="text"
                    value={newUserForm.councilIrregularNotes}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, councilIrregularNotes: e.target.value })
                    }
                    placeholder="Observação opcional (ex.: aguardando renovação da carteira)..."
                    className={inputClassName}
                  />
                )}
              </div>
            </div>
          );
        })()}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setNewUserOpen(false)}>
            Cancelar
          </Button>
          <Button type="submit">Criar usuário</Button>
        </div>
      </form>
    </Modal>
  );

  const PRE_ESTABLISHED_ROLES: Array<{ role: UserRole; summary: string }> = [
    {
      role: UserRole.CLINIC_MANAGER,
      summary: 'Administração institucional, unidades, aprovações, regras gerais e gestão de usuários.',
    },
    {
      role: UserRole.RECEPTION,
      summary: 'Agenda, fila de atendimento, check-in, pacientes e aprovação limitada de acesso extra.',
    },
    {
      role: UserRole.FINANCIAL,
      summary: 'Receitas, despesas, repasses profissionais, categorias financeiras e exportação CSV.',
    },
    {
      role: UserRole.PROFESSIONAL,
      summary: 'Agenda própria, pacientes vinculados, módulos clínicos e solicitação de acesso extraordinário.',
    },
    {
      role: UserRole.PATIENT,
      summary: 'Portal do paciente para agendamentos próprios e documentos clínicos liberados.',
    },
  ];

  const editRolesModal = (
    <Modal
      open={Boolean(editRolesTarget)}
      onClose={() => setEditRolesTarget(null)}
      title="Editar Funções do Usuário"
      subtitle={editRolesTarget ? `${editRolesTarget.name} · ${editRolesTarget.email}` : undefined}
      maxWidth="md"
    >
      <form onSubmit={handleSaveUserRoles} className="space-y-4">
        <FormField label="Funções preestabelecidas e atribuídas" required>
          <div className="space-y-2 pt-1">
            {PRE_ESTABLISHED_ROLES.map(({ role, summary }) => {
              const checked = editRolesForm.roles.includes(role);
              return (
                <label
                  key={role}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                    checked ? 'bg-[#F3F9F6] border-[#388D72]' : 'bg-white border-[#E3EAE6] hover:bg-[#F8FAF9]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...editRolesForm.roles, role]
                        : editRolesForm.roles.filter((x) => x !== role);
                      setEditRolesForm({ ...editRolesForm, roles: next.length ? next : [role] });
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="font-semibold text-[#26332E]">{ROLE_LABELS[role]}</p>
                    <p className="text-[#68756F] mt-0.5">{summary}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </FormField>

        {editRolesError && (
          <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141]">
            {editRolesError}
          </div>
        )}

        {editRolesForm.roles.includes(UserRole.PROFESSIONAL) && (() => {
          const check = validateCouncilRegistration(
            editRolesForm.councilType,
            editRolesForm.councilNumber,
            editRolesForm.councilUf
          );
          return (
            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
              <div className="flex items-start gap-2 text-xs text-[#134E52]">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Registro Profissional Obrigatório</p>
                  <p className="text-[#68756F] mt-0.5">
                    Para usar a função de Profissional de Saúde, informe especialidade, conselho, número e UF.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Especialidade" required>
                  <input
                    type="text"
                    required
                    list="edit-roles-specialties"
                    value={editRolesForm.specialty}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = (overview?.specialties || []).find(
                        (s) => s.name.toLowerCase() === val.toLowerCase()
                      );
                      setEditRolesForm({
                        ...editRolesForm,
                        specialty: val,
                        councilType: match?.councilType || editRolesForm.councilType,
                      });
                    }}
                    className={inputClassName}
                    placeholder="Ex: Fonoaudiologia, Psicologia..."
                  />
                  <datalist id="edit-roles-specialties">
                    {(overview?.specialties || []).map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </FormField>
                <FormField label="Conselho profissional" required>
                  <select
                    required
                    value={editRolesForm.councilType}
                    onChange={(e) => setEditRolesForm({ ...editRolesForm, councilType: e.target.value })}
                    className={selectClassName}
                  >
                    {Object.values(CouncilType).map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <FormField
                    label="Número de registro"
                    required
                    error={
                      editRolesForm.councilNumber.trim().length > 0 && !check.valid
                        ? check.error
                        : undefined
                    }
                  >
                    <input
                      type="text"
                      required
                      value={editRolesForm.councilNumber}
                      onChange={(e) => setEditRolesForm({ ...editRolesForm, councilNumber: e.target.value })}
                      className={`${inputClassName} font-mono`}
                      placeholder="Ex: 2-12345 ou 06/123456"
                    />
                  </FormField>
                </div>
                <FormField label="UF" required>
                  <select
                    required
                    value={editRolesForm.councilUf}
                    onChange={(e) => setEditRolesForm({ ...editRolesForm, councilUf: e.target.value })}
                    className={`${selectClassName} font-mono`}
                  >
                    {BRAZILIAN_UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-[#7D5718] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editRolesForm.councilIrregularAcknowledged}
                    onChange={(e) =>
                      setEditRolesForm({
                        ...editRolesForm,
                        councilIrregularAcknowledged: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-[#D8C29B]"
                  />
                  <span>
                    <strong>Registro ainda não está regular/validado no conselho</strong> — estou ciente e quero salvar com um alerta visível no cadastro até a regularização.
                  </span>
                </label>
                {editRolesForm.councilIrregularAcknowledged && (
                  <input
                    type="text"
                    value={editRolesForm.councilIrregularNotes}
                    onChange={(e) =>
                      setEditRolesForm({ ...editRolesForm, councilIrregularNotes: e.target.value })
                    }
                    placeholder="Observação opcional (ex.: aguardando renovação da carteira CRFa)..."
                    className={inputClassName}
                  />
                )}
              </div>
            </div>
          );
        })()}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => setEditRolesTarget(null)}>
            Cancelar
          </Button>
          <Button type="submit" loading={savingRoles}>
            <CheckCircle2 className="w-4 h-4" />
            <span>Salvar funções</span>
          </Button>
        </div>
      </form>
    </Modal>
  );

  const usersTableSection = (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-[#EEF3F0]">
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Usuários e Funções Atribuídas</h2>
            <p className="text-xs text-[#68756F]">
              Edite as funções preestabelecidas ou atribua novas funções aos usuários da clínica.
            </p>
          </div>
          <Button size="sm" onClick={() => setNewUserOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Novo usuário</span>
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                <th className="py-3 px-5">Usuário</th>
                <th className="py-3 px-4">Funções atribuídas</th>
                <th className="py-3 px-4">MFA</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F0] text-sm">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F8FAF9]">
                  <td className="py-3.5 px-5">
                    <p className="font-semibold text-[#26332E]">{u.name}</p>
                    <p className="text-xs text-[#68756F]">{u.email}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#26332E]">
                    <p>{u.roles.map((r) => ROLE_LABELS[r as UserRole] || r).join(' · ')}</p>
                    {u.roles.includes(UserRole.PROFESSIONAL) &&
                      u.professional?.verificationStatus === 'IRREGULAR_ACKNOWLEDGED' && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#A36D13]">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Alerta: registro pendente de regularização</span>
                        </p>
                      )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#68756F]">
                    {u.mfaEnabled ? 'Ativo' : 'Não configurado'}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusIndicator
                      tone={u.status === 'ACTIVE' ? 'success' : u.status === 'PENDING_APPROVAL' ? 'warning' : 'error'}
                      label={u.status}
                    />
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => openEditRolesModal(u)}>
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar funções</span>
                      </Button>
                      {u.status !== 'PENDING_APPROVAL' && (
                        <Button size="sm" variant="secondary" onClick={() => handleToggleUserStatus(u.id, u.status)}>
                          {u.status === 'ACTIVE' ? 'Suspender' : 'Reativar'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {newUserModal}
        {editRolesModal}
      </div>

      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#26332E]">Funções Preestabelecidas do Sistema</h3>
          <p className="text-xs text-[#68756F]">
            Referência das permissões concedidas por cada função ao atribuir ou editar acessos.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {PRE_ESTABLISHED_ROLES.map(({ role, summary }) => (
            <div key={role} className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1">
              <p className="text-xs font-semibold text-[#134E52]">{ROLE_LABELS[role]}</p>
              <p className="text-xs text-[#68756F] leading-relaxed">{summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // ==================== INÍCIO (DASHBOARD) ====================
  if (section === 'dashboard') {
    return (
      <div className="space-y-6">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5">
            <p className="text-xs text-[#68756F]">Agendamentos hoje</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">
              {metrics.totalToday ?? 0}
            </p>
            <p className="text-[11px] text-[#68756F] mt-1">
              {metrics.completedToday ?? 0} realizados · {metrics.cancelledToday ?? 0} cancelados
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5">
            <p className="text-xs text-[#68756F]">Ocupação das agendas</p>
            <p className="font-display text-2xl font-bold text-[#388D72] mt-1 tabular-nums">
              {metrics.occupancyPercent ?? 0}%
            </p>
            <p className="text-[11px] text-[#68756F] mt-1">
              {metrics.activeProfessionals ?? 0} profissionais ativos
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5">
            <p className="text-xs text-[#68756F]">Receitas confirmadas</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">
              {formatCurrencyBRL(metrics.financial?.paidReceivablesCents ?? 0)}
            </p>
            <p className="text-[11px] text-[#68756F] mt-1">
              A receber: {formatCurrencyBRL(metrics.financial?.openReceivablesCents ?? 0)}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5">
            <p className="text-xs text-[#68756F]">Alertas administrativos</p>
            <p className="font-display text-2xl font-bold text-[#E47056] mt-1 tabular-nums">
              {(metrics.pendingApprovals ?? 0) + (metrics.pendingExtraordinary ?? 0)}
            </p>
            <p className="text-[11px] text-[#68756F] mt-1">
              {metrics.pendingApprovals ?? 0} cadastros · {metrics.pendingExtraordinary ?? 0} acessos extra
            </p>
          </div>
        </div>

        {/* Two-column operational focus */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#26332E]">Fila de Aprovações Pendentes</h2>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('approvals')}>
                Ver todas
              </Button>
            </div>
            {registrations.length === 0 ? (
              <p className="text-xs text-[#68756F] py-4">Nenhum autocadastro pendente neste momento.</p>
            ) : (
              <div className="divide-y divide-[#EEF3F0]">
                {registrations.slice(0, 4).map((r) => (
                  <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#26332E] truncate">{r.fullName}</p>
                      <p className="text-xs text-[#68756F] truncate">
                        {r.userType === 'PROFESSIONAL'
                          ? `Profissional · ${r.specialty} · ${r.councilType}/${r.councilUf} ${r.councilNumber}`
                          : `Paciente · ${r.phone}`}
                      </p>
                    </div>
                    <Button size="sm" onClick={() => openReviewModal(r)}>
                      Analisar
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#26332E]">Corpo Clínico e Verificação</h2>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('professionals')}>
                Gerenciar
              </Button>
            </div>
            <div className="divide-y divide-[#EEF3F0]">
              {professionals.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#26332E]">{p.fullName}</p>
                    <p className="text-xs text-[#68756F]">
                      {p.specialty} · {p.councilType}/{p.councilUf} {p.councilNumber}
                    </p>
                  </div>
                  <StatusIndicator
                    tone={p.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                    label={p.verificationStatus === 'VERIFIED' ? 'Verificado' : 'Pendente'}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Privacy boundary reminder */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4 flex items-center gap-3 text-xs text-[#68756F]">
          <ShieldCheck className="w-4 h-4 text-[#388D72] shrink-0" />
          <span>
            Governança clínica ativa: o perfil de Gestor administra cadastros, escalas, políticas e financeiro sem acesso automático ao conteúdo sigiloso de prontuários.
          </span>
        </div>

        {reviewModal}
      </div>
    );
  }

  // ==================== PERFIL DA CLÍNICA (ESTATÍSTICAS CLICÁVEIS) ====================
  if (section === 'clinic-profile') {
    const statsCards = [
      {
        label: 'Profissionais ativos',
        value: metrics.activeProfessionals ?? professionals.filter((p) => p.active !== false).length,
        detail: `${professionals.length} cadastrados no corpo clínico`,
        targetTab: 'professionals',
        icon: Stethoscope,
        color: 'text-[#134E52]',
      },
      {
        label: 'Pacientes ativos',
        value: metrics.activePatients ?? 0,
        detail: 'Cadastro unificado de pacientes',
        targetTab: 'patients',
        icon: Users,
        color: 'text-[#388D72]',
      },
      {
        label: 'Unidades cadastradas',
        value: metrics.totalUnits ?? overview?.units.length ?? 0,
        detail: `${metrics.totalRooms ?? overview?.rooms.length ?? 0} salas e consultórios`,
        targetTab: 'clinic-units',
        icon: Building2,
        color: 'text-[#134E52]',
      },
      {
        label: 'Agendamentos hoje',
        value: metrics.totalToday ?? 0,
        detail: `Ocupação estimada: ${metrics.occupancyPercent ?? 0}%`,
        targetTab: 'scheduling',
        icon: Calendar,
        color: 'text-[#134E52]',
      },
      {
        label: 'Aprovações pendentes',
        value: metrics.pendingApprovals ?? 0,
        detail: 'Autocadastros aguardando revisão',
        targetTab: 'approvals',
        icon: ClipboardCheck,
        color: 'text-[#E47056]',
      },
      {
        label: 'Serviços ativos',
        value: metrics.activeServices ?? overview?.services.length ?? 0,
        detail: `${overview?.specialties.length ?? 0} especialidades ofertadas`,
        targetTab: 'financial-services',
        icon: Settings,
        color: 'text-[#134E52]',
      },
      {
        label: 'Receitas confirmadas',
        value: formatCurrencyBRL(metrics.financial?.paidReceivablesCents ?? 0),
        detail: `A receber: ${formatCurrencyBRL(metrics.financial?.openReceivablesCents ?? 0)}`,
        targetTab: 'financial',
        icon: Wallet,
        color: 'text-[#388D72]',
      },
      {
        label: 'Usuários internos',
        value: users.filter((u) => u.status === 'ACTIVE').length,
        detail: 'Acessos e funções autorizadas',
        targetTab: 'user-roles',
        icon: UserCheck,
        color: 'text-[#134E52]',
      },
    ];

    return (
      <div className="space-y-6">
        {/* Clickable Statistics Cards */}
        <div>
          <p className="text-xs text-[#68756F] mb-3">
            Clique em qualquer indicador abaixo para navegar diretamente para o módulo correspondente.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {statsCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => onNavigate(card.targetTab)}
                  className="group text-left bg-white rounded-2xl border border-[#E3EAE6] hover:border-[#388D72] p-5 transition-colors cursor-pointer flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-medium text-[#68756F]">{card.label}</span>
                    <div className="flex items-center gap-1 text-[#68756F] group-hover:text-[#134E52] transition-colors">
                      <Icon className="w-4 h-4" />
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </div>
                  </div>
                  <div>
                    <p className={`font-display text-2xl font-bold tabular-nums ${card.color}`}>
                      {card.value}
                    </p>
                    <p className="text-[11px] text-[#68756F] mt-1">{card.detail}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== DADOS GERAIS ====================
  if (section === 'clinic-general') {
    return (
      <form onSubmit={handleSaveGeneral} className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-[#EEF3F0] pb-4">
          <Globe className="w-5 h-5 text-[#134E52]" />
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Dados Gerais da Clínica</h2>
            <p className="text-xs text-[#68756F]">
              Endereço, contatos institucionais, CNPJ, site e redes sociais.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Nome fantasia" required>
            <input
              type="text"
              required
              value={generalForm.fantasyName}
              onChange={(e) => setGeneralForm({ ...generalForm, fantasyName: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <FormField label="Razão social" required>
            <input
              type="text"
              required
              value={generalForm.corporateName}
              onChange={(e) => setGeneralForm({ ...generalForm, corporateName: e.target.value })}
              className={inputClassName}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField label="CNPJ" required>
            <input
              type="text"
              required
              value={generalForm.cnpj}
              onChange={(e) => setGeneralForm({ ...generalForm, cnpj: e.target.value })}
              className={`${inputClassName} font-mono`}
            />
          </FormField>
          <FormField label="Telefone" required>
            <input
              type="text"
              required
              value={generalForm.phone}
              onChange={(e) => setGeneralForm({ ...generalForm, phone: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <FormField label="E-mail institucional" required>
            <input
              type="email"
              required
              value={generalForm.email}
              onChange={(e) => setGeneralForm({ ...generalForm, email: e.target.value })}
              className={inputClassName}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <FormField label="Endereço completo" required>
              <input
                type="text"
                required
                value={generalForm.address}
                onChange={(e) => setGeneralForm({ ...generalForm, address: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <FormField label="Fuso horário">
            <select
              value={generalForm.timezone}
              onChange={(e) => setGeneralForm({ ...generalForm, timezone: e.target.value })}
              className={inputClassName}
            >
              <option value="America/Sao_Paulo">America/Sao_Paulo (Brasília)</option>
              <option value="America/Manaus">America/Manaus (Amazonas)</option>
              <option value="America/Fortaleza">America/Fortaleza (Nordeste)</option>
            </select>
          </FormField>
        </div>

        <div className="pt-3 border-t border-[#EEF3F0] space-y-4">
          <h3 className="text-sm font-semibold text-[#26332E]">Site e Redes Sociais</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="Site oficial">
              <input
                type="text"
                value={generalForm.website}
                onChange={(e) => setGeneralForm({ ...generalForm, website: e.target.value })}
                className={inputClassName}
                placeholder="https://www.suaclinica.com.br"
              />
            </FormField>
            <FormField label="WhatsApp">
              <input
                type="text"
                value={generalForm.whatsapp}
                onChange={(e) => setGeneralForm({ ...generalForm, whatsapp: e.target.value })}
                className={inputClassName}
                placeholder="(11) 99999-0000"
              />
            </FormField>
            <FormField label="Instagram">
              <input
                type="text"
                value={generalForm.instagram}
                onChange={(e) => setGeneralForm({ ...generalForm, instagram: e.target.value })}
                className={inputClassName}
                placeholder="@suaclinica"
              />
            </FormField>
            <FormField label="Facebook">
              <input
                type="text"
                value={generalForm.facebook}
                onChange={(e) => setGeneralForm({ ...generalForm, facebook: e.target.value })}
                className={inputClassName}
                placeholder="facebook.com/suaclinica"
              />
            </FormField>
            <FormField label="LinkedIn">
              <input
                type="text"
                value={generalForm.linkedin}
                onChange={(e) => setGeneralForm({ ...generalForm, linkedin: e.target.value })}
                className={inputClassName}
                placeholder="linkedin.com/company/suaclinica"
              />
            </FormField>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit">
            <CheckCircle2 className="w-4 h-4" />
            <span>Salvar dados gerais</span>
          </Button>
        </div>
      </form>
    );
  }

  // ==================== IDENTIDADE ====================
  if (section === 'clinic-identity') {
    return (
      <form onSubmit={handleSaveIdentity} className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-6">
        <div className="flex items-center gap-2.5 border-b border-[#EEF3F0] pb-4">
          <Palette className="w-5 h-5 text-[#134E52]" />
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Identidade da Clínica</h2>
            <p className="text-xs text-[#68756F]">
              Quando uma logo estiver configurada, ela aparece no cabeçalho do sistema. Caso contrário, exibimos o nome e o slogan da clínica.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="space-y-4">
            <ImageUploadField
              label="Logo da Clínica"
              value={identityForm.logoUrl}
              onChange={(next) => setIdentityForm({ ...identityForm, logoUrl: next })}
              hint="PNG, JPG ou WEBP"
            />

            <FormField label="Slogan da Clínica" hint="Exibido no topo quando não houver logo configurada">
              <input
                type="text"
                value={identityForm.slogan}
                onChange={(e) => setIdentityForm({ ...identityForm, slogan: e.target.value })}
                className={inputClassName}
                placeholder="Ex: Cuidado multiprofissional com acolhimento"
              />
            </FormField>

            <div className="grid grid-cols-2 gap-4">
              <FormField label="Cor primária">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={identityForm.primaryColor}
                    onChange={(e) => setIdentityForm({ ...identityForm, primaryColor: e.target.value })}
                    className="w-10 h-10 rounded-lg border border-[#DCE5E0] bg-white p-1 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={identityForm.primaryColor}
                    onChange={(e) => setIdentityForm({ ...identityForm, primaryColor: e.target.value })}
                    className={`${inputClassName} font-mono uppercase`}
                  />
                </div>
              </FormField>
              <FormField label="Cor de destaque">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={identityForm.accentColor}
                    onChange={(e) => setIdentityForm({ ...identityForm, accentColor: e.target.value })}
                    className="w-10 h-10 rounded-lg border border-[#DCE5E0] bg-white p-1 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={identityForm.accentColor}
                    onChange={(e) => setIdentityForm({ ...identityForm, accentColor: e.target.value })}
                    className={`${inputClassName} font-mono uppercase`}
                  />
                </div>
              </FormField>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#F6F8F7] border border-[#E3EAE6] space-y-3">
            <p className="text-xs font-semibold text-[#26332E]">Pré-visualização no cabeçalho</p>
            <div className="p-4 rounded-xl bg-white border border-[#DCE5E0] flex items-center justify-between">
              {identityForm.logoUrl ? (
                <img
                  src={identityForm.logoUrl}
                  alt={overview?.clinic.fantasyName || 'Logo da clínica'}
                  referrerPolicy="no-referrer"
                  className="h-10 w-auto max-w-[200px] object-contain"
                />
              ) : (
                <div>
                  <p className="font-display text-base font-bold text-[#134E52]">
                    {overview?.clinic.fantasyName || 'Nome da Clínica'}
                  </p>
                  <p className="text-xs text-[#68756F]">
                    {identityForm.slogan || 'Conectando Vidas'}
                  </p>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <span
                  className="w-5 h-5 rounded-md border border-black/10"
                  style={{ backgroundColor: identityForm.primaryColor }}
                />
                <span
                  className="w-5 h-5 rounded-md border border-black/10"
                  style={{ backgroundColor: identityForm.accentColor }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit">
            <CheckCircle2 className="w-4 h-4" />
            <span>Salvar identidade</span>
          </Button>
        </div>
      </form>
    );
  }

  // ==================== UNIDADES ====================
  if (section === 'clinic-units') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl border border-[#E3EAE6] p-5">
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Unidades da Clínica</h2>
            <p className="text-xs text-[#68756F]">
              As unidades possuem os mesmos campos institucionais da clínica, preenchidos automaticamente com opção de edição.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setRoomForm({
                  unitId: overview?.units[0]?.id || '',
                  name: '',
                  resource: '',
                });
                setNewRoomOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Sala</span>
            </Button>
            <Button size="sm" onClick={openNewUnitModal}>
              <Plus className="w-4 h-4" />
              <span>Nova Unidade</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {overview?.units.map((u) => {
            const unitRooms = overview.rooms.filter((r) => r.unitId === u.id);
            return (
              <div key={u.id} className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#134E52] shrink-0" />
                      <h3 className="text-base font-semibold text-[#26332E] truncate">{u.name}</h3>
                    </div>
                    {u.corporateName && (
                      <p className="text-xs text-[#68756F] mt-0.5 truncate">{u.corporateName}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusIndicator tone={u.active ? 'success' : 'neutral'} label={u.active ? 'Ativa' : 'Inativa'} />
                    <Button size="sm" variant="secondary" onClick={() => openEditUnitModal(u)}>
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#26332E] pt-2 border-t border-[#EEF3F0]">
                  <p>
                    <span className="text-[#68756F]">CNPJ:</span>{' '}
                    <span className="font-mono">{u.cnpj || '—'}</span>
                  </p>
                  <p>
                    <span className="text-[#68756F]">Telefone:</span> {u.phone}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="text-[#68756F]">Endereço:</span> {u.address}
                  </p>
                  <p>
                    <span className="text-[#68756F]">E-mail:</span> {u.email || '—'}
                  </p>
                  <p>
                    <span className="text-[#68756F]">Site:</span> {u.website || '—'}
                  </p>
                </div>

                {unitRooms.length > 0 && (
                  <div className="pt-2 border-t border-[#EEF3F0]">
                    <p className="text-[11px] font-semibold text-[#68756F] mb-1">Salas ({unitRooms.length})</p>
                    <p className="text-xs text-[#26332E]">
                      {unitRooms.map((r) => (r.resource ? `${r.name} (${r.resource})` : r.name)).join(' · ')}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Create / Edit Unit Modal */}
        <Modal
          open={unitModalOpen}
          onClose={() => setUnitModalOpen(false)}
          title={unitForm.id ? 'Editar Unidade' : 'Nova Unidade'}
          subtitle="Campos preenchidos automaticamente a partir da clínica; ajuste o que for específico desta unidade."
          maxWidth="lg"
        >
          <form onSubmit={handleSaveUnit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Nome da unidade" required>
                <input
                  required
                  value={unitForm.name}
                  onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })}
                  className={inputClassName}
                  placeholder="Ex: Unidade Jardins"
                />
              </FormField>
              <FormField label="Razão social">
                <input
                  value={unitForm.corporateName}
                  onChange={(e) => setUnitForm({ ...unitForm, corporateName: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="CNPJ">
                <input
                  value={unitForm.cnpj}
                  onChange={(e) => setUnitForm({ ...unitForm, cnpj: e.target.value })}
                  className={`${inputClassName} font-mono`}
                />
              </FormField>
              <FormField label="Telefone" required>
                <input
                  required
                  value={unitForm.phone}
                  onChange={(e) => setUnitForm({ ...unitForm, phone: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="E-mail">
                <input
                  type="email"
                  value={unitForm.email}
                  onChange={(e) => setUnitForm({ ...unitForm, email: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
            </div>
            <FormField label="Endereço completo" required>
              <input
                required
                value={unitForm.address}
                onChange={(e) => setUnitForm({ ...unitForm, address: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Site">
                <input
                  value={unitForm.website}
                  onChange={(e) => setUnitForm({ ...unitForm, website: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="WhatsApp">
                <input
                  value={unitForm.whatsapp}
                  onChange={(e) => setUnitForm({ ...unitForm, whatsapp: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Instagram">
                <input
                  value={unitForm.instagram}
                  onChange={(e) => setUnitForm({ ...unitForm, instagram: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Facebook">
                <input
                  value={unitForm.facebook}
                  onChange={(e) => setUnitForm({ ...unitForm, facebook: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="LinkedIn">
                <input
                  value={unitForm.linkedin}
                  onChange={(e) => setUnitForm({ ...unitForm, linkedin: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-[#26332E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unitForm.active}
                    onChange={(e) => setUnitForm({ ...unitForm, active: e.target.checked })}
                  />
                  <span>Unidade ativa para agendamentos</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setUnitModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingUnit}>
                {unitForm.id ? 'Salvar alterações' : 'Criar unidade'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Add Room Modal */}
        <Modal open={newRoomOpen} onClose={() => setNewRoomOpen(false)} title="Nova Sala / Consultório" maxWidth="sm">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.post('/api/v1/clinic/rooms', roomForm);
                onToast('Sala cadastrada.');
                setNewRoomOpen(false);
                loadAll();
              } catch (err: unknown) {
                onToast(err instanceof Error ? err.message : 'Erro ao criar sala.', 'error');
              }
            }}
            className="space-y-3"
          >
            <FormField label="Unidade" required>
              <select
                required
                value={roomForm.unitId}
                onChange={(e) => setRoomForm({ ...roomForm, unitId: e.target.value })}
                className={inputClassName}
              >
                {overview?.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Nome da sala" required>
              <input
                required
                value={roomForm.name}
                onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                className={inputClassName}
                placeholder="Ex: Consultório 03"
              />
            </FormField>
            <FormField label="Recurso / Especialidade">
              <input
                value={roomForm.resource}
                onChange={(e) => setRoomForm({ ...roomForm, resource: e.target.value })}
                className={inputClassName}
                placeholder="Ex: Atendimento multiprofissional"
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setNewRoomOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Salvar sala</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ==================== ESPECIALIZAÇÕES ====================
  if (section === 'clinic-specialties') {
    const specialtyList = overview?.specialties || [];
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl border border-[#E3EAE6] p-5">
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Especializações da Clínica</h2>
            <p className="text-xs text-[#68756F]">
              Cadastre as especializações oferecidas pela clínica e o tipo de registro profissional (conselho) vinculado.
            </p>
          </div>
          <Button size="sm" onClick={() => openNewSpecialtyModal(false)} className="shrink-0">
            <Plus className="w-4 h-4" />
            <span>Nova Especialização</span>
          </Button>
        </div>

        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          {specialtyList.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Stethoscope className="w-6 h-6" />}
                title="Nenhuma especialização cadastrada"
                description="Cadastre as especializações oferecidas para disponibilizá-las no cadastro de profissionais."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] bg-[#F8FAF9] text-xs font-semibold text-[#68756F]">
                    <th className="py-3 px-5">Especialização</th>
                    <th className="py-3 px-4">Tipo de registro profissional</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm text-[#26332E]">
                  {specialtyList.map((spec) => {
                    const isActive = spec.active === undefined ? true : Boolean(spec.active);
                    return (
                      <tr key={spec.id} className="hover:bg-[#FBFDFC] transition-colors">
                        <td className="py-3.5 px-5 font-medium">{spec.name}</td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-[#E8F3EE] text-[#134E52] border border-[#CDE3D8]">
                            {spec.councilType || CouncilType.OUTRO}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusIndicator
                            tone={isActive ? 'success' : 'neutral'}
                            label={isActive ? 'Ativa' : 'Inativa'}
                          />
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-2">
                            <Button size="sm" variant="secondary" onClick={() => openEditSpecialtyModal(spec)}>
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleSpecialtyActive(spec)}
                            >
                              {isActive ? 'Desativar' : 'Ativar'}
                            </Button>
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

        {specialtyModal}
      </div>
    );
  }

  // ==================== PROFISSIONAIS (LISTA COMPLETA) ====================
  if (section === 'professionals') {
    const filteredProfs = professionals.filter(
      (p) =>
        p.fullName.toLowerCase().includes(profSearch.toLowerCase()) ||
        p.specialty.toLowerCase().includes(profSearch.toLowerCase()) ||
        p.councilNumber.toLowerCase().includes(profSearch.toLowerCase())
    );

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-[#68756F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={profSearch}
              onChange={(e) => setProfSearch(e.target.value)}
              placeholder="Buscar por nome, especialidade ou conselho..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E3EAE6] rounded-xl focus:outline-none focus:border-[#388D72]"
            />
          </div>
          <p className="text-xs text-[#68756F] tabular-nums">
            {filteredProfs.length} {filteredProfs.length === 1 ? 'profissional' : 'profissionais'}
          </p>
        </div>

        {filteredProfs.length === 0 ? (
          <EmptyState
            icon={<Stethoscope className="w-5 h-5" />}
            title="Nenhum profissional encontrado"
            description="Cadastre um profissional ou aprove autocadastros pendentes."
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                    <th className="py-3 px-5">Profissional</th>
                    <th className="py-3 px-4">Especialidade</th>
                    <th className="py-3 px-4">Conselho</th>
                    <th className="py-3 px-4">Contato</th>
                    <th className="py-3 px-4">Verificação</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {filteredProfs.map((p) => {
                    const isIrregular = p.verificationStatus === 'IRREGULAR_ACKNOWLEDGED';
                    const isActive = p.active !== false;
                    return (
                      <tr key={p.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3.5 px-5 font-semibold text-[#26332E]">{p.fullName}</td>
                        <td className="py-3.5 px-4 text-xs text-[#26332E]">{p.specialty}</td>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#134E52] tabular-nums">
                          {p.councilType}/{p.councilUf} {p.councilNumber}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#68756F]">
                          {p.email || '—'} {p.phone ? `· ${p.phone}` : ''}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <StatusIndicator
                              tone={p.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                              label={
                                p.verificationStatus === 'VERIFIED'
                                  ? 'Verificado'
                                  : isIrregular
                                  ? 'Alerta: Regularizar'
                                  : 'Pendente'
                              }
                            />
                            {isIrregular && p.verificationEvidence && (
                              <p className="text-[11px] text-[#7D5718] max-w-[220px] truncate" title={p.verificationEvidence}>
                                {p.verificationEvidence}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusIndicator
                            tone={isActive ? 'success' : 'neutral'}
                            label={isActive ? 'Ativo' : 'Inativo'}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button size="sm" variant="secondary" onClick={() => openEditProfessional(p)}>
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleToggleProfessionalStatus(p)}
                              title={isActive ? 'Desativar profissional' : 'Ativar profissional'}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{isActive ? 'Desativar' : 'Ativar'}</span>
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => setDeleteProfTarget(p)}>
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Edit Professional Modal */}
        <Modal
          open={Boolean(editProfTarget)}
          onClose={() => setEditProfTarget(null)}
          title="Editar Profissional"
          subtitle={editProfTarget ? `${editProfTarget.fullName} · ${editProfTarget.councilType}/${editProfTarget.councilUf} ${editProfTarget.councilNumber}` : undefined}
          maxWidth="md"
        >
          <form onSubmit={handleSaveEditProfessional} className="space-y-4">
            {editProfError && (
              <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141]">
                {editProfError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Nome completo" required>
                <input
                  required
                  value={editProfForm.fullName}
                  onChange={(e) => setEditProfForm({ ...editProfForm, fullName: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Telefone / WhatsApp">
                <input
                  value={editProfForm.phone}
                  onChange={(e) => setEditProfForm({ ...editProfForm, phone: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
            </div>
            <FormField label="E-mail" required>
              <input
                type="email"
                required
                value={editProfForm.email}
                onChange={(e) => setEditProfForm({ ...editProfForm, email: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Especialidade" required>
                  <input
                    required
                    list="edit-prof-specialties"
                    value={editProfForm.specialty}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = (overview?.specialties || []).find(
                        (s) => s.name.toLowerCase() === val.toLowerCase()
                      );
                      setEditProfForm({
                        ...editProfForm,
                        specialty: val,
                        councilType: match?.councilType || editProfForm.councilType,
                      });
                    }}
                    className={inputClassName}
                  />
                  <datalist id="edit-prof-specialties">
                    {(overview?.specialties || []).map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </FormField>
                <FormField label="Conselho profissional" required>
                  <select
                    value={editProfForm.councilType}
                    onChange={(e) => setEditProfForm({ ...editProfForm, councilType: e.target.value })}
                    className={selectClassName}
                  >
                    {Object.values(CouncilType).map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <FormField label="Número de registro" required>
                    <input
                      required
                      value={editProfForm.councilNumber}
                      onChange={(e) => setEditProfForm({ ...editProfForm, councilNumber: e.target.value })}
                      className={`${inputClassName} font-mono`}
                    />
                  </FormField>
                </div>
                <FormField label="UF" required>
                  <select
                    value={editProfForm.councilUf}
                    onChange={(e) => setEditProfForm({ ...editProfForm, councilUf: e.target.value })}
                    className={`${selectClassName} font-mono`}
                  >
                    {BRAZILIAN_UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-2">
                <label className="flex items-start gap-2.5 text-xs text-[#7D5718] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editProfForm.councilIrregularAcknowledged}
                    onChange={(e) =>
                      setEditProfForm({
                        ...editProfForm,
                        councilIrregularAcknowledged: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-[#D8C29B]"
                  />
                  <span>
                    <strong>Registro ainda não está regular/validado no conselho</strong> — estou ciente e quero manter o alerta até a regularização.
                  </span>
                </label>
                {editProfForm.councilIrregularAcknowledged && (
                  <input
                    type="text"
                    value={editProfForm.councilIrregularNotes}
                    onChange={(e) =>
                      setEditProfForm({ ...editProfForm, councilIrregularNotes: e.target.value })
                    }
                    placeholder="Observação opcional sobre a pendência no conselho..."
                    className={inputClassName}
                  />
                )}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
              <input
                type="checkbox"
                checked={editProfForm.active}
                onChange={(e) => setEditProfForm({ ...editProfForm, active: e.target.checked })}
              />
              <span>Profissional ativo na clínica</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditProfTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingEditProf}>
                Salvar alterações
              </Button>
            </div>
          </form>
        </Modal>

        {/* Delete Professional Confirm */}
        <ConfirmDialog
          open={Boolean(deleteProfTarget)}
          onClose={() => setDeleteProfTarget(null)}
          onConfirm={handleDeleteProfessional}
          loading={deletingProf}
          title="Excluir Profissional"
          description={`Deseja excluir "${deleteProfTarget?.fullName}" do corpo clínico? Se houver agendamentos, prontuários ou lançamentos vinculados, o sistema impedirá a exclusão para preservar o histórico e recomendará desativar o cadastro.`}
          confirmLabel="Excluir profissional"
        />
      </div>
    );
  }

  // ==================== APROVAÇÕES ====================
  if (section === 'approvals') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-white border border-[#E3EAE6] rounded-xl w-fit">
            {[
              { id: 'PENDING_APPROVAL', label: 'Pendentes' },
              { id: 'APPROVED', label: 'Aprovados' },
              { id: 'REJECTED', label: 'Recusados' },
              { id: '', label: 'Todos' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRegFilter(tab.id as typeof regFilter)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  regFilter === tab.id ? 'bg-[#134E52] text-white' : 'text-[#68756F] hover:text-[#26332E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {activeRole === UserRole.RECEPTION && (
            <p className="text-xs text-[#68756F]">
              Recepção aprova apenas cadastros de pacientes. Profissionais são exclusivos do Gestor Geral.
            </p>
          )}
        </div>

        {registrations.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="w-5 h-5" />}
            title="Nenhum autocadastro neste filtro"
            description="Novas solicitações de pacientes e profissionais aparecerão aqui para conferência."
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                    <th className="py-3 px-5">Solicitante</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Conselho / Dados</th>
                    <th className="py-3 px-4">Data</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {registrations.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-[#26332E]">{r.fullName}</p>
                        <p className="text-xs text-[#68756F]">
                          {r.email} · {r.phone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-[#134E52]">
                        {r.userType === 'PROFESSIONAL' ? 'Profissional' : 'Paciente'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#68756F]">
                        {r.userType === 'PROFESSIONAL'
                          ? `${r.specialty} · ${r.councilType}/${r.councilUf} ${r.councilNumber}`
                          : `Nasc.: ${r.birthDate ? formatDateBR(r.birthDate) : '—'}`}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#68756F] tabular-nums">
                        {formatDateBR(r.createdAt)}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone={
                            r.status === 'APPROVED'
                              ? 'success'
                              : r.status === 'REJECTED'
                              ? 'error'
                              : 'warning'
                          }
                          label={
                            r.status === 'APPROVED'
                              ? 'Aprovado'
                              : r.status === 'REJECTED'
                              ? 'Recusado'
                              : 'Pendente'
                          }
                        />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {r.status === 'PENDING_APPROVAL' ? (
                          <Button size="sm" onClick={() => openReviewModal(r)}>
                            Analisar
                          </Button>
                        ) : (
                          <span className="text-xs text-[#68756F]">
                            {r.reviewedByName ? `Por ${r.reviewedByName}` : 'Revisado'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {reviewModal}
      </div>
    );
  }

  // ==================== CADASTRAR PROFISSIONAL ====================
  if (section === 'register-professional') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <form
          onSubmit={handleRegisterProfessional}
          className="lg:col-span-3 bg-white rounded-2xl border border-[#E3EAE6] p-6 sm:p-8 space-y-4"
        >
          <div>
            <h2 className="font-display text-xl font-bold text-[#26332E]">Cadastrar Profissional</h2>
            <p className="text-xs text-[#68756F] mt-1">
              Cadastre um novo profissional diretamente no corpo clínico com os mesmos dados do autocadastro.
            </p>
          </div>

          {profError && (
            <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141] space-y-1">
              <p className="font-semibold">{profError}</p>
              {Object.keys(profFieldErrors).length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5">
                  {Object.entries(profFieldErrors).flatMap(([field, msgs]) =>
                    (msgs || []).map((msg, idx) => (
                      <li key={`${field}-${idx}`}>
                        <strong>{PROF_FIELD_LABELS[field] || field}:</strong> {msg}
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Nome completo" required error={profFieldErrors.fullName?.[0]}>
              <input
                type="text"
                required
                value={profForm.fullName}
                onChange={(e) => {
                  setProfForm({ ...profForm, fullName: e.target.value });
                  clearProfFieldError('fullName');
                }}
                className={inputClassName}
                placeholder="Nome completo"
              />
            </FormField>
            <FormField label="Telefone / WhatsApp" required error={profFieldErrors.phone?.[0]}>
              <input
                type="tel"
                required
                value={profForm.phone}
                onChange={(e) => {
                  setProfForm({ ...profForm, phone: e.target.value });
                  clearProfFieldError('phone');
                }}
                className={inputClassName}
                placeholder="(11) 99999-0000"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="E-mail" required error={profFieldErrors.email?.[0]}>
              <input
                type="email"
                required
                value={profForm.email}
                onChange={(e) => {
                  setProfForm({ ...profForm, email: e.target.value });
                  clearProfFieldError('email');
                }}
                className={inputClassName}
                placeholder="profissional@clinica.com"
              />
            </FormField>
            <FormField
              label="Senha"
              required
              hint="Mín. 8 caracteres, 1 maiúscula e 1 número"
              error={profFieldErrors.password?.[0]}
            >
              <input
                type="password"
                required
                value={profForm.password}
                onChange={(e) => {
                  setProfForm({ ...profForm, password: e.target.value });
                  clearProfFieldError('password');
                }}
                className={inputClassName}
                placeholder="Crie uma senha forte"
              />
            </FormField>
          </div>

          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
            <p className="text-xs font-semibold text-[#134E52] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Identificação Profissional (conferida pelo Gestor)</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#26332E]">
                    Especialidade<span className="text-[#C45151] ml-0.5">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => openNewSpecialtyModal(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#134E52] hover:text-[#388D72] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Nova especialização</span>
                  </button>
                </div>
                <select
                  required
                  value={profForm.specialty}
                  onChange={(e) => {
                    const selectedName = e.target.value;
                    if (selectedName === '__new__') {
                      openNewSpecialtyModal(true);
                      return;
                    }
                    const matched = (overview?.specialties || []).find((s) => s.name === selectedName);
                    setProfForm({
                      ...profForm,
                      specialty: selectedName,
                      councilType: matched?.councilType ? matched.councilType : profForm.councilType,
                    });
                    clearProfFieldError('specialty');
                    if (matched?.councilType) {
                      clearProfFieldError('councilType');
                    }
                  }}
                  className={selectClassName}
                >
                  <option value="">Selecione a especialização...</option>
                  {(overview?.specialties || [])
                    .filter((s) => (s.active === undefined ? true : Boolean(s.active)) || s.name === profForm.specialty)
                    .map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.councilType ? `${s.name} (${s.councilType})` : s.name}
                      </option>
                    ))}
                  <option value="__new__">+ Cadastrar nova especialização...</option>
                </select>
                {profFieldErrors.specialty?.[0] && (
                  <p className="text-xs text-[#C45151]">{profFieldErrors.specialty[0]}</p>
                )}
              </div>
              <FormField label="Conselho profissional" required error={profFieldErrors.councilType?.[0]}>
                <select
                  value={profForm.councilType}
                  onChange={(e) => {
                    setProfForm({ ...profForm, councilType: e.target.value });
                    clearProfFieldError('councilType');
                  }}
                  className={selectClassName}
                >
                  {Object.values(CouncilType).map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <FormField label="Número de registro" required error={profFieldErrors.councilNumber?.[0]}>
                  <input
                    type="text"
                    required
                    value={profForm.councilNumber}
                    onChange={(e) => {
                      setProfForm({ ...profForm, councilNumber: e.target.value });
                      clearProfFieldError('councilNumber');
                    }}
                    className={`${inputClassName} font-mono`}
                    placeholder="Ex: 06/123456"
                  />
                </FormField>
              </div>
              <FormField label="UF" required error={profFieldErrors.councilUf?.[0]}>
                <input
                  type="text"
                  required
                  maxLength={2}
                  value={profForm.councilUf}
                  onChange={(e) => {
                    setProfForm({ ...profForm, councilUf: e.target.value.toUpperCase() });
                    clearProfFieldError('councilUf');
                  }}
                  className={`${inputClassName} uppercase font-mono`}
                  placeholder="SP"
                />
              </FormField>
            </div>
            <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-2">
              <label className="flex items-start gap-2.5 text-xs text-[#7D5718] cursor-pointer">
                <input
                  type="checkbox"
                  checked={profForm.councilIrregularAcknowledged}
                  onChange={(e) =>
                    setProfForm({ ...profForm, councilIrregularAcknowledged: e.target.checked })
                  }
                  className="mt-0.5 rounded border-[#D8C29B]"
                />
                <span>
                  <strong>Registro ainda não está regular/validado no conselho</strong> — estou ciente e quero cadastrar com alerta até a regularização.
                </span>
              </label>
              {profForm.councilIrregularAcknowledged && (
                <input
                  type="text"
                  value={profForm.councilIrregularNotes}
                  onChange={(e) => setProfForm({ ...profForm, councilIrregularNotes: e.target.value })}
                  placeholder="Observação opcional sobre a pendência no conselho..."
                  className={inputClassName}
                />
              )}
            </div>
          </div>

          <Button type="submit" variant="primary" size="lg" loading={profSubmitting} className="w-full">
            <Stethoscope className="w-4 h-4" />
            <span>Cadastrar profissional</span>
          </Button>
        </form>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#26332E]">Corpo Clínico Cadastrado</h3>
            <span className="text-xs font-medium text-[#68756F] tabular-nums">{professionals.length}</span>
          </div>
          <div className="divide-y divide-[#EEF3F0]">
            {professionals.length === 0 ? (
              <p className="text-xs text-[#68756F] py-3">Nenhum profissional cadastrado.</p>
            ) : (
              professionals.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#26332E] truncate">{p.fullName}</p>
                    <p className="text-xs text-[#68756F] truncate">
                      {p.specialty} · {p.councilType}/{p.councilUf} {p.councilNumber}
                    </p>
                  </div>
                  <StatusIndicator
                    tone={p.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                    label={
                      p.verificationStatus === 'VERIFIED'
                        ? 'Verificado'
                        : p.verificationStatus === 'IRREGULAR_ACKNOWLEDGED'
                        ? 'Alerta: Regularizar'
                        : 'Pendente'
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>
        {specialtyModal}
      </div>
    );
  }

  // ==================== FUNÇÕES DE USUÁRIOS ====================
  if (section === 'users' || section === 'user-roles') {
    return <div className="space-y-5">{usersTableSection}</div>;
  }

  // ==================== REGRAS GERAIS DA CLÍNICA ====================
  return (
    <div className="space-y-6">
      {/* Regras & Acesso Extraordinário */}
      <form onSubmit={handleSaveSettings} className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-[#134E52]" />
          <h2 className="text-base font-semibold text-[#26332E]">Regras Gerais da Clínica e Acesso Extraordinário</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FormField label="Antecedência para Cancelamento (h)">
            <input
              type="number"
              value={settingsForm.cancellationPolicyHours}
              onChange={(e) =>
                setSettingsForm({ ...settingsForm, cancellationPolicyHours: Number(e.target.value) })
              }
              className={`${inputClassName} font-mono`}
            />
          </FormField>
          <FormField label="Taxa de falta (%)">
            <input
              type="number"
              value={settingsForm.noShowFeePercent}
              onChange={(e) => setSettingsForm({ ...settingsForm, noShowFeePercent: Number(e.target.value) })}
              className={`${inputClassName} font-mono`}
            />
          </FormField>
          <FormField
            label="Retenção de áudio — Anamnese por Voz (h)"
            hint="Exclusão automática do áudio temporário (distinta do prontuário)."
          >
            <input
              type="number"
              min={1}
              max={720}
              value={settingsForm.voiceAudioRetentionHours}
              onChange={(e) =>
                setSettingsForm({ ...settingsForm, voiceAudioRetentionHours: Number(e.target.value) })
              }
              className={`${inputClassName} font-mono`}
            />
          </FormField>
        </div>

        <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
          <label className="flex items-center gap-2 text-xs font-medium text-[#26332E] cursor-pointer">
            <input
              type="checkbox"
              checked={settingsForm.receptionCanApprove}
              onChange={(e) => setSettingsForm({ ...settingsForm, receptionCanApprove: e.target.checked })}
            />
            <span>Permitir aprovação do acesso extraordinário com limite (Secretária e Gestor)</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Limite Secretária (min)">
              <input
                type="number"
                value={settingsForm.receptionMaxMinutes}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, receptionMaxMinutes: Number(e.target.value) })
                }
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Limite Gestor (min)">
              <input
                type="number"
                value={settingsForm.managerMaxMinutes}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, managerMaxMinutes: Number(e.target.value) })
                }
                className={`${inputClassName} font-mono`}
              />
            </FormField>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit">
            <CheckCircle2 className="w-4 h-4" />
            <span>Salvar configurações</span>
          </Button>
        </div>
      </form>

      {/* Canais de Notificação, WhatsApp Business & Lembretes */}
      {notifChannels && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#134E52]" />
              <h2 className="text-base font-semibold text-[#26332E]">
                Canais de Notificação, Lembretes e WhatsApp Business
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusIndicator
                tone={notifChannels.whatsappProviderStatus === 'READY' ? 'success' : 'warning'}
                label={
                  notifChannels.whatsappProviderStatus === 'READY'
                    ? 'WhatsApp Cloud API Pronto'
                    : notifChannels.whatsappProviderStatus === 'DISABLED'
                      ? 'WhatsApp Desativado'
                      : 'WhatsApp sem credenciais Meta no .env'
                }
              />
              <StatusIndicator
                tone={notifChannels.emailProviderStatus === 'READY' ? 'success' : 'neutral'}
                label={
                  notifChannels.emailProviderStatus === 'READY' ? 'SMTP Pronto' : 'SMTP não configurado'
                }
              />
            </div>
          </div>

          <p className="text-xs text-[#68756F] bg-[#F8FAF9] border border-[#E3EAE6] rounded-xl p-3">
            {notifChannels.privacyRuleNotice}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE6] cursor-pointer">
              <input
                type="checkbox"
                checked={notifChannels.pushEnabled}
                onChange={(e) => setNotifChannels({ ...notifChannels, pushEnabled: e.target.checked })}
              />
              <span className="font-medium text-[#26332E]">Push Mobile (Expo)</span>
            </label>
            <label className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE6] cursor-pointer">
              <input
                type="checkbox"
                checked={notifChannels.whatsappEnabled}
                onChange={(e) => setNotifChannels({ ...notifChannels, whatsappEnabled: e.target.checked })}
              />
              <span className="font-medium text-[#26332E]">WhatsApp Business (Meta API)</span>
            </label>
            <label className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE6] cursor-pointer">
              <input
                type="checkbox"
                checked={notifChannels.emailEnabled}
                onChange={(e) => setNotifChannels({ ...notifChannels, emailEnabled: e.target.checked })}
              />
              <span className="font-medium text-[#26332E]">E-mail Transacional (SMTP)</span>
            </label>
            <label className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE6] cursor-pointer">
              <input
                type="checkbox"
                checked={notifChannels.sendConfirmationImmediately}
                onChange={(e) =>
                  setNotifChannels({ ...notifChannels, sendConfirmationImmediately: e.target.checked })
                }
              />
              <span className="font-medium text-[#26332E]">Confirmar agendamento na hora</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="WhatsApp Phone Number ID (Meta)"
              hint="Token e App Secret devem ser configurados exclusivamente em variáveis de ambiente do servidor."
            >
              <input
                type="text"
                value={notifChannels.whatsappPhoneNumberId || ''}
                onChange={(e) =>
                  setNotifChannels({ ...notifChannels, whatsappPhoneNumberId: e.target.value })
                }
                className={`${inputClassName} font-mono`}
                placeholder="Ex: 109283746510293"
              />
            </FormField>
            <FormField label="WhatsApp Business Account ID (WABA)">
              <input
                type="text"
                value={notifChannels.whatsappBusinessAccountId || ''}
                onChange={(e) =>
                  setNotifChannels({ ...notifChannels, whatsappBusinessAccountId: e.target.value })
                }
                className={`${inputClassName} font-mono`}
                placeholder="Ex: 204958172635490"
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button
              type="button"
              variant="secondary"
              loading={dispatchingReminders}
              onClick={async () => {
                setDispatchingReminders(true);
                try {
                  const res = await api.post<{
                    dispatchedCount: number;
                    skippedDuplicateCount: number;
                  }>('/api/v1/notifications/dispatch-reminders', { horizonHours: 24 });
                  onToast(
                    `Lembretes processados: ${res.dispatchedCount} enviado(s), ${res.skippedDuplicateCount} duplicado(s) ignorado(s).`
                  );
                  loadAll();
                } catch (err: unknown) {
                  onToast(err instanceof Error ? err.message : 'Erro ao disparar lembretes.', 'error');
                } finally {
                  setDispatchingReminders(false);
                }
              }}
            >
              <Send className="w-4 h-4" />
              <span>Disparar lembretes (próximas 24h)</span>
            </Button>

            <Button
              type="button"
              loading={channelSaving}
              onClick={async () => {
                setChannelSaving(true);
                try {
                  const res = await api.patch<{ channels: ClinicNotificationChannelConfigDTO }>(
                    '/api/v1/notifications/channels',
                    {
                      whatsappEnabled: notifChannels.whatsappEnabled,
                      whatsappPhoneNumberId: notifChannels.whatsappPhoneNumberId || null,
                      whatsappBusinessAccountId: notifChannels.whatsappBusinessAccountId || null,
                      emailEnabled: notifChannels.emailEnabled,
                      pushEnabled: notifChannels.pushEnabled,
                      reminderHoursBefore: notifChannels.reminderHoursBefore,
                      sendConfirmationImmediately: notifChannels.sendConfirmationImmediately,
                    }
                  );
                  setNotifChannels(res.channels);
                  onToast('Canais de notificação salvos.');
                } catch (err: unknown) {
                  onToast(err instanceof Error ? err.message : 'Erro ao salvar canais.', 'error');
                } finally {
                  setChannelSaving(false);
                }
              }}
            >
              <Bell className="w-4 h-4" />
              <span>Salvar canais</span>
            </Button>
          </div>

          {notifDispatches.length > 0 && (
            <div className="pt-3 border-t border-[#EEF3F0] space-y-2">
              <p className="text-xs font-semibold text-[#26332E]">
                Histórico recente de envios (sem conteúdo clínico)
              </p>
              <div className="divide-y divide-[#EEF3F0] max-h-56 overflow-y-auto">
                {notifDispatches.slice(0, 10).map((d) => (
                  <div key={d.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#26332E] truncate">
                        [{d.channel}] {d.title} · {d.recipientMasked || 'usuário'}
                      </p>
                      <p className="text-[#68756F] truncate">{d.safeBodyPreview}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusIndicator
                        tone={
                          d.status === 'SENT'
                            ? 'success'
                            : d.status === 'BLOCKED_SENSITIVE_CONTENT' || d.status === 'FAILED'
                              ? 'error'
                              : 'warning'
                        }
                        label={d.status}
                      />
                      <span className="font-mono text-[#68756F]">{formatDateTimeBR(d.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Backup e Contingência */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#134E52]" />
            <h2 className="text-base font-semibold text-[#26332E]">Backup Verificável e Contingência da Clínica</h2>
          </div>
          <Button
            type="button"
            variant="secondary"
            loading={backupLoading}
            onClick={async () => {
              setBackupLoading(true);
              try {
                const res = await api.get<{
                  snapshot: {
                    exportedAtUtc: string;
                    checksumSha256: string;
                    counts: Record<string, number>;
                  } & Record<string, unknown>;
                }>('/api/v1/clinic/backup/export');
                const snap = res.snapshot;
                const verRes = await api.post<{ integrity: { valid: boolean } }>('/api/v1/clinic/backup/verify', {
                  snapshot: snap,
                });
                setLastBackupSnapshot({
                  exportedAtUtc: snap.exportedAtUtc,
                  checksumSha256: snap.checksumSha256,
                  counts: snap.counts,
                  verified: verRes.integrity.valid,
                  raw: snap,
                });
                const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `conectaclin-backup-${snap.exportedAtUtc.slice(0, 10)}.json`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                onToast('Snapshot de backup gerado e validado com SHA-256.');
              } catch (err: unknown) {
                onToast(err instanceof Error ? err.message : 'Erro ao exportar backup.', 'error');
              } finally {
                setBackupLoading(false);
              }
            }}
          >
            <Database className="w-4 h-4" />
            <span>Exportar e verificar snapshot (.json)</span>
          </Button>
        </div>
        <p className="text-xs text-[#68756F]">
          Gera um snapshot completo isolado por clínica com assinatura de integridade SHA-256 para testes de restauração e auditoria de continuidade de negócio.
        </p>
        {lastBackupSnapshot && (
          <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-xs space-y-1">
            <p className="font-semibold text-[#134E52]">
              Último snapshot: {formatDateTimeBR(lastBackupSnapshot.exportedAtUtc)} · Integridade:{' '}
              {lastBackupSnapshot.verified ? 'SHA-256 Válido' : 'Divergência'}
            </p>
            <p className="font-mono text-[#68756F] break-all">SHA-256: {lastBackupSnapshot.checksumSha256}</p>
          </div>
        )}
      </div>
    </div>
  );
}
