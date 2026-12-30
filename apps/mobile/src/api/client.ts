import type {
  AuthUserDTO,
  ClinicalRecordDTO,
  ClinicalSpecialtyTemplateDTO,
  ClinicNotificationChannelConfigDTO,
  DocumentTemplateDTO,
  IssuedDocumentDTO,
  MobilePlatform,
  NotificationDispatchDTO,
  PrivacySettingsDTO,
  RegisteredDeviceDTO,
  SelfRegistrationItem,
  SyncStateDTO,
  UserRole,
  VoiceAnamnesisSessionDTO,
  VoiceConsentDTO,
  VoiceReviewChecklist,
  VoiceStructuredOutput,
} from '../../../../packages/shared/src/index.ts';
import { MobileApiError } from '../security/syncEngine.ts';

export interface MobileApiConfig {
  baseUrl: string;
  fetchFn?: typeof fetch;
}

export class ConectaClinMobileClient {
  private accessToken: string | null = null;
  private baseUrl: string;
  private fetchImpl: typeof fetch;

  constructor(config: MobileApiConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.fetchImpl = config.fetchFn ?? globalThis.fetch;
  }

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setToken(token: string | null) {
    this.accessToken = token;
  }

  getToken(): string | null {
    return this.accessToken;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string>),
    };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new MobileApiError(
        typeof data.error === 'string' ? data.error : 'Erro na comunicação com o servidor GestorClin.',
        res.status,
        {
          code: typeof data.code === 'string' ? data.code : undefined,
          remoteWipeRequired: Boolean(data.remoteWipeRequired),
          serverUpdatedAt: typeof data.serverUpdatedAt === 'string' ? data.serverUpdatedAt : undefined,
          serverStatus: typeof data.serverStatus === 'string' ? data.serverStatus : undefined,
          serverStartAtUtc: typeof data.serverStartAtUtc === 'string' ? data.serverStartAtUtc : undefined,
          details: data.details as Record<string, string[]> | undefined,
        }
      );
    }
    return data as T;
  }

  // ==================== AUTH & REGISTRO ====================
  health() {
    return this.request<{ ok: boolean; service: string; databaseDriver: string }>('/api/v1/health');
  }

  listPublicClinics() {
    return this.request<{ clinics: Array<{ id: string; fantasyName: string; address: string; phone: string }> }>(
      '/api/v1/auth/public/clinics'
    );
  }

  login(email: string, password: string, totpCode?: string) {
    return this.request<{
      mfaRequired: boolean;
      accessToken?: string;
      csrfToken?: string;
      message?: string;
      user?: AuthUserDTO;
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, totpCode }),
    });
  }

  register(payload: Record<string, unknown>) {
    return this.request<{
      message: string;
      registrationId: string;
      status: string;
      clinicName: string;
    }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  checkRegistrationStatus(email: string, password: string) {
    return this.request<{
      registrationStatus: {
        accountStatus: string;
        registrationId: string | null;
        approvalStatus: string;
        userType: string | null;
        fullName: string;
        clinicName: string | null;
        emailVerified: boolean;
        submittedAt: string | null;
        reviewedAt: string | null;
        reviewNotes: string | null;
      };
    }>('/api/v1/auth/registration-status', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  me() {
    return this.request<{ user: AuthUserDTO }>('/api/v1/auth/me');
  }

  getProfile() {
    return this.request<{
      profile: Record<string, unknown>;
      professional: Record<string, unknown> | null;
      patient: Record<string, unknown> | null;
    }>('/api/v1/auth/profile');
  }

  updateProfile(payload: Record<string, unknown>) {
    return this.request<{ message: string }>('/api/v1/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  switchRole(role: UserRole) {
    return this.request<{ activeRole: UserRole }>('/api/v1/auth/switch-role', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
  }

  logout() {
    return this.request<{ message: string }>('/api/v1/auth/logout', { method: 'POST' });
  }

  // ==================== DISPOSITIVOS, PRIVACIDADE & SYNC ====================
  registerDevice(payload: {
    platform: MobilePlatform;
    deviceName: string;
    deviceIdentifier: string;
    appVersion: string;
    osVersion?: string | null;
    expoPushToken?: string | null;
    biometricLockEnabled: boolean;
  }) {
    return this.request<{ deviceId: string; trustStatus: string; offlineClinicalCacheAllowed: false }>(
      '/api/v1/mobile/devices/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  listDevices(scope: 'self' | 'clinic' = 'self') {
    return this.request<{ devices: RegisteredDeviceDTO[] }>(
      `/api/v1/mobile/devices${scope === 'clinic' ? '?scope=clinic' : ''}`
    );
  }

  revokeDevice(deviceId: string) {
    return this.request<{ message: string }>(`/api/v1/mobile/devices/${deviceId}/revoke`, {
      method: 'POST',
    });
  }

  reportLostDevice(deviceId: string, reason: string) {
    return this.request<{ message: string; remoteWipeRequired: boolean }>(
      `/api/v1/mobile/devices/${deviceId}/report-lost`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  }

  getPrivacySettings() {
    return this.request<{ privacy: PrivacySettingsDTO }>('/api/v1/privacy/settings');
  }

  updatePrivacySettings(payload: Omit<PrivacySettingsDTO, 'biometricQuickLockRecommended' | 'updatedAt'>) {
    return this.request<{ message: string; updatedAt: string }>('/api/v1/privacy/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  syncState(since?: string) {
    const qs = since ? `?since=${encodeURIComponent(since)}` : '';
    return this.request<{
      sync: SyncStateDTO;
      appointments: Array<Record<string, unknown>>;
      notifications: Array<{ id: string; type: string; title: string; message: string; readAt: string | null; createdAt: string }>;
    }>(`/api/v1/sync/state${qs}`);
  }

  // ==================== CLÍNICA, AGENDAMENTOS & PROFISSIONAIS ====================
  getClinicOverview() {
    return this.request<{
      clinic: {
        id: string;
        fantasyName: string;
        phone: string;
        email: string;
        settings: { cancellationPolicyHours: number; allowPatientSelfSchedule: boolean };
      };
      units: Array<{ id: string; name: string; address: string; phone: string }>;
      services: Array<{ id: string; specialtyName: string; name: string; durationMinutes: number; priceCents: number }>;
    }>('/api/v1/clinic/overview');
  }

  listProfessionals() {
    return this.request<{
      professionals: Array<{
        id: string;
        fullName: string;
        specialty: string;
        councilType: string;
        councilNumber: string;
        councilUf: string;
        verificationStatus: string;
      }>;
    }>('/api/v1/professionals');
  }

  listAppointments(params?: { status?: string }) {
    const qs = params?.status ? `?status=${encodeURIComponent(params.status)}` : '';
    return this.request<{ appointments: Array<Record<string, unknown>> }>(`/api/v1/appointments${qs}`);
  }

  createAppointment(payload: {
    unitId: string;
    professionalId: string;
    patientId: string;
    serviceId: string;
    startAtUtc: string;
    notesAdmin?: string;
  }) {
    return this.request<{ ids: string[]; message: string }>('/api/v1/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateAppointmentStatus(
    appointmentId: string,
    payload: {
      status: string;
      reason?: string;
      startAtUtc?: string;
      endAtUtc?: string;
      expectedUpdatedAt?: string;
    }
  ) {
    return this.request<{ message: string; updatedAt: string }>(
      `/api/v1/appointments/${appointmentId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  // ==================== NOTIFICAÇÕES ====================
  listNotifications() {
    return this.request<{
      notifications: Array<{ id: string; type: string; title: string; message: string; readAt: string | null; createdAt: string }>;
    }>('/api/v1/notifications');
  }

  markAllNotificationsRead() {
    return this.request<{ message: string }>('/api/v1/notifications/read-all', { method: 'POST' });
  }

  getNotificationChannels() {
    return this.request<{ channels: ClinicNotificationChannelConfigDTO }>('/api/v1/notifications/channels');
  }

  listNotificationDispatches() {
    return this.request<{ dispatches: NotificationDispatchDTO[] }>('/api/v1/notifications/dispatches');
  }

  dispatchReminders(horizonHours = 24) {
    return this.request<{ candidatesCount: number; dispatchedCount: number; skippedDuplicateCount: number }>(
      '/api/v1/notifications/dispatch-reminders',
      {
        method: 'POST',
        body: JSON.stringify({ horizonHours }),
      }
    );
  }

  // ==================== PACIENTE: DOCUMENTOS ====================
  listReleasedDocuments() {
    return this.request<{ documents: Array<Record<string, unknown>> }>('/api/v1/documents');
  }

  getReleasedDocumentContent(docId: string) {
    return this.request<{ title: string; content: string }>(`/api/v1/documents/${docId}/content`);
  }

  verifyIssuedDocument(issuedDocumentId: string) {
    return this.request<{
      verification: {
        valid: boolean;
        tamperDetected: boolean;
        verificationCode: string | null;
        expectedDocumentHash: string | null;
        signatures: Array<{ signerName: string; signatureLevel: string; signedAt: string; signerCouncil: string | null }>;
      };
    }>(`/api/v1/document-library/issued/${issuedDocumentId}/verify`, { method: 'POST' });
  }

  // ==================== PROFISSIONAL: CLÍNICO, VOZ, DOCUMENTOS & ACESSO EXTRA ====================
  async getClinicalScheduleStatus(): Promise<{
    allowed: boolean;
    reason: 'IN_SCHEDULE' | 'EXTRAORDINARY_ACTIVE' | 'OUTSIDE_WORK_HOURS' | 'NOT_VERIFIED';
    workWindowToday?: { startTime: string; endTime: string } | null;
    extraordinarySession?: { id: string; sessionExpiresAt: string; purpose: string } | null;
  }> {
    try {
      const dash = await this.request<{
        accessMode: 'IN_SCHEDULE' | 'EXTRAORDINARY_ACTIVE';
        workWindowToday?: { startTime: string; endTime: string } | null;
        extraordinarySession?: { id: string; sessionExpiresAt: string; purpose: string } | null;
      }>('/api/v1/clinical/dashboard');
      return {
        allowed: true,
        reason: dash.accessMode,
        workWindowToday: dash.workWindowToday ?? null,
        extraordinarySession: dash.extraordinarySession ?? null,
      };
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 403) {
        const reason =
          err.code === 'OUTSIDE_WORK_HOURS' || err.code === 'NOT_VERIFIED'
            ? err.code
            : 'OUTSIDE_WORK_HOURS';
        return { allowed: false, reason, workWindowToday: null, extraordinarySession: null };
      }
      throw err;
    }
  }

  listClinicalTemplates() {
    return this.request<{ templates: ClinicalSpecialtyTemplateDTO[] }>('/api/v1/clinical/templates');
  }

  listAuthorizedClinicalPatients() {
    return this.request<{ patients: Array<Record<string, unknown>> }>('/api/v1/patients');
  }

  listClinicalRecords(patientId: string) {
    return this.request<{ patient: Record<string, unknown>; records: ClinicalRecordDTO[] }>(
      `/api/v1/clinical/patients/${encodeURIComponent(patientId)}/chart`
    );
  }

  startEncounter(appointmentId: string) {
    return this.request<{ record: ClinicalRecordDTO; appointment: Record<string, unknown> }>(
      `/api/v1/clinical/appointments/${appointmentId}/start`,
      { method: 'POST' }
    );
  }

  saveClinicalRecord(recordId: string, payload: Record<string, unknown>) {
    return this.request<{ record: ClinicalRecordDTO }>(`/api/v1/clinical/records/${recordId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  finalizeClinicalRecord(recordId: string, payload: Record<string, unknown>) {
    return this.request<{ record: ClinicalRecordDTO }>(
      `/api/v1/clinical/records/${recordId}/finalize`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  addClinicalAddendum(recordId: string, reason: string, content: string) {
    return this.request<{ addendum: Record<string, unknown> }>(
      `/api/v1/clinical/records/${recordId}/addenda`,
      {
        method: 'POST',
        body: JSON.stringify({ reason, content }),
      }
    );
  }

  getVoiceDisclosure() {
    return this.request<{ disclosure: Record<string, string>; defaultRetentionHours: number }>(
      '/api/v1/clinical/voice/privacy-disclosure'
    );
  }

  getPatientVoiceConsents(patientId: string) {
    return this.request<{ consents: VoiceConsentDTO[] }>(
      `/api/v1/clinical/voice/patients/${patientId}/consents`
    );
  }

  grantVoiceConsent(payload: {
    patientId: string;
    appointmentId?: string | null;
    clinicalRecordId?: string | null;
    signerType: 'PATIENT' | 'LEGAL_GUARDIAN';
    signerName: string;
    acceptedPrivacyNotice: true;
  }) {
    return this.request<{ consent: VoiceConsentDTO }>('/api/v1/clinical/voice/consents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listVoiceSessions(recordId: string) {
    return this.request<{ sessions: VoiceAnamnesisSessionDTO[] }>(
      `/api/v1/clinical/voice/records/${recordId}/sessions`
    );
  }

  createVoiceSession(payload: { clinicalRecordId: string; consentId: string; templateId?: string | null }) {
    return this.request<{ session: VoiceAnamnesisSessionDTO }>('/api/v1/clinical/voice/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  uploadVoiceAudio(sessionId: string, mimeType: string, audioBase64: string, durationSeconds: number) {
    return this.request<{ session: VoiceAnamnesisSessionDTO }>(
      `/api/v1/clinical/voice/sessions/${sessionId}/audio`,
      {
        method: 'POST',
        body: JSON.stringify({ mimeType, audioBase64, durationSeconds }),
      }
    );
  }

  processVoiceSession(sessionId: string) {
    return this.request<{ session: VoiceAnamnesisSessionDTO }>(
      `/api/v1/clinical/voice/sessions/${sessionId}/process`,
      { method: 'POST' }
    );
  }

  approveVoiceSession(
    sessionId: string,
    payload: {
      editedTranscript: string;
      editedStructured: VoiceStructuredOutput;
      reviewChecklist: VoiceReviewChecklist;
      insertMode: 'UPDATE_DRAFT' | 'CREATE_ADDENDUM';
    }
  ) {
    return this.request<{ session: VoiceAnamnesisSessionDTO }>(
      `/api/v1/clinical/voice/sessions/${sessionId}/approve-insert`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  listDocumentTemplates() {
    return this.request<{ templates: DocumentTemplateDTO[] }>('/api/v1/document-library/templates');
  }

  listIssuedDocuments() {
    return this.request<{ documents: IssuedDocumentDTO[] }>('/api/v1/document-library/issued');
  }

  dynamicFillDocument(payload: {
    templateId: string;
    patientId: string;
    appointmentId?: string | null;
    clinicalRecordId?: string | null;
  }) {
    return this.request<{ renderedHtml: string; resolvedVariables: Record<string, string> }>(
      '/api/v1/document-library/dynamic-fill',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  issueDocument(payload: Record<string, unknown>) {
    return this.request<{ document: IssuedDocumentDTO }>('/api/v1/document-library/issued', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  signIssuedDocument(
    documentId: string,
    payload: { signatureLevel: 'SIMPLE' | 'ADVANCED'; intentConfirmed: true; passwordConfirmation?: string }
  ) {
    return this.request<{ document: IssuedDocumentDTO }>(
      `/api/v1/document-library/issued/${documentId}/sign`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  releaseIssuedDocument(documentId: string, releasedToPatient: boolean) {
    return this.request<{ document: IssuedDocumentDTO }>(
      `/api/v1/document-library/issued/${documentId}/release`,
      {
        method: 'POST',
        body: JSON.stringify({ releasedToPatient }),
      }
    );
  }

  listExtraordinaryRequests() {
    return this.request<{
      requests: Array<Record<string, unknown>>;
      scheduleStatus: Record<string, unknown> | null;
    }>('/api/v1/extraordinary-access');
  }

  requestExtraordinaryAccess(purpose: string, justification: string, requestedMinutes: number) {
    return this.request<{ id: string; status: string }>('/api/v1/extraordinary-access/request', {
      method: 'POST',
      body: JSON.stringify({ purpose, justification, requestedMinutes }),
    });
  }

  activateExtraordinaryAccess(requestId: string, token: string, totpCode?: string) {
    return this.request<{ status: string; sessionExpiresAt: string }>(
      `/api/v1/extraordinary-access/${requestId}/activate`,
      {
        method: 'POST',
        body: JSON.stringify({ token, ...(totpCode ? { totpCode } : {}) }),
      }
    );
  }

  revokeExtraordinaryAccess(requestId: string) {
    return this.request<{ status: string }>(`/api/v1/extraordinary-access/${requestId}/revoke`, {
      method: 'POST',
    });
  }

  // ==================== ADMIN MOBILE (OPERAÇÃO SEGURA) ====================
  getDashboardMetrics() {
    return this.request<{ role: UserRole; metrics: Record<string, unknown> }>('/api/v1/dashboard');
  }

  listRegistrations(status = 'PENDING_APPROVAL') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<{ registrations: SelfRegistrationItem[] }>(
      `/api/v1/approvals/registrations${qs}`
    );
  }

  reviewRegistration(
    registrationId: string,
    payload: {
      decision: 'APPROVE' | 'REJECT';
      reviewNotes?: string;
      verificationEvidence?: string;
      councilCheckedManually?: boolean;
    }
  ) {
    return this.request<{ message: string; status: string }>(
      `/api/v1/approvals/registrations/${registrationId}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  reviewExtraordinaryRequest(
    requestId: string,
    payload: { decision: 'APPROVE' | 'DENY'; reviewReason?: string; approvedMinutes?: number }
  ) {
    return this.request<{ message: string; oneTimeToken?: string; tokenExpiresAt?: string }>(
      `/api/v1/extraordinary-access/${requestId}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }
}
