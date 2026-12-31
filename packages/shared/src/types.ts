export const UserRole = {
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  CLINIC_MANAGER: 'CLINIC_MANAGER',
  RECEPTION: 'RECEPTION',
  FINANCIAL: 'FINANCIAL',
  PROFESSIONAL: 'PROFESSIONAL',
  PATIENT: 'PATIENT',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ROLE_LABELS: Record<UserRole, string> = {
  PLATFORM_ADMIN: 'Administrador da Plataforma',
  CLINIC_MANAGER: 'Gestor da Clínica',
  RECEPTION: 'Secretaria / Recepção',
  FINANCIAL: 'Financeiro',
  PROFESSIONAL: 'Profissional de Saúde',
  PATIENT: 'Paciente',
};

export const AccountStatus = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
  LOCKED: 'LOCKED',
} as const;
export type AccountStatus = (typeof AccountStatus)[keyof typeof AccountStatus];

export const CouncilType = {
  CRP: 'CRP',
  CRM: 'CRM',
  CRN: 'CRN',
  CREFITO: 'CREFITO',
  CRFa: 'CRFa',
  COFFITO: 'COFFITO',
  COREN: 'COREN',
  OUTRO: 'OUTRO',
} as const;
export type CouncilType = (typeof CouncilType)[keyof typeof CouncilType];

export const CouncilVerificationStatus = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  IRREGULAR_ACKNOWLEDGED: 'IRREGULAR_ACKNOWLEDGED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
} as const;
export type CouncilVerificationStatus =
  (typeof CouncilVerificationStatus)[keyof typeof CouncilVerificationStatus];

export const BRAZILIAN_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const;

export const TOP_BRAZILIAN_INSURANCES: ReadonlyArray<{
  name: string;
  code: string | null;
  notes: string;
}> = [
  { name: 'Unimed', code: null, notes: 'Sistema cooperativo nacional de saúde' },
  { name: 'Bradesco Saúde', code: '005711', notes: 'Plano de saúde nacional' },
  { name: 'Amil', code: '326305', notes: 'Plano de saúde nacional' },
  { name: 'SulAmérica Saúde', code: '006246', notes: 'Plano de saúde nacional' },
  { name: 'Hapvida NotreDame Intermédica', code: '368253', notes: 'Plano de saúde nacional' },
];

export const COUNCIL_META: Record<
  CouncilType,
  { fieldLabel: string; shortLabel: string; placeholder: string }
> = {
  CRP: { fieldLabel: 'Número do CRP', shortLabel: 'CRP', placeholder: 'Ex.: 06/123456' },
  CRM: { fieldLabel: 'Número do CRM', shortLabel: 'CRM', placeholder: 'Ex.: 145820' },
  CRN: { fieldLabel: 'Número do CRN', shortLabel: 'CRN', placeholder: 'Ex.: 3-12345' },
  CREFITO: { fieldLabel: 'Número do CREFITO', shortLabel: 'CREFITO', placeholder: 'Ex.: 123456-F' },
  CRFa: { fieldLabel: 'Número do CRFa', shortLabel: 'CRFa', placeholder: 'Ex.: 2-12345' },
  COFFITO: { fieldLabel: 'Número do COFFITO / CREFITO', shortLabel: 'COFFITO', placeholder: 'Ex.: 123456-TO' },
  COREN: { fieldLabel: 'Número do COREN', shortLabel: 'COREN', placeholder: 'Ex.: 123456-ENF' },
  OUTRO: { fieldLabel: 'Número do registro profissional', shortLabel: 'Registro', placeholder: 'Ex.: 12345' },
};

export const SPECIALTY_COUNCIL_MAP: ReadonlyArray<{
  name: string;
  councilType: CouncilType;
}> = [
  { name: 'Psicologia', councilType: CouncilType.CRP },
  { name: 'Psiquiatria', councilType: CouncilType.CRM },
  { name: 'Medicina', councilType: CouncilType.CRM },
  { name: 'Nutrição', councilType: CouncilType.CRN },
  { name: 'Fisioterapia', councilType: CouncilType.CREFITO },
  { name: 'Enfermagem', councilType: CouncilType.COREN },
  { name: 'Fonoaudiologia', councilType: CouncilType.CRFa },
  { name: 'Terapia Ocupacional', councilType: CouncilType.COFFITO },
];

export function inferCouncilTypeFromSpecialty(
  specialtyName?: string | null,
  customSpecialties?: ReadonlyArray<{ name: string; councilType?: string | null }>
): CouncilType {
  const normalized = (specialtyName || '').trim().toLowerCase();
  if (!normalized) return CouncilType.OUTRO;
  if (customSpecialties && customSpecialties.length > 0) {
    const matched = customSpecialties.find((s) => s.name.trim().toLowerCase() === normalized);
    if (matched?.councilType && matched.councilType in COUNCIL_META) {
      return matched.councilType as CouncilType;
    }
  }
  const builtIn = SPECIALTY_COUNCIL_MAP.find((s) => s.name.toLowerCase() === normalized);
  if (builtIn) return builtIn.councilType;
  if (normalized.includes('psicol')) return CouncilType.CRP;
  if (normalized.includes('psiquiat') || normalized.includes('medic') || normalized.includes('médic') || normalized.includes('pediatr') || normalized.includes('neurolog') || normalized.includes('cardiolog') || normalized.includes('dermatolog') || normalized.includes('ginecolog') || normalized.includes('ortoped')) {
    return CouncilType.CRM;
  }
  if (normalized.includes('nutri')) return CouncilType.CRN;
  if (normalized.includes('fisiot')) return CouncilType.CREFITO;
  if (normalized.includes('fonoaud')) return CouncilType.CRFa;
  if (normalized.includes('terapia ocupac')) return CouncilType.COFFITO;
  if (normalized.includes('enferm')) return CouncilType.COREN;
  return CouncilType.OUTRO;
}

export const AppointmentStatus = {
  SCHEDULED: 'SCHEDULED',
  CONFIRMED: 'CONFIRMED',
  CHECKED_IN: 'CHECKED_IN',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
} as const;
export type AppointmentStatus = (typeof AppointmentStatus)[keyof typeof AppointmentStatus];

export const FinancialEntryType = {
  RECEIVABLE: 'RECEIVABLE',
  PAYABLE: 'PAYABLE',
} as const;
export type FinancialEntryType = (typeof FinancialEntryType)[keyof typeof FinancialEntryType];

export const FinancialEntryStatus = {
  PLANNED: 'PLANNED',
  ELIGIBLE: 'ELIGIBLE',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
  REFUNDED: 'REFUNDED',
} as const;
export type FinancialEntryStatus = (typeof FinancialEntryStatus)[keyof typeof FinancialEntryStatus];

export const ExtraordinaryAccessStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  DENIED: 'DENIED',
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED',
  CANCELLED: 'CANCELLED',
} as const;
export type ExtraordinaryAccessStatus =
  (typeof ExtraordinaryAccessStatus)[keyof typeof ExtraordinaryAccessStatus];

export const SubscriptionStatus = {
  ACTIVE: 'ACTIVE',
  TRIAL: 'TRIAL',
  PAST_DUE: 'PAST_DUE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type SubscriptionStatus = (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export interface WorkScheduleSlot {
  dayOfWeek: number; // 0 = Domingo ... 6 = Sábado
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  enabled: boolean;
}

export interface ClinicSettings {
  cancellationPolicyHours: number;
  noShowFeePercent: number;
  allowPatientSelfSchedule: boolean;
  extraordinaryAccess: {
    receptionCanApprove: boolean;
    receptionMaxMinutes: number;
    managerMaxMinutes: number;
    activationDeadlineMinutes: number;
    maxActivationAttempts: number;
    inactivityTimeoutMinutes: number;
    requireMfaWhenEnabled: boolean;
  };
  retentionPolicyDays: number;
  voiceAudioRetentionHours?: number;
  backupSchedule: string;
}

export interface ClinicSocialLinks {
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  whatsapp?: string;
}

export interface Clinic {
  id: string;
  fantasyName: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  website?: string | null;
  socialLinks?: ClinicSocialLinks | null;
  slogan?: string | null;
  logoUrl?: string | null;
  primaryColor: string;
  accentColor: string;
  timezone: string;
  businessHours: WorkScheduleSlot[];
  settings: ClinicSettings;
  subscriptionStatus: SubscriptionStatus;
  createdAt: string;
}

export interface ClinicUnit {
  id: string;
  name: string;
  corporateName?: string | null;
  cnpj?: string | null;
  address: string;
  phone: string;
  email?: string | null;
  website?: string | null;
  socialLinks?: ClinicSocialLinks | null;
  active: boolean;
}

export interface AuthUserDTO {
  id: string;
  tenantId: string | null;
  clinicName?: string | null;
  clinicLogoUrl?: string | null;
  clinicSlogan?: string | null;
  name: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  status: AccountStatus;
  emailVerified: boolean;
  mfaEnabled: boolean;
  roles: UserRole[];
  activeRole: UserRole;
  professionalId?: string | null;
  patientId?: string | null;
  verificationStatus?: CouncilVerificationStatus | null;
}

export interface SelfRegistrationItem {
  id: string;
  tenantId: string;
  clinicName: string;
  userId: string;
  userType: 'PATIENT' | 'PROFESSIONAL';
  fullName: string;
  email: string;
  phone: string;
  cpfMasked?: string | null;
  birthDate?: string | null;
  specialty?: string | null;
  councilType?: string | null;
  councilNumber?: string | null;
  councilUf?: string | null;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  reviewedByUserId?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  verificationEvidence?: string | null;
  createdAt: string;
}

export const ClinicalRecordStatus = {
  DRAFT: 'DRAFT',
  FINALIZED: 'FINALIZED',
} as const;
export type ClinicalRecordStatus = (typeof ClinicalRecordStatus)[keyof typeof ClinicalRecordStatus];

export const ClinicalShareCategory = {
  ALL: 'ALL',
  ANAMNESIS: 'ANAMNESIS',
  ASSESSMENT: 'ASSESSMENT',
  EVOLUTION: 'EVOLUTION',
  CONDUCT_PLAN: 'CONDUCT_PLAN',
  ATTACHMENTS: 'ATTACHMENTS',
} as const;
export type ClinicalShareCategory = (typeof ClinicalShareCategory)[keyof typeof ClinicalShareCategory];

export const CLINICAL_SHARE_CATEGORY_LABELS: Record<ClinicalShareCategory, string> = {
  ALL: 'Prontuário Completo (Todas as Categorias)',
  ANAMNESIS: 'Queixa e Anamnese',
  ASSESSMENT: 'Avaliação Clínica / Diagnóstica',
  EVOLUTION: 'Evolução Clínica',
  CONDUCT_PLAN: 'Conduta e Plano Terapêutico',
  ATTACHMENTS: 'Anexos e Exames Clínicos',
};

export const ClinicalShareStatus = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type ClinicalShareStatus = (typeof ClinicalShareStatus)[keyof typeof ClinicalShareStatus];

export type SpecialtyFieldType = 'text' | 'textarea' | 'number' | 'select' | 'checkbox';

export interface SpecialtyFieldDefinition {
  key: string;
  label: string;
  type: SpecialtyFieldType;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  section?: 'ANAMNESIS' | 'ASSESSMENT' | 'EVOLUTION' | 'CONDUCT';
}

export interface ClinicalSpecialtyTemplateDTO {
  id: string;
  tenantId: string;
  specialtyName: string;
  title: string;
  description: string | null;
  fields: SpecialtyFieldDefinition[];
  isSystemDefault: boolean;
  active: boolean;
  updatedAt: string;
}

export interface ClinicalRecordAddendumDTO {
  id: string;
  clinicalRecordId: string;
  authorProfessionalId: string;
  authorName: string;
  reason: string;
  content: string;
  createdAt: string;
}

export interface ClinicalRecordVersionDTO {
  id: string;
  clinicalRecordId: string;
  version: number;
  changeType: 'CREATED' | 'AUTOSAVE' | 'UPDATED' | 'FINALIZED' | 'ADDENDUM_ADDED';
  changedByUserId: string;
  changedByName: string;
  changedByRole: string;
  changeSummary: string | null;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

export interface ClinicalAttachmentDTO {
  id: string;
  patientId: string;
  clinicalRecordId: string | null;
  appointmentId: string | null;
  title: string;
  category: string;
  mimeType: string;
  sizeBytes: number;
  releasedToPatient: boolean;
  clinicalConfidential: boolean;
  uploadedByName?: string | null;
  createdAt: string;
}

export interface ClinicalRecordDTO {
  id: string;
  tenantId: string;
  patientId: string;
  patientName?: string;
  appointmentId: string | null;
  professionalId: string;
  professionalName: string;
  councilType?: string | null;
  councilNumber?: string | null;
  specialtyName: string;
  templateId: string | null;
  status: ClinicalRecordStatus;
  chiefComplaint: string | null;
  anamnesis: string | null;
  assessment: string | null;
  clinicalEvolution: string | null;
  conductPlan: string | null;
  specialtyData: Record<string, unknown>;
  version: number;
  finalizedAt: string | null;
  lastAutosavedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isOwnRecord: boolean;
  shareAccess?: {
    shareId: string;
    infoCategory: ClinicalShareCategory;
    purpose: string;
    validUntil: string;
    authorizedByName: string;
  } | null;
  addenda?: ClinicalRecordAddendumDTO[];
  versions?: ClinicalRecordVersionDTO[];
  attachments?: ClinicalAttachmentDTO[];
}

export interface ClinicalShareDTO {
  id: string;
  tenantId: string;
  patientId: string;
  patientName: string;
  sourceProfessionalId: string;
  sourceProfessionalName: string;
  targetProfessionalId: string;
  targetProfessionalName: string;
  targetSpecialty: string;
  infoCategory: ClinicalShareCategory;
  purpose: string;
  validFrom: string;
  validUntil: string;
  authorizedByUserId: string;
  authorizedByName: string;
  authorizedByRole: string;
  status: ClinicalShareStatus;
  revokedAt: string | null;
  revokeReason: string | null;
  createdAt: string;
}

export const DEFAULT_SPECIALTY_TEMPLATES: Array<{
  specialtyName: string;
  title: string;
  description: string;
  fields: SpecialtyFieldDefinition[];
}> = [
  {
    specialtyName: 'Medicina',
    title: 'Prontuário Médico (SOAP / Sinais Vitais)',
    description: 'Campos clínicos médicos com sinais vitais, exame físico, hipótese diagnóstica (CID-10) e prescrição.',
    fields: [
      { key: 'bloodPressure', label: 'Pressão Arterial (mmHg)', type: 'text', placeholder: 'Ex: 120/80 mmHg', section: 'ASSESSMENT' },
      { key: 'heartRate', label: 'Frequência Cardíaca (bpm)', type: 'number', placeholder: 'Ex: 72', section: 'ASSESSMENT' },
      { key: 'temperature', label: 'Temperatura Corporal (°C)', type: 'text', placeholder: 'Ex: 36,5', section: 'ASSESSMENT' },
      { key: 'physicalExam', label: 'Exame Físico Objetivo', type: 'textarea', placeholder: 'Achados relevantes por aparelho/sistema...', section: 'ASSESSMENT' },
      { key: 'cid10', label: 'Hipótese Diagnóstica / CID-10', type: 'text', placeholder: 'Ex: F32.1 / I10', section: 'ASSESSMENT' },
      { key: 'medicationsInUse', label: 'Medicamentos em Uso e Alergias', type: 'textarea', placeholder: 'Posologia atual e alergias medicamentosas...', section: 'ANAMNESIS' },
      { key: 'examsRequested', label: 'Exames Solicitados / Prescrição', type: 'textarea', placeholder: 'Exames complementares e orientações medicamentosas...', section: 'CONDUCT' },
    ],
  },
  {
    specialtyName: 'Psiquiatria',
    title: 'Prontuário Psiquiátrico e Psicofarmacologia',
    description: 'Exame do estado mental, rastreio de risco, adesão farmacológica e plano terapêutico psiquiátrico.',
    fields: [
      { key: 'mentalStatusExam', label: 'Exame do Estado Mental', type: 'textarea', placeholder: 'Aparência, consciência, atenção, humor, afeto, pensamento, sensopercepção...', section: 'ASSESSMENT' },
      { key: 'sleepAndAppetite', label: 'Padrão de Sono e Apetite', type: 'text', placeholder: 'Ex: Insônia inicial, apetite preservado', section: 'ANAMNESIS' },
      { key: 'riskScreening', label: 'Avaliação de Risco Clínico', type: 'select', options: ['Baixo risco / Sem ideação', 'Risco moderado / Monitorar', 'Risco elevado / Rede de apoio acionada'], section: 'ASSESSMENT' },
      { key: 'cid10', label: 'Hipótese Diagnóstica (CID-10 / DSM)', type: 'text', placeholder: 'Ex: F41.1 - Ansiedade Generalizada', section: 'ASSESSMENT' },
      { key: 'psychopharmacology', label: 'Esquema Psicofarmacológico e Efeitos Adversos', type: 'textarea', placeholder: 'Doses, ajustes, tolerabilidade e adesão...', section: 'CONDUCT' },
    ],
  },
  {
    specialtyName: 'Psicologia',
    title: 'Registro Psicológico (Conselho / Sigilo)',
    description: 'Demanda psíquica, manejo clínico, aspectos emocionais/relacionais, intervenções e encaminhamentos.',
    fields: [
      { key: 'sessionType', label: 'Modalidade da Sessão', type: 'select', options: ['Individual Presencial', 'Individual Teleatendimento', 'Familiar / Vinculação', 'Devolutiva'], section: 'ANAMNESIS' },
      { key: 'emotionalState', label: 'Estado Emocional e Afetivo Observado', type: 'textarea', placeholder: 'Afeto, regulação emocional, postura e discurso...', section: 'ASSESSMENT' },
      { key: 'psychosocialContext', label: 'Fatores Psicossociais e Rede de Apoio', type: 'textarea', placeholder: 'Contexto familiar, laboral e eventos desencadeantes...', section: 'ANAMNESIS' },
      { key: 'therapeuticInterventions', label: 'Intervenções e Técnicas Utilizadas', type: 'textarea', placeholder: 'Abordagem técnica e manejo em sessão...', section: 'EVOLUTION' },
      { key: 'clinicalGoals', label: 'Metas Terapêuticas e Próxima Sessão', type: 'textarea', placeholder: 'Objetivos para continuidade do processo terapêutico...', section: 'CONDUCT' },
    ],
  },
  {
    specialtyName: 'Nutrição',
    title: 'Prontuário de Avaliação e Conduta Nutricional',
    description: 'Antropometria, bioimpedância, recordatório alimentar, sinais carenciais e plano alimentar.',
    fields: [
      { key: 'weightKg', label: 'Peso Atual (kg)', type: 'number', placeholder: 'Ex: 68.5', section: 'ASSESSMENT' },
      { key: 'heightCm', label: 'Estatura (cm)', type: 'number', placeholder: 'Ex: 168', section: 'ASSESSMENT' },
      { key: 'bmi', label: 'IMC Calculado (kg/m²)', type: 'text', placeholder: 'Ex: 24,3 - Eutrofia', section: 'ASSESSMENT' },
      { key: 'waistCircumferenceCm', label: 'Circunferência da Cintura (cm)', type: 'number', placeholder: 'Ex: 78', section: 'ASSESSMENT' },
      { key: 'foodRecall', label: 'Recordatório Alimentar 24h / Hábitos', type: 'textarea', placeholder: 'Refeições habituais, hidratação, intolerâncias e preferências...', section: 'ANAMNESIS' },
      { key: 'biochemicalMarkers', label: 'Exames Bioquímicos Relevantes', type: 'textarea', placeholder: 'Glicemia, perfil lipídico, ferritina, vitamina D/B12...', section: 'ASSESSMENT' },
      { key: 'dietaryPlan', label: 'Prescrição Dietética e Suplementação', type: 'textarea', placeholder: 'Metas calóricas/proteicas, substituições e orientações...', section: 'CONDUCT' },
    ],
  },
  {
    specialtyName: 'Fisioterapia',
    title: 'Prontuário de Avaliação Cinético-Funcional',
    description: 'Escala de dor (EVA), amplitude de movimento, força muscular, testes ortopédicos e cinesioterapia.',
    fields: [
      { key: 'evaPainScale', label: 'Escala Visual Analógica de Dor (EVA 0-10)', type: 'number', placeholder: '0 a 10', section: 'ASSESSMENT' },
      { key: 'affectedRegion', label: 'Região Anatômica / Segmento Avaliado', type: 'text', placeholder: 'Ex: Coluna lombar / Joelho direito', section: 'ANAMNESIS' },
      { key: 'rangeOfMotion', label: 'Amplitude de Movimento (ADM) e Goniometria', type: 'textarea', placeholder: 'Graus de flexão, extensão, rotação e restrições...', section: 'ASSESSMENT' },
      { key: 'muscleStrength', label: 'Força Muscular (MRC 0-5) e Testes Especiais', type: 'textarea', placeholder: 'Achados de força, sensibilidade e testes funcionais...', section: 'ASSESSMENT' },
      { key: 'resourcesApplied', label: 'Recursos Terapêuticos e Cinesioterapia', type: 'textarea', placeholder: 'Exercícios aplicados, carga, séries e eletrotermofototerapia...', section: 'EVOLUTION' },
      { key: 'homeGuidance', label: 'Orientações Domiciliares e Prevenção', type: 'textarea', placeholder: 'Postura, alongamentos e frequência recomendada...', section: 'CONDUCT' },
    ],
  },
  {
    specialtyName: 'Enfermagem',
    title: 'Sistematização da Assistência de Enfermagem (SAE)',
    description: 'Triagem clínica, sinais vitais, procedimentos realizados, curativos e orientações de cuidado.',
    fields: [
      { key: 'vitalSigns', label: 'Sinais Vitais Completos (PA, FC, FR, Tax, SpO2)', type: 'textarea', placeholder: 'Ex: PA 120x80, FC 76 bpm, SpO2 98%, Tax 36.4°C', section: 'ASSESSMENT' },
      { key: 'capillaryGlucose', label: 'Glicemia Capilar (mg/dL)', type: 'number', placeholder: 'Ex: 98', section: 'ASSESSMENT' },
      { key: 'nursingDiagnosis', label: 'Diagnóstico / Classificação de Risco', type: 'text', placeholder: 'Ex: Risco baixo / Integridade tissular prejudicada', section: 'ASSESSMENT' },
      { key: 'proceduresPerformed', label: 'Procedimentos de Enfermagem Realizados', type: 'textarea', placeholder: 'Curativos, administração, aferição, vacinação...', section: 'EVOLUTION' },
      { key: 'careContinuity', label: 'Plano de Cuidados e Sinais de Alerta', type: 'textarea', placeholder: 'Retorno para reavaliação e sinais de alerta orientados...', section: 'CONDUCT' },
    ],
  },
];

// =========================================================================
// PARTE 3 — ANAMNESE POR VOZ, TRANSCRIÇÃO INTELIGENTE E REVISÃO CLÍNICA
// =========================================================================

export const VoiceConsentStatus = {
  PENDING: 'PENDING',
  GRANTED: 'GRANTED',
  REVOKED: 'REVOKED',
} as const;
export type VoiceConsentStatus = (typeof VoiceConsentStatus)[keyof typeof VoiceConsentStatus];

export const VoiceConsentSignerType = {
  PATIENT: 'PATIENT',
  LEGAL_GUARDIAN: 'LEGAL_GUARDIAN',
} as const;
export type VoiceConsentSignerType = (typeof VoiceConsentSignerType)[keyof typeof VoiceConsentSignerType];

export const VoiceSessionStatus = {
  RECORDING: 'RECORDING',
  PAUSED: 'PAUSED',
  UPLOADED: 'UPLOADED',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  REVIEWED: 'REVIEWED',
  INSERTED: 'INSERTED',
  AUDIO_DELETED: 'AUDIO_DELETED',
} as const;
export type VoiceSessionStatus = (typeof VoiceSessionStatus)[keyof typeof VoiceSessionStatus];

export interface VoiceStructuredOutput {
  chiefComplaint: string;
  historyPresentIllness: string;
  reportedHistory: string;
  mentionedMedications: string;
  reportedSymptoms: string;
  relevantInfo: string;
  professionalObservationsAndPlan: string;
  uncertainExcerpts: string[];
  specialtyFields: Record<string, unknown>;
}

export interface VoiceReviewChecklist {
  checkedTranscript: boolean;
  correctedErrors: boolean;
  reviewedStructuring: boolean;
  confirmedFidelity: boolean;
  approvedFinalVersion: boolean;
}

export interface VoiceProcessingLogEntry {
  timestamp: string;
  stage: string;
  status: 'INFO' | 'SUCCESS' | 'ERROR';
  message: string;
}

export interface VoiceConsentDTO {
  id: string;
  tenantId: string;
  patientId: string;
  appointmentId: string | null;
  clinicalRecordId: string | null;
  signerType: VoiceConsentSignerType;
  signerName: string;
  signerDocumentMasked: string | null;
  legalBasisClinical: string;
  disclosureVersion: string;
  disclosureText: string;
  purposeSummary: string;
  retentionHours: number;
  status: VoiceConsentStatus;
  grantedByUserId: string;
  grantedAt: string;
  revokedByUserId: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface VoiceAnamnesisSessionDTO {
  id: string;
  tenantId: string;
  patientId: string;
  appointmentId: string | null;
  clinicalRecordId: string;
  consentId: string;
  professionalId: string;
  specialtyName: string;
  templateId: string | null;
  status: VoiceSessionStatus;
  durationSeconds: number;
  hasAudio: boolean;
  audioMimeType: string | null;
  audioSizeBytes: number | null;
  audioDeletedAt: string | null;
  audioRetentionExpiresAt: string | null;
  aiProvider: string | null;
  aiTranscriptionModel: string | null;
  aiStructuringModel: string | null;
  transcriptText: string | null;
  structured: VoiceStructuredOutput | null;
  editedTranscript: string | null;
  editedStructured: VoiceStructuredOutput | null;
  uncertainExcerpts: string[];
  reviewChecklist: VoiceReviewChecklist;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  insertedIntoRecordAt: string | null;
  failureReason: string | null;
  processingHistory: VoiceProcessingLogEntry[];
  createdAt: string;
  updatedAt: string;
}

// =========================================================================
// PARTE 4 — BIBLIOTECA DE DOCUMENTOS, EDITOR, EMISSÃO, ASSINATURA E IA
// =========================================================================

export const DocumentTemplateCategory = {
  DECLARACAO: 'DECLARACAO',
  ATESTADO: 'ATESTADO',
  RELATORIO: 'RELATORIO',
  ENCAMINHAMENTO: 'ENCAMINHAMENTO',
  SOLICITACAO: 'SOLICITACAO',
  ORIENTACAO: 'ORIENTACAO',
  TERMO_CONSENTIMENTO: 'TERMO_CONSENTIMENTO',
  ADMINISTRATIVO: 'ADMINISTRATIVO',
  ESPECIALIDADE: 'ESPECIALIDADE',
} as const;
export type DocumentTemplateCategory =
  (typeof DocumentTemplateCategory)[keyof typeof DocumentTemplateCategory];

export const DOCUMENT_TEMPLATE_CATEGORY_LABELS: Record<DocumentTemplateCategory, string> = {
  DECLARACAO: 'Declarações',
  ATESTADO: 'Atestados',
  RELATORIO: 'Relatórios',
  ENCAMINHAMENTO: 'Encaminhamentos',
  SOLICITACAO: 'Solicitações',
  ORIENTACAO: 'Orientações',
  TERMO_CONSENTIMENTO: 'Termos de Consentimento',
  ADMINISTRATIVO: 'Documentos Administrativos',
  ESPECIALIDADE: 'Modelos por Especialidade',
};

export const DocumentTemplateVisibility = {
  PRIVATE: 'PRIVATE',
  TEAM: 'TEAM',
  CLINIC: 'CLINIC',
  PLATFORM: 'PLATFORM',
} as const;
export type DocumentTemplateVisibility =
  (typeof DocumentTemplateVisibility)[keyof typeof DocumentTemplateVisibility];

export const DOCUMENT_VISIBILITY_LABELS: Record<DocumentTemplateVisibility, string> = {
  PRIVATE: 'Privado do profissional',
  TEAM: 'Compartilhado com equipe autorizada',
  CLINIC: 'Institucional da clínica',
  PLATFORM: 'Padronizado da plataforma',
};

export const DocumentTemplateStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type DocumentTemplateStatus =
  (typeof DocumentTemplateStatus)[keyof typeof DocumentTemplateStatus];

export const DocumentClinicalScope = {
  CLINICAL: 'CLINICAL',
  ADMINISTRATIVE: 'ADMINISTRATIVE',
} as const;
export type DocumentClinicalScope =
  (typeof DocumentClinicalScope)[keyof typeof DocumentClinicalScope];

export const LegalValidationStatus = {
  PENDING_VALIDATION: 'PENDING_VALIDATION',
  VALIDATED: 'VALIDATED',
  REVISION_REQUIRED: 'REVISION_REQUIRED',
} as const;
export type LegalValidationStatus =
  (typeof LegalValidationStatus)[keyof typeof LegalValidationStatus];

export interface DocumentPageConfig {
  pageSize: 'A4' | 'A5' | 'LETTER';
  orientation: 'PORTRAIT' | 'LANDSCAPE';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  fontFamily: 'SANS' | 'SERIF';
  fontSizePt: number;
  showClinicLogo: boolean;
  showClinicHeader: boolean;
  showFooter: boolean;
  showSignatureBlock: boolean;
}

export const DEFAULT_DOCUMENT_PAGE_CONFIG: DocumentPageConfig = {
  pageSize: 'A4',
  orientation: 'PORTRAIT',
  marginTopMm: 20,
  marginRightMm: 18,
  marginBottomMm: 20,
  marginLeftMm: 18,
  fontFamily: 'SANS',
  fontSizePt: 11,
  showClinicLogo: true,
  showClinicHeader: true,
  showFooter: true,
  showSignatureBlock: true,
};

export const DOCUMENT_DYNAMIC_FIELDS: Array<{
  token: string;
  label: string;
  group: 'PACIENTE' | 'PROFISSIONAL' | 'CLINICA' | 'ATENDIMENTO' | 'DOCUMENTO';
  requiresClinicalAuth: boolean;
}> = [
  { token: '{{paciente.nome}}', label: 'Nome do paciente', group: 'PACIENTE', requiresClinicalAuth: false },
  { token: '{{paciente.nome_social}}', label: 'Nome social / preferido', group: 'PACIENTE', requiresClinicalAuth: false },
  { token: '{{paciente.cpf}}', label: 'CPF mascarado do paciente', group: 'PACIENTE', requiresClinicalAuth: false },
  { token: '{{paciente.nascimento}}', label: 'Data de nascimento', group: 'PACIENTE', requiresClinicalAuth: false },
  { token: '{{paciente.telefone}}', label: 'Telefone do paciente', group: 'PACIENTE', requiresClinicalAuth: false },
  { token: '{{profissional.nome}}', label: 'Nome do profissional', group: 'PROFISSIONAL', requiresClinicalAuth: false },
  { token: '{{profissional.especialidade}}', label: 'Especialidade', group: 'PROFISSIONAL', requiresClinicalAuth: false },
  { token: '{{profissional.conselho}}', label: 'Conselho profissional (CRM/CRP/etc.)', group: 'PROFISSIONAL', requiresClinicalAuth: false },
  { token: '{{profissional.registro}}', label: 'Número e UF do registro', group: 'PROFISSIONAL', requiresClinicalAuth: false },
  { token: '{{clinica.nome}}', label: 'Nome fantasia da clínica', group: 'CLINICA', requiresClinicalAuth: false },
  { token: '{{clinica.cnpj}}', label: 'CNPJ da clínica', group: 'CLINICA', requiresClinicalAuth: false },
  { token: '{{clinica.endereco}}', label: 'Endereço da clínica', group: 'CLINICA', requiresClinicalAuth: false },
  { token: '{{clinica.telefone}}', label: 'Telefone da clínica', group: 'CLINICA', requiresClinicalAuth: false },
  { token: '{{atendimento.data}}', label: 'Data do atendimento', group: 'ATENDIMENTO', requiresClinicalAuth: false },
  { token: '{{atendimento.horario}}', label: 'Horário do atendimento', group: 'ATENDIMENTO', requiresClinicalAuth: false },
  { token: '{{atendimento.queixa_principal}}', label: 'Queixa principal (sigilo clínico)', group: 'ATENDIMENTO', requiresClinicalAuth: true },
  { token: '{{atendimento.avaliacao}}', label: 'Avaliação clínica (sigilo clínico)', group: 'ATENDIMENTO', requiresClinicalAuth: true },
  { token: '{{atendimento.conduta}}', label: 'Conduta / plano (sigilo clínico)', group: 'ATENDIMENTO', requiresClinicalAuth: true },
  { token: '{{documento.data_atual}}', label: 'Data de emissão', group: 'DOCUMENTO', requiresClinicalAuth: false },
  { token: '{{documento.codigo_verificacao}}', label: 'Código de verificação', group: 'DOCUMENTO', requiresClinicalAuth: false },
];

export interface DocumentTemplateDTO {
  id: string;
  tenantId: string;
  libraryType: 'STANDARD' | 'CUSTOM';
  name: string;
  category: DocumentTemplateCategory;
  specialty: string;
  description: string | null;
  clinicalScope: DocumentClinicalScope;
  visibility: DocumentTemplateVisibility;
  sharedWithUserIds: string[];
  ownerUserId: string;
  ownerProfessionalId: string | null;
  ownerName: string;
  version: number;
  status: DocumentTemplateStatus;
  isConfigurable: boolean;
  requiresSignature: boolean;
  recommendedSignatureLevel: SignatureLevel;
  legalValidationStatus: LegalValidationStatus;
  legalValidationNotes: string | null;
  validatedByName: string | null;
  validatedAt: string | null;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  pageConfig: DocumentPageConfig;
  lastAutosavedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentTemplateVersionDTO {
  id: string;
  templateId: string;
  version: number;
  changeType: 'CREATED' | 'AUTOSAVE' | 'UPDATED' | 'PUBLISHED' | 'ARCHIVED' | 'RESTORED';
  changedByUserId: string;
  changedByName: string;
  changeSummary: string | null;
  snapshot: {
    name: string;
    category: DocumentTemplateCategory;
    specialty: string;
    description: string | null;
    headerHtml: string;
    bodyHtml: string;
    footerHtml: string;
    pageConfig: DocumentPageConfig;
  };
  createdAt: string;
}

export const SignatureLevel = {
  SIMPLE: 'SIMPLE',
  ADVANCED: 'ADVANCED',
  QUALIFIED_ICP_BRASIL: 'QUALIFIED_ICP_BRASIL',
} as const;
export type SignatureLevel = (typeof SignatureLevel)[keyof typeof SignatureLevel];

export const IssuedDocumentStatus = {
  DRAFT: 'DRAFT',
  GENERATED: 'GENERATED',
  SIGNED: 'SIGNED',
  ARCHIVED: 'ARCHIVED',
  REVOKED: 'REVOKED',
} as const;
export type IssuedDocumentStatus =
  (typeof IssuedDocumentStatus)[keyof typeof IssuedDocumentStatus];

export interface DocumentSignatureDTO {
  id: string;
  issuedDocumentId: string;
  signatureLevel: SignatureLevel;
  signerUserId: string;
  signerName: string;
  signerRole: UserRole;
  signerCouncil: string | null;
  intentConfirmed: boolean;
  intentStatement: string;
  reauthMethod: 'SESSION' | 'PASSWORD' | 'TOTP_MFA' | 'ICP_EXTERNAL_PROVIDER';
  providerName: string;
  providerReference: string | null;
  providerStatus: 'RECORDED_ELECTRONIC' | 'PENDING_EXTERNAL_SIGNATURE' | 'COMPLETED_BY_PROVIDER' | 'FAILED';
  certificateSubject: string | null;
  certificateSerial: string | null;
  documentHashSha256: string;
  pdfHashSha256: string | null;
  signatureSealHmac: string;
  verificationCode: string;
  signedAt: string;
}

export interface IssuedDocumentDTO {
  id: string;
  tenantId: string;
  templateId: string | null;
  templateName: string;
  templateVersion: number;
  category: DocumentTemplateCategory;
  specialty: string;
  clinicalScope: DocumentClinicalScope;
  patientId: string;
  patientName: string;
  professionalId: string | null;
  professionalName: string | null;
  appointmentId: string | null;
  clinicalRecordId: string | null;
  title: string;
  status: IssuedDocumentStatus;
  renderedHtml: string;
  renderedText: string;
  pageConfig: DocumentPageConfig;
  resolvedVariables: Record<string, string>;
  clinicalReviewConfirmed: boolean;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  documentHashSha256: string | null;
  pdfHashSha256: string | null;
  verificationCode: string | null;
  hasPdfArchive: boolean;
  portalDocumentId: string | null;
  releasedToPatient: boolean;
  releasedAt: string | null;
  issuedByUserId: string;
  issuedByName: string;
  issuedByRole: UserRole;
  createdAt: string;
  updatedAt: string;
  signatures: DocumentSignatureDTO[];
}

export type DocumentAiAssistAction =
  | 'SUGGEST_TEMPLATE_STRUCTURE'
  | 'ORGANIZE_DICTATED_TEXT'
  | 'IMPROVE_CLARITY'
  | 'FILL_DRAFT_FROM_AUTHORIZED_DATA'
  | 'FLAG_MISSING_FIELDS';

export interface DocumentAiAssistResultDTO {
  provider: string;
  model: string;
  action: DocumentAiAssistAction;
  suggestedTitle?: string;
  suggestedHtml: string;
  missingFields: string[];
  reviewWarnings: string[];
  requiresProfessionalReview: true;
}

// =========================================================================
// PARTE 5 — APLICATIVOS MÓVEIS, NOTIFICAÇÕES, PRIVACIDADE E SINCRONIZAÇÃO
// =========================================================================

export const MobilePlatform = {
  ANDROID: 'ANDROID',
  IOS: 'IOS',
  WEB: 'WEB',
} as const;
export type MobilePlatform = (typeof MobilePlatform)[keyof typeof MobilePlatform];

export const DeviceTrustStatus = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
  LOST_OR_STOLEN: 'LOST_OR_STOLEN',
} as const;
export type DeviceTrustStatus = (typeof DeviceTrustStatus)[keyof typeof DeviceTrustStatus];

export interface RegisteredDeviceDTO {
  id: string;
  tenantId: string | null;
  userId: string;
  sessionId: string | null;
  platform: MobilePlatform;
  deviceName: string;
  deviceIdentifierMasked: string;
  appVersion: string;
  osVersion: string | null;
  hasPushToken: boolean;
  biometricLockEnabled: boolean;
  trustStatus: DeviceTrustStatus;
  remoteWipePending: boolean;
  lastSeenAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  createdAt: string;
  isCurrentSession: boolean;
}

export const NotificationEventType = {
  APPOINTMENT_CONFIRMED: 'APPOINTMENT_CONFIRMED',
  APPOINTMENT_SCHEDULED: 'APPOINTMENT_SCHEDULED',
  APPOINTMENT_REMINDER: 'APPOINTMENT_REMINDER',
  APPOINTMENT_CANCELLED: 'APPOINTMENT_CANCELLED',
  APPOINTMENT_RESCHEDULED: 'APPOINTMENT_RESCHEDULED',
  REGISTRATION_APPROVED: 'REGISTRATION_APPROVED',
  REGISTRATION_REJECTED: 'REGISTRATION_REJECTED',
  OPERATIONAL_ALERT: 'OPERATIONAL_ALERT',
} as const;
export type NotificationEventType = (typeof NotificationEventType)[keyof typeof NotificationEventType];

export const NotificationChannel = {
  IN_APP: 'IN_APP',
  PUSH: 'PUSH',
  EMAIL: 'EMAIL',
  WHATSAPP: 'WHATSAPP',
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];

export const NotificationDeliveryStatus = {
  SENT: 'SENT',
  QUEUED: 'QUEUED',
  SKIPPED_OPT_OUT: 'SKIPPED_OPT_OUT',
  SKIPPED_NOT_CONFIGURED: 'SKIPPED_NOT_CONFIGURED',
  BLOCKED_SENSITIVE_CONTENT: 'BLOCKED_SENSITIVE_CONTENT',
  FAILED: 'FAILED',
} as const;
export type NotificationDeliveryStatus =
  (typeof NotificationDeliveryStatus)[keyof typeof NotificationDeliveryStatus];

export interface PrivacySettingsDTO {
  communicationConsent: boolean;
  allowInApp: boolean;
  allowPush: boolean;
  allowEmail: boolean;
  allowWhatsapp: boolean;
  allowAppointmentReminders: boolean;
  allowOperationalAlerts: boolean;
  biometricQuickLockRecommended: boolean;
  updatedAt: string | null;
}

export interface ClinicNotificationChannelConfigDTO {
  whatsappEnabled: boolean;
  whatsappPhoneNumberId: string | null;
  whatsappBusinessAccountId: string | null;
  whatsappProviderStatus: 'READY' | 'MISSING_ENV_CREDENTIALS' | 'DISABLED';
  emailEnabled: boolean;
  emailProviderStatus: 'READY' | 'MISSING_SMTP_CONFIG' | 'DISABLED';
  pushEnabled: boolean;
  pushProviderStatus: 'READY' | 'DISABLED';
  reminderHoursBefore: number[];
  sendConfirmationImmediately: boolean;
  privacyRuleNotice: string;
}

export interface NotificationDispatchDTO {
  id: string;
  tenantId: string | null;
  userId: string;
  eventType: string;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  recipientMasked: string | null;
  title: string;
  safeBodyPreview: string;
  externalMessageId: string | null;
  errorReason: string | null;
  createdAt: string;
}

export interface SyncStateDTO {
  serverTimeUtc: string;
  syncCursor: string;
  offlineClinicalCacheAllowed: false;
  deviceStatus: DeviceTrustStatus | null;
  remoteWipeRequired: boolean;
  unreadNotificationsCount: number;
  pendingSyncConflictsCount: number;
}

