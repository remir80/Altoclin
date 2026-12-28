import React, { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Audio } from 'expo-av';
import {
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  type AuthUserDTO,
  type ClinicalRecordDTO,
  type ClinicalSpecialtyTemplateDTO,
  type DocumentTemplateDTO,
  type IssuedDocumentDTO,
  type RegisteredDeviceDTO,
  type VoiceAnamnesisSessionDTO,
  type VoiceConsentDTO,
  type VoiceReviewChecklist,
  type VoiceStructuredOutput,
} from '../../../../../packages/shared/src/index.ts';
import { ConectaClinMobileClient } from '../../api/client.ts';
import {
  checkBiometricAvailability,
  getBiometricLockPreference,
  setBiometricLockPreference,
} from '../../security/secureSession.ts';
import { assertOnlineClinicalOperationAllowed } from '../../security/syncEngine.ts';
import { MOBILE_COLORS } from '../../theme/tokens.ts';
import {
  ActionButton,
  BannerAlert,
  BottomSheetModal,
  BottomTabBar,
  Card,
  ChipSelector,
  FieldInput,
  ScreenHeader,
  StatusBadge,
} from '../../components/MobileUI.tsx';

type ProfTab = 'AGENDA' | 'CLINICAL' | 'VOICE' | 'DOCS' | 'ACCESS';

async function fileUriToBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao converter áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

export function ProfessionalMobileNavigator({
  user,
  client,
  isOnline,
  unreadNotificationsCount,
  onSyncTrigger,
  onLogout,
  onApiError,
}: {
  user: AuthUserDTO;
  client: ConectaClinMobileClient;
  isOnline: boolean;
  unreadNotificationsCount: number;
  onSyncTrigger: () => Promise<void>;
  onLogout: () => Promise<void>;
  onApiError: (err: unknown) => string;
}) {
  const [tab, setTab] = useState<ProfTab>('AGENDA');
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; title: string; message: string } | null>(null);

  const [scheduleStatus, setScheduleStatus] = useState<{
    allowed: boolean;
    reason: string;
    workWindowToday?: { startTime: string; endTime: string } | null;
    extraordinarySession?: { id: string; sessionExpiresAt: string; purpose: string } | null;
  } | null>(null);

  const [appointments, setAppointments] = useState<Array<Record<string, any>>>([]);
  const [patients, setPatients] = useState<Array<Record<string, any>>>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [records, setRecords] = useState<ClinicalRecordDTO[]>([]);
  const [templates, setTemplates] = useState<ClinicalSpecialtyTemplateDTO[]>([]);
  const [activeRecord, setActiveRecord] = useState<ClinicalRecordDTO | null>(null);

  // Editor state
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [anamnesis, setAnamnesis] = useState('');
  const [assessment, setAssessment] = useState('');
  const [clinicalEvolution, setClinicalEvolution] = useState('');
  const [conductPlan, setConductPlan] = useState('');
  const [specialtyData, setSpecialtyData] = useState<Record<string, unknown>>({});
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);
  const [addendumReason, setAddendumReason] = useState('');
  const [addendumContent, setAddendumContent] = useState('');

  // Voice AI state
  const [voiceDisclosure, setVoiceDisclosure] = useState<Record<string, string>>({});
  const [voiceConsents, setVoiceConsents] = useState<VoiceConsentDTO[]>([]);
  const [voiceSessions, setVoiceSessions] = useState<VoiceAnamnesisSessionDTO[]>([]);
  const [consentSignerType, setConsentSignerType] = useState<'PATIENT' | 'LEGAL_GUARDIAN'>('PATIENT');
  const [consentSignerName, setConsentSignerName] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [recordingState, setRecordingState] = useState<'IDLE' | 'RECORDING' | 'PAUSED' | 'PROCESSING'>('IDLE');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingRef = useRef<any>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [activeVoiceSession, setActiveVoiceSession] = useState<VoiceAnamnesisSessionDTO | null>(null);
  const [editedTranscript, setEditedTranscript] = useState('');
  const [editedStructured, setEditedStructured] = useState<VoiceStructuredOutput>({
    chiefComplaint: '',
    historyPresentIllness: '',
    reportedHistory: '',
    mentionedMedications: '',
    reportedSymptoms: '',
    relevantInfo: '',
    professionalObservationsAndPlan: '',
    uncertainExcerpts: [],
    specialtyFields: {},
  });
  const [checklist, setChecklist] = useState<VoiceReviewChecklist>({
    checkedTranscript: false,
    correctedErrors: false,
    reviewedStructuring: false,
    confirmedFidelity: false,
    approvedFinalVersion: false,
  });

  // Documents
  const [docTemplates, setDocTemplates] = useState<DocumentTemplateDTO[]>([]);
  const [issuedDocs, setIssuedDocs] = useState<IssuedDocumentDTO[]>([]);
  const [selectedDocTemplateId, setSelectedDocTemplateId] = useState('');
  const [docTitleInput, setDocTitleInput] = useState('');
  const [docHtmlDraft, setDocHtmlDraft] = useState('');

  // Extraordinary access, notifications & devices
  const [extraRequests, setExtraRequests] = useState<Array<Record<string, any>>>([]);
  const [extraPurpose, setExtraPurpose] = useState('Evolução clínica emergencial');
  const [extraJustification, setExtraJustification] = useState('');
  const [extraMinutes, setExtraMinutes] = useState('45');
  const [activationTargetId, setActivationTargetId] = useState<string | null>(null);
  const [activationToken, setActivationToken] = useState('');
  const [activationTotp, setActivationTotp] = useState('');

  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; createdAt: string }>>([]);
  const [devices, setDevices] = useState<RegisteredDeviceDTO[]>([]);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  const hydrateRecordEditor = (rec: ClinicalRecordDTO) => {
    setActiveRecord(rec);
    setChiefComplaint(rec.chiefComplaint || '');
    setAnamnesis(rec.anamnesis || '');
    setAssessment(rec.assessment || '');
    setClinicalEvolution(rec.clinicalEvolution || '');
    setConductPlan(rec.conductPlan || '');
    setSpecialtyData(rec.specialtyData || {});
  };

  const loadVoiceForRecord = async (rec: ClinicalRecordDTO) => {
    try {
      const [discRes, consRes, sessRes] = await Promise.all([
        client.getVoiceDisclosure(),
        client.getPatientVoiceConsents(rec.patientId),
        client.listVoiceSessions(rec.id),
      ]);
      setVoiceDisclosure(discRes.disclosure);
      setVoiceConsents(consRes.consents);
      setVoiceSessions(sessRes.sessions);
      if (sessRes.sessions[0]) {
        const latest = sessRes.sessions[0];
        setActiveVoiceSession(latest);
        setEditedTranscript(latest.editedTranscript || latest.transcriptText || '');
        if (latest.editedStructured || latest.structured) {
          setEditedStructured((latest.editedStructured || latest.structured)!);
        }
      }
    } catch {
      // Acesso clínico pode estar bloqueado fora do horário
    }
  };

  const loadAll = async () => {
    try {
      const [schedRes, apptRes, extraRes, notifRes, devRes, bioAvail, bioPref] = await Promise.all([
        client.getClinicalScheduleStatus(),
        client.listAppointments(),
        client.listExtraordinaryRequests(),
        client.listNotifications(),
        client.listDevices('self'),
        checkBiometricAvailability(),
        getBiometricLockPreference(),
      ]);
      setScheduleStatus(schedRes);
      setAppointments(apptRes.appointments);
      setExtraRequests(extraRes.requests);
      setNotifications(notifRes.notifications);
      setDevices(devRes.devices);
      setBiometricSupported(bioAvail.supported && bioAvail.enrolled);
      setBiometricEnabled(bioPref);

      if (schedRes.allowed) {
        const [patRes, tplRes, docTplRes, issuedRes] = await Promise.all([
          client.listAuthorizedClinicalPatients(),
          client.listClinicalTemplates(),
          client.listDocumentTemplates(),
          client.listIssuedDocuments(),
        ]);
        setPatients(patRes.patients);
        setTemplates(tplRes.templates);
        setDocTemplates(docTplRes.templates);
        setIssuedDocs(issuedRes.documents);

        const targetPat = selectedPatientId || String(patRes.patients[0]?.id || '');
        if (targetPat) {
          setSelectedPatientId(targetPat);
          const recRes = await client.listClinicalRecords(targetPat);
          setRecords(recRes.records);
          if (!activeRecord && recRes.records[0]) {
            hydrateRecordEditor(recRes.records[0]);
            await loadVoiceForRecord(recRes.records[0]);
          }
        }
        if (docTplRes.templates[0] && !selectedDocTemplateId) {
          setSelectedDocTemplateId(docTplRes.templates[0].id);
          setDocTitleInput(docTplRes.templates[0].name);
        }
      }
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Carregamento', message: onApiError(err) });
    }
  };

  useEffect(() => {
    loadAll();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await onSyncTrigger();
    await loadAll();
    setRefreshing(false);
  };

  const handleSelectPatient = async (patId: string) => {
    setSelectedPatientId(patId);
    try {
      const recRes = await client.listClinicalRecords(patId);
      setRecords(recRes.records);
      if (recRes.records[0]) {
        hydrateRecordEditor(recRes.records[0]);
        await loadVoiceForRecord(recRes.records[0]);
      } else {
        setActiveRecord(null);
      }
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Prontuário', message: onApiError(err) });
    }
  };

  const handleStartEncounter = async (appointmentId: string) => {
    setFeedback(null);
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Iniciar atendimento');
      const res = await client.startEncounter(appointmentId);
      hydrateRecordEditor(res.record);
      setSelectedPatientId(res.record.patientId);
      await loadVoiceForRecord(res.record);
      setTab('CLINICAL');
      setFeedback({ tone: 'success', title: 'Atendimento iniciado', message: 'Prontuário pronto para registro clínico.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Acesso ao atendimento', message: onApiError(err) });
    }
  };

  const handleSaveDraft = async () => {
    if (!activeRecord) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Salvar rascunho de prontuário');
      const res = await client.saveClinicalRecord(activeRecord.id, {
        templateId: activeRecord.templateId,
        chiefComplaint,
        anamnesis,
        assessment,
        clinicalEvolution,
        conductPlan,
        specialtyData,
      });
      hydrateRecordEditor(res.record);
      setFeedback({ tone: 'success', title: 'Rascunho salvo no servidor', message: 'Nenhuma cópia clínica em texto claro foi salva no aparelho.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Erro ao salvar rascunho', message: onApiError(err) });
    }
  };

  const handleFinalizeRecord = async () => {
    if (!activeRecord) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Finalizar prontuário');
      const res = await client.finalizeClinicalRecord(activeRecord.id, {
        templateId: activeRecord.templateId,
        chiefComplaint,
        anamnesis,
        assessment,
        clinicalEvolution,
        conductPlan,
        specialtyData,
        confirmFinalize: true,
      });
      hydrateRecordEditor(res.record);
      setFinalizeConfirmOpen(false);
      setFeedback({ tone: 'success', title: 'Prontuário finalizado', message: 'Registro encerrado com trilha de auditoria.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Erro ao finalizar', message: onApiError(err) });
    }
  };

  const handleAddAddendum = async () => {
    if (!activeRecord || !addendumReason.trim() || !addendumContent.trim()) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Adendo pós-finalização');
      await client.addClinicalAddendum(activeRecord.id, addendumReason.trim(), addendumContent.trim());
      setAddendumReason('');
      setAddendumContent('');
      const refreshed = await client.listClinicalRecords(activeRecord.patientId);
      const updated = refreshed.records.find((r) => r.id === activeRecord.id);
      if (updated) hydrateRecordEditor(updated);
      setFeedback({ tone: 'success', title: 'Adendo registrado', message: 'Adendo anexado mantendo o registro original íntegro.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Adendo', message: onApiError(err) });
    }
  };

  // Voice handlers
  const activeVoiceConsent = voiceConsents.find((c) => c.status === 'GRANTED') || null;

  const handleGrantConsent = async () => {
    if (!activeRecord) return;
    if (!consentSignerName.trim() || !consentAccepted) {
      setFeedback({ tone: 'warning', title: 'Consentimento obrigatório', message: 'Informe o nome do declarante e confirme ciência da política.' });
      return;
    }
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Registro de consentimento de voz');
      await client.grantVoiceConsent({
        patientId: activeRecord.patientId,
        appointmentId: activeRecord.appointmentId,
        clinicalRecordId: activeRecord.id,
        signerType: consentSignerType,
        signerName: consentSignerName.trim(),
        acceptedPrivacyNotice: true,
      });
      await loadVoiceForRecord(activeRecord);
      setFeedback({ tone: 'success', title: 'Consentimento registrado', message: 'Gravação liberada para este atendimento.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Consentimento', message: onApiError(err) });
    }
  };

  const handleStartVoiceRecording = async () => {
    if (!activeRecord || !activeVoiceConsent) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Gravação de Anamnese por Voz');
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setFeedback({ tone: 'error', title: 'Microfone', message: 'Permissão de microfone negada no aparelho.' });
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const sessRes = await client.createVoiceSession({
        clinicalRecordId: activeRecord.id,
        consentId: activeVoiceConsent.id,
        templateId: activeRecord.templateId,
      });
      setActiveVoiceSession(sessRes.session);
      const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = recording;
      setRecordingSeconds(0);
      setRecordingState('RECORDING');
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Gravação de voz', message: onApiError(err) });
    }
  };

  const handlePauseResumeRecording = async () => {
    if (!recordingRef.current) return;
    if (recordingState === 'RECORDING') {
      await recordingRef.current.pauseAsync();
      if (timerRef.current) clearInterval(timerRef.current);
      setRecordingState('PAUSED');
    } else if (recordingState === 'PAUSED') {
      await recordingRef.current.startAsync();
      timerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
      setRecordingState('RECORDING');
    }
  };

  const handleStopAndProcessVoice = async () => {
    if (!recordingRef.current || !activeVoiceSession || !activeRecord) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Processamento de Anamnese por Voz');
      if (timerRef.current) clearInterval(timerRef.current);
      setRecordingState('PROCESSING');
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;
      if (!uri) throw new Error('Arquivo de áudio temporário indisponível.');

      const audioBase64 = await fileUriToBase64(uri);
      await client.uploadVoiceAudio(activeVoiceSession.id, 'audio/mp4', audioBase64, Math.max(1, recordingSeconds));
      const proc = await client.processVoiceSession(activeVoiceSession.id);
      setActiveVoiceSession(proc.session);
      setEditedTranscript(proc.session.editedTranscript || proc.session.transcriptText || '');
      if (proc.session.editedStructured || proc.session.structured) {
        setEditedStructured((proc.session.editedStructured || proc.session.structured)!);
      }
      setFeedback({ tone: 'success', title: 'Transcrição concluída', message: 'Revise atentamente antes de inserir no prontuário.' });
      await loadVoiceForRecord(activeRecord);
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Processamento de voz', message: onApiError(err) });
    } finally {
      setRecordingState('IDLE');
    }
  };

  const handleApproveVoice = async () => {
    if (!activeVoiceSession || !activeRecord) return;
    try {
      assertOnlineClinicalOperationAllowed(isOnline, 'Inserção da anamnese revisada no prontuário');
      const res = await client.approveVoiceSession(activeVoiceSession.id, {
        editedTranscript,
        editedStructured,
        reviewChecklist: checklist,
        insertMode: activeRecord.status === 'FINALIZED' ? 'CREATE_ADDENDUM' : 'UPDATE_DRAFT',
      });
      setActiveVoiceSession(res.session);
      const updatedRecs = await client.listClinicalRecords(activeRecord.patientId);
      const refreshed = updatedRecs.records.find((r) => r.id === activeRecord.id);
      if (refreshed) hydrateRecordEditor(refreshed);
      setFeedback({ tone: 'success', title: 'Inserido no prontuário', message: 'Conteúdo revisado registrado com autoria profissional.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Revisão clínica', message: onApiError(err) });
    }
  };

  // Document handlers
  const handleFillTemplate = async () => {
    if (!selectedDocTemplateId || !selectedPatientId) return;
    try {
      const res = await client.dynamicFillDocument({
        templateId: selectedDocTemplateId,
        patientId: selectedPatientId,
        clinicalRecordId: activeRecord?.id || null,
      });
      setDocHtmlDraft(res.renderedHtml);
      setFeedback({ tone: 'success', title: 'Campos preenchidos', message: 'Revise e emita o documento para assinar.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Preenchimento de documento', message: onApiError(err) });
    }
  };

  const handleIssueAndSignDoc = async () => {
    if (!selectedDocTemplateId || !selectedPatientId || !docHtmlDraft.trim()) return;
    try {
      const tpl = docTemplates.find((t) => t.id === selectedDocTemplateId);
      const issued = await client.issueDocument({
        templateId: selectedDocTemplateId,
        patientId: selectedPatientId,
        clinicalRecordId: activeRecord?.id || null,
        title: docTitleInput.trim() || tpl?.name || 'Documento Clínico',
        category: tpl?.category || 'DECLARACAO',
        specialty: tpl?.specialty || 'Multiprofissional',
        clinicalScope: tpl?.clinicalScope || 'ADMINISTRATIVE',
        renderedHtml: docHtmlDraft,
        renderedText: docHtmlDraft.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        clinicalReviewConfirmed: true,
      });
      await client.signIssuedDocument(issued.document.id, {
        signatureLevel: 'SIMPLE',
        intentConfirmed: true,
      });
      setFeedback({ tone: 'success', title: 'Documento emitido e assinado', message: 'Você já pode liberar ao paciente na lista abaixo.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Emissão e assinatura', message: onApiError(err) });
    }
  };

  // Extraordinary access handlers
  const handleRequestExtra = async () => {
    try {
      await client.requestExtraordinaryAccess(
        extraPurpose.trim(),
        extraJustification.trim(),
        Number(extraMinutes) || 45
      );
      setExtraJustification('');
      setFeedback({ tone: 'success', title: 'Solicitação enviada', message: 'Aguarde aprovação e token único (OTP) do gestor/recepção.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Acesso extraordinário', message: onApiError(err) });
    }
  };

  const handleActivateExtra = async () => {
    if (!activationTargetId || !activationToken.trim()) return;
    try {
      await client.activateExtraordinaryAccess(
        activationTargetId,
        activationToken.trim(),
        activationTotp.trim() || undefined
      );
      setActivationTargetId(null);
      setActivationToken('');
      setActivationTotp('');
      setFeedback({ tone: 'success', title: 'Acesso extraordinário ativado', message: 'Sessão temporária liberada com auditoria.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Ativação OTP', message: onApiError(err) });
    }
  };

  const activeTemplate = templates.find(
    (t) =>
      t.id === activeRecord?.templateId ||
      t.specialtyName.toLowerCase() === (activeRecord?.specialtyName || '').toLowerCase()
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={user.name}
        subtitle="Aplicativo do Profissional"
        isOnline={isOnline}
        unreadCount={unreadNotificationsCount}
        onSyncPress={handleRefresh}
        onNotificationsPress={() => setTab('ACCESS')}
        onLogoutPress={onLogout}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={MOBILE_COLORS.primary} />}
      >
        {scheduleStatus && !scheduleStatus.allowed ? (
          <BannerAlert
            tone="warning"
            title="Acesso clínico bloqueado fora do expediente"
            message="Suas permissões e horários configurados valem igualmente no mobile e na web. Solicite ou ative um acesso extraordinário para consultar/editar prontuários agora."
            actionLabel="Solicitar acesso extraordinário"
            onAction={() => setTab('ACCESS')}
          />
        ) : null}

        {scheduleStatus?.reason === 'EXTRAORDINARY_ACTIVE' && scheduleStatus.extraordinarySession ? (
          <BannerAlert
            tone="info"
            title="Acesso extraordinário ativo"
            message={`Válido até ${formatDateTimeBR(scheduleStatus.extraordinarySession.sessionExpiresAt)} (${scheduleStatus.extraordinarySession.purpose}).`}
          />
        ) : null}

        {!isOnline ? (
          <BannerAlert
            tone="error"
            title="Conexão obrigatória para prontuário e voz"
            message="Para garantir sigilo e integridade única no PostgreSQL, edições clínicas e captação de voz permanecem bloqueadas sem conexão."
          />
        ) : null}

        {feedback ? (
          <BannerAlert tone={feedback.tone} title={feedback.title} message={feedback.message} />
        ) : null}

        {/* TAB: AGENDA */}
        {tab === 'AGENDA' ? (
          appointments.length === 0 ? (
            <Card>
              <Text style={styles.cardTitle}>Minha Agenda</Text>
              <Text style={styles.mutedText}>Nenhum agendamento vinculado no momento.</Text>
            </Card>
          ) : (
            appointments.map((a) => (
              <Card key={String(a.id)}>
                <View style={styles.rowBetween}>
                  <Text style={styles.mainTitle}>{a.patientName}</Text>
                  <StatusBadge
                    label={String(a.status)}
                    tone={a.status === 'IN_PROGRESS' || a.status === 'COMPLETED' ? 'success' : 'warning'}
                  />
                </View>
                <Text style={styles.metaText}>
                  {a.serviceName} · {formatDateBR(String(a.startAtUtc))} {formatTimeBR(String(a.startAtUtc))} – {formatTimeBR(String(a.endAtUtc))}
                </Text>
                {['CHECKED_IN', 'IN_PROGRESS', 'CONFIRMED', 'SCHEDULED'].includes(String(a.status)) ? (
                  <ActionButton
                    label={a.status === 'IN_PROGRESS' ? 'Continuar atendimento' : 'Iniciar atendimento'}
                    compact
                    disabled={!scheduleStatus?.allowed || !isOnline}
                    onPress={() => handleStartEncounter(String(a.id))}
                  />
                ) : null}
              </Card>
            ))
          )
        ) : null}

        {/* TAB: PRONTUÁRIO */}
        {tab === 'CLINICAL' ? (
          !scheduleStatus?.allowed ? (
            <Card>
              <Text style={styles.mutedText}>Acesso clínico restrito ao horário de trabalho ou acesso extraordinário ativo.</Text>
            </Card>
          ) : (
            <>
              <Card>
                <Text style={styles.cardTitle}>Pacientes Autorizados</Text>
                <ChipSelector
                  value={selectedPatientId}
                  onChange={handleSelectPatient}
                  options={patients.map((p) => ({
                    value: String(p.id),
                    label: String(p.socialName || p.fullName),
                  }))}
                />
                {records.length > 0 ? (
                  <>
                    <Text style={styles.subLabel}>Registros permitidos ({records.length})</Text>
                    <ChipSelector
                      value={activeRecord?.id || ''}
                      onChange={(recId) => {
                        const found = records.find((r) => r.id === recId);
                        if (found) {
                          hydrateRecordEditor(found);
                          loadVoiceForRecord(found);
                        }
                      }}
                      options={records.map((r) => ({
                        value: r.id,
                        label: `${formatDateBR(r.createdAt)} · ${r.specialtyName} (${r.status === 'FINALIZED' ? 'Finalizado' : 'Rascunho'})`,
                      }))}
                    />
                  </>
                ) : null}
              </Card>

              {activeRecord ? (
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>
                      Prontuário · {activeRecord.specialtyName}
                    </Text>
                    <StatusBadge
                      label={activeRecord.status === 'FINALIZED' ? 'Finalizado' : 'Rascunho'}
                      tone={activeRecord.status === 'FINALIZED' ? 'success' : 'warning'}
                    />
                  </View>
                  {activeRecord.shareAccess ? (
                    <BannerAlert
                      tone="info"
                      title="Compartilhamento multiprofissional"
                      message={`Categoria: ${activeRecord.shareAccess.infoCategory} · Válido até ${formatDateBR(activeRecord.shareAccess.validUntil)}.`}
                    />
                  ) : null}

                  <FieldInput
                    label="Queixa principal"
                    value={chiefComplaint}
                    onChangeText={setChiefComplaint}
                    editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                  />
                  <FieldInput
                    label="Anamnese"
                    value={anamnesis}
                    onChangeText={setAnamnesis}
                    multiline
                    editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                  />
                  <FieldInput
                    label="Avaliação clínica"
                    value={assessment}
                    onChangeText={setAssessment}
                    multiline
                    editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                  />
                  <FieldInput
                    label="Evolução clínica"
                    value={clinicalEvolution}
                    onChangeText={setClinicalEvolution}
                    multiline
                    editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                  />
                  <FieldInput
                    label="Conduta e plano"
                    value={conductPlan}
                    onChangeText={setConductPlan}
                    multiline
                    editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                  />

                  {activeTemplate ? (
                    <View style={styles.specialtyBox}>
                      <Text style={styles.subLabel}>Modelo {activeTemplate.specialtyName}</Text>
                      {activeTemplate.fields.map((f: ClinicalSpecialtyTemplateDTO['fields'][number]) => (
                        <FieldInput
                          key={f.key}
                          label={f.label}
                          value={String(specialtyData[f.key] ?? '')}
                          onChangeText={(val: string) => setSpecialtyData((prev) => ({ ...prev, [f.key]: val }))}
                          multiline={f.type === 'textarea'}
                          keyboardType={f.type === 'number' ? 'numeric' : 'default'}
                          editable={activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord && isOnline}
                        />
                      ))}
                    </View>
                  ) : null}

                  {activeRecord.status === 'DRAFT' && activeRecord.isOwnRecord ? (
                    <View style={styles.rowBtns}>
                      <ActionButton
                        label="Salvar rascunho"
                        variant="secondary"
                        disabled={!isOnline}
                        onPress={handleSaveDraft}
                      />
                      <ActionButton
                        label="Finalizar prontuário"
                        disabled={!isOnline}
                        onPress={() => setFinalizeConfirmOpen(true)}
                      />
                    </View>
                  ) : null}

                  {activeRecord.status === 'FINALIZED' && activeRecord.isOwnRecord ? (
                    <View style={styles.specialtyBox}>
                      <Text style={styles.subLabel}>Adendo pós-finalização</Text>
                      <FieldInput label="Motivo do adendo" value={addendumReason} onChangeText={setAddendumReason} />
                      <FieldInput label="Conteúdo complementar" value={addendumContent} onChangeText={setAddendumContent} multiline />
                      <ActionButton label="Registrar adendo" compact disabled={!isOnline} onPress={handleAddAddendum} />
                    </View>
                  ) : null}
                </Card>
              ) : (
                <Card>
                  <Text style={styles.mutedText}>Selecione ou inicie um atendimento na Agenda para editar o prontuário.</Text>
                </Card>
              )}
            </>
          )
        ) : null}

        {/* TAB: VOZ IA */}
        {tab === 'VOICE' ? (
          !activeRecord || !scheduleStatus?.allowed ? (
            <Card>
              <Text style={styles.cardTitle}>Anamnese por Voz com IA</Text>
              <Text style={styles.mutedText}>
                Selecione ou inicie um atendimento autorizado (online e dentro da janela de acesso) para utilizar a captação por voz.
              </Text>
            </Card>
          ) : (
            <>
              <Card>
                <Text style={styles.cardTitle}>1. Consentimento e Privacidade do Áudio</Text>
                <Text style={styles.mutedText}>
                  {voiceDisclosure.purpose || 'Transcrição assistiva sob revisão obrigatória do profissional. O áudio criptografado é temporário e nunca substitui o julgamento clínico.'}
                </Text>
                {activeVoiceConsent ? (
                  <BannerAlert
                    tone="success"
                    title="Autorização ativa"
                    message={`Registrada por ${activeVoiceConsent.signerName} (${activeVoiceConsent.signerType}) em ${formatDateTimeBR(activeVoiceConsent.grantedAt)}.`}
                  />
                ) : (
                  <>
                    <ChipSelector
                      value={consentSignerType}
                      onChange={setConsentSignerType}
                      options={[
                        { value: 'PATIENT', label: 'Paciente' },
                        { value: 'LEGAL_GUARDIAN', label: 'Responsável legal' },
                      ]}
                    />
                    <FieldInput label="Nome de quem autoriza" value={consentSignerName} onChangeText={setConsentSignerName} />
                    <View style={styles.switchRow}>
                      <Text style={styles.switchLabel}>Confirmo ciência sobre finalidade, retenção e revisão clínica.</Text>
                      <Switch value={consentAccepted} onValueChange={setConsentAccepted} />
                    </View>
                    <ActionButton label="Registrar autorização" disabled={!isOnline} onPress={handleGrantConsent} />
                  </>
                )}
              </Card>

              <Card>
                <Text style={styles.cardTitle}>2. Gravação Segura (Somente Online)</Text>
                <Text style={styles.timerText}>
                  {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:{String(recordingSeconds % 60).padStart(2, '0')} · {recordingState}
                </Text>
                <View style={styles.rowBtns}>
                  {recordingState === 'IDLE' ? (
                    <ActionButton
                      label="Iniciar gravação"
                      variant="coral"
                      icon="mic-outline"
                      disabled={!activeVoiceConsent || !isOnline}
                      onPress={handleStartVoiceRecording}
                    />
                  ) : null}
                  {recordingState === 'PROCESSING' ? (
                    <ActionButton label="Processando transcrição..." loading disabled onPress={() => {}} />
                  ) : null}
                  {recordingState === 'RECORDING' || recordingState === 'PAUSED' ? (
                    <>
                      <ActionButton
                        label={recordingState === 'RECORDING' ? 'Pausar' : 'Retomar'}
                        variant="secondary"
                        onPress={handlePauseResumeRecording}
                      />
                      <ActionButton
                        label="Encerrar e transcrever"
                        onPress={handleStopAndProcessVoice}
                      />
                    </>
                  ) : null}
                </View>
              </Card>

              {activeVoiceSession && (activeVoiceSession.transcriptText || activeVoiceSession.structured) ? (
                <Card>
                  <Text style={styles.cardTitle}>3. Revisão Obrigatória Antes de Inserir</Text>
                  <FieldInput label="Transcrição revisada" value={editedTranscript} onChangeText={setEditedTranscript} multiline />
                  <FieldInput
                    label="Queixa principal sugerida"
                    value={editedStructured.chiefComplaint}
                    onChangeText={(v) => setEditedStructured({ ...editedStructured, chiefComplaint: v })}
                  />
                  <FieldInput
                    label="História clínica estruturada"
                    value={editedStructured.historyPresentIllness}
                    onChangeText={(v) => setEditedStructured({ ...editedStructured, historyPresentIllness: v })}
                    multiline
                  />
                  {(
                    [
                      ['checkedTranscript', 'Li e conferi a transcrição'],
                      ['correctedErrors', 'Corrigi termos e possíveis erros'],
                      ['reviewedStructuring', 'Revisei os blocos estruturados'],
                      ['confirmedFidelity', 'Confirmo fidelidade ao atendimento'],
                      ['approvedFinalVersion', 'Aprovo inserção no prontuário'],
                    ] as Array<[keyof VoiceReviewChecklist, string]>
                  ).map(([k, lbl]) => (
                    <View key={k} style={styles.switchRow}>
                      <Text style={styles.switchLabel}>{lbl}</Text>
                      <Switch
                        value={checklist[k]}
                        onValueChange={(v: boolean) => setChecklist((prev) => ({ ...prev, [k]: v }))}
                      />
                    </View>
                  ))}
                  <ActionButton label="Confirmar revisão e inserir no prontuário" disabled={!isOnline} onPress={handleApproveVoice} />
                </Card>
              ) : null}
            </>
          )
        ) : null}

        {/* TAB: DOCUMENTOS */}
        {tab === 'DOCS' ? (
          !scheduleStatus?.allowed ? (
            <Card>
              <Text style={styles.mutedText}>Emissão e assinatura de documentos exigem janela de acesso ativa.</Text>
            </Card>
          ) : (
            <>
              <Card>
                <Text style={styles.cardTitle}>Emitir e Assinar Documento</Text>
                <ChipSelector
                  value={selectedDocTemplateId}
                  onChange={(id) => {
                    setSelectedDocTemplateId(id);
                    const found = docTemplates.find((t) => t.id === id);
                    if (found) setDocTitleInput(found.name);
                  }}
                  options={docTemplates.slice(0, 6).map((t) => ({ value: t.id, label: t.name }))}
                />
                <ActionButton label="Preencher dados autorizados" variant="secondary" compact onPress={handleFillTemplate} />
                {docHtmlDraft ? (
                  <>
                    <FieldInput label="Título do documento" value={docTitleInput} onChangeText={setDocTitleInput} />
                    <FieldInput label="Conteúdo HTML/Texto revisado" value={docHtmlDraft} onChangeText={setDocHtmlDraft} multiline />
                    <ActionButton label="Emitir e assinar eletronicamente" onPress={handleIssueAndSignDoc} />
                  </>
                ) : null}
              </Card>

              <Card>
                <Text style={styles.cardTitle}>Documentos Emitidos ({issuedDocs.length})</Text>
                {issuedDocs.slice(0, 8).map((doc) => (
                  <View key={doc.id} style={styles.itemBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.mainTitle}>{doc.title}</Text>
                      <StatusBadge label={doc.releasedToPatient ? 'Liberado' : doc.status} tone={doc.releasedToPatient ? 'success' : 'neutral'} />
                    </View>
                    <Text style={styles.metaText}>{doc.patientName} · {doc.verificationCode || 'Sem código'}</Text>
                    {!doc.releasedToPatient && doc.status === 'SIGNED' ? (
                      <ActionButton
                        label="Liberar para paciente"
                        compact
                        variant="secondary"
                        onPress={async () => {
                          await client.releaseIssuedDocument(doc.id, true);
                          await loadAll();
                        }}
                      />
                    ) : null}
                  </View>
                ))}
              </Card>
            </>
          )
        ) : null}

        {/* TAB: ACESSO EXTRAORDINÁRIO & SEGURANÇA */}
        {tab === 'ACCESS' ? (
          <>
            <Card>
              <Text style={styles.cardTitle}>Solicitar Acesso Extraordinário</Text>
              <FieldInput label="Finalidade" value={extraPurpose} onChangeText={setExtraPurpose} />
              <FieldInput label="Justificativa clínica" value={extraJustification} onChangeText={setExtraJustification} multiline />
              <FieldInput label="Duração solicitada (min)" value={extraMinutes} onChangeText={setExtraMinutes} keyboardType="numeric" />
              <ActionButton label="Enviar solicitação" onPress={handleRequestExtra} />
            </Card>

            <Card>
              <Text style={styles.cardTitle}>Minhas Solicitações ({extraRequests.length})</Text>
              {extraRequests.map((req) => (
                <View key={String(req.id)} style={styles.itemBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.mainTitle}>{req.purpose}</Text>
                    <StatusBadge
                      label={String(req.status)}
                      tone={req.status === 'ACTIVE' ? 'success' : req.status === 'APPROVED' ? 'warning' : 'neutral'}
                    />
                  </View>
                  <Text style={styles.metaText}>{req.justification}</Text>
                  {req.status === 'APPROVED' ? (
                    <ActionButton label="Inserir código único (OTP)" compact onPress={() => setActivationTargetId(String(req.id))} />
                  ) : null}
                  {req.status === 'ACTIVE' ? (
                    <ActionButton
                      label="Encerrar acesso agora"
                      variant="secondary"
                      compact
                      onPress={async () => {
                        await client.revokeExtraordinaryAccess(String(req.id));
                        await loadAll();
                      }}
                    />
                  ) : null}
                </View>
              ))}
            </Card>

            <Card>
              <Text style={styles.cardTitle}>Notificações e Segurança Móvel</Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Exigir biometria ao retomar o app {biometricSupported ? '' : '(não disponível)'}</Text>
                <Switch
                  value={biometricEnabled}
                  disabled={!biometricSupported}
                  onValueChange={async (v: boolean) => {
                    await setBiometricLockPreference(v);
                    setBiometricEnabled(v);
                  }}
                />
              </View>
              {devices.map((dev) => (
                <View key={dev.id} style={styles.itemBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.mainTitle}>{dev.deviceName}</Text>
                    <StatusBadge label={dev.trustStatus} tone={dev.trustStatus === 'ACTIVE' ? 'success' : 'error'} />
                  </View>
                  {dev.trustStatus === 'ACTIVE' ? (
                    <View style={styles.rowBtns}>
                      <ActionButton label="Revogar" variant="secondary" compact onPress={() => client.revokeDevice(dev.id).then(loadAll)} />
                      <ActionButton
                        label="Perda/Roubo"
                        variant="danger"
                        compact
                        onPress={() => client.reportLostDevice(dev.id, 'Reportado pelo profissional via app').then(loadAll)}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
              {notifications.slice(0, 4).map((n) => (
                <View key={n.id} style={styles.itemBox}>
                  <Text style={styles.mainTitle}>{n.title}</Text>
                  <Text style={styles.metaText}>{n.message}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>

      <BottomTabBar
        activeKey={tab}
        onSelect={setTab}
        items={[
          { key: 'AGENDA', label: 'Agenda', icon: 'calendar-outline' },
          { key: 'CLINICAL', label: 'Prontuário', icon: 'medkit-outline' },
          { key: 'VOICE', label: 'Voz IA', icon: 'mic-outline' },
          { key: 'DOCS', label: 'Docs', icon: 'document-text-outline' },
          { key: 'ACCESS', label: 'Acesso', icon: 'shield-checkmark-outline', badge: unreadNotificationsCount },
        ]}
      />

      <BottomSheetModal
        visible={finalizeConfirmOpen}
        title="Finalizar Prontuário"
        subtitle="Após finalizar, o texto principal passa a ser imutável, permitindo apenas adendos auditáveis."
        onClose={() => setFinalizeConfirmOpen(false)}
      >
        <ActionButton label="Confirmar finalização clínica" onPress={handleFinalizeRecord} />
      </BottomSheetModal>

      <BottomSheetModal
        visible={Boolean(activationTargetId)}
        title="Ativar Acesso Extraordinário"
        onClose={() => setActivationTargetId(null)}
      >
        <FieldInput label="Código OTP recebido" value={activationToken} onChangeText={setActivationToken} autoCapitalize="characters" />
        {user.mfaEnabled ? (
          <FieldInput label="Código MFA (se exigido)" value={activationTotp} onChangeText={setActivationTotp} keyboardType="numeric" />
        ) : null}
        <ActionButton label="Ativar acesso" onPress={handleActivateExtra} />
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: MOBILE_COLORS.background },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 28 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: MOBILE_COLORS.textPrimary },
  mainTitle: { fontSize: 14, fontWeight: '700', color: MOBILE_COLORS.textPrimary },
  metaText: { fontSize: 12, color: MOBILE_COLORS.textSecondary, lineHeight: 18 },
  mutedText: { fontSize: 12, color: MOBILE_COLORS.textSecondary, lineHeight: 18 },
  subLabel: { fontSize: 12, fontWeight: '700', color: MOBILE_COLORS.primary, marginTop: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  specialtyBox: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: '#F6FAF8', borderWidth: 1, borderColor: MOBILE_COLORS.border },
  itemBox: { gap: 6, padding: 12, borderRadius: 12, backgroundColor: '#F7FAF9', borderWidth: 1, borderColor: MOBILE_COLORS.border },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 6 },
  switchLabel: { flex: 1, fontSize: 12, color: MOBILE_COLORS.textPrimary },
  timerText: { fontSize: 22, fontWeight: '800', color: MOBILE_COLORS.primary, textAlign: 'center', paddingVertical: 6 },
});
