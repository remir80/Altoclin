import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileAudio,
  FileText,
  History,
  Lock,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  ClinicalRecordStatus,
  formatDateTimeBR,
  VoiceConsentStatus,
  VoiceSessionStatus,
  type ClinicalRecordDTO,
  type ClinicalSpecialtyTemplateDTO,
  type VoiceAnamnesisSessionDTO,
  type VoiceConsentDTO,
  type VoiceReviewChecklist,
  type VoiceStructuredOutput,
} from '@conectaclin/shared';
import { Button, ConfirmDialog, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

interface VoiceAnamnesisPanelProps {
  record: ClinicalRecordDTO;
  patientName: string;
  template: ClinicalSpecialtyTemplateDTO | null;
  onManualMode: () => void;
  onIncorporated: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

interface PrivacyDisclosure {
  version: string;
  title: string;
  purpose: string;
  processing: string;
  storage: string;
  sharing: string;
  legalBasisSeparation: string;
}

interface VoiceContextPayload {
  disclosure: PrivacyDisclosure;
  retentionHours: number;
  activeConsent: VoiceConsentDTO | null;
  consents: VoiceConsentDTO[];
  sessions: VoiceAnamnesisSessionDTO[];
}

const EMPTY_STRUCTURED: VoiceStructuredOutput = {
  chiefComplaint: '',
  historyPresentIllness: '',
  reportedHistory: '',
  mentionedMedications: '',
  reportedSymptoms: '',
  relevantInfo: '',
  professionalObservationsAndPlan: '',
  uncertainExcerpts: [],
  specialtyFields: {},
};

const EMPTY_CHECKLIST: VoiceReviewChecklist = {
  checkedTranscript: false,
  correctedErrors: false,
  reviewedStructuring: false,
  confirmedFidelity: false,
  approvedFinalVersion: false,
};

const SESSION_STATUS_UI: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'teal' }> = {
  RECORDING: { label: 'Gravando', tone: 'error' },
  PAUSED: { label: 'Pausada', tone: 'warning' },
  UPLOADED: { label: 'Áudio enviado (criptografado)', tone: 'teal' },
  PROCESSING: { label: 'Processando IA...', tone: 'warning' },
  COMPLETED: { label: 'Aguardando revisão clínica', tone: 'warning' },
  FAILED: { label: 'Falha no processamento', tone: 'error' },
  REVIEWED: { label: 'Revisada', tone: 'success' },
  INSERTED: { label: 'Incorporada ao prontuário', tone: 'success' },
  AUDIO_DELETED: { label: 'Áudio removido (retenção)', tone: 'neutral' },
};

function formatDurationMMSS(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler os dados de áudio capturados.'));
    reader.readAsDataURL(blob);
  });
}

export function VoiceAnamnesisPanel({
  record,
  patientName,
  template,
  onManualMode,
  onIncorporated,
  onToast,
}: VoiceAnamnesisPanelProps) {
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<VoiceContextPayload | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  // Consent form
  const [signerType, setSignerType] = useState<'PATIENT' | 'LEGAL_GUARDIAN'>('PATIENT');
  const [signerName, setSignerName] = useState(patientName);
  const [signerDocument, setSignerDocument] = useState('');
  const [acceptedPrivacyNotice, setAcceptedPrivacyNotice] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);

  // Revoke consent dialog
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokingConsent, setRevokingConsent] = useState(false);

  // Live audio recording state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [activeRecordingSessionId, setActiveRecordingSessionId] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [processingSession, setProcessingSession] = useState(false);
  const [processingStageLabel, setProcessingStageLabel] = useState<string | null>(null);
  const [micPermissionError, setMicPermissionError] = useState<string | null>(null);

  // Review editor state
  const [editedTranscript, setEditedTranscript] = useState('');
  const [editedStructured, setEditedStructured] = useState<VoiceStructuredOutput>(EMPTY_STRUCTURED);
  const [reviewChecklist, setReviewChecklist] = useState<VoiceReviewChecklist>(EMPTY_CHECKLIST);
  const [addendumReason, setAddendumReason] = useState('Complemento por anamnese por voz revisada');
  const [savingDraft, setSavingDraft] = useState(false);
  const [incorporating, setIncorporating] = useState(false);

  // Audio playback & history UI
  const [audioPlaybackUrl, setAudioPlaybackUrl] = useState<string | null>(null);
  const [loadingAudioUrl, setLoadingAudioUrl] = useState(false);
  const [showProcessingLog, setShowProcessingLog] = useState(false);
  const [confirmDeleteAudioOpen, setConfirmDeleteAudioOpen] = useState(false);
  const [deletingAudio, setDeletingAudio] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const activeSessionRef = useRef<string | null>(null);
  const recordingSecondsRef = useRef(0);

  const isFinalizedRecord = record.status === ClinicalRecordStatus.FINALIZED;

  const hydrateReviewFromSession = (session: VoiceAnamnesisSessionDTO | null) => {
    if (!session) {
      setEditedTranscript('');
      setEditedStructured(EMPTY_STRUCTURED);
      setReviewChecklist(EMPTY_CHECKLIST);
      return;
    }
    setEditedTranscript(session.editedTranscript ?? session.transcriptText ?? '');
    setEditedStructured(
      session.editedStructured ??
        session.structured ?? {
          ...EMPTY_STRUCTURED,
          specialtyFields: {},
        }
    );
    setReviewChecklist(session.reviewChecklist ?? EMPTY_CHECKLIST);
  };

  const loadContext = async (preferredSessionId?: string | null) => {
    setLoading(true);
    try {
      const data = await api.get<VoiceContextPayload>(`/api/v1/clinical/voice/records/${record.id}/context`);
      setContext(data);
      const nextSession =
        (preferredSessionId && data.sessions.find((s) => s.id === preferredSessionId)) ||
        data.sessions.find((s) => s.id === selectedSessionId) ||
        data.sessions[0] ||
        null;
      setSelectedSessionId(nextSession?.id || null);
      hydrateReviewFromSession(nextSession);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar módulo de anamnese por voz.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSignerName(patientName);
    loadContext();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioPlaybackUrl) {
        URL.revokeObjectURL(audioPlaybackUrl);
      }
    };
  }, [record.id]);

  useEffect(() => {
    if (audioPlaybackUrl) {
      URL.revokeObjectURL(audioPlaybackUrl);
      setAudioPlaybackUrl(null);
    }
    const found = context?.sessions.find((s) => s.id === selectedSessionId) ?? null;
    hydrateReviewFromSession(found);
  }, [selectedSessionId]);

  const activeConsent = context?.activeConsent ?? null;
  const consentBlocked = !activeConsent || activeConsent.status !== VoiceConsentStatus.GRANTED;
  const selectedSession = context?.sessions.find((s) => s.id === selectedSessionId) ?? null;
  const allChecklistConfirmed =
    reviewChecklist.checkedTranscript &&
    reviewChecklist.correctedErrors &&
    reviewChecklist.reviewedStructuring &&
    reviewChecklist.confirmedFidelity &&
    reviewChecklist.approvedFinalVersion;

  const handleGrantConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedPrivacyNotice) {
      onToast('Confirme a leitura das informações de privacidade e retenção antes de autorizar.', 'error');
      return;
    }
    setSavingConsent(true);
    try {
      await api.post('/api/v1/clinical/voice/consents', {
        patientId: record.patientId,
        appointmentId: record.appointmentId,
        clinicalRecordId: record.id,
        signerType,
        signerName,
        signerDocument: signerDocument || undefined,
        acceptedPrivacyNotice: true,
      });
      onToast('Autorização específica para gravação registrada com sucesso.');
      setAcceptedPrivacyNotice(false);
      await loadContext();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao registrar consentimento.', 'error');
    } finally {
      setSavingConsent(false);
    }
  };

  const handleRevokeConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConsent) return;
    setRevokingConsent(true);
    try {
      if (recordingState !== 'idle' && mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        setRecordingState('idle');
      }
      const res = await api.post<{ message: string }>(
        `/api/v1/clinical/voice/consents/${activeConsent.id}/revoke`,
        { reason: revokeReason }
      );
      onToast(res.message);
      setRevokeModalOpen(false);
      setRevokeReason('');
      await loadContext();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao revogar consentimento.', 'error');
    } finally {
      setRevokingConsent(false);
    }
  };

  const uploadAndProcessAudio = async (sessionId: string, audioBlob: Blob, durationSec: number) => {
    setUploadingAudio(true);
    setProcessingStageLabel('Criptografando e enviando áudio com segurança...');
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const mimeType = (audioBlob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      await api.post(`/api/v1/clinical/voice/sessions/${sessionId}/audio`, {
        mimeType,
        audioBase64,
        durationSeconds: Math.max(0, Math.round(durationSec)),
      });
      setUploadingAudio(false);
      await handleProcessSession(sessionId);
    } catch (err: unknown) {
      setUploadingAudio(false);
      setProcessingStageLabel(null);
      onToast(err instanceof Error ? err.message : 'Erro ao enviar áudio.', 'error');
      await loadContext(sessionId);
    }
  };

  const handleProcessSession = async (sessionId: string) => {
    setProcessingSession(true);
    setProcessingStageLabel(`Transcrevendo áudio e estruturando conforme ${record.specialtyName}...`);
    try {
      const res = await api.post<{ session: VoiceAnamnesisSessionDTO; message: string }>(
        `/api/v1/clinical/voice/sessions/${sessionId}/process`
      );
      onToast(res.message);
      await loadContext(sessionId);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Falha ao processar anamnese por voz.', 'error');
      await loadContext(sessionId);
    } finally {
      setProcessingSession(false);
      setProcessingStageLabel(null);
    }
  };

  const handleStartRecording = async () => {
    if (consentBlocked || !activeConsent) {
      onToast('Gravação bloqueada: registre o consentimento específico primeiro.', 'error');
      return;
    }
    setMicPermissionError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicPermissionError(
        'Seu navegador ou ambiente atual não suporta captação direta pelo microfone. Utilize o envio de arquivo de áudio abaixo ou a documentação manual.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const created = await api.post<{ session: VoiceAnamnesisSessionDTO }>('/api/v1/clinical/voice/sessions', {
        clinicalRecordId: record.id,
        consentId: activeConsent.id,
        templateId: template?.id ?? record.templateId,
        specialtyName: template?.specialtyName ?? record.specialtyName,
      });

      const sessionId = created.session.id;
      activeSessionRef.current = sessionId;
      setActiveRecordingSessionId(sessionId);
      setSelectedSessionId(sessionId);
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';

      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setRecordingState('idle');

        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0 && activeSessionRef.current) {
          await uploadAndProcessAudio(activeSessionRef.current, blob, recordingSecondsRef.current);
        }
      };

      recorder.start(1000);
      setRecordingState('recording');
      timerRef.current = window.setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? `Não foi possível acessar o microfone (${err.message}). Você pode enviar um arquivo de áudio gravado ou documentar manualmente.`
          : 'Permissão de microfone recusada.';
      setMicPermissionError(msg);
      onToast(msg, 'error');
    }
  };

  const handlePauseResume = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    if (recordingState === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecordingState('paused');
      if (activeRecordingSessionId) {
        await api.put(`/api/v1/clinical/voice/sessions/${activeRecordingSessionId}/draft`, {
          status: 'PAUSED',
          durationSeconds: recordingSecondsRef.current,
        }).catch(() => {});
      }
    } else if (recordingState === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      setRecordingState('recording');
      timerRef.current = window.setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
      if (activeRecordingSessionId) {
        await api.put(`/api/v1/clinical/voice/sessions/${activeRecordingSessionId}/draft`, {
          status: 'RECORDING',
          durationSeconds: recordingSecondsRef.current,
        }).catch(() => {});
      }
    }
  };

  const handleStopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (consentBlocked || !activeConsent) {
      onToast('Gravação/envio bloqueado: registre primeiro o consentimento específico.', 'error');
      return;
    }
    try {
      const created = await api.post<{ session: VoiceAnamnesisSessionDTO }>('/api/v1/clinical/voice/sessions', {
        clinicalRecordId: record.id,
        consentId: activeConsent.id,
        templateId: template?.id ?? record.templateId,
        specialtyName: template?.specialtyName ?? record.specialtyName,
      });
      setSelectedSessionId(created.session.id);
      await uploadAndProcessAudio(created.session.id, file, 0);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar arquivo de áudio.', 'error');
    }
  };

  const handleLoadAudioPlayback = async () => {
    if (!selectedSession) return;
    setLoadingAudioUrl(true);
    try {
      const linkRes = await api.get<{ url: string }>(`/api/v1/clinical/voice/sessions/${selectedSession.id}/audio-link`);
      const blob = await api.fetchBlob(linkRes.url);
      if (audioPlaybackUrl) URL.revokeObjectURL(audioPlaybackUrl);
      setAudioPlaybackUrl(URL.createObjectURL(blob));
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Não foi possível reproduzir o áudio temporário.', 'error');
    } finally {
      setLoadingAudioUrl(false);
    }
  };

  const handleDeleteAudioNow = async () => {
    if (!selectedSession) return;
    setDeletingAudio(true);
    try {
      const res = await api.delete<{ message: string }>(`/api/v1/clinical/voice/sessions/${selectedSession.id}/audio`);
      if (audioPlaybackUrl) {
        URL.revokeObjectURL(audioPlaybackUrl);
        setAudioPlaybackUrl(null);
      }
      setConfirmDeleteAudioOpen(false);
      onToast(res.message);
      await loadContext(selectedSession.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao excluir áudio.', 'error');
    } finally {
      setDeletingAudio(false);
    }
  };

  const handleSaveReviewDraft = async () => {
    if (!selectedSession) return;
    setSavingDraft(true);
    try {
      await api.put(`/api/v1/clinical/voice/sessions/${selectedSession.id}/draft`, {
        editedTranscript,
        editedStructured,
        reviewChecklist,
      });
      onToast('Rascunho de revisão clínica salvo.');
      await loadContext(selectedSession.id);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar rascunho.', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleApproveAndInsert = async () => {
    if (!selectedSession) return;
    if (!allChecklistConfirmed) {
      onToast('Confirme todas as 5 etapas obrigatórias da revisão clínica antes de inserir no prontuário.', 'error');
      return;
    }
    setIncorporating(true);
    try {
      const res = await api.post<{ message: string }>(
        `/api/v1/clinical/voice/sessions/${selectedSession.id}/approve-and-insert`,
        {
          editedTranscript,
          editedStructured,
          reviewChecklist,
          insertMode: isFinalizedRecord ? 'CREATE_ADDENDUM' : 'UPDATE_DRAFT',
          addendumReason: isFinalizedRecord ? addendumReason : undefined,
        }
      );
      onToast(res.message);
      await loadContext(selectedSession.id);
      await onIncorporated();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao incorporar anamnese revisada no prontuário.', 'error');
    } finally {
      setIncorporating(false);
    }
  };

  const updateStructuredField = (field: keyof Omit<VoiceStructuredOutput, 'specialtyFields' | 'uncertainExcerpts'>, value: string) => {
    setEditedStructured((prev) => ({ ...prev, [field]: value }));
  };

  const updateSpecialtyStructuredField = (key: string, value: unknown) => {
    setEditedStructured((prev) => ({
      ...prev,
      specialtyFields: {
        ...(prev.specialtyFields || {}),
        [key]: value,
      },
    }));
  };

  if (loading && !context) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 text-xs text-[#68756F]">
        Carregando módulo de anamnese por voz e políticas de privacidade...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho de Identificação + Assistência Documental */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-[#134E52]">
                Anamnese por Voz com IA Assistiva
              </h3>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-[#F3F6F5] text-[#134E52]">
                {template?.specialtyName || record.specialtyName}
              </span>
              <StatusIndicator
                tone="teal"
                label={`Retenção de áudio: ${context?.retentionHours ?? 24}h`}
              />
            </div>
            <p className="text-xs text-[#68756F]">
              Atendimento <span className="font-mono">{record.id}</span> · Paciente <strong>{patientName}</strong> · A inteligência artificial atua exclusivamente como assistente de documentação, sem autonomia diagnóstica e sem salvamento definitivo automático.
            </p>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={onManualMode}>
            <FileText className="w-3.5 h-3.5" />
            <span>Documentar manualmente sem áudio</span>
          </Button>
        </div>
      </div>

      {/* Consentimento & Privacidade */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#EEF3F0] pb-3">
          <div className="flex items-center gap-2">
            {consentBlocked ? (
              <ShieldAlert className="w-4 h-4 text-[#A96A12]" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#388D72]" />
            )}
            <h4 className="text-sm font-bold text-[#134E52]">
              Consentimento Específico para Gravação de Áudio e Privacidade
            </h4>
          </div>
          <StatusIndicator
            tone={consentBlocked ? 'warning' : 'success'}
            label={consentBlocked ? 'Gravação bloqueada (sem autorização)' : 'Autorização ativa para gravação'}
          />
        </div>

        {context?.disclosure && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-[#F8FAF9] border border-[#E3EAE6] rounded-xl p-4">
            <div className="space-y-1">
              <p className="font-semibold text-[#134E52]">Finalidade e IA Assistiva</p>
              <p className="text-[#26332E] leading-relaxed">{context.disclosure.purpose}</p>
              <p className="text-[#68756F] leading-relaxed">{context.disclosure.processing}</p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-[#134E52]">Armazenamento, Sigilo e Base Legal Separada</p>
              <p className="text-[#26332E] leading-relaxed">{context.disclosure.storage} {context.disclosure.sharing}</p>
              <p className="text-[#68756F] leading-relaxed">{context.disclosure.legalBasisSeparation}</p>
            </div>
          </div>
        )}

        {activeConsent && activeConsent.status === VoiceConsentStatus.GRANTED ? (
          <div className="p-4 rounded-xl bg-[#E8F3EE] border border-[#BFE0D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#134E52] space-y-1">
              <p className="font-bold">
                Autorizado por {activeConsent.signerName} (
                {activeConsent.signerType === 'LEGAL_GUARDIAN' ? 'Responsável legal' : 'Paciente'})
              </p>
              <p className="font-mono text-[11px] tabular-nums">
                Registrado em {formatDateTimeBR(activeConsent.grantedAt)} · Retenção temporária do áudio: {activeConsent.retentionHours}h (separada da guarda legal do prontuário)
              </p>
              <p className="text-[11px] text-[#26332E]">
                Base legal assistencial: {activeConsent.legalBasisClinical}
              </p>
            </div>
            <Button type="button" size="sm" variant="danger" onClick={() => setRevokeModalOpen(true)}>
              <XCircle className="w-3.5 h-3.5" />
              <span>Revogar consentimento</span>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleGrantConsent} className="space-y-3 p-4 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6]">
            <p className="text-xs font-semibold text-[#7D5718]">
              A gravação permanece bloqueada até que o consentimento explícito do paciente ou responsável legal seja registrado abaixo.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Quem autoriza" required>
                <select
                  value={signerType}
                  onChange={(e) => setSignerType(e.target.value as 'PATIENT' | 'LEGAL_GUARDIAN')}
                  className={inputClassName}
                >
                  <option value="PATIENT">Próprio Paciente</option>
                  <option value="LEGAL_GUARDIAN">Responsável Legal</option>
                </select>
              </FormField>
              <FormField label="Nome completo do autorizador" required>
                <input
                  required
                  minLength={3}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Nome completo"
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Documento (opcional — mascarado)">
                <input
                  value={signerDocument}
                  onChange={(e) => setSignerDocument(e.target.value)}
                  placeholder="CPF ou RG (opcional)"
                  className={inputClassName}
                />
              </FormField>
            </div>
            <label className="flex items-start gap-2 text-xs text-[#26332E] cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedPrivacyNotice}
                onChange={(e) => setAcceptedPrivacyNotice(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Declaro que informei claramente sobre finalidade, processamento assistivo por IA, armazenamento criptografado privado, prazo de retenção temporária de {context?.retentionHours ?? 24}h e direito de revogação/recusa com alternativa manual, e registro a autorização verbal/expressa acima.
              </span>
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={onManualMode}>
                Seguir manualmente sem gravação
              </Button>
              <Button type="submit" size="sm" loading={savingConsent}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Registrar consentimento e liberar gravação</span>
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Painel de Captação de Áudio e Estado de Processamento */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-[#134E52] flex items-center gap-2">
              <Mic className="w-4 h-4 text-[#388D72]" />
              <span>Captação de Voz e Envio Criptografado</span>
            </h4>
            <p className="text-xs text-[#68756F]">
              Grave o relato ou ditado clínico em tempo real com pausa/retomada ou envie uma gravação prévia para transcrição inteligente.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {recordingState !== 'idle' && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs font-semibold text-[#B84141]">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    recordingState === 'recording' ? 'bg-[#B84141] animate-pulse' : 'bg-[#A96A12]'
                  }`}
                />
                <span>{recordingState === 'recording' ? 'Gravação ativa' : 'Gravação pausada'}</span>
                <span className="font-mono tabular-nums ml-1">{formatDurationMMSS(recordingSeconds)}</span>
              </div>
            )}
          </div>
        </div>

        {micPermissionError && (
          <div className="p-3 rounded-xl bg-[#FFF8EB] border border-[#F0D9AC] text-xs text-[#7D5718]">
            {micPermissionError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {recordingState === 'idle' ? (
            <Button
              type="button"
              disabled={consentBlocked || uploadingAudio || processingSession}
              onClick={handleStartRecording}
            >
              <Mic className="w-4 h-4" />
              <span>Iniciar gravação</span>
            </Button>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={handlePauseResume}>
                {recordingState === 'recording' ? (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>Pausar</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>Continuar</span>
                  </>
                )}
              </Button>
              <Button type="button" variant="danger" onClick={handleStopRecording}>
                <Square className="w-4 h-4" />
                <span>Encerrar e processar</span>
              </Button>
            </>
          )}

          <label
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
              consentBlocked || recordingState !== 'idle' || uploadingAudio || processingSession
                ? 'bg-[#F8FAF9] border-[#E3EAE6] text-[#9AA8A2] cursor-not-allowed'
                : 'bg-white border-[#DCE5E0] text-[#134E52] hover:bg-[#F3F9F6] cursor-pointer'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Enviar áudio gravado (.webm, .wav, .mp3)</span>
            <input
              type="file"
              accept="audio/*"
              disabled={consentBlocked || recordingState !== 'idle' || uploadingAudio || processingSession}
              onChange={handleUploadAudioFile}
              className="hidden"
            />
          </label>
        </div>

        {(uploadingAudio || processingSession || processingStageLabel) && (
          <div className="p-3.5 rounded-xl bg-[#E8F3EE] border border-[#BFE0D0] flex items-center gap-3 text-xs text-[#134E52]">
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span>{processingStageLabel || 'Processando áudio clínico...'}</span>
          </div>
        )}

        {/* Histórico de sessões do atendimento */}
        {context && context.sessions.length > 0 && (
          <div className="pt-2 border-t border-[#EEF3F0] space-y-2">
            <p className="text-xs font-semibold text-[#68756F]">
              Sessões de anamnese por voz neste atendimento ({context.sessions.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {context.sessions.map((s) => {
                const st = SESSION_STATUS_UI[s.status] || { label: s.status, tone: 'neutral' as const };
                const active = s.id === selectedSessionId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSessionId(s.id)}
                    className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F3F9F6] border-[#388D72] text-[#134E52]'
                        : 'bg-[#F8FAF9] border-[#E3EAE6] text-[#26332E] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <FileAudio className="w-3.5 h-3.5 text-[#388D72]" />
                      <span className="font-mono font-semibold">{formatDurationMMSS(s.durationSeconds)}</span>
                      <StatusIndicator tone={st.tone} label={st.label} />
                    </div>
                    <p className="text-[11px] text-[#68756F] mt-0.5 font-mono tabular-nums">
                      {formatDateTimeBR(s.createdAt)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Sessão Selecionada: Erro / Reprodução Segura / Comparação & Editor de Revisão */}
      {selectedSession && (
        <div className="space-y-5">
          {/* Status, áudio temporário e trilha de processamento */}
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-[#134E52]">Sessão {selectedSession.id}</span>
                  <StatusIndicator
                    tone={(SESSION_STATUS_UI[selectedSession.status] || { tone: 'neutral' }).tone}
                    label={(SESSION_STATUS_UI[selectedSession.status] || { label: selectedSession.status }).label}
                  />
                  {selectedSession.aiTranscriptionModel && (
                    <span className="text-[11px] text-[#68756F] font-mono">
                      IA: {selectedSession.aiTranscriptionModel} + {selectedSession.aiStructuringModel}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#68756F] font-mono tabular-nums">
                  {selectedSession.hasAudio
                    ? `Áudio criptografado retido até ${selectedSession.audioRetentionExpiresAt ? formatDateTimeBR(selectedSession.audioRetentionExpiresAt) : '-'}`
                    : selectedSession.audioDeletedAt
                    ? `Áudio excluído em ${formatDateTimeBR(selectedSession.audioDeletedAt)} (textos revisados e auditoria preservados)`
                    : 'Sem arquivo de áudio armazenado'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedSession.hasAudio && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={loadingAudioUrl}
                      onClick={handleLoadAudioPlayback}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Ouvir áudio (link temporário)</span>
                    </Button>
                    {(selectedSession.status === VoiceSessionStatus.UPLOADED ||
                      selectedSession.status === VoiceSessionStatus.FAILED) && (
                      <Button
                        type="button"
                        size="sm"
                        loading={processingSession}
                        onClick={() => handleProcessSession(selectedSession.id)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{selectedSession.status === VoiceSessionStatus.FAILED ? 'Tentar novamente' : 'Processar transcrição'}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setConfirmDeleteAudioOpen(true)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir áudio agora</span>
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowProcessingLog((v) => !v)}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Histórico ({selectedSession.processingHistory.length})</span>
                </Button>
              </div>
            </div>

            {audioPlaybackUrl && (
              <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] flex items-center gap-3">
                <Lock className="w-4 h-4 text-[#388D72] shrink-0" />
                <audio controls src={audioPlaybackUrl} className="w-full h-9" />
              </div>
            )}

            {selectedSession.failureReason && (
              <div className="p-3.5 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-bold">Falha identificada no processamento</p>
                  <p className="mt-0.5">{selectedSession.failureReason}</p>
                </div>
                <Button type="button" size="sm" variant="secondary" onClick={onManualMode}>
                  Seguir manualmente
                </Button>
              </div>
            )}

            {showProcessingLog && (
              <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1.5 max-h-48 overflow-y-auto">
                {selectedSession.processingHistory.map((entry, idx) => (
                  <div key={idx} className="text-[11px] flex items-start justify-between gap-3">
                    <span
                      className={
                        entry.status === 'ERROR'
                          ? 'text-[#B84141]'
                          : entry.status === 'SUCCESS'
                          ? 'text-[#134E52]'
                          : 'text-[#26332E]'
                      }
                    >
                      <strong>[{entry.stage}]</strong> {entry.message}
                    </span>
                    <span className="font-mono text-[#68756F] shrink-0 tabular-nums">
                      {formatDateTimeBR(entry.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Trechos incertos destacados */}
          {selectedSession.uncertainExcerpts.length > 0 && (
            <div className="p-4 rounded-2xl bg-[#FFF8EB] border border-[#F0D9AC] space-y-2">
              <p className="text-xs font-bold text-[#7D5718] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>Trechos Incertos Destacados pela IA — Conferência Obrigatória</span>
              </p>
              <ul className="list-disc pl-5 text-xs text-[#7D5718] space-y-1">
                {selectedSession.uncertainExcerpts.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Comparação lado a lado: Transcrição vs Resumo Clínico Estruturado */}
          {(selectedSession.transcriptText || selectedSession.editedTranscript || selectedSession.structured) && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Coluna Esquerda: Transcrição Bruta + Edição */}
              <div className="xl:col-span-5 bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-3">
                <div className="border-b border-[#EEF3F0] pb-2.5">
                  <h4 className="text-sm font-bold text-[#134E52]">1. Transcrição Completa (Comparação e Correção)</h4>
                  <p className="text-[11px] text-[#68756F]">
                    Compare com o áudio original e corrija nomes de medicações, doses ou termos técnicos antes de aprovar.
                  </p>
                </div>

                {selectedSession.transcriptText && selectedSession.transcriptText !== editedTranscript && (
                  <div className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1">
                    <p className="text-[11px] font-semibold text-[#68756F]">Transcrição original gerada pela IA (somente leitura):</p>
                    <p className="text-xs text-[#26332E] whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                      {selectedSession.transcriptText}
                    </p>
                  </div>
                )}

                <FormField label="Transcrição revisada pelo profissional" required>
                  <textarea
                    rows={14}
                    value={editedTranscript}
                    onChange={(e) => setEditedTranscript(e.target.value)}
                    placeholder="Conteúdo transcrito para revisão..."
                    className={inputClassName}
                  />
                </FormField>
              </div>

              {/* Coluna Direita: Texto Clínico Estruturado + Campos da Especialidade + Revisão Obrigatória */}
              <div className="xl:col-span-7 space-y-5">
                <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
                  <div className="border-b border-[#EEF3F0] pb-2.5">
                    <h4 className="text-sm font-bold text-[#134E52]">
                      2. Resumo Clínico Estruturado · {template?.specialtyName || selectedSession.specialtyName}
                    </h4>
                    <p className="text-[11px] text-[#68756F]">
                      Edite livremente cada bloco. Relatos do paciente e observações do profissional permanecem separados.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5">
                    <FormField label="Queixa principal">
                      <input
                        value={editedStructured.chiefComplaint}
                        onChange={(e) => updateStructuredField('chiefComplaint', e.target.value)}
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField label="História da condição atual (relato do paciente)">
                      <textarea
                        rows={3}
                        value={editedStructured.historyPresentIllness}
                        onChange={(e) => updateStructuredField('historyPresentIllness', e.target.value)}
                        className={inputClassName}
                      />
                    </FormField>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Sintomas relatados">
                        <textarea
                          rows={2}
                          value={editedStructured.reportedSymptoms}
                          onChange={(e) => updateStructuredField('reportedSymptoms', e.target.value)}
                          className={inputClassName}
                        />
                      </FormField>
                      <FormField label="Medicamentos mencionados">
                        <textarea
                          rows={2}
                          value={editedStructured.mentionedMedications}
                          onChange={(e) => updateStructuredField('mentionedMedications', e.target.value)}
                          className={inputClassName}
                        />
                      </FormField>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Antecedentes relatados">
                        <textarea
                          rows={2}
                          value={editedStructured.reportedHistory}
                          onChange={(e) => updateStructuredField('reportedHistory', e.target.value)}
                          className={inputClassName}
                        />
                      </FormField>
                      <FormField label="Informações relevantes">
                        <textarea
                          rows={2}
                          value={editedStructured.relevantInfo}
                          onChange={(e) => updateStructuredField('relevantInfo', e.target.value)}
                          className={inputClassName}
                        />
                      </FormField>
                    </div>
                    <FormField label="Observações e plano ditados pelo profissional">
                      <textarea
                        rows={3}
                        value={editedStructured.professionalObservationsAndPlan}
                        onChange={(e) => updateStructuredField('professionalObservationsAndPlan', e.target.value)}
                        className={inputClassName}
                      />
                    </FormField>

                    {/* Campos específicos da especialidade */}
                    {template && template.fields.length > 0 && (
                      <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#DCE5E0] space-y-3">
                        <p className="text-xs font-bold text-[#134E52] uppercase tracking-wide">
                          Campos Específicos Sugeridos ({template.specialtyName})
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {template.fields.map((field) => {
                            const val = editedStructured.specialtyFields?.[field.key];
                            return (
                              <div key={field.key} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
                                {field.type === 'checkbox' ? (
                                  <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(val)}
                                      onChange={(e) => updateSpecialtyStructuredField(field.key, e.target.checked)}
                                    />
                                    <span>{field.label}</span>
                                  </label>
                                ) : (
                                  <FormField label={field.label}>
                                    {field.type === 'textarea' ? (
                                      <textarea
                                        rows={2}
                                        value={String(val ?? '')}
                                        onChange={(e) => updateSpecialtyStructuredField(field.key, e.target.value)}
                                        className={inputClassName}
                                      />
                                    ) : (
                                      <input
                                        type={field.type === 'number' ? 'number' : 'text'}
                                        value={String(val ?? '')}
                                        onChange={(e) => updateSpecialtyStructuredField(field.key, e.target.value)}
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
                  </div>
                </div>

                {/* Revisão Clínica Obrigatória (5 etapas) */}
                <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-4">
                  <div className="border-b border-[#EEF3F0] pb-2.5 flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[#134E52] flex items-center gap-2">
                        <ClipboardCheck className="w-4 h-4 text-[#388D72]" />
                        <span>3. Revisão Clínica Obrigatória Antes da Incorporação</span>
                      </h4>
                      <p className="text-[11px] text-[#68756F]">
                        O conteúdo só pode ser inserido no prontuário após confirmação explícita de todas as 5 etapas.
                      </p>
                    </div>
                    {selectedSession.reviewedAt && (
                      <StatusIndicator tone="success" label="Revisada e aprovada" />
                    )}
                  </div>

                  {selectedSession.reviewedAt && (
                    <div className="p-3 rounded-xl bg-[#E8F3EE] border border-[#BFE0D0] text-xs text-[#134E52] flex items-center gap-2">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        Aprovada por <strong>{selectedSession.reviewedByName}</strong> em{' '}
                        <span className="font-mono tabular-nums">{formatDateTimeBR(selectedSession.reviewedAt)}</span>.
                      </span>
                    </div>
                  )}

                  <div className="space-y-2 text-xs text-[#26332E]">
                    {[
                      { key: 'checkedTranscript', label: '1. Conferi a transcrição completa em comparação com o relato do atendimento.' },
                      { key: 'correctedErrors', label: '2. Corrigi eventuais erros de transcrição, termos clínicos, doses ou trechos incertos.' },
                      { key: 'reviewedStructuring', label: '3. Revisei a estruturação por seções e os campos específicos da minha especialidade.' },
                      { key: 'confirmedFidelity', label: '4. Confirmo a fidelidade clínica absoluta ao atendimento realizado, sem hipóteses indevidas.' },
                      { key: 'approvedFinalVersion', label: '5. Aprovo a versão revisada como profissional responsável para incorporação ao prontuário.' },
                    ].map((step) => (
                      <label key={step.key} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reviewChecklist[step.key as keyof VoiceReviewChecklist]}
                          onChange={(e) =>
                            setReviewChecklist((prev) => ({
                              ...prev,
                              [step.key]: e.target.checked,
                            }))
                          }
                          className="mt-0.5"
                        />
                        <span>{step.label}</span>
                      </label>
                    ))}
                  </div>

                  {isFinalizedRecord && (
                    <FormField label="Motivo do adendo formal (prontuário já finalizado)">
                      <input
                        value={addendumReason}
                        onChange={(e) => setAddendumReason(e.target.value)}
                        className={inputClassName}
                      />
                    </FormField>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={savingDraft}
                      onClick={handleSaveReviewDraft}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Salvar rascunho</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!allChecklistConfirmed}
                      loading={incorporating}
                      onClick={handleApproveAndInsert}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {isFinalizedRecord
                          ? 'Confirmar e registrar adendo no prontuário'
                          : 'Confirmar e inserir no prontuário'}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Revogação do Consentimento */}
      <Modal
        open={revokeModalOpen}
        onClose={() => setRevokeModalOpen(false)}
        title="Revogar Consentimento de Gravação de Voz"
        subtitle="Interrompe novas gravações e descarta áudios temporários, preservando prontuários já revisados sob obrigação legal."
        maxWidth="md"
      >
        <form onSubmit={handleRevokeConsent} className="space-y-4">
          <FormField label="Motivo da revogação" required>
            <textarea
              required
              minLength={4}
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Ex: Paciente solicitou interrupção da gravação e prosseguimento apenas com registro manual."
              className={inputClassName}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRevokeModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" loading={revokingConsent}>
              Confirmar revogação
            </Button>
          </div>
        </form>
      </Modal>

      {/* Dialog: Excluir áudio imediatamente */}
      <ConfirmDialog
        open={confirmDeleteAudioOpen}
        onClose={() => setConfirmDeleteAudioOpen(false)}
        onConfirm={handleDeleteAudioNow}
        variant="danger"
        loading={deletingAudio}
        title="Excluir Áudio Temporário Agora"
        description="O arquivo de áudio criptografado será apagado permanentemente do armazenamento privado. A transcrição revisada, o resumo aprovado e o registro de auditoria serão mantidos."
        confirmLabel="Excluir áudio permanentemente"
      />
    </div>
  );
}
