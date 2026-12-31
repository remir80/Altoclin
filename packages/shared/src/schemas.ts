import { z } from 'zod';
import {
  AppointmentStatus,
  BRAZILIAN_UFS,
  ClinicalShareCategory,
  CouncilType,
  FinancialEntryType,
  SubscriptionStatus,
  UserRole,
} from './types.ts';

export interface CouncilValidationResult {
  valid: boolean;
  error?: string;
}

const COUNCIL_FORMAT_RULES: Record<string, { regex: RegExp; example: string }> = {
  CRP: { regex: /^(?:\d{2}\/\d{4,7}(?:-[A-Z0-9]{1,4})?|\d{4,8})$/i, example: '06/123456' },
  CRM: { regex: /^\d{4,7}(?:-[A-Z]{2})?$/i, example: '145820' },
  CRFa: { regex: /^(?:\d{1,2}-\d{4,6}(?:-\d)?|\d{4,7})$/i, example: '2-12345' },
  CRN: { regex: /^(?:\d{1,2}-\d{3,6}|\d{4,7})$/i, example: '3-12345' },
  CREFITO: { regex: /^\d{4,7}(?:-[A-Z]{1,2})?$/i, example: '123456-F' },
  COFFITO: { regex: /^\d{4,7}(?:-[A-Z]{1,2})?$/i, example: '123456-TO' },
  COREN: { regex: /^\d{4,7}(?:-[A-Z]{2,4})?$/i, example: '123456-ENF' },
  OUTRO: { regex: /^[A-Za-z0-9./-]{3,25}$/, example: '12345' },
};

export function formatCouncilNumber(
  councilType?: string | null,
  rawValue?: string | null
): string {
  const type = (councilType || 'OUTRO').trim();
  const normalized = (rawValue || '').replace(/[–—−]/g, '-').trimStart();
  if (!normalized) return '';

  const formatDigitsWithLetterSuffix = (
    maxDigits: number,
    maxLetters: number
  ): string => {
    const compact = normalized.replace(/\s+/g, '');
    const m = compact.match(/^(\d*)(-?)([A-Za-z]*)/);
    if (!m) return '';
    const digits = (m[1] || '').slice(0, maxDigits);
    const hasDash = m[2] === '-';
    const letters = (m[3] || '').toUpperCase().slice(0, maxLetters);
    if (!digits) return '';
    if (letters) return `${digits}-${letters}`;
    if (hasDash && digits.length >= 4) return `${digits}-`;
    return digits;
  };

  switch (type) {
    case CouncilType.CRP: {
      const compact = normalized.replace(/\s+/g, '');
      const m = compact.match(/^([\d/]*)(?:(-)([A-Za-z0-9]*))?/);
      const numericRaw = (m?.[1] || '').replace(/\D+/g, '').slice(0, 9);
      const hasSuffixDash = m?.[2] === '-';
      const suffix = (m?.[3] || '').toUpperCase().slice(0, 4);
      if (!numericRaw) return '';
      const formattedBase =
        numericRaw.length > 2
          ? `${numericRaw.slice(0, 2)}/${numericRaw.slice(2, 9)}`
          : numericRaw;
      if (suffix) return `${formattedBase}-${suffix}`;
      if (hasSuffixDash && numericRaw.length >= 6) return `${formattedBase}-`;
      return formattedBase;
    }

    case CouncilType.CRM:
      return formatDigitsWithLetterSuffix(7, 2);

    case CouncilType.CREFITO:
    case CouncilType.COFFITO:
      return formatDigitsWithLetterSuffix(7, 2);

    case CouncilType.COREN:
      return formatDigitsWithLetterSuffix(7, 4);

    case CouncilType.CRFa: {
      const compact = normalized.replace(/\s+/g, '');
      if (compact.includes('-')) {
        const parts = compact.split('-');
        const region = (parts[0] || '').replace(/\D+/g, '').slice(0, 2);
        const number = (parts[1] || '').replace(/\D+/g, '').slice(0, 6);
        const extra = (parts[2] || '').replace(/\D+/g, '').slice(0, 1);
        if (!region) return '';
        if (parts.length >= 3 && number) {
          return extra ? `${region}-${number}-${extra}` : `${region}-${number}-`;
        }
        return number ? `${region}-${number}` : `${region}-`;
      }
      const digits = compact.replace(/\D+/g, '').slice(0, 7);
      if (digits.length <= 1) return digits;
      return `${digits.slice(0, 1)}-${digits.slice(1, 7)}`;
    }

    case CouncilType.CRN: {
      const compact = normalized.replace(/\s+/g, '');
      if (compact.includes('-')) {
        const parts = compact.split('-');
        const region = (parts[0] || '').replace(/\D+/g, '').slice(0, 2);
        const number = (parts[1] || '').replace(/\D+/g, '').slice(0, 6);
        if (!region) return '';
        return number ? `${region}-${number}` : `${region}-`;
      }
      const digits = compact.replace(/\D+/g, '').slice(0, 8);
      if (digits.length <= 1) return digits;
      if (digits.startsWith('10') || digits.startsWith('11')) {
        if (digits.length === 2) return digits;
        return `${digits.slice(0, 2)}-${digits.slice(2, 8)}`;
      }
      return `${digits.slice(0, 1)}-${digits.slice(1, 7)}`;
    }

    default:
      return normalized.replace(/[^A-Za-z0-9./-]/g, '').toUpperCase().slice(0, 25);
  }
}

export function validateCouncilRegistration(
  councilType?: string | null,
  councilNumber?: string | null,
  councilUf?: string | null
): CouncilValidationResult {
  const type = (councilType || '').trim();
  const num = (councilNumber || '').trim();
  const uf = (councilUf || '').trim().toUpperCase();

  if (!type) {
    return { valid: false, error: 'Informe o conselho profissional.' };
  }
  if (!uf || !(BRAZILIAN_UFS as readonly string[]).includes(uf)) {
    return { valid: false, error: 'Informe uma UF brasileira válida (ex.: SP, RJ, MG).' };
  }
  if (!num || num.toLowerCase() === 'pendente' || num.length < 3) {
    return { valid: false, error: 'Informe o número real de registro no conselho.' };
  }
  const rule = COUNCIL_FORMAT_RULES[type] || COUNCIL_FORMAT_RULES.OUTRO;
  if (!rule.regex.test(num)) {
    return {
      valid: false,
      error: `Formato inválido para ${type}. Use um registro válido (ex.: ${rule.example}).`,
    };
  }
  return { valid: true };
}

export const loginSchema = z.object({
  email: z.string().email('E-mail inválido').max(160),
  password: z.string().min(6, 'Senha deve ter ao menos 6 caracteres').max(128),
  totpCode: z.string().regex(/^\d{6}$/, 'Código MFA deve ter 6 dígitos').optional(),
});

export const selfRegisterSchema = z
  .object({
    userType: z.enum(['PATIENT', 'PROFESSIONAL']),
    tenantId: z.string().min(1, 'Selecione a clínica'),
    fullName: z.string().min(3, 'Nome completo é obrigatório').max(140),
    socialName: z.string().max(140).optional(),
    email: z.string().email('E-mail inválido').max(160),
    password: z
      .string()
      .min(8, 'Senha deve ter no mínimo 8 caracteres')
      .max(128)
      .regex(/[A-Z]/, 'Inclua pelo menos 1 letra maiúscula')
      .regex(/[0-9]/, 'Inclua pelo menos 1 número'),
    phone: z.string().min(10, 'Telefone válido é obrigatório').max(30),
    birthDate: z.string().optional(),
    cpf: z.string().max(20).optional(),
    insuranceInfo: z.string().max(160).optional().nullable(),
    specialty: z.string().max(100).optional(),
    specializations: z.string().max(600).optional().nullable(),
    councilType: z.enum([
      CouncilType.CRP,
      CouncilType.CRM,
      CouncilType.CRN,
      CouncilType.CREFITO,
      CouncilType.CRFa,
      CouncilType.COFFITO,
      CouncilType.COREN,
      CouncilType.OUTRO,
    ]).optional(),
    councilNumber: z.string().max(40).optional(),
    councilUf: z.string().max(2).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.userType === 'PROFESSIONAL') {
      if (!data.specialty || data.specialty.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Especialidade é obrigatória para profissionais',
          path: ['specialty'],
        });
      }
      if (!data.councilNumber || data.councilNumber.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Número do registro no conselho é obrigatório',
          path: ['councilNumber'],
        });
      }
      if (!data.councilUf || data.councilUf.trim().length !== 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'UF do registro deve ter 2 letras',
          path: ['councilUf'],
        });
      }
    }
    if (data.userType === 'PATIENT' && (!data.birthDate || data.birthDate.trim().length < 8)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Data de nascimento é obrigatória para pacientes',
        path: ['birthDate'],
      });
    }
  });

export const reviewRegistrationSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNotes: z.string().max(500).optional(),
  verificationEvidence: z.string().max(600).optional(),
  councilCheckedManually: z.boolean().optional(),
});

export const createClinicInsuranceSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do convênio').max(120),
  code: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
  active: z.boolean().optional().default(true),
});

export const updateClinicInsuranceSchema = createClinicInsuranceSchema.partial();

export const imageDataOrUrlSchema = z
  .string()
  .max(1_200_000, 'Imagem muito grande (máximo ~900KB).')
  .refine(
    (v) =>
      v === '' ||
      v.startsWith('/assets/') ||
      v.startsWith('/src/assets/') ||
      v.startsWith('https://') ||
      v.startsWith('http://') ||
      /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v),
    'Formato de imagem inválido (use PNG, JPG ou WEBP).'
  )
  .optional()
  .nullable();

export const socialLinksSchema = z
  .object({
    instagram: z.string().max(160).optional().nullable(),
    facebook: z.string().max(160).optional().nullable(),
    linkedin: z.string().max(160).optional().nullable(),
    whatsapp: z.string().max(40).optional().nullable(),
  })
  .optional()
  .nullable();

export const createClinicSchema = z.object({
  fantasyName: z.string().min(2).max(140),
  corporateName: z.string().min(2).max(180),
  cnpj: z.string().min(14).max(20),
  address: z.string().min(5).max(250),
  phone: z.string().min(8).max(30),
  email: z.string().email().max(160),
  website: z.string().max(200).optional().nullable(),
  socialLinks: socialLinksSchema,
  slogan: z.string().max(180).optional().nullable(),
  logoUrl: imageDataOrUrlSchema,
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  timezone: z.string().min(3).max(60).default('America/Sao_Paulo'),
  subscriptionStatus: z
    .enum([
      SubscriptionStatus.ACTIVE,
      SubscriptionStatus.TRIAL,
      SubscriptionStatus.PAST_DUE,
      SubscriptionStatus.SUSPENDED,
    ])
    .default(SubscriptionStatus.TRIAL),
  managerName: z.string().min(3).max(140).optional(),
  managerEmail: z.string().email().optional(),
  planId: z.string().max(80).optional().nullable(),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  selectedSpecialties: z.array(z.string().max(80)).max(50).optional(),
  contractedUnitsCount: z.number().int().min(1).max(1000).optional(),
  contractedProfessionalsCount: z.number().int().min(0).max(10000).optional(),
  customDiscountCents: z.number().int().min(0).max(100_000_000).optional(),
  dueDay: z.number().int().min(1).max(28).optional(),
  graceDays: z.number().int().min(0).max(60).optional(),
  startTrial: z.boolean().optional(),
  trialDays: z.number().int().min(0).max(180).optional(),
  autoSuspendEnabled: z.boolean().optional(),
  generateInitialInvoice: z.boolean().optional(),
});

export const clinicUnitSchema = z.object({
  name: z.string().min(2, 'Nome da unidade é obrigatório').max(140),
  corporateName: z.string().max(180).optional().nullable(),
  cnpj: z.string().max(20).optional().nullable(),
  address: z.string().min(3, 'Endereço obrigatório').max(250),
  phone: z.string().min(6, 'Telefone obrigatório').max(30),
  email: z.string().email('E-mail inválido').max(160).optional().nullable().or(z.literal('')),
  website: z.string().max(200).optional().nullable(),
  socialLinks: socialLinksSchema,
  active: z.boolean().optional(),
});

export const updateProfileSchema = z.object({
  name: z.string().min(3, 'Nome completo deve ter ao menos 3 caracteres').max(140),
  email: z.string().email('E-mail inválido').max(160).optional(),
  phone: z.string().max(30).optional().nullable(),
  avatarUrl: imageDataOrUrlSchema,
  newPassword: z
    .string()
    .optional()
    .nullable()
    .refine(
      (v) => !v || (v.length >= 8 && v.length <= 128 && /[A-Z]/.test(v) && /[0-9]/.test(v)),
      'A nova senha deve ter no mínimo 8 caracteres, 1 letra maiúscula e 1 número.'
    ),
  specialty: z.string().max(100).optional().nullable(),
  councilType: z
    .enum([
      CouncilType.CRP,
      CouncilType.CRM,
      CouncilType.CRN,
      CouncilType.CREFITO,
      CouncilType.CRFa,
      CouncilType.COFFITO,
      CouncilType.COREN,
      CouncilType.OUTRO,
    ])
    .optional()
    .nullable(),
  councilNumber: z.string().max(40).optional().nullable(),
  councilUf: z.string().max(2).optional().nullable(),
  socialName: z.string().max(140).optional().nullable(),
  birthDate: z.string().max(20).optional().nullable(),
  cpf: z.string().max(20).optional().nullable(),
  address: z.string().max(250).optional().nullable(),
  emergencyContact: z.string().max(160).optional().nullable(),
  legalGuardian: z.string().max(160).optional().nullable(),
  contactPreference: z.enum(['WHATSAPP', 'SMS', 'EMAIL', 'TELEFONE']).optional(),
  communicationConsent: z.boolean().optional(),
  insuranceInfo: z.string().max(160).optional().nullable(),
});

export const createPatientSchema = z.object({
  fullName: z.string().min(3, 'Nome completo obrigatório').max(140),
  socialName: z.string().max(140).optional().nullable(),
  birthDate: z.string().min(8, 'Data de nascimento obrigatória'),
  cpf: z.string().max(20).optional().nullable(),
  phone: z.string().min(10, 'Telefone obrigatório').max(30),
  email: z.string().email('E-mail inválido').max(160).optional().nullable().or(z.literal('')),
  address: z.string().max(250).optional().nullable(),
  emergencyContact: z.string().max(160).optional().nullable(),
  legalGuardian: z.string().max(160).optional().nullable(),
  contactPreference: z.enum(['WHATSAPP', 'SMS', 'EMAIL', 'TELEFONE']).default('WHATSAPP'),
  communicationConsent: z.boolean().default(true),
  insuranceInfo: z.string().max(160).optional().nullable(),
});

export const mergePatientSchema = z.object({
  primaryPatientId: z.string().min(1),
  duplicatePatientId: z.string().min(1),
  reason: z.string().min(5, 'Informe o motivo da mesclagem').max(300),
});

export const createAppointmentSchema = z.object({
  unitId: z.string().min(1, 'Unidade obrigatória'),
  roomId: z.string().optional().nullable(),
  professionalId: z.string().min(1, 'Profissional obrigatório'),
  patientId: z.string().min(1, 'Paciente obrigatório'),
  serviceId: z.string().min(1, 'Serviço obrigatório'),
  startAtUtc: z.string().datetime({ message: 'Data/hora inicial UTC inválida' }),
  endAtUtc: z.string().datetime({ message: 'Data/hora final UTC inválida' }).optional(),
  isWalkIn: z.boolean().default(false),
  notesAdmin: z.string().max(500).optional().nullable(),
  recurrenceCount: z.number().int().min(1).max(12).default(1),
  recurrenceIntervalDays: z.number().int().min(7).max(30).default(7),
});

export const updateAppointmentStatusSchema = z.object({
  status: z.enum([
    AppointmentStatus.SCHEDULED,
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.CHECKED_IN,
    AppointmentStatus.IN_PROGRESS,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ]),
  reason: z.string().max(300).optional(),
  startAtUtc: z.string().datetime().optional(),
  endAtUtc: z.string().datetime().optional(),
  roomId: z.string().optional().nullable(),
  expectedUpdatedAt: z.string().optional(),
});

export const createFinancialEntrySchema = z.object({
  type: z.enum([FinancialEntryType.RECEIVABLE, FinancialEntryType.PAYABLE]),
  unitId: z.string().optional().nullable(),
  description: z.string().min(3).max(200),
  grossAmountCents: z.number().int().positive('Valor deve ser maior que zero'),
  discountCents: z.number().int().min(0).default(0),
  dueDate: z.string().min(8),
  categoryId: z.string().optional().nullable(),
  costCenterId: z.string().optional().nullable(),
  professionalId: z.string().optional().nullable(),
  patientId: z.string().optional().nullable(),
  installmentsCount: z.number().int().min(1).max(24).default(1),
  paymentMethod: z.string().max(40).optional().nullable(),
});

export const confirmPaymentSchema = z.object({
  paymentMethod: z.enum(['PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'DINHEIRO', 'TRANSFERENCIA', 'CONVENIO']),
  discountCents: z.number().int().min(0).default(0),
  installmentsCount: z.number().int().min(1).max(24).default(1),
  paidAt: z.string().optional(),
});

export const refundFinancialSchema = z.object({
  reason: z.string().min(5, 'Informe o motivo do estorno').max(300),
});

export const requestExtraordinaryAccessSchema = z.object({
  purpose: z.string().min(4, 'Finalidade obrigatória').max(140),
  justification: z.string().min(10, 'Justificativa detalhada obrigatória').max(600),
  requestedMinutes: z.number().int().min(15).max(240),
});

export const reviewExtraordinaryAccessSchema = z.object({
  decision: z.enum(['APPROVE', 'DENY']),
  reviewReason: z.string().max(400).optional(),
  approvedMinutes: z.number().int().min(15).max(240).optional(),
});

export const activateExtraordinaryAccessSchema = z.object({
  token: z.string().min(6).max(32),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export const createUserSchema = z.object({
  name: z.string().min(3).max(140),
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  phone: z.string().max(30).optional(),
  roles: z
    .array(
      z.enum([
        UserRole.CLINIC_MANAGER,
        UserRole.RECEPTION,
        UserRole.FINANCIAL,
        UserRole.PROFESSIONAL,
        UserRole.PATIENT,
      ])
    )
    .min(1),
  specialty: z.string().max(100).optional(),
  specializations: z.string().max(600).optional().nullable(),
  councilType: z.string().max(20).optional(),
  councilNumber: z.string().max(40).optional(),
  councilUf: z.string().max(2).optional(),
  councilIrregularAcknowledged: z.boolean().optional(),
  councilIrregularNotes: z.string().max(400).optional(),
  councilVerifiedByManager: z.boolean().optional(),
  councilVerifiedAtDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data da checagem inválida.'), z.literal('')])
    .optional()
    .nullable(),
});

export const updateUserRolesSchema = z.object({
  roles: z
    .array(
      z.enum([
        UserRole.CLINIC_MANAGER,
        UserRole.RECEPTION,
        UserRole.FINANCIAL,
        UserRole.PROFESSIONAL,
        UserRole.PATIENT,
      ])
    )
    .min(1, 'Selecione ao menos uma função para o usuário.'),
  specialty: z.string().max(100).optional(),
  specializations: z.string().max(600).optional().nullable(),
  councilType: z.string().max(20).optional(),
  councilNumber: z.string().max(40).optional(),
  councilUf: z.string().max(2).optional(),
  councilIrregularAcknowledged: z.boolean().optional(),
  councilIrregularNotes: z.string().max(400).optional(),
  councilVerifiedByManager: z.boolean().optional(),
  councilVerifiedAtDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data da checagem inválida.'), z.literal('')])
    .optional()
    .nullable(),
});

export const updateProfessionalSchema = z.object({
  fullName: z.string().trim().min(3, 'Nome completo deve ter ao menos 3 caracteres.').max(140).optional(),
  email: z.string().trim().email('E-mail inválido.').max(160).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  specialty: z.string().trim().min(2, 'Área obrigatória.').max(100).optional(),
  specializations: z.string().trim().max(600).optional().nullable(),
  councilType: z.string().trim().min(2, 'Conselho obrigatório.').max(20).optional(),
  councilNumber: z.string().trim().min(3, 'Número de registro obrigatório.').max(40).optional(),
  councilUf: z.string().trim().length(2, 'UF deve ter 2 letras.').optional(),
  councilIrregularAcknowledged: z.boolean().optional(),
  councilIrregularNotes: z.string().trim().max(400).optional().nullable(),
  councilVerifiedByManager: z.boolean().optional(),
  councilVerifiedAtDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data da checagem inválida.'), z.literal('')])
    .optional()
    .nullable(),
  commissionRateBps: z.number().int().min(0).max(10000).optional(),
  active: z.boolean().optional(),
});

export const specialtyFieldDefinitionSchema = z.object({
  key: z.string().min(2).max(60).regex(/^[a-zA-Z0-9_]+$/, 'Use apenas letras, números e _ na chave do campo'),
  label: z.string().min(2, 'Rótulo do campo obrigatório').max(120),
  type: z.enum(['text', 'textarea', 'number', 'select', 'checkbox']),
  placeholder: z.string().max(180).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().min(1).max(80)).optional(),
  section: z.enum(['ANAMNESIS', 'ASSESSMENT', 'EVOLUTION', 'CONDUCT']).optional(),
});

export const upsertSpecialtyTemplateSchema = z.object({
  specialtyName: z.string().min(2, 'Nome da especialidade obrigatório').max(100),
  title: z.string().min(3, 'Título do modelo obrigatório').max(140),
  description: z.string().max(300).optional().nullable(),
  fields: z.array(specialtyFieldDefinitionSchema).min(1, 'Adicione ao menos um campo ao modelo'),
  active: z.boolean().default(true),
});

export const saveClinicalRecordSchema = z.object({
  chiefComplaint: z.string().max(2000).optional().nullable(),
  anamnesis: z.string().max(15000).optional().nullable(),
  assessment: z.string().max(15000).optional().nullable(),
  clinicalEvolution: z.string().max(15000).optional().nullable(),
  conductPlan: z.string().max(15000).optional().nullable(),
  specialtyData: z.record(z.string(), z.unknown()).optional(),
  templateId: z.string().max(100).optional().nullable(),
  isAutosave: z.boolean().optional(),
});

export const finalizeClinicalRecordSchema = z.object({
  confirmFinalization: z.literal(true, {
    message: 'Confirmação explícita é obrigatória para finalizar o atendimento e travar o prontuário.',
  }),
  chiefComplaint: z.string().max(2000).optional().nullable(),
  anamnesis: z.string().max(15000).optional().nullable(),
  assessment: z.string().max(15000).optional().nullable(),
  clinicalEvolution: z.string().max(15000).optional().nullable(),
  conductPlan: z.string().max(15000).optional().nullable(),
  specialtyData: z.record(z.string(), z.unknown()).optional(),
});

export const createClinicalAddendumSchema = z.object({
  reason: z.string().min(5, 'Informe o motivo do adendo (mínimo 5 caracteres)').max(300),
  content: z.string().min(5, 'Descreva o conteúdo da retificação clínica').max(10000),
});

export const createClinicalShareSchema = z.object({
  patientId: z.string().min(1, 'Selecione o paciente'),
  targetProfessionalId: z.string().min(1, 'Selecione o profissional destinatário'),
  infoCategory: z.enum([
    ClinicalShareCategory.ALL,
    ClinicalShareCategory.ANAMNESIS,
    ClinicalShareCategory.ASSESSMENT,
    ClinicalShareCategory.EVOLUTION,
    ClinicalShareCategory.CONDUCT_PLAN,
    ClinicalShareCategory.ATTACHMENTS,
  ]),
  purpose: z.string().min(5, 'Descreva a finalidade clínica do compartilhamento').max(300),
  validUntil: z.string().datetime({ message: 'Data/hora de validade inválida' }),
});

export const revokeClinicalShareSchema = z.object({
  reason: z.string().min(4, 'Informe o motivo da revogação').max(300).optional(),
});

export const uploadClinicalAttachmentSchema = z.object({
  title: z.string().min(2, 'Título do anexo obrigatório').max(140),
  category: z.string().min(2).max(60).default('EXAME_CLINICO'),
  mimeType: z.string().min(3).max(100).default('text/plain'),
  contentBase64: z.string().min(1).max(2_000_000).optional(),
  contentText: z.string().min(1).max(200_000).optional(),
  releasedToPatient: z.boolean().default(false),
}).refine((d) => Boolean(d.contentBase64 || d.contentText), {
  message: 'Informe o conteúdo do anexo clínico.',
});

// =========================================================================
// PARTE 3 — SCHEMAS DE ANAMNESE POR VOZ, CONSENTIMENTO E REVISÃO CLÍNICA
// =========================================================================

export const voiceStructuredOutputSchema = z.object({
  chiefComplaint: z.string().max(4000).default(''),
  historyPresentIllness: z.string().max(15000).default(''),
  reportedHistory: z.string().max(10000).default(''),
  mentionedMedications: z.string().max(6000).default(''),
  reportedSymptoms: z.string().max(8000).default(''),
  relevantInfo: z.string().max(8000).default(''),
  professionalObservationsAndPlan: z.string().max(15000).default(''),
  uncertainExcerpts: z.array(z.string().max(1000)).default([]),
  specialtyFields: z.record(z.string(), z.unknown()).default({}),
});

export const voiceReviewChecklistSchema = z.object({
  checkedTranscript: z.boolean(),
  correctedErrors: z.boolean(),
  reviewedStructuring: z.boolean(),
  confirmedFidelity: z.boolean(),
  approvedFinalVersion: z.boolean(),
});

export const grantVoiceConsentSchema = z.object({
  patientId: z.string().min(1, 'Paciente obrigatório'),
  appointmentId: z.string().optional().nullable(),
  clinicalRecordId: z.string().optional().nullable(),
  signerType: z.enum(['PATIENT', 'LEGAL_GUARDIAN']),
  signerName: z.string().min(3, 'Informe o nome completo de quem autorizou a gravação').max(140),
  signerDocument: z.string().max(30).optional().nullable(),
  legalBasisClinical: z.string().min(3).max(160).default('Tutela da saúde em procedimento assistencial (LGPD Art. 7º VIII e Art. 11 II, f)'),
  acceptedPrivacyNotice: z.literal(true, {
    message: 'É obrigatório confirmar ciência das informações de finalidade, processamento, armazenamento e retenção do áudio.',
  }),
  retentionHours: z.number().int().min(1).max(720).optional(),
});

export const revokeVoiceConsentSchema = z.object({
  reason: z.string().min(4, 'Informe o motivo da revogação do consentimento (mínimo 4 caracteres)').max(300),
});

export const createVoiceSessionSchema = z.object({
  clinicalRecordId: z.string().min(1, 'Registro clínico obrigatório'),
  consentId: z.string().min(1, 'Consentimento explícito para gravação de áudio é obrigatório'),
  templateId: z.string().optional().nullable(),
  specialtyName: z.string().max(100).optional(),
});

export const uploadVoiceAudioSchema = z.object({
  mimeType: z
    .string()
    .min(5)
    .max(100)
    .refine((v) => /^audio\/[a-z0-9.+-]+/i.test(v), 'Formato de áudio inválido (use WebM, WAV, MP3, OGG ou MP4).'),
  audioBase64: z.string().min(8, 'Áudio vazio ou inválido').max(14_500_000, 'Arquivo de áudio excede o limite de 10 MB.'),
  durationSeconds: z.number().int().min(0).max(7200).default(0),
});

export const updateVoiceDraftSchema = z.object({
  status: z.enum(['RECORDING', 'PAUSED']).optional(),
  durationSeconds: z.number().int().min(0).max(7200).optional(),
  editedTranscript: z.string().max(30000).optional(),
  editedStructured: voiceStructuredOutputSchema.optional(),
  reviewChecklist: voiceReviewChecklistSchema.optional(),
});

export const approveVoiceReviewSchema = z.object({
  editedTranscript: z.string().min(1, 'A transcrição revisada não pode ficar vazia').max(30000),
  editedStructured: voiceStructuredOutputSchema,
  reviewChecklist: voiceReviewChecklistSchema.refine(
    (c) =>
      c.checkedTranscript &&
      c.correctedErrors &&
      c.reviewedStructuring &&
      c.confirmedFidelity &&
      c.approvedFinalVersion,
    {
      message: 'Todas as 5 etapas obrigatórias da revisão clínica devem ser confirmadas antes de inserir no prontuário.',
    }
  ),
  insertMode: z.enum(['UPDATE_DRAFT', 'CREATE_ADDENDUM']).default('UPDATE_DRAFT'),
  addendumReason: z.string().max(300).optional(),
});

// =========================================================================
// PARTE 4 — SCHEMAS DE BIBLIOTECA DE DOCUMENTOS, EMISSÃO, ASSINATURA E IA
// =========================================================================

export const documentTemplateCategoryEnum = z.enum([
  'DECLARACAO',
  'ATESTADO',
  'RELATORIO',
  'ENCAMINHAMENTO',
  'SOLICITACAO',
  'ORIENTACAO',
  'TERMO_CONSENTIMENTO',
  'ADMINISTRATIVO',
  'ESPECIALIDADE',
]);

export const documentTemplateVisibilityEnum = z.enum(['PRIVATE', 'TEAM', 'CLINIC', 'PLATFORM']);

export const documentPageConfigSchema = z.object({
  pageSize: z.enum(['A4', 'A5', 'LETTER']).default('A4'),
  orientation: z.enum(['PORTRAIT', 'LANDSCAPE']).default('PORTRAIT'),
  marginTopMm: z.number().int().min(8).max(40).default(20),
  marginRightMm: z.number().int().min(8).max(40).default(18),
  marginBottomMm: z.number().int().min(8).max(40).default(20),
  marginLeftMm: z.number().int().min(8).max(40).default(18),
  fontFamily: z.enum(['SANS', 'SERIF']).default('SANS'),
  fontSizePt: z.number().int().min(9).max(16).default(11),
  showClinicLogo: z.boolean().default(true),
  showClinicHeader: z.boolean().default(true),
  showFooter: z.boolean().default(true),
  showSignatureBlock: z.boolean().default(true),
});

export const createDocumentTemplateSchema = z.object({
  name: z.string().min(3, 'Nome do modelo obrigatório').max(160),
  category: documentTemplateCategoryEnum,
  specialty: z.string().min(2, 'Especialidade obrigatória').max(100).default('Geral'),
  description: z.string().max(500).optional().nullable(),
  clinicalScope: z.enum(['CLINICAL', 'ADMINISTRATIVE']).default('CLINICAL'),
  visibility: documentTemplateVisibilityEnum.default('PRIVATE'),
  sharedWithUserIds: z.array(z.string().min(1)).max(50).default([]),
  requiresSignature: z.boolean().default(true),
  recommendedSignatureLevel: z.enum(['SIMPLE', 'ADVANCED', 'QUALIFIED_ICP_BRASIL']).default('ADVANCED'),
  headerHtml: z.string().max(15000).default(''),
  bodyHtml: z.string().min(5, 'Conteúdo do modelo obrigatório').max(100000),
  footerHtml: z.string().max(15000).default(''),
  pageConfig: documentPageConfigSchema.optional(),
});

export const updateDocumentTemplateSchema = createDocumentTemplateSchema.partial().extend({
  isAutosave: z.boolean().optional(),
  changeSummary: z.string().max(240).optional(),
});

export const legalValidationTemplateSchema = z.object({
  legalValidationStatus: z.enum(['PENDING_VALIDATION', 'VALIDATED', 'REVISION_REQUIRED']),
  legalValidationNotes: z.string().max(600).optional().nullable(),
});

export const dynamicFillDocumentSchema = z.object({
  templateId: z.string().min(1, 'Selecione um modelo'),
  patientId: z.string().min(1, 'Selecione o paciente'),
  appointmentId: z.string().optional().nullable(),
  clinicalRecordId: z.string().optional().nullable(),
  customVariables: z.record(z.string(), z.string().max(5000)).optional(),
});

export const createIssuedDocumentSchema = z.object({
  templateId: z.string().min(1, 'Modelo obrigatório').optional().nullable(),
  category: documentTemplateCategoryEnum.optional(),
  specialty: z.string().max(100).optional(),
  clinicalScope: z.enum(['CLINICAL', 'ADMINISTRATIVE']).optional(),
  patientId: z.string().min(1, 'Paciente obrigatório'),
  appointmentId: z.string().optional().nullable(),
  clinicalRecordId: z.string().optional().nullable(),
  title: z.string().min(3, 'Título do documento obrigatório').max(180),
  renderedHtml: z.string().min(5, 'Conteúdo do documento obrigatório').max(120000),
  pageConfig: documentPageConfigSchema.optional(),
  resolvedVariables: z.record(z.string(), z.string().max(5000)).optional(),
  clinicalReviewConfirmed: z.boolean().default(false),
});

export const updateIssuedDocumentSchema = z.object({
  title: z.string().min(3).max(180).optional(),
  renderedHtml: z.string().min(5).max(120000).optional(),
  pageConfig: documentPageConfigSchema.optional(),
  clinicalReviewConfirmed: z.boolean().optional(),
});

export const generateIssuedDocumentSchema = z.object({
  clinicalReviewConfirmed: z.boolean().optional(),
});

export const signIssuedDocumentSchema = z.object({
  signatureLevel: z.enum(['SIMPLE', 'ADVANCED', 'QUALIFIED_ICP_BRASIL']),
  intentConfirmed: z.literal(true, {
    message: 'A confirmação explícita da intenção de assinar é obrigatória.',
  }),
  intentStatement: z
    .string()
    .min(10, 'Confirme a declaração de intenção de assinatura.')
    .max(400)
    .default('Declaro estar ciente do conteúdo integral deste documento e confirmo minha assinatura para fins assistenciais/administrativos.'),
  passwordConfirmation: z.string().max(128).optional(),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
  providerName: z.string().max(80).optional(),
});

export const releaseIssuedDocumentSchema = z.object({
  releasedToPatient: z.boolean(),
});

export const revokeIssuedDocumentSchema = z.object({
  reason: z.string().min(5, 'Informe o motivo do cancelamento/revogação').max(300),
});

export const documentAiAssistSchema = z.object({
  action: z.enum([
    'SUGGEST_TEMPLATE_STRUCTURE',
    'ORGANIZE_DICTATED_TEXT',
    'IMPROVE_CLARITY',
    'FILL_DRAFT_FROM_AUTHORIZED_DATA',
    'FLAG_MISSING_FIELDS',
  ]),
  category: documentTemplateCategoryEnum.optional(),
  specialty: z.string().max(100).optional(),
  templateId: z.string().optional().nullable(),
  patientId: z.string().optional().nullable(),
  appointmentId: z.string().optional().nullable(),
  clinicalRecordId: z.string().optional().nullable(),
  currentHtml: z.string().max(80000).optional(),
  dictatedOrNotesText: z.string().max(25000).optional(),
  objective: z.string().max(600).optional(),
});

// =========================================================================
// PARTE 5 — SCHEMAS MOBILE, NOTIFICAÇÕES, WHATSAPP, PRIVACIDADE E SYNC
// =========================================================================

export const registrationStatusCheckSchema = z.object({
  email: z.string().email('E-mail inválido').max(160),
  password: z.string().min(6, 'Informe sua senha').max(128),
});

export const registerDeviceSchema = z.object({
  platform: z.enum(['ANDROID', 'IOS', 'WEB']),
  deviceName: z.string().min(2, 'Nome do dispositivo obrigatório').max(120),
  deviceIdentifier: z.string().min(6, 'Identificador do dispositivo inválido').max(180),
  appVersion: z.string().min(1).max(30).default('1.0.0'),
  osVersion: z.string().max(60).optional().nullable(),
  expoPushToken: z.string().max(260).optional().nullable(),
  biometricLockEnabled: z.boolean().default(false),
});

export const reportLostDeviceSchema = z.object({
  reason: z.string().min(5, 'Descreva brevemente o motivo (ex: perda ou furto do aparelho)').max(300),
});

export const updatePrivacySettingsSchema = z.object({
  communicationConsent: z.boolean(),
  allowInApp: z.boolean().default(true),
  allowPush: z.boolean().default(true),
  allowEmail: z.boolean().default(true),
  allowWhatsapp: z.boolean().default(true),
  allowAppointmentReminders: z.boolean().default(true),
  allowOperationalAlerts: z.boolean().default(true),
});

export const updateNotificationChannelsSchema = z.object({
  whatsappEnabled: z.boolean(),
  whatsappPhoneNumberId: z.string().max(80).optional().nullable(),
  whatsappBusinessAccountId: z.string().max(80).optional().nullable(),
  emailEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  reminderHoursBefore: z.array(z.number().int().min(1).max(168)).min(1).max(3).default([24, 2]),
  sendConfirmationImmediately: z.boolean().default(true),
});

export const dispatchRemindersSchema = z.object({
  horizonHours: z.number().int().min(1).max(72).default(24),
  dryRun: z.boolean().default(false),
});


