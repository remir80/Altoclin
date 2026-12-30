import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileCheck2,
  FilePlus2,
  FileSignature,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_DOCUMENT_PAGE_CONFIG,
  DOCUMENT_TEMPLATE_CATEGORY_LABELS,
  DOCUMENT_VISIBILITY_LABELS,
  DocumentClinicalScope,
  DocumentTemplateCategory,
  DocumentTemplateStatus,
  DocumentTemplateVisibility,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  IssuedDocumentStatus,
  LegalValidationStatus,
  SignatureLevel,
  UserRole,
  type DocumentAiAssistResultDTO,
  type DocumentPageConfig,
  type DocumentTemplateDTO,
  type DocumentTemplateVersionDTO,
  type IssuedDocumentDTO,
} from '@conectaclin/shared';
import {
  Button,
  EmptyState,
  FormField,
  inputClassName,
  Modal,
  StatusIndicator,
  TableSkeleton,
} from '@conectaclin/ui';
import { api } from '../api/client.ts';
import { RichDocumentEditor, type EditorClinicBranding } from '../components/RichDocumentEditor.tsx';

export type DocumentLibrarySection =
  | 'documents-library'
  | 'documents-templates'
  | 'documents-issue'
  | 'documents-verify';

interface PatientOption {
  id: string;
  fullName: string;
  socialName: string | null;
  cpfMasked: string | null;
  birthDate: string;
  phone: string;
}

interface AppointmentOption {
  id: string;
  patientId: string;
  startAtUtc: string;
  status: string;
  serviceName: string;
  clinicalRecordId: string | null;
}

interface TeamProfOption {
  userId: string;
  name: string;
  professionalId: string;
  specialty: string;
}

interface ContextResponse {
  clinic: EditorClinicBranding;
  patients: PatientOption[];
  appointments: AppointmentOption[];
  teamProfessionals: TeamProfOption[];
  specialties: string[];
  qualifiedSignatureProvider: {
    configured: boolean;
    providerName: string;
  };
  aiConfigured: boolean;
}

interface VerificationResult {
  valid: boolean;
  tamperDetected: boolean;
  documentHashMatches: boolean;
  pdfHashMatches: boolean;
  sealMatches: boolean;
  expectedDocumentHash: string | null;
  recomputedDocumentHash: string;
  verificationCode: string | null;
  status: string;
  title: string;
  patientName: string;
  signatures: IssuedDocumentDTO['signatures'];
  checkedAt: string;
}

interface DocumentLibraryViewProps {
  section: DocumentLibrarySection;
  activeRole: UserRole;
  initialIssueContext?: {
    patientId?: string;
    appointmentId?: string | null;
    clinicalRecordId?: string | null;
  } | null;
  onClearInitialContext?: () => void;
  onNavigate: (tab: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const VALIDATION_UI: Record<LegalValidationStatus, { label: string; tone: 'success' | 'warning' | 'error' }> = {
  VALIDATED: { label: 'Validado profissional/juridicamente', tone: 'success' },
  PENDING_VALIDATION: { label: 'Aguardando validação antes de produção', tone: 'warning' },
  REVISION_REQUIRED: { label: 'Revisão recomendada', tone: 'error' },
};

const ISSUED_STATUS_UI: Record<IssuedDocumentStatus, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'teal' }> = {
  DRAFT: { label: 'Rascunho', tone: 'warning' },
  GENERATED: { label: 'Gerado / PDF Arquivado', tone: 'teal' },
  SIGNED: { label: 'Assinado (Imutável)', tone: 'success' },
  ARCHIVED: { label: 'Arquivado', tone: 'neutral' },
  REVOKED: { label: 'Revogado', tone: 'error' },
};

export function DocumentLibraryView({
  section,
  activeRole,
  initialIssueContext,
  onClearInitialContext,
  onNavigate,
  onToast,
}: DocumentLibraryViewProps) {
  const effectiveSection: 'documents-templates' | 'documents-issue' | 'documents-verify' =
    section === 'documents-library' ? 'documents-templates' : section;

  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<ContextResponse | null>(null);
  const [templates, setTemplates] = useState<DocumentTemplateDTO[]>([]);
  const [issuedDocs, setIssuedDocs] = useState<IssuedDocumentDTO[]>([]);

  // Library Filters
  const [libraryFilter, setLibraryFilter] = useState<'ALL' | 'STANDARD' | 'CUSTOM'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchFilter, setSearchFilter] = useState('');

  // Template Editor State
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplateDTO | null>(null);
  const [templateVersions, setTemplateVersions] = useState<DocumentTemplateVersionDTO[]>([]);
  const [tplForm, setTplForm] = useState({
    name: '',
    category: DocumentTemplateCategory.RELATORIO as DocumentTemplateCategory,
    specialty: 'Geral',
    description: '',
    clinicalScope: DocumentClinicalScope.CLINICAL as DocumentClinicalScope,
    visibility: DocumentTemplateVisibility.PRIVATE as DocumentTemplateVisibility,
    sharedWithUserIds: [] as string[],
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED as SignatureLevel,
    headerHtml: '<p><strong>{{clinica.nome}}</strong> · CNPJ {{clinica.cnpj}}</p>',
    bodyHtml: '<h1>Novo Documento</h1><p>Paciente: <strong>{{paciente.nome}}</strong></p><p>Descreva o conteúdo estruturado aqui.</p>',
    footerHtml: '<p>Emitido em {{documento.data_atual}} · Verificação: {{documento.codigo_verificacao}}</p>',
    pageConfig: { ...DEFAULT_DOCUMENT_PAGE_CONFIG },
  });
  const [tplDirty, setTplDirty] = useState(false);
  const [tplAutosaveLabel, setTplAutosaveLabel] = useState<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);

  // Legal validation modal
  const [validationTarget, setValidationTarget] = useState<DocumentTemplateDTO | null>(null);
  const [validationStatusInput, setValidationStatusInput] = useState<LegalValidationStatus>(LegalValidationStatus.VALIDATED);
  const [validationNotesInput, setValidationNotesInput] = useState('');

  // Issuance Flow State
  const [issuePatientId, setIssuePatientId] = useState('');
  const [issueAppointmentId, setIssueAppointmentId] = useState('');
  const [issueClinicalRecordId, setIssueClinicalRecordId] = useState('');
  const [issueTemplateId, setIssueTemplateId] = useState('');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueHtml, setIssueHtml] = useState('<p>Selecione um modelo e um paciente para preencher automaticamente os campos autorizados.</p>');
  const [issuePageConfig, setIssuePageConfig] = useState<DocumentPageConfig>({ ...DEFAULT_DOCUMENT_PAGE_CONFIG });
  const [issueResolvedVars, setIssueResolvedVars] = useState<Record<string, string>>({});
  const [issueReviewConfirmed, setIssueReviewConfirmed] = useState(false);
  const [activeIssuedDoc, setActiveIssuedDoc] = useState<IssuedDocumentDTO | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);

  // Signature Modal
  const [signModalDoc, setSignModalDoc] = useState<IssuedDocumentDTO | null>(null);
  const [signLevel, setSignLevel] = useState<SignatureLevel>(SignatureLevel.ADVANCED);
  const [signIntentConfirmed, setSignIntentConfirmed] = useState(false);
  const [signIntentStatement, setSignIntentStatement] = useState(
    'Declaro estar ciente do conteúdo integral deste documento e confirmo minha assinatura para fins assistenciais/administrativos.'
  );
  const [signPassword, setSignPassword] = useState('');
  const [signTotp, setSignTotp] = useState('');
  const [signBusy, setSignBusy] = useState(false);

  // Revoke Modal
  const [revokeDoc, setRevokeDoc] = useState<IssuedDocumentDTO | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  // Integrity Verification Tab
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const canManageTemplates = activeRole === UserRole.PROFESSIONAL || activeRole === UserRole.CLINIC_MANAGER;
  const isReception = activeRole === UserRole.RECEPTION;
  const isManager = activeRole === UserRole.CLINIC_MANAGER;

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ctxRes, tplRes, issRes] = await Promise.all([
        api.get<ContextResponse>('/api/v1/document-library/context'),
        api.get<{ templates: DocumentTemplateDTO[] }>('/api/v1/document-library/templates'),
        api.get<{ documents: IssuedDocumentDTO[] }>('/api/v1/document-library/issued'),
      ]);
      setContext(ctxRes);
      setTemplates(tplRes.templates);
      setIssuedDocs(issRes.documents);
      if (!issuePatientId && ctxRes.patients[0]) {
        setIssuePatientId(ctxRes.patients[0].id);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar biblioteca documental.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [effectiveSection]);

  useEffect(() => {
    if (initialIssueContext?.patientId) {
      setIssuePatientId(initialIssueContext.patientId);
      setIssueAppointmentId(initialIssueContext.appointmentId || '');
      setIssueClinicalRecordId(initialIssueContext.clinicalRecordId || '');
      onClearInitialContext?.();
    }
  }, [initialIssueContext]);

  // Template debounced autosave
  useEffect(() => {
    if (!editingTemplate || !tplDirty || !canManageTemplates) return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(async () => {
      try {
        setTplAutosaveLabel('Salvando rascunho automático...');
        const res = await api.put<{ template: DocumentTemplateDTO }>(
          `/api/v1/document-library/templates/${editingTemplate.id}`,
          {
            ...tplForm,
            isAutosave: true,
          }
        );
        setEditingTemplate(res.template);
        setTplDirty(false);
        setTplAutosaveLabel(`Salvo às ${formatTimeBR(new Date().toISOString())}`);
      } catch {
        setTplAutosaveLabel('Falha no salvamento automático');
      }
    }, 2500);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [tplForm, tplDirty, editingTemplate?.id]);

  const filteredTemplates = useMemo(() => {
    return templates.filter((t) => {
      if (libraryFilter !== 'ALL' && t.libraryType !== libraryFilter) return false;
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (searchFilter.trim()) {
        const q = searchFilter.trim().toLowerCase();
        if (
          !t.name.toLowerCase().includes(q) &&
          !t.specialty.toLowerCase().includes(q) &&
          !(t.description || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [templates, libraryFilter, categoryFilter, statusFilter, searchFilter]);

  const patientAppointments = useMemo(() => {
    return (context?.appointments || []).filter((a) => !issuePatientId || a.patientId === issuePatientId);
  }, [context, issuePatientId]);

  const openTemplateInEditor = async (templateId: string) => {
    try {
      const res = await api.get<{
        template: DocumentTemplateDTO;
        versions: DocumentTemplateVersionDTO[];
      }>(`/api/v1/document-library/templates/${templateId}`);
      const t = res.template;
      setEditingTemplate(t);
      setTemplateVersions(res.versions);
      setTplForm({
        name: t.name,
        category: t.category,
        specialty: t.specialty,
        description: t.description || '',
        clinicalScope: t.clinicalScope,
        visibility: t.visibility,
        sharedWithUserIds: t.sharedWithUserIds || [],
        requiresSignature: t.requiresSignature,
        recommendedSignatureLevel: t.recommendedSignatureLevel,
        headerHtml: t.headerHtml,
        bodyHtml: t.bodyHtml,
        footerHtml: t.footerHtml,
        pageConfig: t.pageConfig,
      });
      setTplDirty(false);
      setTplAutosaveLabel(
        t.lastAutosavedAt ? `Salvo às ${formatTimeBR(t.lastAutosavedAt)}` : `Versão v${t.version}`
      );
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Não foi possível abrir o modelo.', 'error');
    }
  };

  const handleCreateNewTemplate = async () => {
    try {
      const defaultCategory = isManager
        ? DocumentTemplateCategory.ADMINISTRATIVO
        : DocumentTemplateCategory.RELATORIO;
      const defaultVisibility = isManager
        ? DocumentTemplateVisibility.CLINIC
        : DocumentTemplateVisibility.PRIVATE;
      const defaultScope = isManager
        ? DocumentClinicalScope.ADMINISTRATIVE
        : DocumentClinicalScope.CLINICAL;
      const res = await api.post<{ template: DocumentTemplateDTO }>('/api/v1/document-library/templates', {
        name: 'Novo Modelo Personalizado',
        category: defaultCategory,
        specialty: isManager ? 'Administrativo' : 'Geral',
        description: 'Modelo em rascunho criado no editor documental.',
        clinicalScope: defaultScope,
        visibility: defaultVisibility,
        requiresSignature: !isManager,
        recommendedSignatureLevel: isManager ? SignatureLevel.SIMPLE : SignatureLevel.ADVANCED,
        headerHtml: '<p><strong>{{clinica.nome}}</strong> · CNPJ {{clinica.cnpj}}</p>',
        bodyHtml: '<h1>Título do Documento</h1><p>Paciente: <strong>{{paciente.nome}}</strong></p><p>Escreva ou utilize a IA Documental para estruturar este modelo.</p>',
        footerHtml: '<p>Documento emitido em {{documento.data_atual}} · Código: {{documento.codigo_verificacao}}</p>',
      });
      onToast('Novo modelo criado em rascunho.');
      await loadAll();
      await openTemplateInEditor(res.template.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar modelo.', 'error');
    }
  };

  const handleSaveTemplateManual = async () => {
    if (!editingTemplate) return;
    try {
      const res = await api.put<{ template: DocumentTemplateDTO }>(
        `/api/v1/document-library/templates/${editingTemplate.id}`,
        {
          ...tplForm,
          isAutosave: false,
          changeSummary: 'Salvamento manual com nova versão no histórico',
        }
      );
      onToast(`Modelo salvo (v${res.template.version}).`);
      await loadAll();
      await openTemplateInEditor(res.template.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar modelo.', 'error');
    }
  };

  const handlePublishTemplate = async (templateId: string) => {
    try {
      await api.post(`/api/v1/document-library/templates/${templateId}/publish`);
      onToast('Modelo publicado na biblioteca.');
      await loadAll();
      if (editingTemplate?.id === templateId) {
        await openTemplateInEditor(templateId);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao publicar modelo.', 'error');
    }
  };

  const handleArchiveTemplate = async (templateId: string) => {
    try {
      await api.post(`/api/v1/document-library/templates/${templateId}/archive`);
      onToast('Modelo arquivado.');
      await loadAll();
      if (editingTemplate?.id === templateId) {
        setEditingTemplate(null);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao arquivar modelo.', 'error');
    }
  };

  const handleCloneTemplate = async (templateId: string) => {
    try {
      const res = await api.post<{ template: DocumentTemplateDTO }>(
        `/api/v1/document-library/templates/${templateId}/clone`
      );
      onToast('Cópia personalizada criada em rascunho.');
      await loadAll();
      await openTemplateInEditor(res.template.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao duplicar modelo.', 'error');
    }
  };

  const handleDynamicFill = async (overrideTemplateId?: string) => {
    const tplId = overrideTemplateId || issueTemplateId;
    if (!tplId || !issuePatientId) {
      onToast('Selecione um paciente e um modelo para preencher os campos dinâmicos.', 'error');
      return;
    }
    setIssueBusy(true);
    try {
      const res = await api.post<{
        template: DocumentTemplateDTO;
        title: string;
        renderedHtml: string;
        resolvedVariables: Record<string, string>;
      }>('/api/v1/document-library/dynamic-fill', {
        templateId: tplId,
        patientId: issuePatientId,
        appointmentId: issueAppointmentId || null,
        clinicalRecordId: issueClinicalRecordId || null,
      });
      setIssueTemplateId(res.template.id);
      setIssueTitle(res.title);
      setIssueHtml(res.renderedHtml);
      setIssuePageConfig(res.template.pageConfig);
      setIssueResolvedVars(res.resolvedVariables);
      setActiveIssuedDoc(null);
      setIssueReviewConfirmed(false);
      onToast('Campos dinâmicos autorizados preenchidos no documento.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Falha no preenchimento dinâmico.', 'error');
    } finally {
      setIssueBusy(false);
    }
  };

  const handleAiFillDraft = async () => {
    const tpl = templates.find((t) => t.id === issueTemplateId);
    if (!issuePatientId) {
      onToast('Selecione um paciente antes de solicitar rascunho assistido por IA.', 'error');
      return;
    }
    setIssueBusy(true);
    try {
      const res = await api.post<{ result: DocumentAiAssistResultDTO }>('/api/v1/document-library/ai/assist', {
        action: 'FILL_DRAFT_FROM_AUTHORIZED_DATA',
        category: tpl?.category || DocumentTemplateCategory.ORIENTACAO,
        specialty: tpl?.specialty || 'Geral',
        templateId: tpl?.id || null,
        patientId: issuePatientId,
        appointmentId: issueAppointmentId || null,
        clinicalRecordId: issueClinicalRecordId || null,
        currentHtml: issueHtml,
      });
      setIssueHtml(res.result.suggestedHtml);
      setIssueReviewConfirmed(false);
      if (res.result.missingFields.length > 0) {
        onToast(`Rascunho preenchido. Campos pendentes: ${res.result.missingFields.join('; ')}`);
      } else {
        onToast('Rascunho assistido por IA pronto para sua revisão clínica.');
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro na assistência de IA.', 'error');
    } finally {
      setIssueBusy(false);
    }
  };

  const handleSaveIssuedDraft = async () => {
    if (!issuePatientId || !issueTitle.trim()) {
      onToast('Informe o paciente e o título do documento.', 'error');
      return;
    }
    setIssueBusy(true);
    try {
      if (activeIssuedDoc) {
        const res = await api.put<{ document: IssuedDocumentDTO }>(
          `/api/v1/document-library/issued/${activeIssuedDoc.id}`,
          {
            title: issueTitle,
            renderedHtml: issueHtml,
            pageConfig: issuePageConfig,
            clinicalReviewConfirmed: issueReviewConfirmed,
          }
        );
        setActiveIssuedDoc(res.document);
        onToast('Rascunho atualizado.');
      } else {
        const res = await api.post<{ document: IssuedDocumentDTO }>('/api/v1/document-library/issued', {
          templateId: issueTemplateId || null,
          patientId: issuePatientId,
          appointmentId: issueAppointmentId || null,
          clinicalRecordId: issueClinicalRecordId || null,
          title: issueTitle,
          renderedHtml: issueHtml,
          pageConfig: issuePageConfig,
          resolvedVariables: issueResolvedVars,
          clinicalReviewConfirmed: issueReviewConfirmed,
        });
        setActiveIssuedDoc(res.document);
        onToast('Rascunho de documento salvo.');
      }
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar documento.', 'error');
    } finally {
      setIssueBusy(false);
    }
  };

  const handleGenerateIssuedPdf = async () => {
    setIssueBusy(true);
    try {
      let target = activeIssuedDoc;
      if (!target) {
        const created = await api.post<{ document: IssuedDocumentDTO }>('/api/v1/document-library/issued', {
          templateId: issueTemplateId || null,
          patientId: issuePatientId,
          appointmentId: issueAppointmentId || null,
          clinicalRecordId: issueClinicalRecordId || null,
          title: issueTitle || 'Documento Emitido',
          renderedHtml: issueHtml,
          pageConfig: issuePageConfig,
          resolvedVariables: issueResolvedVars,
          clinicalReviewConfirmed: issueReviewConfirmed,
        });
        target = created.document;
      } else if (target.status === IssuedDocumentStatus.DRAFT) {
        const updated = await api.put<{ document: IssuedDocumentDTO }>(
          `/api/v1/document-library/issued/${target.id}`,
          {
            title: issueTitle,
            renderedHtml: issueHtml,
            pageConfig: issuePageConfig,
            clinicalReviewConfirmed: issueReviewConfirmed,
          }
        );
        target = updated.document;
      }

      const genRes = await api.post<{ document: IssuedDocumentDTO }>(
        `/api/v1/document-library/issued/${target.id}/generate`,
        { clinicalReviewConfirmed: issueReviewConfirmed }
      );
      setActiveIssuedDoc(genRes.document);
      onToast(`Documento gerado e arquivado com hash SHA-256 (Código: ${genRes.document.verificationCode}).`);
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao gerar PDF do documento.', 'error');
    } finally {
      setIssueBusy(false);
    }
  };

  const handleDownloadPdf = async (doc: IssuedDocumentDTO) => {
    try {
      const blob = await api.fetchBlob(`/api/v1/document-library/issued/${doc.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.verificationCode || doc.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao baixar PDF.', 'error');
    }
  };

  const handleSignDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signModalDoc) return;
    setSignBusy(true);
    try {
      const res = await api.post<{ document: IssuedDocumentDTO }>(
        `/api/v1/document-library/issued/${signModalDoc.id}/sign`,
        {
          signatureLevel: signLevel,
          intentConfirmed: signIntentConfirmed,
          intentStatement: signIntentStatement,
          passwordConfirmation: signLevel === SignatureLevel.ADVANCED ? signPassword || undefined : undefined,
          totpCode: signLevel === SignatureLevel.ADVANCED ? signTotp || undefined : undefined,
        }
      );
      setActiveIssuedDoc(res.document);
      setSignModalDoc(null);
      setSignPassword('');
      setSignTotp('');
      setSignIntentConfirmed(false);
      onToast('Documento assinado com selo criptográfico e registro de auditoria.');
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Não foi possível concluir a assinatura.', 'error');
    } finally {
      setSignBusy(false);
    }
  };

  const handleToggleReleasePortal = async (doc: IssuedDocumentDTO) => {
    try {
      const next = !doc.releasedToPatient;
      const res = await api.post<{ document: IssuedDocumentDTO }>(
        `/api/v1/document-library/issued/${doc.id}/release`,
        { releasedToPatient: next }
      );
      if (activeIssuedDoc?.id === doc.id) setActiveIssuedDoc(res.document);
      onToast(next ? 'Documento disponibilizado no Portal do Paciente.' : 'Documento retido do Portal do Paciente.');
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar liberação.', 'error');
    }
  };

  const handleVerifyIntegrity = async (target?: { issuedId?: string; code?: string }) => {
    setVerifyBusy(true);
    try {
      const res = target?.issuedId
        ? await api.post<{ verification: VerificationResult }>(
            `/api/v1/document-library/issued/${target.issuedId}/verify`
          )
        : await api.get<{ verification: VerificationResult }>(
            `/api/v1/document-library/verify/${encodeURIComponent((target?.code || verifyCodeInput).trim())}`
          );
      setVerifyResult(res.verification);
    } catch (err: unknown) {
      setVerifyResult(null);
      onToast(err instanceof Error ? err.message : 'Falha na verificação de integridade.', 'error');
    } finally {
      setVerifyBusy(false);
    }
  };

  if (loading && !context) {
    return <TableSkeleton rows={5} cols={4} />;
  }

  const clinicBranding: EditorClinicBranding = context?.clinic || {
    fantasyName: 'GestorClin',
    corporateName: 'GestorClin Saúde',
    cnpj: '',
    address: '',
    phone: '',
    email: '',
  };

  // =========================================================================
  // SUB-VIEW 1: BIBLIOTECA DE MODELOS E EDITOR VISUAL
  // =========================================================================
  if (effectiveSection === 'documents-templates') {
    if (editingTemplate) {
      const valUi = VALIDATION_UI[editingTemplate.legalValidationStatus];
      return (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#68756F]">
                  {editingTemplate.libraryType === 'STANDARD' ? 'Biblioteca Padronizada' : 'Modelo Personalizado'} · v{editingTemplate.version} · Responsável: {editingTemplate.ownerName}
                </p>
                <h2 className="text-lg font-bold text-[#134E52]">{tplForm.name || editingTemplate.name}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusIndicator tone={valUi.tone} label={valUi.label} />
                <Button size="sm" variant="secondary" onClick={() => setEditingTemplate(null)}>
                  Voltar à biblioteca
                </Button>
                {canManageTemplates && (
                  <>
                    <Button size="sm" variant="secondary" onClick={handleSaveTemplateManual}>
                      Salvar versão
                    </Button>
                    {editingTemplate.status !== DocumentTemplateStatus.PUBLISHED && (
                      <Button size="sm" onClick={() => handlePublishTemplate(editingTemplate.id)}>
                        Publicar modelo
                      </Button>
                    )}
                    {editingTemplate.status !== DocumentTemplateStatus.ARCHIVED && (
                      <Button size="sm" variant="ghost" onClick={() => handleArchiveTemplate(editingTemplate.id)}>
                        <Archive className="w-3.5 h-3.5" />
                        <span>Arquivar</span>
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Metadata Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#EEF3F0]">
              <FormField label="Nome do modelo" required>
                <input
                  type="text"
                  value={tplForm.name}
                  onChange={(e) => {
                    setTplForm({ ...tplForm, name: e.target.value });
                    setTplDirty(true);
                  }}
                  className={inputClassName}
                />
              </FormField>

              <FormField label="Categoria">
                <select
                  value={tplForm.category}
                  onChange={(e) => {
                    const cat = e.target.value as DocumentTemplateCategory;
                    setTplForm({
                      ...tplForm,
                      category: cat,
                      clinicalScope:
                        cat === DocumentTemplateCategory.ADMINISTRATIVO
                          ? DocumentClinicalScope.ADMINISTRATIVE
                          : tplForm.clinicalScope,
                    });
                    setTplDirty(true);
                  }}
                  className={inputClassName}
                >
                  {Object.entries(DOCUMENT_TEMPLATE_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Especialidade">
                <input
                  type="text"
                  value={tplForm.specialty}
                  onChange={(e) => {
                    setTplForm({ ...tplForm, specialty: e.target.value });
                    setTplDirty(true);
                  }}
                  className={inputClassName}
                />
              </FormField>

              <FormField label="Visibilidade">
                <select
                  value={tplForm.visibility}
                  disabled={editingTemplate.visibility === DocumentTemplateVisibility.PLATFORM}
                  onChange={(e) => {
                    setTplForm({ ...tplForm, visibility: e.target.value as DocumentTemplateVisibility });
                    setTplDirty(true);
                  }}
                  className={inputClassName}
                >
                  <option value={DocumentTemplateVisibility.PRIVATE}>Privado do profissional</option>
                  <option value={DocumentTemplateVisibility.TEAM}>Compartilhado com equipe autorizada</option>
                  <option value={DocumentTemplateVisibility.CLINIC}>Institucional da clínica</option>
                  {editingTemplate.visibility === DocumentTemplateVisibility.PLATFORM && (
                    <option value={DocumentTemplateVisibility.PLATFORM}>Padronizado da plataforma</option>
                  )}
                </select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-6">
                <FormField label="Descrição">
                  <input
                    type="text"
                    value={tplForm.description}
                    onChange={(e) => {
                      setTplForm({ ...tplForm, description: e.target.value });
                      setTplDirty(true);
                    }}
                    className={inputClassName}
                  />
                </FormField>
              </div>
              <div className="lg:col-span-3">
                <FormField label="Escopo">
                  <select
                    value={tplForm.clinicalScope}
                    onChange={(e) => {
                      setTplForm({ ...tplForm, clinicalScope: e.target.value as DocumentClinicalScope });
                      setTplDirty(true);
                    }}
                    className={inputClassName}
                  >
                    <option value={DocumentClinicalScope.CLINICAL}>Clínico (Restrito a Profissional)</option>
                    <option value={DocumentClinicalScope.ADMINISTRATIVE}>Administrativo (Secretaria permitida)</option>
                  </select>
                </FormField>
              </div>
              <div className="lg:col-span-3">
                <FormField label="Assinatura recomendada">
                  <select
                    value={tplForm.recommendedSignatureLevel}
                    onChange={(e) => {
                      setTplForm({ ...tplForm, recommendedSignatureLevel: e.target.value as SignatureLevel });
                      setTplDirty(true);
                    }}
                    className={inputClassName}
                  >
                    <option value={SignatureLevel.SIMPLE}>Eletrônica Simples</option>
                    <option value={SignatureLevel.ADVANCED}>Eletrônica Avançada</option>
                    <option value={SignatureLevel.QUALIFIED_ICP_BRASIL}>Qualificada ICP-Brasil</option>
                  </select>
                </FormField>
              </div>
            </div>

            {tplForm.visibility === DocumentTemplateVisibility.TEAM && context && (
              <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-2">
                <p className="text-xs font-semibold text-[#134E52]">
                  Equipe autorizada (deixe todos desmarcados para liberar a toda a equipe profissional da clínica):
                </p>
                <div className="flex flex-wrap gap-3">
                  {context.teamProfessionals.map((prof) => {
                    const checked = tplForm.sharedWithUserIds.includes(prof.userId);
                    return (
                      <label key={prof.userId} className="flex items-center gap-1.5 text-xs text-[#26332E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...tplForm.sharedWithUserIds, prof.userId]
                              : tplForm.sharedWithUserIds.filter((id) => id !== prof.userId);
                            setTplForm({ ...tplForm, sharedWithUserIds: next });
                            setTplDirty(true);
                          }}
                        />
                        <span>
                          {prof.name} ({prof.specialty})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <RichDocumentEditor
            title={tplForm.name}
            category={tplForm.category}
            specialty={tplForm.specialty}
            headerHtml={tplForm.headerHtml}
            bodyHtml={tplForm.bodyHtml}
            footerHtml={tplForm.footerHtml}
            pageConfig={tplForm.pageConfig}
            clinic={clinicBranding}
            versions={templateVersions}
            autosaveLabel={tplAutosaveLabel}
            onChangeBody={(html) => {
              setTplForm((prev) => ({ ...prev, bodyHtml: html }));
              setTplDirty(true);
            }}
            onChangeHeader={(html) => {
              setTplForm((prev) => ({ ...prev, headerHtml: html }));
              setTplDirty(true);
            }}
            onChangeFooter={(html) => {
              setTplForm((prev) => ({ ...prev, footerHtml: html }));
              setTplDirty(true);
            }}
            onChangePageConfig={(cfg) => {
              setTplForm((prev) => ({ ...prev, pageConfig: cfg }));
              setTplDirty(true);
            }}
            onRestoreVersion={async (versionId) => {
              try {
                await api.post(`/api/v1/document-library/templates/${editingTemplate.id}/restore-version/${versionId}`);
                onToast('Versão restaurada.');
                await openTemplateInEditor(editingTemplate.id);
              } catch (err: unknown) {
                onToast(err instanceof Error ? err.message : 'Erro ao restaurar versão.', 'error');
              }
            }}
            onToast={onToast}
          />
        </div>
      );
    }

    return (
      <div className="space-y-5">
        {/* Filter & Action Toolbar */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F6F5] rounded-xl">
              {[
                { id: 'ALL', label: `Todos os modelos (${templates.length})` },
                { id: 'STANDARD', label: 'A. Biblioteca Padronizada' },
                { id: 'CUSTOM', label: 'B. Modelos Personalizados' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLibraryFilter(tab.id as typeof libraryFilter)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    libraryFilter === tab.id
                      ? 'bg-white text-[#134E52] shadow-xs'
                      : 'text-[#5B6962] hover:text-[#134E52]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManageTemplates && (
                <Button size="sm" onClick={handleCreateNewTemplate}>
                  <Plus className="w-4 h-4" />
                  <span>Novo modelo personalizado</span>
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => onNavigate('documents-issue')}>
                <FilePlus2 className="w-4 h-4" />
                <span>Emitir documento</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#EEF3F0]">
            <div className="relative">
              <Search className="w-4 h-4 text-[#68756F] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar por nome, especialidade ou descrição..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className={`${inputClassName} pl-9`}
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={inputClassName}
            >
              <option value="">Todas as categorias</option>
              {Object.entries(DOCUMENT_TEMPLATE_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={inputClassName}
            >
              <option value="">Todos os estados</option>
              <option value={DocumentTemplateStatus.PUBLISHED}>Publicado</option>
              <option value={DocumentTemplateStatus.DRAFT}>Rascunho</option>
              <option value={DocumentTemplateStatus.ARCHIVED}>Arquivado</option>
            </select>
          </div>

          {isReception && (
            <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#DCE5E0] text-xs text-[#26332E]">
              <strong>Escopo de Recepção / Secretaria:</strong> apenas modelos administrativos institucionais publicados ficam disponíveis para preparação. Modelos clínicos são restritos aos profissionais de saúde.
            </div>
          )}
        </div>

        {/* Templates Grid */}
        {filteredTemplates.length === 0 ? (
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="Nenhum modelo encontrado"
            description="Ajuste os filtros ou crie um novo modelo personalizado para sua especialidade."
            action={
              canManageTemplates ? (
                <Button size="sm" onClick={handleCreateNewTemplate}>
                  Criar modelo personalizado
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredTemplates.map((tpl) => {
              const valUi = VALIDATION_UI[tpl.legalValidationStatus];
              const isClinicalForbiddenForUser =
                tpl.clinicalScope === DocumentClinicalScope.CLINICAL && activeRole !== UserRole.PROFESSIONAL;

              return (
                <div key={tpl.id} className="bg-white rounded-2xl border border-[#E3EAE6] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-[#68756F]">
                          {tpl.libraryType === 'STANDARD' ? 'Padronizado' : 'Personalizado'} ·{' '}
                          {DOCUMENT_TEMPLATE_CATEGORY_LABELS[tpl.category]} · {tpl.specialty}
                        </p>
                        <h3 className="text-base font-bold text-[#134E52] mt-0.5">{tpl.name}</h3>
                      </div>
                      <StatusIndicator
                        tone={
                          tpl.status === DocumentTemplateStatus.PUBLISHED
                            ? 'success'
                            : tpl.status === DocumentTemplateStatus.DRAFT
                            ? 'warning'
                            : 'neutral'
                        }
                        label={
                          tpl.status === DocumentTemplateStatus.PUBLISHED
                            ? `Publicado v${tpl.version}`
                            : tpl.status === DocumentTemplateStatus.DRAFT
                            ? `Rascunho v${tpl.version}`
                            : `Arquivado v${tpl.version}`
                        }
                      />
                    </div>

                    {tpl.description && (
                      <p className="text-xs text-[#4F5E57] leading-relaxed">{tpl.description}</p>
                    )}

                    <p className="text-xs text-[#68756F]">
                      {DOCUMENT_VISIBILITY_LABELS[tpl.visibility]} · Responsável: {tpl.ownerName} ·{' '}
                      {tpl.clinicalScope === DocumentClinicalScope.CLINICAL ? 'Escopo Clínico' : 'Escopo Administrativo'}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                      <StatusIndicator tone={valUi.tone} label={valUi.label} />
                      {tpl.validatedByName && tpl.validatedAt && (
                        <span className="text-[11px] text-[#68756F]">
                          por {tpl.validatedByName} em {formatDateBR(tpl.validatedAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#EEF3F0] flex flex-wrap items-center gap-2">
                    {!isClinicalForbiddenForUser && tpl.status === DocumentTemplateStatus.PUBLISHED && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setIssueTemplateId(tpl.id);
                          onNavigate('documents-issue');
                          if (issuePatientId) handleDynamicFill(tpl.id);
                        }}
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        <span>Emitir com este modelo</span>
                      </Button>
                    )}
                    {canManageTemplates && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => openTemplateInEditor(tpl.id)}>
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Editar no editor</span>
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => handleCloneTemplate(tpl.id)}>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Duplicar</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setValidationTarget(tpl);
                            setValidationStatusInput(tpl.legalValidationStatus);
                            setValidationNotesInput(tpl.legalValidationNotes || '');
                          }}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Validar</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Legal Validation Modal */}
        <Modal
          open={Boolean(validationTarget)}
          onClose={() => setValidationTarget(null)}
          title="Validação Profissional e Jurídica do Modelo"
          maxWidth="md"
        >
          {validationTarget && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.post(
                    `/api/v1/document-library/templates/${validationTarget.id}/legal-validation`,
                    {
                      legalValidationStatus: validationStatusInput,
                      legalValidationNotes: validationNotesInput,
                    }
                  );
                  onToast('Status de validação registrado em auditoria.');
                  setValidationTarget(null);
                  await loadAll();
                } catch (err: unknown) {
                  onToast(err instanceof Error ? err.message : 'Erro ao registrar validação.', 'error');
                }
              }}
              className="space-y-4"
            >
              <p className="text-xs text-[#68756F]">
                Modelo: <strong>{validationTarget.name}</strong> (v{validationTarget.version})
              </p>
              <FormField label="Situação da validação" required>
                <select
                  value={validationStatusInput}
                  onChange={(e) => setValidationStatusInput(e.target.value as LegalValidationStatus)}
                  className={inputClassName}
                >
                  <option value={LegalValidationStatus.VALIDATED}>Validado profissional e juridicamente para produção</option>
                  <option value={LegalValidationStatus.PENDING_VALIDATION}>Pendente de validação</option>
                  <option value={LegalValidationStatus.REVISION_REQUIRED}>Requer revisão ética/jurídica</option>
                </select>
              </FormField>
              <FormField label="Parecer / Observações de validação">
                <textarea
                  rows={3}
                  value={validationNotesInput}
                  onChange={(e) => setValidationNotesInput(e.target.value)}
                  className={inputClassName}
                />
              </FormField>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setValidationTarget(null)}>
                  Cancelar
                </Button>
                <Button type="submit">Registrar validação</Button>
              </div>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 2: EMISSÃO, REVISÃO, GERAÇÃO PDF, ASSINATURA E PORTAL
  // =========================================================================
  if (effectiveSection === 'documents-issue') {
    const selectedTpl = templates.find((t) => t.id === issueTemplateId) || null;
    const isClinicalFlow = selectedTpl
      ? selectedTpl.clinicalScope === DocumentClinicalScope.CLINICAL
      : activeIssuedDoc?.clinicalScope === DocumentClinicalScope.CLINICAL;
    const isLockedSigned =
      activeIssuedDoc?.status === IssuedDocumentStatus.SIGNED ||
      activeIssuedDoc?.status === IssuedDocumentStatus.REVOKED;

    const issuableTemplates = templates.filter((t) => {
      if (t.status !== DocumentTemplateStatus.PUBLISHED) return false;
      if (activeRole !== UserRole.PROFESSIONAL && t.clinicalScope === DocumentClinicalScope.CLINICAL) {
        return false;
      }
      return true;
    });

    return (
      <div className="space-y-6">
        {/* Stepper / Selection Bar */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#134E52]">Fluxo de Emissão de Documento</h2>
              <p className="text-xs text-[#68756F]">
                Selecionar paciente → Escolher modelo → Preencher dados → Revisar → Gerar PDF → Assinar → Arquivar e disponibilizar
              </p>
            </div>
            {activeIssuedDoc && (
              <StatusIndicator
                tone={ISSUED_STATUS_UI[activeIssuedDoc.status].tone}
                label={ISSUED_STATUS_UI[activeIssuedDoc.status].label}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="1. Paciente" required>
              <select
                disabled={isLockedSigned}
                value={issuePatientId}
                onChange={(e) => {
                  setIssuePatientId(e.target.value);
                  setIssueAppointmentId('');
                  setIssueClinicalRecordId('');
                }}
                className={inputClassName}
              >
                <option value="">Selecione...</option>
                {(context?.patients || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} {p.cpfMasked ? `(${p.cpfMasked})` : ''}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="2. Atendimento / Prontuário">
              <select
                disabled={isLockedSigned}
                value={issueAppointmentId}
                onChange={(e) => {
                  const apptId = e.target.value;
                  setIssueAppointmentId(apptId);
                  const found = patientAppointments.find((a) => a.id === apptId);
                  setIssueClinicalRecordId(found?.clinicalRecordId || '');
                }}
                className={inputClassName}
              >
                <option value="">Sem vínculo específico</option>
                {patientAppointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatDateBR(a.startAtUtc)} · {a.serviceName}
                    {a.clinicalRecordId ? ' (com prontuário)' : ''}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="3. Modelo da Biblioteca">
              <select
                disabled={isLockedSigned}
                value={issueTemplateId}
                onChange={(e) => setIssueTemplateId(e.target.value)}
                className={inputClassName}
              >
                <option value="">Selecione um modelo...</option>
                {issuableTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.libraryType === 'STANDARD' ? 'Padrão' : 'Pers.'}] {t.name}
                  </option>
                ))}
              </select>
            </FormField>

            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                disabled={issueBusy || !issueTemplateId || !issuePatientId || isLockedSigned}
                onClick={() => handleDynamicFill()}
                className="flex-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Preencher dados</span>
              </Button>
              {activeRole === UserRole.PROFESSIONAL && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={issueBusy || !issuePatientId || isLockedSigned}
                  onClick={handleAiFillDraft}
                  title="Preencher rascunho assistido por IA com dados autorizados"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-[#EEF3F0]">
            <div className="lg:col-span-7">
              <FormField label="Título do documento emitido" required>
                <input
                  type="text"
                  disabled={isLockedSigned}
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="Ex.: Declaração de Comparecimento — Nome do Paciente"
                  className={inputClassName}
                />
              </FormField>
            </div>
            <div className="lg:col-span-5 flex flex-col justify-end">
              {isClinicalFlow && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F8FAF9] border border-[#DCE5E0] text-xs text-[#26332E] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isLockedSigned || activeRole !== UserRole.PROFESSIONAL}
                    checked={issueReviewConfirmed}
                    onChange={(e) => setIssueReviewConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong>Revisão clínica obrigatória:</strong> confirmo ter revisado integralmente os dados e redação deste documento clínico antes de gerar ou assinar.
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* Primary Lifecycle Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EEF3F0]">
            {!isLockedSigned && (
              <>
                <Button size="sm" variant="secondary" disabled={issueBusy} onClick={handleSaveIssuedDraft}>
                  Salvar rascunho
                </Button>
                <Button size="sm" disabled={issueBusy} onClick={handleGenerateIssuedPdf}>
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Gerar documento e arquivar PDF</span>
                </Button>
              </>
            )}

            {activeIssuedDoc?.hasPdfArchive && (
              <>
                <Button size="sm" variant="secondary" onClick={() => handleDownloadPdf(activeIssuedDoc)}>
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar PDF</span>
                </Button>
                {!isReception && activeIssuedDoc.status !== IssuedDocumentStatus.REVOKED && (
                  <Button
                    size="sm"
                    variant="coral"
                    onClick={() => {
                      setSignModalDoc(activeIssuedDoc);
                      setSignLevel(selectedTpl?.recommendedSignatureLevel || SignatureLevel.ADVANCED);
                      setSignIntentConfirmed(false);
                    }}
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    <span>Assinar documento</span>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleToggleReleasePortal(activeIssuedDoc)}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {activeIssuedDoc.releasedToPatient ? 'Reter do Portal' : 'Disponibilizar ao Paciente'}
                  </span>
                </Button>
              </>
            )}

            {activeIssuedDoc && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setActiveIssuedDoc(null);
                  setIssueReviewConfirmed(false);
                }}
              >
                Iniciar novo documento
              </Button>
            )}
          </div>
        </div>

        {/* Document Review Editor */}
        <RichDocumentEditor
          title={issueTitle || 'Documento em Edição'}
          category={selectedTpl?.category || DocumentTemplateCategory.ORIENTACAO}
          specialty={selectedTpl?.specialty || 'Geral'}
          headerHtml={selectedTpl?.headerHtml || ''}
          bodyHtml={issueHtml}
          footerHtml={selectedTpl?.footerHtml || ''}
          pageConfig={issuePageConfig}
          clinic={clinicBranding}
          patientId={issuePatientId || null}
          appointmentId={issueAppointmentId || null}
          clinicalRecordId={issueClinicalRecordId || null}
          resolvedVariables={issueResolvedVars}
          readOnly={isLockedSigned}
          allowAi={!isLockedSigned}
          onChangeBody={(html) => setIssueHtml(html)}
          onChangePageConfig={(cfg) => setIssuePageConfig(cfg)}
          onToast={onToast}
        />

        {/* Issued Documents Archive List */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF3F0] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#134E52]">Documentos Emitidos e Arquivados</h3>
              <p className="text-xs text-[#68756F]">
                Armazenamento privado criptografado com hash SHA-256, registro de assinaturas e controle do Portal do Paciente.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={loadAll}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </Button>
          </div>

          {issuedDocs.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<UploadCloud className="w-5 h-5" />}
                title="Nenhum documento emitido"
                description="Selecione um paciente e modelo acima para gerar o primeiro documento."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F0]">
              {issuedDocs.map((doc) => {
                const st = ISSUED_STATUS_UI[doc.status];
                return (
                  <div key={doc.id} className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#134E52]">{doc.title}</p>
                        <StatusIndicator tone={st.tone} label={st.label} />
                        {doc.releasedToPatient && (
                          <StatusIndicator tone="teal" label="Liberado no Portal" />
                        )}
                      </div>
                      <p className="text-xs text-[#68756F] font-mono tabular-nums">
                        Paciente: {doc.patientName} · {DOCUMENT_TEMPLATE_CATEGORY_LABELS[doc.category]} · Código:{' '}
                        {doc.verificationCode || 'Rascunho'} · {formatDateTimeBR(doc.createdAt)}
                      </p>
                      {doc.signatures.length > 0 && (
                        <p className="text-xs text-[#388D72]">
                          Assinado ({doc.signatures[doc.signatures.length - 1].signatureLevel}) por{' '}
                          {doc.signatures[doc.signatures.length - 1].signerName} em{' '}
                          {formatDateTimeBR(doc.signatures[doc.signatures.length - 1].signedAt)}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setActiveIssuedDoc(doc);
                          setIssuePatientId(doc.patientId);
                          setIssueTitle(doc.title);
                          setIssueHtml(doc.renderedHtml);
                          setIssuePageConfig(doc.pageConfig);
                          setIssueResolvedVars(doc.resolvedVariables);
                          setIssueReviewConfirmed(doc.clinicalReviewConfirmed);
                        }}
                      >
                        {doc.status === IssuedDocumentStatus.SIGNED ? 'Inspecionar' : 'Continuar edição'}
                      </Button>

                      {doc.hasPdfArchive && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => handleDownloadPdf(doc)}>
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </Button>
                          {!isReception && doc.status !== IssuedDocumentStatus.REVOKED && (
                            <Button
                              size="sm"
                              variant="coral"
                              onClick={() => {
                                setSignModalDoc(doc);
                                setSignLevel(SignatureLevel.ADVANCED);
                                setSignIntentConfirmed(false);
                              }}
                            >
                              <FileSignature className="w-3.5 h-3.5" />
                              <span>Assinar</span>
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => handleToggleReleasePortal(doc)}>
                            <span>{doc.releasedToPatient ? 'Reter Portal' : 'Liberar Portal'}</span>
                          </Button>
                          {doc.verificationCode && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setVerifyCodeInput(doc.verificationCode || '');
                                onNavigate('documents-verify');
                                handleVerifyIntegrity({ issuedId: doc.id });
                              }}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verificar</span>
                            </Button>
                          )}
                        </>
                      )}

                      {doc.status !== IssuedDocumentStatus.REVOKED && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRevokeDoc(doc);
                            setRevokeReason('');
                          }}
                          className="text-[#C45151]"
                        >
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

        {/* Signature Modal */}
        <Modal
          open={Boolean(signModalDoc)}
          onClose={() => setSignModalDoc(null)}
          title="Assinatura Eletrônica / Digital de Documento"
          maxWidth="md"
        >
          {signModalDoc && (
            <form onSubmit={handleSignDocument} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-xs space-y-1">
                <p className="font-bold text-[#134E52]">{signModalDoc.title}</p>
                <p className="text-[#68756F] font-mono tabular-nums">
                  Código: {signModalDoc.verificationCode} · Hash SHA-256: {signModalDoc.documentHashSha256?.slice(0, 24)}...
                </p>
              </div>

              <FormField label="Nível de Assinatura" required>
                <select
                  value={signLevel}
                  onChange={(e) => setSignLevel(e.target.value as SignatureLevel)}
                  className={inputClassName}
                >
                  <option value={SignatureLevel.SIMPLE}>
                    Assinatura Eletrônica Simples (Sessão autenticada + Hash SHA-256)
                  </option>
                  <option value={SignatureLevel.ADVANCED}>
                    Assinatura Eletrônica Avançada (Reautenticação + Selo HMAC + SHA-256)
                  </option>
                  <option value={SignatureLevel.QUALIFIED_ICP_BRASIL}>
                    Assinatura Digital Qualificada (ICP-Brasil via Provedor Externo)
                  </option>
                </select>
              </FormField>

              {signLevel === SignatureLevel.ADVANCED && (
                <div className="p-3.5 rounded-xl bg-[#EEF5F2] border border-[#C5D6CE] space-y-3">
                  <p className="text-xs font-semibold text-[#134E52]">
                    Confirmação de identidade (Lei 14.063/2020 — Assinatura Avançada):
                  </p>
                  <FormField label="Senha atual da sua conta (ou informe código MFA abaixo)">
                    <input
                      type="password"
                      value={signPassword}
                      onChange={(e) => setSignPassword(e.target.value)}
                      placeholder="Digite sua senha para confirmar autoria"
                      className={inputClassName}
                    />
                  </FormField>
                  <FormField label="Código MFA (TOTP 6 dígitos, se habilitado)">
                    <input
                      type="text"
                      maxLength={6}
                      value={signTotp}
                      onChange={(e) => setSignTotp(e.target.value)}
                      placeholder="Opcional se informar a senha"
                      className={inputClassName}
                    />
                  </FormField>
                </div>
              )}

              {signLevel === SignatureLevel.QUALIFIED_ICP_BRASIL && (
                <div
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    context?.qualifiedSignatureProvider.configured
                      ? 'bg-[#E8F3EE] border-[#BFE0D0] text-[#134E52]'
                      : 'bg-[#FFF8EB] border-[#F0D9AC] text-[#8E570C]'
                  }`}
                >
                  <p className="font-bold">
                    Provedor ICP-Brasil: {context?.qualifiedSignatureProvider.providerName}
                  </p>
                  <p className="leading-relaxed">
                    {context?.qualifiedSignatureProvider.configured
                      ? 'Provedor externo configurado para desafio PAdES/hash ICP-Brasil.'
                      : 'Nenhum provedor certificador externo (ex.: VIDaaS, BirdID, Soluti, Certisign) está configurado neste servidor. O sistema não simula validade jurídica ICP-Brasil localmente.'}
                  </p>
                </div>
              )}

              <FormField label="Declaração de intenção de assinatura" required>
                <textarea
                  rows={2}
                  value={signIntentStatement}
                  onChange={(e) => setSignIntentStatement(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <label className="flex items-start gap-2.5 text-xs text-[#26332E] cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={signIntentConfirmed}
                  onChange={(e) => setSignIntentConfirmed(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Confirmo minha intenção explícita de assinar este documento e estou ciente de que após assinado ele se torna imutável.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setSignModalDoc(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={signBusy || !signIntentConfirmed}>
                  <Lock className="w-3.5 h-3.5" />
                  <span>{signBusy ? 'Processando...' : 'Confirmar assinatura'}</span>
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* Revoke Modal */}
        <Modal
          open={Boolean(revokeDoc)}
          onClose={() => setRevokeDoc(null)}
          title="Revogar / Anular Documento Emitido"
          maxWidth="sm"
        >
          {revokeDoc && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.post(`/api/v1/document-library/issued/${revokeDoc.id}/revoke`, {
                    reason: revokeReason,
                  });
                  onToast('Documento revogado e removido da visualização do portal.');
                  setRevokeDoc(null);
                  await loadAll();
                } catch (err: unknown) {
                  onToast(err instanceof Error ? err.message : 'Erro ao revogar documento.', 'error');
                }
              }}
              className="space-y-4"
            >
              <FormField label="Motivo da revogação" required>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Descreva o motivo formal da revogação..."
                  className={inputClassName}
                />
              </FormField>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setRevokeDoc(null)}>
                  Cancelar
                </Button>
                <Button type="submit" variant="danger">
                  Confirmar revogação
                </Button>
              </div>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 3: VERIFICAÇÃO DE INTEGRIDADE E ASSINATURAS
  // =========================================================================
  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#134E52]">Verificação de Integridade e Assinaturas</h2>
          <p className="text-xs text-[#68756F]">
            Recalcula em tempo real os hashes SHA-256 do documento e do PDF arquivado no storage privado e valida os selos de assinatura.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (verifyCodeInput.trim()) handleVerifyIntegrity({ code: verifyCodeInput });
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <input
            type="text"
            placeholder="Informe o código de verificação (ex.: CC-A1B2C3D4)"
            value={verifyCodeInput}
            onChange={(e) => setVerifyCodeInput(e.target.value)}
            className={`${inputClassName} font-mono uppercase`}
          />
          <Button type="submit" disabled={verifyBusy || !verifyCodeInput.trim()}>
            <ShieldCheck className="w-4 h-4" />
            <span>Verificar código</span>
          </Button>
        </form>
      </div>

      {verifyResult && (
        <div
          className={`rounded-2xl border p-5 space-y-4 ${
            verifyResult.valid
              ? 'bg-[#E8F3EE] border-[#BFE0D0] text-[#134E52]'
              : 'bg-[#FDF2F2] border-[#F0C8C8] text-[#B84141]'
          }`}
        >
          <div className="flex items-center gap-3">
            {verifyResult.valid ? (
              <CheckCircle2 className="w-6 h-6 shrink-0" />
            ) : (
              <ShieldAlert className="w-6 h-6 shrink-0" />
            )}
            <div>
              <p className="text-base font-bold">
                {verifyResult.valid
                  ? 'Integridade íntegra e validada'
                  : 'Alerta: violação ou divergência de integridade detectada'}
              </p>
              <p className="text-xs">
                {verifyResult.title} · Paciente: {verifyResult.patientName} · Código:{' '}
                <span className="font-mono">{verifyResult.verificationCode}</span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white/80 rounded-xl p-4 text-xs text-[#26332E]">
            <div>
              <p className="font-semibold">Hash SHA-256 Canônico</p>
              <p>{verifyResult.documentHashMatches ? 'Confere sem alterações' : 'Divergente'}</p>
            </div>
            <div>
              <p className="font-semibold">Hash do PDF no Storage</p>
              <p>{verifyResult.pdfHashMatches ? 'Confere sem alterações' : 'Divergente / Ausente'}</p>
            </div>
            <div>
              <p className="font-semibold">Selo Criptográfico</p>
              <p>{verifyResult.sealMatches ? 'Válido' : 'Inválido'}</p>
            </div>
          </div>

          <div className="bg-white/80 rounded-xl p-4 text-xs font-mono text-[#26332E] break-all space-y-1">
            <p>Hash registrado: {verifyResult.expectedDocumentHash}</p>
            <p>Hash recalculado: {verifyResult.recomputedDocumentHash}</p>
          </div>

          {verifyResult.signatures.length > 0 && (
            <div className="bg-white rounded-xl border border-[#DCE5E0] divide-y divide-[#EEF3F0]">
              {verifyResult.signatures.map((sig) => (
                <div key={sig.id} className="p-3.5 text-xs text-[#26332E] space-y-1">
                  <p className="font-bold text-[#134E52]">
                    {sig.signerName} {sig.signerCouncil ? `(${sig.signerCouncil})` : ''} · {sig.signatureLevel}
                  </p>
                  <p className="text-[#68756F]">
                    Provedor: {sig.providerName} · Situação: {sig.providerStatus} · Reautenticação: {sig.reauthMethod}
                  </p>
                  <p className="text-[#68756F] font-mono tabular-nums">
                    Assinado em {formatDateTimeBR(sig.signedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
