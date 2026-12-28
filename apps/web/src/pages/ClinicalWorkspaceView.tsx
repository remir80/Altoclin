import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ClipboardCheck,
  Clock,
  Eye,
  FilePlus2,
  FileText,
  History,
  KeyRound,
  Lock,
  Mic,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  CLINICAL_SHARE_CATEGORY_LABELS,
  ClinicalRecordStatus,
  ClinicalShareCategory,
  ClinicalShareStatus,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  type ClinicalAttachmentDTO,
  type ClinicalRecordDTO,
  type ClinicalShareDTO,
  type ClinicalSpecialtyTemplateDTO,
  type SpecialtyFieldDefinition,
} from '@conectaclin/shared';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FormField,
  inputClassName,
  Modal,
  StatusIndicator,
  TableSkeleton,
} from '@conectaclin/ui';
import { SpecialtyTemplatesView } from './SpecialtyTemplatesView.tsx';
import { VoiceAnamnesisPanel } from '../components/VoiceAnamnesisPanel.tsx';

export type ClinicalSection =
  | 'clinical'
  | 'clinical-queue'
  | 'clinical-consultation'
  | 'clinical-chart'
  | 'clinical-shares'
  | 'clinical-templates';

interface QueueAppointmentItem {
  id: string;
  unitId: string;
  unitName: string;
  roomId: string | null;
  roomName: string | null;
  patientId: string;
  patientName: string;
  patientSocialName: string | null;
  patientBirthDate: string;
  patientPhone: string;
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  startAtUtc: string;
  endAtUtc: string;
  status: string;
  checkInAt: string | null;
  queueOrder: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  clinicalRecordId: string | null;
  clinicalRecordStatus: string | null;
  clinicalRecordVersion: number | null;
}

interface PatientDetailCard {
  id: string;
  fullName: string;
  socialName: string | null;
  birthDate: string;
  cpfMasked: string | null;
  phone: string;
  email: string | null;
  emergencyContact: string | null;
  legalGuardian: string | null;
  insuranceInfo: string | null;
}

interface DashboardPayload {
  accessMode: string;
  extraordinarySession: { expiresAt: string; reason: string } | null;
  workWindowToday: { startTime: string; endTime: string } | null;
  professional: {
    id: string;
    fullName: string;
    specialty: string;
    councilType: string;
    councilNumber: string;
    councilUf: string;
  } | null;
  metrics: {
    waitingQueue: number;
    inProgressCount: number;
    completedToday: number;
    draftCount: number;
    finalizedCount: number;
    activeSharesReceived: number;
    activeSharesGranted: number;
  };
  queue: QueueAppointmentItem[];
}

interface ClinicalWorkspaceProps {
  section: ClinicalSection;
  initialAppointmentId?: string | null;
  initialPatientId?: string | null;
  initialRecordId?: string | null;
  onClearLaunchContext?: () => void;
  onIssueDocument?: (ctx: {
    patientId?: string;
    appointmentId?: string | null;
    clinicalRecordId?: string | null;
  }) => void;
  onNavigate: (tab: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const APPT_STATUS_UI: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'teal' }> = {
  SCHEDULED: { label: 'Agendada', tone: 'teal' },
  CONFIRMED: { label: 'Confirmada', tone: 'success' },
  CHECKED_IN: { label: 'Aguardando (Check-in)', tone: 'warning' },
  IN_PROGRESS: { label: 'Em atendimento', tone: 'teal' },
  COMPLETED: { label: 'Finalizada', tone: 'success' },
  CANCELLED: { label: 'Cancelada', tone: 'neutral' },
  NO_SHOW: { label: 'Falta', tone: 'error' },
};

const VERSION_LABELS: Record<string, string> = {
  CREATED: 'Início do atendimento',
  AUTOSAVE: 'Rascunho automático',
  UPDATED: 'Salvamento manual',
  FINALIZED: 'Finalização e bloqueio',
  ADDENDUM_ADDED: 'Retificação por adendo',
};

function defaultValidUntilLocal(): string {
  const d = new Date(Date.now() + 7 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ClinicalWorkspaceView({
  section,
  initialAppointmentId,
  initialPatientId,
  initialRecordId,
  onClearLaunchContext,
  onIssueDocument,
  onNavigate,
  onToast,
}: ClinicalWorkspaceProps) {
  const [gateError, setGateError] = useState<{ code?: string; message: string; workWindowToday?: any } | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [templates, setTemplates] = useState<ClinicalSpecialtyTemplateDTO[]>([]);

  // Queue filters
  const [queueSearch, setQueueSearch] = useState('');
  const [queueStatusFilter, setQueueStatusFilter] = useState('');

  // Consultation Workspace
  const [activeRecordId, setActiveRecordId] = useState<string | null>(initialRecordId || null);
  const [activeRecord, setActiveRecord] = useState<ClinicalRecordDTO | null>(null);
  const [activePatient, setActivePatient] = useState<PatientDetailCard | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<ClinicalSpecialtyTemplateDTO | null>(null);
  const [loadingRecord, setLoadingRecord] = useState(false);

  const [formState, setFormState] = useState({
    chiefComplaint: '',
    anamnesis: '',
    assessment: '',
    clinicalEvolution: '',
    conductPlan: '',
    specialtyData: {} as Record<string, unknown>,
    templateId: '' as string,
  });
  const [dirty, setDirty] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastAutosavedAt, setLastAutosavedAt] = useState<string | null>(null);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  // Consultation side tab: history | attachments | versions
  const [consultSideTab, setConsultSideTab] = useState<'history' | 'attachments' | 'versions'>('history');
  const [consultationMode, setConsultationMode] = useState<'form' | 'voice'>('form');
  const [permittedHistory, setPermittedHistory] = useState<ClinicalRecordDTO[]>([]);

  // Addendum form (for finalized records)
  const [addendumForm, setAddendumForm] = useState({ reason: '', content: '' });
  const [savingAddendum, setSavingAddendum] = useState(false);

  // Attachment upload & viewer
  const [attachmentModalOpen, setAttachmentModalOpen] = useState(false);
  const [attachmentForm, setAttachmentForm] = useState({
    title: '',
    category: 'EXAME_COMPLEMENTAR',
    mimeType: 'text/plain',
    contentText: '',
    contentBase64: '',
    releasedToPatient: false,
  });
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    title: string;
    mimeType: string;
    content?: string;
    contentBase64?: string;
  } | null>(null);

  // Chart (Prontuário e Histórico)
  const [linkedPatients, setLinkedPatients] = useState<PatientDetailCard[]>([]);
  const [chartPatientId, setChartPatientId] = useState<string>(initialPatientId || '');
  const [chartPatient, setChartPatient] = useState<PatientDetailCard | null>(null);
  const [chartRecords, setChartRecords] = useState<ClinicalRecordDTO[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartFilters, setChartFilters] = useState({ q: '', status: '', specialty: '', from: '', to: '' });

  // Shares (Compartilhamentos)
  const [shares, setShares] = useState<ClinicalShareDTO[]>([]);
  const [colleagues, setColleagues] = useState<
    Array<{ id: string; fullName: string; specialty: string; councilType: string; councilNumber: string; councilUf: string }>
  >([]);
  const [shareForm, setShareForm] = useState({
    patientId: '',
    targetProfessionalId: '',
    infoCategory: ClinicalShareCategory.EVOLUTION as ClinicalShareCategory,
    purpose: '',
    validUntilLocal: defaultValidUntilLocal(),
  });
  const [creatingShare, setCreatingShare] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ClinicalShareDTO | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  const autosaveTimerRef = useRef<number | null>(null);

  const loadDashboardAndTemplates = async () => {
    setLoadingDashboard(true);
    try {
      const [dashRes, tplRes, patRes] = await Promise.all([
        api.get<DashboardPayload>('/api/v1/clinical/dashboard'),
        api.get<{ templates: ClinicalSpecialtyTemplateDTO[] }>('/api/v1/clinical/templates'),
        api.get<{ patients: PatientDetailCard[] }>('/api/v1/patients'),
      ]);
      setGateError(null);
      setDashboard(dashRes);
      setTemplates(tplRes.templates);
      setLinkedPatients(patRes.patients);
      if (patRes.patients[0] && !chartPatientId) {
        setChartPatientId(initialPatientId || patRes.patients[0].id);
      }
      if (patRes.patients[0] && !shareForm.patientId) {
        setShareForm((f) => ({ ...f, patientId: patRes.patients[0].id }));
      }
    } catch (err: any) {
      if (err?.status === 403 || err?.code === 'OUTSIDE_WORK_HOURS' || err?.code === 'NOT_VERIFIED') {
        setGateError({
          code: err?.code,
          message: err?.message || 'Acesso clínico bloqueado fora do horário de trabalho.',
          workWindowToday: err?.workWindowToday,
        });
      } else {
        onToast(err instanceof Error ? err.message : 'Erro ao carregar painel clínico.', 'error');
      }
    } finally {
      setLoadingDashboard(false);
    }
  };

  const loadRecordDetail = async (recordId: string) => {
    setLoadingRecord(true);
    try {
      const res = await api.get<{
        record: ClinicalRecordDTO;
        patient: PatientDetailCard;
        template: ClinicalSpecialtyTemplateDTO | null;
      }>(`/api/v1/clinical/records/${recordId}`);

      setActiveRecordId(recordId);
      setActiveRecord(res.record);
      setActivePatient(res.patient);
      setActiveTemplate(res.template);
      setFormState({
        chiefComplaint: res.record.chiefComplaint || '',
        anamnesis: res.record.anamnesis || '',
        assessment: res.record.assessment || '',
        clinicalEvolution: res.record.clinicalEvolution || '',
        conductPlan: res.record.conductPlan || '',
        specialtyData: res.record.specialtyData || {},
        templateId: res.record.templateId || res.template?.id || '',
      });
      setLastAutosavedAt(res.record.lastAutosavedAt || null);
      setDirty(false);
      setAutosaveStatus('idle');

      // Load permitted history of this patient in background for side panel
      try {
        const chartRes = await api.get<{ records: ClinicalRecordDTO[] }>(
          `/api/v1/clinical/patients/${res.record.patientId}/chart`
        );
        setPermittedHistory(chartRes.records.filter((r) => r.id !== recordId));
      } catch {
        setPermittedHistory([]);
      }
    } catch (err: any) {
      onToast(err instanceof Error ? err.message : 'Erro ao abrir prontuário do atendimento.', 'error');
    } finally {
      setLoadingRecord(false);
    }
  };

  const handleStartEncounter = async (appointmentId: string) => {
    try {
      const res = await api.post<{ recordId: string; message: string }>(
        `/api/v1/clinical/appointments/${appointmentId}/start`
      );
      onToast(res.message);
      await loadRecordDetail(res.recordId);
      await loadDashboardAndTemplates();
      if (section !== 'clinical-consultation') {
        onNavigate('clinical-consultation');
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao iniciar atendimento.', 'error');
    }
  };

  const loadChart = async (patientId: string, filters = chartFilters) => {
    if (!patientId) return;
    setChartLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.q) qs.set('q', filters.q);
      if (filters.status) qs.set('status', filters.status);
      if (filters.specialty) qs.set('specialty', filters.specialty);
      if (filters.from) qs.set('from', filters.from);
      if (filters.to) qs.set('to', filters.to);
      const res = await api.get<{ patient: PatientDetailCard; records: ClinicalRecordDTO[] }>(
        `/api/v1/clinical/patients/${patientId}/chart${qs.toString() ? `?${qs.toString()}` : ''}`
      );
      setChartPatient(res.patient);
      setChartRecords(res.records);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar prontuário do paciente.', 'error');
      setChartRecords([]);
    } finally {
      setChartLoading(false);
    }
  };

  const loadSharesData = async () => {
    try {
      const [shRes, colRes, patRes] = await Promise.all([
        api.get<{ shares: ClinicalShareDTO[] }>('/api/v1/clinical/shares'),
        api.get<{ colleagues: typeof colleagues }>('/api/v1/clinical/colleagues'),
        api.get<{ patients: PatientDetailCard[] }>('/api/v1/patients'),
      ]);
      setShares(shRes.shares);
      setColleagues(colRes.colleagues);
      setLinkedPatients(patRes.patients);
      if (colRes.colleagues[0] && !shareForm.targetProfessionalId) {
        setShareForm((f) => ({ ...f, targetProfessionalId: colRes.colleagues[0].id }));
      }
      if (patRes.patients[0] && !shareForm.patientId) {
        setShareForm((f) => ({ ...f, patientId: patRes.patients[0].id }));
      }
    } catch (err: any) {
      if (err?.status === 403 || err?.code === 'OUTSIDE_WORK_HOURS') {
        setGateError({ code: err?.code, message: err?.message || 'Acesso bloqueado fora do horário.' });
      } else {
        onToast(err instanceof Error ? err.message : 'Erro ao carregar compartilhamentos.', 'error');
      }
    }
  };

  useEffect(() => {
    if (section === 'clinical-templates') return;
    loadDashboardAndTemplates();
  }, [section]);

  useEffect(() => {
    if (initialAppointmentId) {
      handleStartEncounter(initialAppointmentId);
      onClearLaunchContext?.();
    } else if (initialRecordId) {
      loadRecordDetail(initialRecordId);
      onClearLaunchContext?.();
    } else if (initialPatientId) {
      setChartPatientId(initialPatientId);
      loadChart(initialPatientId);
      onClearLaunchContext?.();
    }
  }, [initialAppointmentId, initialPatientId, initialRecordId]);

  useEffect(() => {
    if (section === 'clinical-chart' && chartPatientId && !gateError) {
      loadChart(chartPatientId);
    }
    if (section === 'clinical-shares' && !gateError) {
      loadSharesData();
    }
  }, [section, chartPatientId, gateError]);

  // Automatic draft saving (debounced) when record is DRAFT and own record
  useEffect(() => {
    if (
      !activeRecord ||
      !activeRecord.isOwnRecord ||
      activeRecord.status !== ClinicalRecordStatus.DRAFT ||
      !dirty
    ) {
      return;
    }

    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = window.setTimeout(async () => {
      setAutosaveStatus('saving');
      try {
        const res = await api.put<{ version: number; lastAutosavedAt: string }>(
          `/api/v1/clinical/records/${activeRecord.id}`,
          {
            ...formState,
            isAutosave: true,
          }
        );
        setLastAutosavedAt(res.lastAutosavedAt);
        setAutosaveStatus('saved');
        setDirty(false);
        setActiveRecord((prev) => (prev ? { ...prev, version: res.version, lastAutosavedAt: res.lastAutosavedAt } : prev));
      } catch {
        setAutosaveStatus('error');
      }
    }, 1200);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [formState, dirty, activeRecord?.id, activeRecord?.status]);

  const handleManualSaveDraft = async () => {
    if (!activeRecord) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    setAutosaveStatus('saving');
    try {
      const res = await api.put<{ version: number; lastAutosavedAt: string; message: string }>(
        `/api/v1/clinical/records/${activeRecord.id}`,
        { ...formState, isAutosave: false }
      );
      setLastAutosavedAt(res.lastAutosavedAt);
      setAutosaveStatus('saved');
      setDirty(false);
      onToast(res.message);
      await loadRecordDetail(activeRecord.id);
    } catch (err: unknown) {
      setAutosaveStatus('error');
      onToast(err instanceof Error ? err.message : 'Erro ao salvar rascunho.', 'error');
    }
  };

  const handleFinalizeConfirm = async () => {
    if (!activeRecord) return;
    setFinalizing(true);
    try {
      const res = await api.post<{ message: string }>(`/api/v1/clinical/records/${activeRecord.id}/finalize`, {
        ...formState,
        confirmFinalization: true,
      });
      setConfirmFinalizeOpen(false);
      setDirty(false);
      onToast(res.message);
      await loadRecordDetail(activeRecord.id);
      await loadDashboardAndTemplates();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao finalizar atendimento.', 'error');
    } finally {
      setFinalizing(false);
    }
  };

  const handleCreateAddendum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    setSavingAddendum(true);
    try {
      const res = await api.post<{ message: string }>(`/api/v1/clinical/records/${activeRecord.id}/addenda`, addendumForm);
      onToast(res.message);
      setAddendumForm({ reason: '', content: '' });
      await loadRecordDetail(activeRecord.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao registrar adendo.', 'error');
    } finally {
      setSavingAddendum(false);
    }
  };

  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    setUploadingAttachment(true);
    try {
      const res = await api.post<{ message: string }>(`/api/v1/clinical/records/${activeRecord.id}/attachments`, {
        title: attachmentForm.title,
        category: attachmentForm.category,
        mimeType: attachmentForm.mimeType,
        contentText: attachmentForm.contentBase64 ? undefined : attachmentForm.contentText,
        contentBase64: attachmentForm.contentBase64 || undefined,
        releasedToPatient: attachmentForm.releasedToPatient,
      });
      onToast(res.message);
      setAttachmentModalOpen(false);
      setAttachmentForm({
        title: '',
        category: 'EXAME_COMPLEMENTAR',
        mimeType: 'text/plain',
        contentText: '',
        contentBase64: '',
        releasedToPatient: false,
      });
      await loadRecordDetail(activeRecord.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar anexo clínico.', 'error');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleOpenAttachment = async (att: ClinicalAttachmentDTO) => {
    try {
      const res = await api.get<typeof previewDoc>(`/api/v1/clinical/attachments/${att.id}/content`);
      setPreviewDoc(res);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Acesso negado ao anexo clínico.', 'error');
    }
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingShare(true);
    try {
      const validUntilIso = new Date(shareForm.validUntilLocal).toISOString();
      const res = await api.post<{ message: string }>('/api/v1/clinical/shares', {
        patientId: shareForm.patientId,
        targetProfessionalId: shareForm.targetProfessionalId,
        infoCategory: shareForm.infoCategory,
        purpose: shareForm.purpose,
        validUntil: validUntilIso,
      });
      onToast(res.message);
      setShareForm((f) => ({ ...f, purpose: '' }));
      await loadSharesData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao conceder compartilhamento.', 'error');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShare = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await api.post<{ message: string }>(`/api/v1/clinical/shares/${revokeTarget.id}/revoke`, {
        reason: revokeReason || 'Revogado pelo profissional responsável',
      });
      onToast(res.message);
      setRevokeTarget(null);
      setRevokeReason('');
      await loadSharesData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao revogar compartilhamento.', 'error');
    } finally {
      setRevoking(false);
    }
  };

  const updateSpecialtyField = (key: string, value: unknown) => {
    setFormState((prev) => ({
      ...prev,
      specialtyData: { ...prev.specialtyData, [key]: value },
    }));
    setDirty(true);
  };

  const updateCommonField = (field: 'chiefComplaint' | 'anamnesis' | 'assessment' | 'clinicalEvolution' | 'conductPlan', value: string) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
  };

  if (section === 'clinical-templates') {
    return <SpecialtyTemplatesView onToast={onToast} />;
  }

  if (loadingDashboard) {
    return <TableSkeleton rows={5} cols={4} />;
  }

  // Schedule / Extraordinary Gate Lock Screen
  if (gateError) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 sm:p-8 max-w-2xl space-y-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF8EB] border border-[#F0D9AC] text-[#A96A12] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#134E52]">Proteção de Acesso Clínico Ativada</h2>
            <p className="text-sm text-[#26332E] leading-relaxed">{gateError.message}</p>
            {gateError.workWindowToday && (
              <p className="text-xs text-[#68756F] font-mono tabular-nums pt-1">
                Janela configurada para hoje: {gateError.workWindowToday.startTime} às {gateError.workWindowToday.endTime}
              </p>
            )}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-xs text-[#68756F]">
          O acesso extraordinário autoriza somente a exceção de horário mediante aprovação administrativa e token único — nunca amplia permissões sobre prontuários de outros profissionais.
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={() => onNavigate('extraordinary')}>
            <KeyRound className="w-4 h-4" />
            <span>Solicitar ou ativar acesso extraordinário</span>
          </Button>
          <Button variant="secondary" onClick={loadDashboardAndTemplates}>
            <RefreshCw className="w-4 h-4" />
            <span>Verificar novamente</span>
          </Button>
        </div>
      </div>
    );
  }

  const queueItems = dashboard?.queue || [];
  const filteredQueue = queueItems.filter((item) => {
    if (queueStatusFilter && item.status !== queueStatusFilter) return false;
    if (queueSearch.trim()) {
      const q = queueSearch.trim().toLowerCase();
      return (
        item.patientName.toLowerCase().includes(q) ||
        item.serviceName.toLowerCase().includes(q) ||
        item.unitName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // ===========================================================================
  // VIEW 1 & 2: PAINEL CLÍNICO & LISTA DE ATENDIMENTOS
  // ===========================================================================
  if (section === 'clinical' || section === 'clinical-queue') {
    const m = dashboard?.metrics;
    const prof = dashboard?.professional;
    return (
      <div className="space-y-6">
        {/* Extraordinary session indicator or normal schedule bar */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#134E52]">
                {prof ? `${prof.fullName} · ${prof.specialty}` : 'Painel Clínico'}
              </p>
              <p className="text-xs text-[#68756F]">
                {prof ? `${prof.councilType}/${prof.councilUf} ${prof.councilNumber}` : ''}{' '}
                {dashboard?.workWindowToday
                  ? `· Expediente hoje: ${dashboard.workWindowToday.startTime} às ${dashboard.workWindowToday.endTime}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {dashboard?.accessMode === 'EXTRAORDINARY_ACTIVE' && dashboard.extraordinarySession ? (
              <StatusIndicator
                tone="warning"
                label={`Acesso Extraordinário até ${formatTimeBR(dashboard.extraordinarySession.expiresAt)}`}
              />
            ) : (
              <StatusIndicator tone="success" label="Expediente regular autorizado" />
            )}
            <Button size="sm" variant="secondary" onClick={loadDashboardAndTemplates}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </Button>
          </div>
        </div>

        {/* Metrics KPI grid */}
        {section === 'clinical' && m && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs font-medium text-[#68756F]">Aguardando (Check-in)</p>
              <p className="text-2xl font-bold text-[#134E52] font-mono tabular-nums mt-1">{m.waitingQueue}</p>
              <p className="text-[11px] text-[#68756F] mt-1">Pacientes prontos na recepção</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs font-medium text-[#68756F]">Em Atendimento / Rascunhos</p>
              <p className="text-2xl font-bold text-[#134E52] font-mono tabular-nums mt-1">
                {m.inProgressCount} <span className="text-xs font-normal text-[#68756F]">({m.draftCount} rascunhos)</span>
              </p>
              <p className="text-[11px] text-[#68756F] mt-1">Com salvamento automático ativo</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs font-medium text-[#68756F]">Prontuários Finalizados</p>
              <p className="text-2xl font-bold text-[#388D72] font-mono tabular-nums mt-1">{m.finalizedCount}</p>
              <p className="text-[11px] text-[#68756F] mt-1">{m.completedToday} concluídos hoje</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
              <p className="text-xs font-medium text-[#68756F]">Compartilhamentos Ativos</p>
              <p className="text-2xl font-bold text-[#134E52] font-mono tabular-nums mt-1">
                {m.activeSharesReceived + m.activeSharesGranted}
              </p>
              <p className="text-[11px] text-[#68756F] mt-1">
                {m.activeSharesReceived} recebidos · {m.activeSharesGranted} concedidos
              </p>
            </div>
          </div>
        )}

        {/* Queue / Atendimentos table */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#EEF3F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#134E52]">
                Fluxo de Atendimento Clínico (Agenda → Check-in → Consulta → Finalização)
              </h3>
              <p className="text-xs text-[#68756F]">
                Exibe exclusivamente pacientes vinculados aos seus atendimentos autorizados.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#68756F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder="Filtrar paciente ou serviço..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-[#F8FAF9] border border-[#E3EAE6] rounded-xl focus:outline-none focus:border-[#388D72]"
                />
              </div>
              <select
                value={queueStatusFilter}
                onChange={(e) => setQueueStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-[#F8FAF9] border border-[#E3EAE6] rounded-xl"
              >
                <option value="">Todos os status</option>
                <option value="CHECKED_IN">Aguardando (Check-in)</option>
                <option value="IN_PROGRESS">Em atendimento</option>
                <option value="SCHEDULED">Agendada</option>
                <option value="CONFIRMED">Confirmada</option>
                <option value="COMPLETED">Finalizada</option>
              </select>
            </div>
          </div>

          {filteredQueue.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Calendar className="w-5 h-5" />}
                title="Nenhum atendimento encontrado"
                description="Quando a recepção realizar o check-in ou houver consultas agendadas para você, elas aparecerão aqui."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                    <th className="py-3 px-5">Data / Hora</th>
                    <th className="py-3 px-4">Paciente</th>
                    <th className="py-3 px-4">Serviço / Local</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {filteredQueue.map((item) => {
                    const st = APPT_STATUS_UI[item.status] || { label: item.status, tone: 'neutral' as const };
                    const isCancelled = ['CANCELLED', 'NO_SHOW'].includes(item.status);
                    return (
                      <tr key={item.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-[#26332E] whitespace-nowrap">
                          <p className="font-semibold">{formatDateBR(item.startAtUtc)}</p>
                          <p className="text-[#68756F]">
                            {formatTimeBR(item.startAtUtc)} – {formatTimeBR(item.endAtUtc)}
                          </p>
                          {item.queueOrder != null && (
                            <p className="text-[11px] text-[#388D72] mt-0.5">Senha #{item.queueOrder}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#26332E]">{item.patientSocialName || item.patientName}</p>
                          <p className="text-xs text-[#68756F]">{item.patientPhone}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="font-medium text-[#26332E]">{item.serviceName}</p>
                          <p className="text-[#68756F]">
                            {item.unitName} {item.roomName ? `· ${item.roomName}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusIndicator tone={st.tone} label={st.label} />
                          {item.clinicalRecordStatus && (
                            <p className="text-[11px] text-[#68756F] mt-1">
                              Prontuário:{' '}
                              {item.clinicalRecordStatus === ClinicalRecordStatus.FINALIZED ? 'Finalizado' : 'Em rascunho'}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setChartPatientId(item.patientId);
                                onNavigate('clinical-chart');
                              }}
                            >
                              <History className="w-3.5 h-3.5" />
                              <span>Prontuário</span>
                            </Button>
                            {!isCancelled && (
                              <Button
                                size="sm"
                                variant={item.status === 'CHECKED_IN' || item.status === 'IN_PROGRESS' ? 'primary' : 'secondary'}
                                onClick={() =>
                                  item.clinicalRecordId
                                    ? loadRecordDetail(item.clinicalRecordId).then(() => onNavigate('clinical-consultation'))
                                    : handleStartEncounter(item.id)
                                }
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>
                                  {item.clinicalRecordStatus === ClinicalRecordStatus.FINALIZED
                                    ? 'Abrir registro'
                                    : item.clinicalRecordId
                                    ? 'Continuar consulta'
                                    : 'Iniciar atendimento'}
                                </span>
                              </Button>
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
      </div>
    );
  }

  // ===========================================================================
  // VIEW 3: TELA DE CONSULTA (Registro clínico, rascunho automático, finalização, adendo)
  // ===========================================================================
  if (section === 'clinical-consultation') {
    if (loadingRecord) {
      return <TableSkeleton rows={6} cols={2} />;
    }

    if (!activeRecord || !activePatient) {
      const pendingAppts = queueItems.filter(
        (q) => !['CANCELLED', 'NO_SHOW'].includes(q.status)
      );
      return (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-[#134E52]">Selecionar Atendimento para Consulta</h3>
            <p className="text-xs text-[#68756F] mt-1">
              Inicie o atendimento de um paciente em espera ou retome um rascunho clínico em aberto.
            </p>
          </div>
          {pendingAppts.length === 0 ? (
            <EmptyState
              icon={<Stethoscope className="w-5 h-5" />}
              title="Nenhum atendimento disponível"
              description="Quando houver consultas agendadas ou pacientes em check-in, você poderá iniciar a consulta aqui."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pendingAppts.slice(0, 8).map((appt) => (
                <div
                  key={appt.id}
                  className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#26332E] truncate">{appt.patientName}</p>
                    <p className="text-xs text-[#68756F] truncate">
                      {appt.serviceName} · {formatDateBR(appt.startAtUtc)} {formatTimeBR(appt.startAtUtc)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() =>
                      appt.clinicalRecordId ? loadRecordDetail(appt.clinicalRecordId) : handleStartEncounter(appt.id)
                    }
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{appt.clinicalRecordId ? 'Abrir' : 'Iniciar'}</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    const isFinalized = activeRecord.status === ClinicalRecordStatus.FINALIZED;
    const isReadOnly = isFinalized || !activeRecord.isOwnRecord;
    const selectedTemplate =
      templates.find((t) => t.id === formState.templateId) ||
      activeTemplate ||
      templates.find((t) => t.specialtyName.toLowerCase() === activeRecord.specialtyName.toLowerCase()) ||
      null;

    return (
      <div className="space-y-5">
        {/* Patient identification & encounter status bar */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg font-bold text-[#134E52]">
                  {activePatient.socialName || activePatient.fullName}
                </h2>
                <StatusIndicator
                  tone={isFinalized ? 'success' : 'warning'}
                  label={isFinalized ? `Finalizado · v${activeRecord.version}` : `Rascunho · v${activeRecord.version}`}
                />
                <span className="text-xs font-medium text-[#68756F] bg-[#F3F6F5] px-2.5 py-1 rounded-lg">
                  {activeRecord.specialtyName}
                </span>
              </div>
              <p className="text-xs text-[#68756F] flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
                <span>Nascimento: {formatDateBR(activePatient.birthDate)}</span>
                <span>CPF: {activePatient.cpfMasked || 'Não informado'}</span>
                <span>Tel: {activePatient.phone}</span>
                <span>Convênio: {activePatient.insuranceInfo || 'Particular'}</span>
              </p>
              {(activePatient.emergencyContact || activePatient.legalGuardian) && (
                <p className="text-xs text-[#68756F]">
                  {activePatient.emergencyContact ? `Emergência: ${activePatient.emergencyContact}` : ''}
                  {activePatient.emergencyContact && activePatient.legalGuardian ? ' · ' : ''}
                  {activePatient.legalGuardian ? `Resp. legal: ${activePatient.legalGuardian}` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isReadOnly && (
                <div className="text-xs text-[#68756F] mr-2 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#388D72]" />
                  <span>
                    {autosaveStatus === 'saving'
                      ? 'Salvando rascunho automático...'
                      : autosaveStatus === 'error'
                      ? 'Erro ao salvar rascunho'
                      : lastAutosavedAt
                      ? `Rascunho salvo às ${formatTimeBR(lastAutosavedAt)}`
                      : 'Rascunho automático ativo'}
                  </span>
                </div>
              )}

              {!isReadOnly && (
                <>
                  <Button size="sm" variant="secondary" onClick={handleManualSaveDraft}>
                    <Save className="w-3.5 h-3.5" />
                    <span>Salvar rascunho</span>
                  </Button>
                  <Button size="sm" onClick={() => setConfirmFinalizeOpen(true)}>
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Finalizar atendimento</span>
                  </Button>
                </>
              )}

              {activeRecord.isOwnRecord && (
                <Button
                  size="sm"
                  variant={consultationMode === 'voice' ? 'primary' : 'secondary'}
                  onClick={() => setConsultationMode((m) => (m === 'voice' ? 'form' : 'voice'))}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{consultationMode === 'voice' ? 'Voltar ao formulário clínico' : 'Anamnese por voz (IA)'}</span>
                </Button>
              )}

              {activeRecord.isOwnRecord && onIssueDocument && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onIssueDocument({
                      patientId: activePatient.id,
                      appointmentId: activeRecord.appointmentId,
                      clinicalRecordId: activeRecord.id,
                    })
                  }
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Emitir documento</span>
                </Button>
              )}

              <Button size="sm" variant="secondary" onClick={() => setAttachmentModalOpen(true)} disabled={!activeRecord.isOwnRecord}>
                <Paperclip className="w-3.5 h-3.5" />
                <span>Novo anexo</span>
              </Button>
            </div>
          </div>

          {isFinalized && (
            <div className="p-3.5 rounded-xl bg-[#E8F3EE] border border-[#BFE0D0] flex items-center gap-3 text-xs text-[#134E52]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                <strong>Prontuário finalizado em {activeRecord.finalizedAt ? formatDateTimeBR(activeRecord.finalizedAt) : '-'}.</strong>{' '}
                O texto original é imutável para garantir integridade clínica e rastreabilidade. Caso precise complementar ou corrigir alguma informação, utilize a seção de <strong>Retificação por Adendo</strong> abaixo.
              </span>
            </div>
          )}
        </div>

        {/* Voice Anamnesis Assistant Mode */}
        {consultationMode === 'voice' && activeRecord.isOwnRecord ? (
          <VoiceAnamnesisPanel
            record={activeRecord}
            patientName={activePatient.socialName || activePatient.fullName}
            template={selectedTemplate}
            onManualMode={() => setConsultationMode('form')}
            onIncorporated={async () => {
              await loadRecordDetail(activeRecord.id);
              setConsultationMode('form');
            }}
            onToast={onToast}
          />
        ) : (
        /* Main split: Clinical Form (8 cols) + Permitted History / Attachments / Versions (4 cols) */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Clinical Form */}
          <div className="xl:col-span-8 space-y-5">
            <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#EEF3F0] pb-3">
                <h3 className="text-sm font-bold text-[#134E52]">Registro Clínico Estruturado</h3>
                {!isReadOnly && templates.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#68756F]">Modelo de especialidade:</span>
                    <select
                      value={formState.templateId}
                      onChange={(e) => {
                        setFormState((prev) => ({ ...prev, templateId: e.target.value }));
                        setDirty(true);
                      }}
                      className="px-2.5 py-1 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-lg"
                    >
                      {templates.filter((t) => t.active).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.specialtyName} — {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <FormField label="Motivo da consulta" required>
                <input
                  disabled={isReadOnly}
                  value={formState.chiefComplaint}
                  onChange={(e) => updateCommonField('chiefComplaint', e.target.value)}
                  placeholder="Queixa principal ou motivo do comparecimento..."
                  className={inputClassName}
                />
              </FormField>

              <FormField label="Anamnese">
                <textarea
                  disabled={isReadOnly}
                  rows={3}
                  value={formState.anamnesis}
                  onChange={(e) => updateCommonField('anamnesis', e.target.value)}
                  placeholder="História atual, antecedentes relevantes, uso de medicações, alergias..."
                  className={inputClassName}
                />
              </FormField>

              <FormField label="Avaliação">
                <textarea
                  disabled={isReadOnly}
                  rows={3}
                  value={formState.assessment}
                  onChange={(e) => updateCommonField('assessment', e.target.value)}
                  placeholder="Exame clínico, avaliação funcional ou hipóteses diagnósticas..."
                  className={inputClassName}
                />
              </FormField>

              {/* Dynamic Specialty Specific Fields */}
              {selectedTemplate && selectedTemplate.fields.length > 0 && (
                <div className="p-4 sm:p-5 rounded-xl bg-[#F8FAF9] border border-[#DCE5E0] space-y-4">
                  <div className="flex items-center justify-between border-b border-[#E3EAE6] pb-2.5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#134E52]">
                        Campos Específicos · {selectedTemplate.specialtyName}
                      </p>
                      <p className="text-[11px] text-[#68756F]">{selectedTemplate.title}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {selectedTemplate.fields.map((field: SpecialtyFieldDefinition) => {
                      const val = formState.specialtyData[field.key];
                      const spanFull = field.type === 'textarea';
                      return (
                        <div key={field.key} className={spanFull ? 'sm:col-span-2' : ''}>
                          {field.type === 'checkbox' ? (
                            <label className="flex items-center gap-2 text-xs text-[#26332E] pt-2 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={isReadOnly}
                                checked={Boolean(val)}
                                onChange={(e) => updateSpecialtyField(field.key, e.target.checked)}
                              />
                              <span className="font-medium">{field.label}</span>
                            </label>
                          ) : (
                            <FormField label={field.label} required={field.required}>
                              {field.type === 'textarea' ? (
                                <textarea
                                  disabled={isReadOnly}
                                  rows={2}
                                  value={String(val ?? '')}
                                  onChange={(e) => updateSpecialtyField(field.key, e.target.value)}
                                  placeholder={field.placeholder}
                                  className={inputClassName}
                                />
                              ) : field.type === 'select' ? (
                                <select
                                  disabled={isReadOnly}
                                  value={String(val ?? '')}
                                  onChange={(e) => updateSpecialtyField(field.key, e.target.value)}
                                  className={inputClassName}
                                >
                                  <option value="">Selecione...</option>
                                  {(field.options || []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={field.type === 'number' ? 'number' : 'text'}
                                  disabled={isReadOnly}
                                  value={String(val ?? '')}
                                  onChange={(e) => updateSpecialtyField(field.key, e.target.value)}
                                  placeholder={field.placeholder}
                                  className={inputClassName}
                                />
                              )}
                            </FormField>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <FormField label="Evolução clínica" required>
                <textarea
                  disabled={isReadOnly}
                  rows={4}
                  value={formState.clinicalEvolution}
                  onChange={(e) => updateCommonField('clinicalEvolution', e.target.value)}
                  placeholder="Descrição detalhada do atendimento e evolução clínica..."
                  className={inputClassName}
                />
              </FormField>

              <FormField label="Conduta e plano de acompanhamento">
                <textarea
                  disabled={isReadOnly}
                  rows={3}
                  value={formState.conductPlan}
                  onChange={(e) => updateCommonField('conductPlan', e.target.value)}
                  placeholder="Prescrições, encaminhamentos, metas terapêuticas e orientações de retorno..."
                  className={inputClassName}
                />
              </FormField>
            </div>

            {/* Addenda Section (for finalized records) */}
            {isFinalized && (
              <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#134E52] flex items-center gap-2">
                    <FilePlus2 className="w-4 h-4 text-[#388D72]" />
                    <span>Adendos e Retificações Formais ({activeRecord.addenda?.length || 0})</span>
                  </h3>
                  <p className="text-xs text-[#68756F]">
                    Complementos registrados após a finalização preservam integralmente o prontuário original.
                  </p>
                </div>

                {activeRecord.addenda && activeRecord.addenda.length > 0 && (
                  <div className="space-y-2.5">
                    {activeRecord.addenda.map((add) => (
                      <div key={add.id} className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#134E52]">Motivo: {add.reason}</span>
                          <span className="font-mono text-[#68756F] tabular-nums">
                            {formatDateTimeBR(add.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-[#26332E] whitespace-pre-wrap">{add.content}</p>
                        <p className="text-[11px] text-[#68756F]">Registrado por {add.authorName}</p>
                      </div>
                    ))}
                  </div>
                )}

                {activeRecord.isOwnRecord && (
                  <form onSubmit={handleCreateAddendum} className="space-y-3 pt-2 border-t border-[#EEF3F0]">
                    <FormField label="Motivo da retificação / adendo" required>
                      <input
                        required
                        minLength={3}
                        value={addendumForm.reason}
                        onChange={(e) => setAddendumForm({ ...addendumForm, reason: e.target.value })}
                        placeholder="Ex: Resultado complementar de exame recebido após a consulta"
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField label="Conteúdo do adendo" required>
                      <textarea
                        required
                        minLength={5}
                        rows={3}
                        value={addendumForm.content}
                        onChange={(e) => setAddendumForm({ ...addendumForm, content: e.target.value })}
                        placeholder="Descreva a retificação ou complemento clínico..."
                        className={inputClassName}
                      />
                    </FormField>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={savingAddendum}>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Registrar adendo</span>
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Right: Permitted History, Attachments & Version History */}
          <div className="xl:col-span-4 bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
            <div className="flex border-b border-[#EEF3F0] bg-[#F8FAF9]">
              {[
                { id: 'history', label: `Histórico (${permittedHistory.length})` },
                { id: 'attachments', label: `Anexos (${activeRecord.attachments?.length || 0})` },
                { id: 'versions', label: `Versões (${activeRecord.versions?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setConsultSideTab(t.id as typeof consultSideTab)}
                  className={`flex-1 py-3 px-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    consultSideTab === t.id
                      ? 'border-[#134E52] text-[#134E52] bg-white'
                      : 'border-transparent text-[#68756F] hover:text-[#26332E]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="p-4 max-h-[680px] overflow-y-auto space-y-3">
              {consultSideTab === 'history' && (
                <>
                  {permittedHistory.length === 0 ? (
                    <p className="text-xs text-[#68756F] py-4 text-center">
                      Nenhum registro clínico anterior autorizado para este paciente.
                    </p>
                  ) : (
                    permittedHistory.map((hist) => (
                      <div key={hist.id} className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#134E52]">{hist.specialtyName}</span>
                          <span className="text-[11px] font-mono text-[#68756F] tabular-nums">
                            {formatDateBR(hist.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#68756F]">
                          {hist.professionalName}
                          {!hist.isOwnRecord && hist.shareAccess
                            ? ` · Compartilhado (${CLINICAL_SHARE_CATEGORY_LABELS[hist.shareAccess.infoCategory]})`
                            : ''}
                        </p>
                        {hist.chiefComplaint && (
                          <p className="text-xs text-[#26332E]">
                            <strong>Motivo:</strong> {hist.chiefComplaint}
                          </p>
                        )}
                        {hist.clinicalEvolution && (
                          <p className="text-xs text-[#26332E] line-clamp-3">
                            <strong>Evolução:</strong> {hist.clinicalEvolution}
                          </p>
                        )}
                        {hist.conductPlan && (
                          <p className="text-xs text-[#26332E] line-clamp-2">
                            <strong>Conduta:</strong> {hist.conductPlan}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </>
              )}

              {consultSideTab === 'attachments' && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#68756F]">Armazenamento Privado Criptografado</span>
                    {activeRecord.isOwnRecord && (
                      <button
                        type="button"
                        onClick={() => setAttachmentModalOpen(true)}
                        className="text-xs font-semibold text-[#134E52] hover:underline cursor-pointer"
                      >
                        + Anexar
                      </button>
                    )}
                  </div>
                  {!activeRecord.attachments || activeRecord.attachments.length === 0 ? (
                    <p className="text-xs text-[#68756F] py-4 text-center">
                      Nenhum anexo clínico neste registro.
                    </p>
                  ) : (
                    activeRecord.attachments.map((att) => (
                      <div key={att.id} className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#26332E] truncate">{att.title}</p>
                          <p className="text-[11px] text-[#68756F]">
                            {att.category} · {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                          </p>
                        </div>
                        <Button size="sm" variant="secondary" onClick={() => handleOpenAttachment(att)}>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Abrir</span>
                        </Button>
                      </div>
                    ))
                  )}
                </>
              )}

              {consultSideTab === 'versions' && (
                <>
                  {!activeRecord.versions || activeRecord.versions.length === 0 ? (
                    <p className="text-xs text-[#68756F] py-4 text-center">
                      Histórico completo de versões visível apenas ao autor do registro.
                    </p>
                  ) : (
                    activeRecord.versions.map((ver) => (
                      <div key={ver.id} className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#134E52]">
                            v{ver.version} · {VERSION_LABELS[ver.changeType] || ver.changeType}
                          </span>
                          <span className="text-[11px] font-mono text-[#68756F] tabular-nums">
                            {formatDateTimeBR(ver.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-[#26332E]">{ver.changeSummary}</p>
                        <p className="text-[11px] text-[#68756F]">Autor: {ver.changedByName}</p>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          </div>
        </div>
        )}

        {/* Confirm Finalization Dialog */}
        <ConfirmDialog
          open={confirmFinalizeOpen}
          onClose={() => setConfirmFinalizeOpen(false)}
          onConfirm={handleFinalizeConfirm}
          variant="primary"
          loading={finalizing}
          title="Confirmar Finalização do Atendimento"
          description="Ao finalizar, este registro clínico será bloqueado contra alterações diretas e a consulta será marcada como concluída. Correções futuras só poderão ser feitas por meio de adendo formal."
          confirmLabel="Confirmar e finalizar prontuário"
        />

        {/* Upload Attachment Modal */}
        <Modal
          open={attachmentModalOpen}
          onClose={() => setAttachmentModalOpen(false)}
          title="Anexar Documento Clínico Privado"
          subtitle="Criptografado em repouso (AES-256-GCM) e protegido contra acesso administrativo."
          maxWidth="md"
        >
          <form onSubmit={handleUploadAttachment} className="space-y-4">
            <FormField label="Título do anexo" required>
              <input
                required
                value={attachmentForm.title}
                onChange={(e) => setAttachmentForm({ ...attachmentForm, title: e.target.value })}
                placeholder="Ex: Laudo de Ressonância / Termo de Consentimento"
                className={inputClassName}
              />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Categoria">
                <select
                  value={attachmentForm.category}
                  onChange={(e) => setAttachmentForm({ ...attachmentForm, category: e.target.value })}
                  className={inputClassName}
                >
                  <option value="EXAME_COMPLEMENTAR">Exame complementar</option>
                  <option value="LAUDO_CLINICO">Laudo clínico</option>
                  <option value="PRESCRICAO">Prescrição / Encaminhamento</option>
                  <option value="TERMO_SIGILO">Termo clínico</option>
                </select>
              </FormField>
              <FormField label="Arquivo (opcional — PDF, imagem ou TXT)">
                <input
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const result = String(reader.result || '');
                      setAttachmentForm((prev) => ({
                        ...prev,
                        title: prev.title || file.name,
                        mimeType: file.type || 'application/octet-stream',
                        contentBase64: result.split(',')[1] || '',
                      }));
                    };
                    reader.readAsDataURL(file);
                  }}
                  className="text-xs text-[#26332E] file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#DCE5E0] file:bg-[#F8FAF9] file:text-xs"
                />
              </FormField>
            </div>
            {!attachmentForm.contentBase64 && (
              <FormField label="Conteúdo / Texto clínico confidencial" required>
                <textarea
                  required
                  rows={4}
                  value={attachmentForm.contentText}
                  onChange={(e) => setAttachmentForm({ ...attachmentForm, contentText: e.target.value })}
                  placeholder="Digite o conteúdo ou resumo do laudo/anexo..."
                  className={inputClassName}
                />
              </FormField>
            )}
            <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
              <input
                type="checkbox"
                checked={attachmentForm.releasedToPatient}
                onChange={(e) => setAttachmentForm({ ...attachmentForm, releasedToPatient: e.target.checked })}
              />
              <span>Liberar também no portal do paciente (desmarcado = sigilo interno estrito)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setAttachmentModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={uploadingAttachment}>
                <Paperclip className="w-3.5 h-3.5" />
                <span>Armazenar com criptografia</span>
              </Button>
            </div>
          </form>
        </Modal>

        {/* Attachment Preview Modal */}
        <Modal
          open={Boolean(previewDoc)}
          onClose={() => setPreviewDoc(null)}
          title={previewDoc?.title || 'Anexo Clínico'}
          subtitle="Descriptografado em sessão autorizada."
          maxWidth="md"
        >
          {previewDoc && (
            <div className="space-y-4">
              {previewDoc.content !== undefined ? (
                <pre className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-xs text-[#26332E] whitespace-pre-wrap font-sans max-h-96 overflow-y-auto">
                  {previewDoc.content}
                </pre>
              ) : previewDoc.contentBase64 && previewDoc.mimeType.startsWith('image/') ? (
                <img
                  src={`data:${previewDoc.mimeType};base64,${previewDoc.contentBase64}`}
                  alt={previewDoc.title}
                  className="max-h-96 mx-auto rounded-xl border border-[#E3EAE6]"
                />
              ) : previewDoc.contentBase64 ? (
                <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-center space-y-3">
                  <p className="text-xs text-[#68756F]">Arquivo binário ({previewDoc.mimeType}) pronto para download seguro.</p>
                  <a
                    download={previewDoc.title}
                    href={`data:${previewDoc.mimeType};base64,${previewDoc.contentBase64}`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#134E52] text-white text-xs font-semibold"
                  >
                    Baixar arquivo descriptografado
                  </a>
                </div>
              ) : null}
              <div className="flex justify-end">
                <Button onClick={() => setPreviewDoc(null)}>Fechar</Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 4: PRONTUÁRIO & HISTÓRICO CLÍNICO DO PACIENTE
  // ===========================================================================
  if (section === 'clinical-chart') {
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <FormField label="Paciente (vinculados ou compartilhados)">
                <select
                  value={chartPatientId}
                  onChange={(e) => setChartPatientId(e.target.value)}
                  className={inputClassName}
                >
                  {linkedPatients.length === 0 && <option value="">Nenhum paciente vinculado</option>}
                  {linkedPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.socialName || p.fullName}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="md:col-span-3">
              <FormField label="Pesquisar no prontuário">
                <input
                  value={chartFilters.q}
                  onChange={(e) => setChartFilters({ ...chartFilters, q: e.target.value })}
                  placeholder="Palavra-chave, conduta, evolução..."
                  className={inputClassName}
                />
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Status">
                <select
                  value={chartFilters.status}
                  onChange={(e) => setChartFilters({ ...chartFilters, status: e.target.value })}
                  className={inputClassName}
                >
                  <option value="">Todos</option>
                  <option value="DRAFT">Rascunho</option>
                  <option value="FINALIZED">Finalizado</option>
                </select>
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Especialidade">
                <input
                  value={chartFilters.specialty}
                  onChange={(e) => setChartFilters({ ...chartFilters, specialty: e.target.value })}
                  placeholder="Ex: Psicologia"
                  className={inputClassName}
                />
              </FormField>
            </div>
            <div className="md:col-span-1">
              <Button size="sm" onClick={() => loadChart(chartPatientId, chartFilters)} className="w-full">
                <Search className="w-3.5 h-3.5" />
                <span>Filtrar</span>
              </Button>
            </div>
          </div>

          {chartPatient && (
            <div className="pt-3 border-t border-[#EEF3F0] flex flex-wrap items-center justify-between gap-3 text-xs text-[#68756F]">
              <div>
                <span className="font-bold text-[#134E52] text-sm mr-2">{chartPatient.fullName}</span>
                <span className="font-mono tabular-nums">
                  Nasc.: {formatDateBR(chartPatient.birthDate)} · CPF: {chartPatient.cpfMasked || 'N/I'} · {chartPatient.insuranceInfo || 'Particular'}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span>{chartRecords.length} registro(s) autorizados exibidos</span>
                {onIssueDocument && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      onIssueDocument({
                        patientId: chartPatient.id,
                        appointmentId: chartRecords[0]?.appointmentId || null,
                        clinicalRecordId: chartRecords.find((r) => r.isOwnRecord)?.id || null,
                      })
                    }
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Emitir documento para paciente</span>
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {chartLoading ? (
          <TableSkeleton rows={4} cols={3} />
        ) : chartRecords.length === 0 ? (
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="Nenhum registro clínico encontrado"
            description="Ajuste os filtros ou inicie um atendimento para criar registros no prontuário."
          />
        ) : (
          <div className="space-y-4">
            {chartRecords.map((rec) => {
              const isOwn = rec.isOwnRecord;
              return (
                <div key={rec.id} className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EEF3F0] pb-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#134E52]">{rec.specialtyName}</span>
                        <StatusIndicator
                          tone={rec.status === ClinicalRecordStatus.FINALIZED ? 'success' : 'warning'}
                          label={rec.status === ClinicalRecordStatus.FINALIZED ? `Finalizado · v${rec.version}` : `Rascunho · v${rec.version}`}
                        />
                        {!isOwn && rec.shareAccess && (
                          <StatusIndicator
                            tone="teal"
                            label={`Compartilhado (${CLINICAL_SHARE_CATEGORY_LABELS[rec.shareAccess.infoCategory]})`}
                          />
                        )}
                      </div>
                      <p className="text-xs text-[#68756F] mt-1">
                        Profissional: <strong>{rec.professionalName}</strong>{' '}
                        {rec.councilNumber ? `(${rec.councilType} ${rec.councilNumber})` : ''} ·{' '}
                        <span className="font-mono tabular-nums">{formatDateTimeBR(rec.createdAt)}</span>
                      </p>
                      {!isOwn && rec.shareAccess && (
                        <p className="text-[11px] text-[#388D72] mt-1">
                          Finalidade autorizada: {rec.shareAccess.purpose} · Válido até {formatDateTimeBR(rec.shareAccess.validUntil)}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => loadRecordDetail(rec.id).then(() => onNavigate('clinical-consultation'))}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{rec.status === ClinicalRecordStatus.DRAFT && isOwn ? 'Continuar atendimento' : 'Abrir detalhes'}</span>
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#26332E]">
                    {rec.chiefComplaint && (
                      <div>
                        <p className="font-bold text-[#68756F] uppercase text-[10px]">Motivo da consulta</p>
                        <p className="mt-1 whitespace-pre-wrap">{rec.chiefComplaint}</p>
                      </div>
                    )}
                    {rec.anamnesis && (
                      <div>
                        <p className="font-bold text-[#68756F] uppercase text-[10px]">Anamnese</p>
                        <p className="mt-1 whitespace-pre-wrap">{rec.anamnesis}</p>
                      </div>
                    )}
                    {rec.assessment && (
                      <div>
                        <p className="font-bold text-[#68756F] uppercase text-[10px]">Avaliação</p>
                        <p className="mt-1 whitespace-pre-wrap">{rec.assessment}</p>
                      </div>
                    )}
                    {rec.clinicalEvolution && (
                      <div>
                        <p className="font-bold text-[#68756F] uppercase text-[10px]">Evolução clínica</p>
                        <p className="mt-1 whitespace-pre-wrap">{rec.clinicalEvolution}</p>
                      </div>
                    )}
                    {rec.conductPlan && (
                      <div className="md:col-span-2">
                        <p className="font-bold text-[#68756F] uppercase text-[10px]">Conduta e plano de acompanhamento</p>
                        <p className="mt-1 whitespace-pre-wrap">{rec.conductPlan}</p>
                      </div>
                    )}
                  </div>

                  {Object.keys(rec.specialtyData || {}).length > 0 && (
                    <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {Object.entries(rec.specialtyData).map(([k, v]) => (
                        <div key={k}>
                          <span className="font-semibold text-[#68756F]">{k}:</span>{' '}
                          <span className="text-[#26332E]">{typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {rec.addenda && rec.addenda.length > 0 && (
                    <div className="pt-2 border-t border-[#EEF3F0] space-y-2">
                      <p className="text-xs font-bold text-[#134E52]">Adendos registrados ({rec.addenda.length})</p>
                      {rec.addenda.map((a) => (
                        <div key={a.id} className="p-3 rounded-xl bg-[#F8FAF9] border border-[#DCE5E0] text-xs">
                          <span className="font-semibold">{a.reason}</span> — {a.content}{' '}
                          <span className="text-[#68756F] font-mono">({formatDateTimeBR(a.createdAt)})</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {rec.attachments && rec.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[#EEF3F0]">
                      {rec.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => handleOpenAttachment(att)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F8FAF9] border border-[#DCE5E0] text-xs font-medium text-[#134E52] hover:bg-[#E8F3EE] cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          <span>{att.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ===========================================================================
  // VIEW 5: COMPARTILHAMENTO CLÍNICO AUTORIZADO
  // ===========================================================================
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleCreateShare}
          className="lg:col-span-5 bg-white rounded-2xl border border-[#E3EAE6] p-5 sm:p-6 space-y-4"
        >
          <div>
            <h3 className="text-sm font-bold text-[#134E52] flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#388D72]" />
              <span>Autorizar Compartilhamento Clínico</span>
            </h3>
            <p className="text-xs text-[#68756F] mt-1">
              Conceda acesso temporário e auditado a outro profissional da equipe multiprofissional, limitado à categoria selecionada.
            </p>
          </div>

          <FormField label="Paciente" required>
            <select
              required
              value={shareForm.patientId}
              onChange={(e) => setShareForm({ ...shareForm, patientId: e.target.value })}
              className={inputClassName}
            >
              {linkedPatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Profissional destinatário" required>
            <select
              required
              value={shareForm.targetProfessionalId}
              onChange={(e) => setShareForm({ ...shareForm, targetProfessionalId: e.target.value })}
              className={inputClassName}
            >
              {colleagues.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} · {c.specialty}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Categoria de informação autorizada" required>
            <select
              value={shareForm.infoCategory}
              onChange={(e) => setShareForm({ ...shareForm, infoCategory: e.target.value as ClinicalShareCategory })}
              className={inputClassName}
            >
              {Object.entries(CLINICAL_SHARE_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Válido até" required>
            <input
              type="datetime-local"
              required
              value={shareForm.validUntilLocal}
              onChange={(e) => setShareForm({ ...shareForm, validUntilLocal: e.target.value })}
              className={inputClassName}
            />
          </FormField>

          <FormField label="Finalidade clínica / Justificativa" required>
            <textarea
              required
              minLength={5}
              rows={2}
              value={shareForm.purpose}
              onChange={(e) => setShareForm({ ...shareForm, purpose: e.target.value })}
              placeholder="Ex: Interconsulta para acompanhamento integrado de ansiedade e fisioterapia"
              className={inputClassName}
            />
          </FormField>

          <Button type="submit" loading={creatingShare} className="w-full">
            <ShieldCheck className="w-4 h-4" />
            <span>Conceder acesso temporário</span>
          </Button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="p-5 border-b border-[#EEF3F0]">
            <h3 className="text-sm font-bold text-[#134E52]">Compartilhamentos Registrados e Auditoria</h3>
            <p className="text-xs text-[#68756F]">
              Compartilhamentos concedidos por você podem ser revogados imediatamente a qualquer momento.
            </p>
          </div>
          {shares.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Share2 className="w-5 h-5" />}
                title="Nenhum compartilhamento registrado"
                description="Utilize o formulário ao lado para compartilhar registros clínicos de forma controlada."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F0]">
              {shares.map((sh) => {
                const myId = dashboard?.professional?.id;
                const isSource = sh.sourceProfessionalId === myId;
                const tone =
                  sh.status === ClinicalShareStatus.ACTIVE
                    ? 'success'
                    : sh.status === ClinicalShareStatus.REVOKED
                    ? 'error'
                    : 'neutral';
                const statusLabel =
                  sh.status === ClinicalShareStatus.ACTIVE
                    ? 'Ativo'
                    : sh.status === ClinicalShareStatus.REVOKED
                    ? 'Revogado'
                    : 'Expirado';
                return (
                  <div key={sh.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#26332E]">{sh.patientName}</span>
                        <StatusIndicator tone={tone} label={statusLabel} />
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#F3F6F5] text-[#134E52]">
                          {CLINICAL_SHARE_CATEGORY_LABELS[sh.infoCategory]}
                        </span>
                      </div>
                      <p className="text-xs text-[#68756F]">
                        {isSource
                          ? `Concedido para ${sh.targetProfessionalName} (${sh.targetSpecialty})`
                          : `Recebido de ${sh.sourceProfessionalName} · Autorizado por ${sh.authorizedByName}`}
                      </p>
                      <p className="text-xs text-[#26332E]">Finalidade: {sh.purpose}</p>
                      <p className="text-[11px] font-mono text-[#68756F] tabular-nums">
                        Validade: {formatDateTimeBR(sh.validUntil)}
                        {sh.revokedAt ? ` · Revogado em ${formatDateTimeBR(sh.revokedAt)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!isSource && sh.status === ClinicalShareStatus.ACTIVE && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setChartPatientId(sh.patientId);
                            onNavigate('clinical-chart');
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Consultar</span>
                        </Button>
                      )}
                      {isSource && sh.status === ClinicalShareStatus.ACTIVE && (
                        <Button size="sm" variant="danger" onClick={() => setRevokeTarget(sh)}>
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Revogar</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => {
          setRevokeTarget(null);
          setRevokeReason('');
        }}
        onConfirm={handleRevokeShare}
        loading={revoking}
        title="Revogar Compartilhamento Clínico"
        description={`O acesso de ${revokeTarget?.targetProfessionalName || ''} aos registros de ${revokeTarget?.patientName || ''} será encerrado imediatamente.`}
        confirmLabel="Confirmar revogação"
      >
        <FormField label="Motivo da revogação (registrado em auditoria)">
          <input
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            placeholder="Ex: Encerramento do ciclo terapêutico compartilhado"
            className={inputClassName}
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
