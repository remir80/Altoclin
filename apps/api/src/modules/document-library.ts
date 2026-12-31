import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import type { PrivateFileStorage } from '../lib/storage.ts';
import { recordAudit } from '../lib/audit.ts';
import { verifyPassword, verifyTotpCode } from '../lib/crypto.ts';
import {
  ensureStandardDocumentTemplatesForTenant,
  isSpecialtyAccessibleToProfessional,
} from '../lib/document-catalog.ts';
import { searchCidCatalog } from '../lib/cid-catalog.ts';
import { generateDocumentPdf, stripHtmlToPlainText } from '../lib/pdf-generator.ts';
import {
  computeCanonicalDocumentHash,
  computeSignatureSealHmac,
  QualifiedSignatureProviderError,
  UnconfiguredQualifiedSignatureProvider,
  type QualifiedSignatureProviderAdapter,
} from '../lib/signature-provider.ts';
import {
  DocumentAiError,
  GeminiDocumentAiService,
  type DocumentAiService,
} from '../lib/document-ai.ts';
import {
  asyncRoute,
  authenticateSession,
  checkProfessionalScheduleAccess,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import {
  createDocumentTemplateSchema,
  createIssuedDocumentSchema,
  DEFAULT_DOCUMENT_PAGE_CONFIG,
  DOCUMENT_DYNAMIC_FIELDS,
  DOCUMENT_TEMPLATE_CATEGORY_LABELS,
  DocumentClinicalScope,
  DocumentTemplateCategory,
  DocumentTemplateStatus,
  DocumentTemplateVisibility,
  documentAiAssistSchema,
  dynamicFillDocumentSchema,
  formatDateBR,
  formatTimeBR,
  generateIssuedDocumentSchema,
  IssuedDocumentStatus,
  LegalValidationStatus,
  legalValidationTemplateSchema,
  releaseIssuedDocumentSchema,
  revokeIssuedDocumentSchema,
  SignatureLevel,
  signIssuedDocumentSchema,
  updateDocumentTemplateSchema,
  updateIssuedDocumentSchema,
  UserRole,
  type DocumentPageConfig,
  type DocumentSignatureDTO,
  type DocumentTemplateDTO,
  type DocumentTemplateVersionDTO,
  type IssuedDocumentDTO,
} from '../../../../packages/shared/src/index.ts';

export interface DocumentLibraryRouterOptions {
  documentAiService?: DocumentAiService;
  qualifiedSignatureProvider?: QualifiedSignatureProviderAdapter;
  signingSecret?: string;
}

const CLINICAL_CATEGORIES: ReadonlySet<string> = new Set([
  DocumentTemplateCategory.DECLARACAO,
  DocumentTemplateCategory.ATESTADO,
  DocumentTemplateCategory.RELATORIO,
  DocumentTemplateCategory.ENCAMINHAMENTO,
  DocumentTemplateCategory.SOLICITACAO,
  DocumentTemplateCategory.ORIENTACAO,
  DocumentTemplateCategory.TERMO_CONSENTIMENTO,
  DocumentTemplateCategory.ESPECIALIDADE,
]);

interface TemplateRow {
  id: string;
  tenant_id: string;
  library_type: 'STANDARD' | 'CUSTOM';
  name: string;
  category: DocumentTemplateCategory;
  specialty: string;
  description: string | null;
  clinical_scope: DocumentClinicalScope;
  visibility: DocumentTemplateVisibility;
  shared_with_user_ids_json: string;
  owner_user_id: string;
  owner_professional_id: string | null;
  owner_name: string;
  version: number;
  status: DocumentTemplateStatus;
  is_configurable: number;
  requires_signature: number;
  recommended_signature_level: SignatureLevel;
  legal_validation_status: LegalValidationStatus;
  legal_validation_notes: string | null;
  validated_by_name: string | null;
  validated_at: string | null;
  header_html: string;
  body_html: string;
  footer_html: string;
  page_config_json: string;
  last_autosaved_at: string | null;
  created_at: string;
  updated_at: string;
}

interface IssuedDocumentRow {
  id: string;
  tenant_id: string;
  template_id: string | null;
  template_name: string;
  template_version: number;
  category: DocumentTemplateCategory;
  specialty: string;
  clinical_scope: DocumentClinicalScope;
  patient_id: string;
  patient_name: string;
  professional_id: string | null;
  professional_name: string | null;
  appointment_id: string | null;
  clinical_record_id: string | null;
  title: string;
  status: IssuedDocumentStatus;
  rendered_html: string;
  rendered_text: string;
  page_config_json: string;
  resolved_variables_json: string;
  clinical_review_confirmed: number;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  document_hash_sha256: string | null;
  pdf_hash_sha256: string | null;
  verification_code: string | null;
  pdf_storage_key: string | null;
  pdf_encryption_iv: string | null;
  pdf_encryption_tag: string | null;
  pdf_size_bytes: number | null;
  portal_document_id: string | null;
  released_to_patient: number;
  released_by_user_id: string | null;
  released_at: string | null;
  revoke_reason: string | null;
  issued_by_user_id: string;
  issued_by_name: string;
  issued_by_role: UserRole;
  created_at: string;
  updated_at: string;
}

interface SignatureRow {
  id: string;
  tenant_id: string;
  issued_document_id: string;
  signature_level: SignatureLevel;
  signer_user_id: string;
  signer_name: string;
  signer_role: UserRole;
  signer_council: string | null;
  intent_confirmed: number;
  intent_statement: string;
  reauth_method: 'SESSION' | 'PASSWORD' | 'TOTP_MFA' | 'ICP_EXTERNAL_PROVIDER';
  provider_name: string;
  provider_reference: string | null;
  provider_status: 'RECORDED_ELECTRONIC' | 'PENDING_EXTERNAL_SIGNATURE' | 'COMPLETED_BY_PROVIDER' | 'FAILED';
  certificate_subject: string | null;
  certificate_serial: string | null;
  document_hash_sha256: string;
  pdf_hash_sha256: string | null;
  signature_seal_hmac: string;
  verification_code: string;
  signed_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeRichHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toTemplateDto(row: TemplateRow): DocumentTemplateDTO {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    libraryType: row.library_type,
    name: row.name,
    category: row.category,
    specialty: row.specialty,
    description: row.description,
    clinicalScope: row.clinical_scope,
    visibility: row.visibility,
    sharedWithUserIds: safeParseJson<string[]>(row.shared_with_user_ids_json, []),
    ownerUserId: row.owner_user_id,
    ownerProfessionalId: row.owner_professional_id,
    ownerName: row.owner_name,
    version: Number(row.version),
    status: row.status,
    isConfigurable: Boolean(row.is_configurable),
    requiresSignature: Boolean(row.requires_signature),
    recommendedSignatureLevel: row.recommended_signature_level,
    legalValidationStatus: row.legal_validation_status,
    legalValidationNotes: row.legal_validation_notes,
    validatedByName: row.validated_by_name,
    validatedAt: row.validated_at,
    headerHtml: row.header_html,
    bodyHtml: row.body_html,
    footerHtml: row.footer_html,
    pageConfig: {
      ...DEFAULT_DOCUMENT_PAGE_CONFIG,
      ...safeParseJson<Partial<DocumentPageConfig>>(row.page_config_json, {}),
    },
    lastAutosavedAt: row.last_autosaved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toSignatureDto(row: SignatureRow): DocumentSignatureDTO {
  return {
    id: row.id,
    issuedDocumentId: row.issued_document_id,
    signatureLevel: row.signature_level,
    signerUserId: row.signer_user_id,
    signerName: row.signer_name,
    signerRole: row.signer_role,
    signerCouncil: row.signer_council,
    intentConfirmed: Boolean(row.intent_confirmed),
    intentStatement: row.intent_statement,
    reauthMethod: row.reauth_method,
    providerName: row.provider_name,
    providerReference: row.provider_reference,
    providerStatus: row.provider_status,
    certificateSubject: row.certificate_subject,
    certificateSerial: row.certificate_serial,
    documentHashSha256: row.document_hash_sha256,
    pdfHashSha256: row.pdf_hash_sha256,
    signatureSealHmac: row.signature_seal_hmac,
    verificationCode: row.verification_code,
    signedAt: row.signed_at,
  };
}

function toIssuedDto(row: IssuedDocumentRow, signatures: DocumentSignatureDTO[]): IssuedDocumentDTO {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    templateId: row.template_id,
    templateName: row.template_name,
    templateVersion: Number(row.template_version),
    category: row.category,
    specialty: row.specialty,
    clinicalScope: row.clinical_scope,
    patientId: row.patient_id,
    patientName: row.patient_name,
    professionalId: row.professional_id,
    professionalName: row.professional_name,
    appointmentId: row.appointment_id,
    clinicalRecordId: row.clinical_record_id,
    title: row.title,
    status: row.status,
    renderedHtml: row.rendered_html,
    renderedText: row.rendered_text,
    pageConfig: {
      ...DEFAULT_DOCUMENT_PAGE_CONFIG,
      ...safeParseJson<Partial<DocumentPageConfig>>(row.page_config_json, {}),
    },
    resolvedVariables: safeParseJson<Record<string, string>>(row.resolved_variables_json, {}),
    clinicalReviewConfirmed: Boolean(row.clinical_review_confirmed),
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedByName: row.reviewed_by_name,
    reviewedAt: row.reviewed_at,
    documentHashSha256: row.document_hash_sha256,
    pdfHashSha256: row.pdf_hash_sha256,
    verificationCode: row.verification_code,
    hasPdfArchive: Boolean(row.pdf_storage_key),
    portalDocumentId: row.portal_document_id,
    releasedToPatient: Boolean(row.released_to_patient),
    releasedAt: row.released_at,
    issuedByUserId: row.issued_by_user_id,
    issuedByName: row.issued_by_name,
    issuedByRole: row.issued_by_role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    signatures,
  };
}

function canReadTemplate(
  tpl: DocumentTemplateDTO,
  auth: NonNullable<AuthedRequest['auth']>
): boolean {
  if (auth.activeRole === UserRole.RECEPTION) {
    return (
      tpl.clinicalScope === DocumentClinicalScope.ADMINISTRATIVE &&
      tpl.status === DocumentTemplateStatus.PUBLISHED &&
      (tpl.visibility === DocumentTemplateVisibility.CLINIC ||
        tpl.visibility === DocumentTemplateVisibility.PLATFORM)
    );
  }
  if (auth.activeRole === UserRole.CLINIC_MANAGER) {
    return (
      tpl.ownerUserId === auth.userId ||
      tpl.visibility === DocumentTemplateVisibility.CLINIC ||
      tpl.visibility === DocumentTemplateVisibility.PLATFORM
    );
  }
  if (auth.activeRole === UserRole.PROFESSIONAL) {
    if (tpl.ownerUserId === auth.userId) {
      return true;
    }
    if (tpl.visibility === DocumentTemplateVisibility.TEAM) {
      if (tpl.sharedWithUserIds.includes(auth.userId)) {
        return true;
      }
      return (
        tpl.sharedWithUserIds.length === 0 &&
        isSpecialtyAccessibleToProfessional(
          tpl.specialty,
          auth.professionalSpecialty,
          auth.professionalCouncilType
        )
      );
    }
    if (
      tpl.visibility === DocumentTemplateVisibility.PLATFORM ||
      tpl.visibility === DocumentTemplateVisibility.CLINIC
    ) {
      return isSpecialtyAccessibleToProfessional(
        tpl.specialty,
        auth.professionalSpecialty,
        auth.professionalCouncilType
      );
    }
    return false;
  }
  return false;
}

function canEditTemplate(
  tpl: DocumentTemplateDTO,
  auth: NonNullable<AuthedRequest['auth']>
): boolean {
  if (auth.activeRole === UserRole.PROFESSIONAL) {
    if (tpl.ownerUserId === auth.userId) return true;
    if (tpl.visibility === DocumentTemplateVisibility.TEAM && tpl.sharedWithUserIds.includes(auth.userId)) {
      return true;
    }
    return false;
  }
  if (auth.activeRole === UserRole.CLINIC_MANAGER) {
    return (
      tpl.ownerUserId === auth.userId ||
      tpl.visibility === DocumentTemplateVisibility.CLINIC ||
      tpl.visibility === DocumentTemplateVisibility.PLATFORM
    );
  }
  return false;
}

function replacePlaceholders(html: string, variables: Record<string, string>): string {
  return html.replace(/\{\{([a-z0-9_.]+)\}\}/gi, (match, key: string) => {
    const k = `{{${key.toLowerCase()}}}`;
    if (k in variables) {
      return escapeHtml(variables[k]);
    }
    return match;
  });
}

function createVerificationCode(): string {
  return `CC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function createDocumentLibraryRouter(
  db: AppDatabase,
  storage: PrivateFileStorage,
  options: DocumentLibraryRouterOptions = {}
): Router {
  const router = Router();
  const documentAiService: DocumentAiService =
    options.documentAiService ?? new GeminiDocumentAiService();
  const qualifiedProvider: QualifiedSignatureProviderAdapter =
    options.qualifiedSignatureProvider ?? new UnconfiguredQualifiedSignatureProvider();
  const signingSecret =
    options.signingSecret || process.env.AUTH_SECRET || 'conectaclin-part4-signature-seal-key';

  router.use(authenticateSession(db));

  async function loadClinicBranding(tenantId: string) {
    const clinic = await db.queryOne<{
      fantasy_name: string;
      corporate_name: string;
      cnpj: string;
      address: string;
      phone: string;
      email: string;
      logo_url: string | null;
    }>(
      'SELECT fantasy_name, corporate_name, cnpj, address, phone, email, logo_url FROM clinics WHERE id = ?',
      [tenantId]
    );
    return {
      fantasyName: clinic?.fantasy_name || 'GestorClin',
      corporateName: clinic?.corporate_name || clinic?.fantasy_name || 'GestorClin',
      cnpj: clinic?.cnpj || '',
      address: clinic?.address || '',
      phone: clinic?.phone || '',
      email: clinic?.email || '',
      logoUrl: clinic?.logo_url || null,
    };
  }

  async function loadSignaturesMap(tenantId: string, issuedIds: string[]) {
    const map = new Map<string, DocumentSignatureDTO[]>();
    if (issuedIds.length === 0) return map;
    const placeholders = issuedIds.map(() => '?').join(', ');
    const rows = await db.queryAll<SignatureRow>(
      `SELECT * FROM document_signatures WHERE tenant_id = ? AND issued_document_id IN (${placeholders}) ORDER BY signed_at ASC`,
      [tenantId, ...issuedIds]
    );
    for (const r of rows) {
      const list = map.get(r.issued_document_id) || [];
      list.push(toSignatureDto(r));
      map.set(r.issued_document_id, list);
    }
    return map;
  }

  async function loadIssuedRow(tenantId: string, issuedId: string): Promise<IssuedDocumentRow | undefined> {
    return db.queryOne<IssuedDocumentRow>(
      `SELECT idoc.*, p.full_name AS patient_name, pr.full_name AS professional_name
       FROM issued_documents idoc
       JOIN patients p ON p.id = idoc.patient_id
       LEFT JOIN professionals pr ON pr.id = idoc.professional_id
       WHERE idoc.id = ? AND idoc.tenant_id = ?`,
      [issuedId, tenantId]
    );
  }

  async function canAccessClinicalRecordForDoc(
    tenantId: string,
    auth: NonNullable<AuthedRequest['auth']>,
    recordId: string
  ): Promise<{
    allowed: boolean;
    reason?: string;
    record?: {
      id: string;
      patient_id: string;
      professional_id: string;
      appointment_id: string | null;
      specialty_name: string;
      chief_complaint: string | null;
      assessment: string | null;
      conduct_plan: string | null;
    };
  }> {
    if (auth.activeRole !== UserRole.PROFESSIONAL || !auth.professionalId) {
      return {
        allowed: false,
        reason: 'Dados de prontuário clínico são restritos a profissionais de saúde autorizados.',
      };
    }

    const scheduleCheck = await checkProfessionalScheduleAccess(db, auth.userId, tenantId);
    if (!scheduleCheck.allowed) {
      return { allowed: false, reason: scheduleCheck.reason };
    }

    const record = await db.queryOne<{
      id: string;
      patient_id: string;
      professional_id: string;
      appointment_id: string | null;
      specialty_name: string;
      chief_complaint: string | null;
      assessment: string | null;
      conduct_plan: string | null;
    }>(
      `SELECT id, patient_id, professional_id, appointment_id, specialty_name, chief_complaint, assessment, conduct_plan
       FROM clinical_records WHERE id = ? AND tenant_id = ?`,
      [recordId, tenantId]
    );

    if (!record) return { allowed: false, reason: 'Prontuário clínico não encontrado.' };

    if (record.professional_id === auth.professionalId) {
      return { allowed: true, record };
    }

    const nowIso = new Date().toISOString();
    const share = await db.queryOne<{ id: string }>(
      `SELECT id FROM clinical_shares
       WHERE tenant_id = ?
         AND patient_id = ?
         AND source_professional_id = ?
         AND target_professional_id = ?
         AND status = 'ACTIVE'
         AND valid_until > ?
       LIMIT 1`,
      [tenantId, record.patient_id, record.professional_id, auth.professionalId, nowIso]
    );

    if (!share) {
      return {
        allowed: false,
        reason: 'Sem autorização ou compartilhamento clínico ativo para ler dados deste prontuário.',
      };
    }

    return { allowed: true, record };
  }

  // -----------------------------------------------------------------------
  // 1. CONTEXTO INICIAL DA BIBLIOTECA, PACIENTES AUTORIZADOS E CAMPOS
  // -----------------------------------------------------------------------
  router.get(
    '/context',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      await ensureStandardDocumentTemplatesForTenant(db, tenantId);

      const clinic = await loadClinicBranding(tenantId);
      const nowIso = new Date().toISOString();

      let patients: Array<{
        id: string;
        fullName: string;
        socialName: string | null;
        cpfMasked: string | null;
        birthDate: string;
        phone: string;
      }> = [];

      if (auth.activeRole === UserRole.PROFESSIONAL && auth.professionalId) {
        patients = await db.queryAll(
          `SELECT DISTINCT p.id, p.full_name AS "fullName", p.social_name AS "socialName",
                  p.cpf_masked AS "cpfMasked", p.birth_date AS "birthDate", p.phone
           FROM patients p
           WHERE p.tenant_id = ? AND p.merged_into_patient_id IS NULL
             AND (
               EXISTS (SELECT 1 FROM appointments a WHERE a.tenant_id = p.tenant_id AND a.patient_id = p.id AND a.professional_id = ?)
               OR EXISTS (SELECT 1 FROM clinical_records cr WHERE cr.tenant_id = p.tenant_id AND cr.patient_id = p.id AND cr.professional_id = ?)
               OR EXISTS (SELECT 1 FROM clinical_shares cs WHERE cs.tenant_id = p.tenant_id AND cs.patient_id = p.id AND cs.target_professional_id = ? AND cs.status = 'ACTIVE' AND cs.valid_until > ?)
             )
           ORDER BY p.full_name ASC`,
          [tenantId, auth.professionalId, auth.professionalId, auth.professionalId, nowIso]
        );
      } else {
        patients = await db.queryAll(
          `SELECT id, full_name AS "fullName", social_name AS "socialName",
                  cpf_masked AS "cpfMasked", birth_date AS "birthDate", phone
           FROM patients
           WHERE tenant_id = ? AND merged_into_patient_id IS NULL
           ORDER BY full_name ASC`,
          [tenantId]
        );
      }

      const appointments =
        auth.activeRole === UserRole.PROFESSIONAL && auth.professionalId
          ? await db.queryAll(
              `SELECT a.id, a.patient_id AS "patientId", a.start_at_utc AS "startAtUtc",
                      a.status, s.name AS "serviceName", cr.id AS "clinicalRecordId"
               FROM appointments a
               JOIN services s ON s.id = a.service_id
               LEFT JOIN clinical_records cr ON cr.appointment_id = a.id AND cr.professional_id = a.professional_id
               WHERE a.tenant_id = ? AND a.professional_id = ? AND a.status != 'CANCELLED'
               ORDER BY a.start_at_utc DESC LIMIT 60`,
              [tenantId, auth.professionalId]
            )
          : await db.queryAll(
              `SELECT a.id, a.patient_id AS "patientId", a.start_at_utc AS "startAtUtc",
                      a.status, s.name AS "serviceName", NULL AS "clinicalRecordId"
               FROM appointments a
               JOIN services s ON s.id = a.service_id
               WHERE a.tenant_id = ? AND a.status != 'CANCELLED'
               ORDER BY a.start_at_utc DESC LIMIT 60`,
              [tenantId]
            );

      const teamProfessionals = await db.queryAll(
        `SELECT u.id AS "userId", u.name, pr.id AS "professionalId", pr.specialty,
                pr.council_type AS "councilType", pr.council_number AS "councilNumber", pr.council_uf AS "councilUf"
         FROM professionals pr
         JOIN users u ON u.id = pr.user_id
         WHERE pr.tenant_id = ? AND pr.active = 1
         ORDER BY u.name ASC`,
        [tenantId]
      );

      const specialties = await db.queryAll<{ name: string }>(
        'SELECT name FROM specialties WHERE tenant_id = ? AND active = 1 ORDER BY name ASC',
        [tenantId]
      );

      res.json({
        clinic,
        patients,
        appointments,
        teamProfessionals,
        specialties: specialties.map((s) => s.name),
        professionalSpecialty: auth.professionalSpecialty ?? null,
        professionalCouncilType: auth.professionalCouncilType ?? null,
        dynamicFields: DOCUMENT_DYNAMIC_FIELDS,
        qualifiedSignatureProvider: {
          configured: qualifiedProvider.configured,
          providerName: qualifiedProvider.providerName,
        },
        aiConfigured: Boolean(process.env.GEMINI_API_KEY || options.documentAiService),
      });
    })
  );

  // -----------------------------------------------------------------------
  // 1B. CATÁLOGO DE CIDs (CID-10 & CID-11)
  // -----------------------------------------------------------------------
  router.get(
    '/cids',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (auth.activeRole === UserRole.RECEPTION) {
        return res.status(403).json({
          error: 'O catálogo de códigos CID é restrito a profissionais de saúde e gestores clínicos.',
          code: 'CID_CATALOG_FORBIDDEN',
        });
      }

      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
      const chapter = typeof req.query.chapter === 'string' ? req.query.chapter.slice(0, 10) : '';
      const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.slice(0, 80) : '';
      const versionRaw = typeof req.query.version === 'string' ? req.query.version.toUpperCase() : 'ALL';
      const version: 'ALL' | 'CID-10' | 'CID-11' =
        versionRaw === 'CID-10' || versionRaw === 'CID-11' ? versionRaw : 'ALL';

      const result = searchCidCatalog({ q, chapter, specialty, version });
      res.json({
        ...result,
        professionalSpecialty: auth.professionalSpecialty ?? null,
        professionalCouncilType: auth.professionalCouncilType ?? null,
      });
    })
  );

  // -----------------------------------------------------------------------
  // 2. BIBLIOTECA DE MODELOS (PADRONIZADA E PERSONALIZADA)
  // -----------------------------------------------------------------------
  router.get(
    '/templates',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      await ensureStandardDocumentTemplatesForTenant(db, tenantId);

      const libraryType = typeof req.query.libraryType === 'string' ? req.query.libraryType.toUpperCase() : '';
      const category = typeof req.query.category === 'string' ? req.query.category.toUpperCase() : '';
      const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

      const conditions: string[] = ['tenant_id = ?'];
      const params: SqlParam[] = [tenantId];
      if (libraryType === 'STANDARD' || libraryType === 'CUSTOM') {
        conditions.push('library_type = ?');
        params.push(libraryType);
      }
      if (category) {
        conditions.push('category = ?');
        params.push(category);
      }
      if (specialty) {
        conditions.push('LOWER(specialty) = LOWER(?)');
        params.push(specialty);
      }
      if (status) {
        conditions.push('status = ?');
        params.push(status);
      }
      if (search) {
        conditions.push('(LOWER(name) LIKE ? OR LOWER(COALESCE(description, \'\')) LIKE ?)');
        params.push(`%${search}%`, `%${search}%`);
      }

      const rows = await db.queryAll<TemplateRow>(
        `SELECT * FROM document_templates WHERE ${conditions.join(' AND ')} ORDER BY library_type ASC, updated_at DESC`,
        params
      );

      const visibleTemplates = rows.map(toTemplateDto).filter((tpl) => canReadTemplate(tpl, auth));
      res.json({ templates: visibleTemplates });
    })
  );

  router.get(
    '/templates/:templateId',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const row = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, auth.tenantId!]
      );
      if (!row) return res.status(404).json({ error: 'Modelo de documento não encontrado.' });

      const dto = toTemplateDto(row);
      if (!canReadTemplate(dto, auth)) {
        return res.status(403).json({
          error: 'Sem permissão para visualizar este modelo.',
          code: 'TEMPLATE_ACCESS_DENIED',
        });
      }

      const versionRows = await db.queryAll<{
        id: string;
        template_id: string;
        version: number;
        change_type: DocumentTemplateVersionDTO['changeType'];
        changed_by_user_id: string;
        changed_by_name: string;
        change_summary: string | null;
        snapshot_json: string;
        created_at: string;
      }>(
        'SELECT * FROM document_template_versions WHERE template_id = ? AND tenant_id = ? ORDER BY version DESC, created_at DESC LIMIT 40',
        [dto.id, auth.tenantId!]
      );

      const versions: DocumentTemplateVersionDTO[] = versionRows.map((v) => ({
        id: v.id,
        templateId: v.template_id,
        version: Number(v.version),
        changeType: v.change_type,
        changedByUserId: v.changed_by_user_id,
        changedByName: v.changed_by_name,
        changeSummary: v.change_summary,
        snapshot: safeParseJson(v.snapshot_json, {
          name: dto.name,
          category: dto.category,
          specialty: dto.specialty,
          description: dto.description,
          headerHtml: dto.headerHtml,
          bodyHtml: dto.bodyHtml,
          footerHtml: dto.footerHtml,
          pageConfig: dto.pageConfig,
        }),
        createdAt: v.created_at,
      }));

      res.json({ template: dto, versions });
    })
  );

  router.post(
    '/templates',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createDocumentTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados inválidos para criação de modelo.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      if (d.visibility === DocumentTemplateVisibility.PLATFORM) {
        return res.status(403).json({
          error: 'Modelos personalizados não podem ser publicados diretamente como padronizados globais da plataforma.',
        });
      }
      if (auth.activeRole === UserRole.CLINIC_MANAGER && d.visibility !== DocumentTemplateVisibility.CLINIC) {
        return res.status(403).json({
          error: 'O gestor cria modelos institucionais da clínica; modelos privados/equipe pertencem aos profissionais.',
        });
      }

      const pageConfig: DocumentPageConfig = {
        ...DEFAULT_DOCUMENT_PAGE_CONFIG,
        ...(d.pageConfig || {}),
      };
      const id = `doc-tpl-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const headerHtml = sanitizeRichHtml(d.headerHtml || '');
      const bodyHtml = sanitizeRichHtml(d.bodyHtml);
      const footerHtml = sanitizeRichHtml(d.footerHtml || '');
      const clinicalScope =
        d.category === DocumentTemplateCategory.ADMINISTRATIVO
          ? DocumentClinicalScope.ADMINISTRATIVE
          : d.clinicalScope;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO document_templates (
             id, tenant_id, library_type, name, category, specialty, description, clinical_scope,
             visibility, shared_with_user_ids_json, owner_user_id, owner_professional_id, owner_name,
             version, status, is_configurable, requires_signature, recommended_signature_level,
             legal_validation_status, legal_validation_notes, header_html, body_html, footer_html,
             page_config_json, last_autosaved_at, created_at, updated_at
           ) VALUES (?, ?, 'CUSTOM', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'DRAFT', 1, ?, ?, 'PENDING_VALIDATION', ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            id,
            tenantId,
            d.name.trim(),
            d.category,
            d.specialty.trim(),
            d.description?.trim() || null,
            clinicalScope,
            d.visibility,
            JSON.stringify(d.sharedWithUserIds || []),
            auth.userId,
            auth.professionalId ?? null,
            auth.name,
            d.requiresSignature ? 1 : 0,
            d.recommendedSignatureLevel,
            'Modelo personalizado em rascunho; revise conteúdo clínico e exigências do conselho antes de publicar.',
            headerHtml,
            bodyHtml,
            footerHtml,
            JSON.stringify(pageConfig),
            nowIso,
            nowIso,
          ]
        );

        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, 1, 'CREATED', ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            id,
            auth.userId,
            auth.name,
            'Criação inicial do modelo personalizado.',
            JSON.stringify({
              name: d.name.trim(),
              category: d.category,
              specialty: d.specialty.trim(),
              description: d.description?.trim() || null,
              headerHtml,
              bodyHtml,
              footerHtml,
              pageConfig,
            }),
            nowIso,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'DOCUMENT_TEMPLATE_CREATED',
          resourceType: 'DOCUMENT_TEMPLATE',
          resourceId: id,
          outcome: 'ALLOWED',
          details: { category: d.category, specialty: d.specialty, visibility: d.visibility },
        });
      });

      const created = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [id]);
      res.status(201).json({ template: toTemplateDto(created!) });
    })
  );

  router.put(
    '/templates/:templateId',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const currentRow = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!currentRow) return res.status(404).json({ error: 'Modelo não encontrado.' });

      const currentDto = toTemplateDto(currentRow);
      if (!canEditTemplate(currentDto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para editar este modelo.' });
      }
      if (!currentDto.isConfigurable) {
        return res.status(403).json({ error: 'Este modelo padronizado está bloqueado para edição direta.' });
      }

      const parsed = updateDocumentTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados inválidos.', details: parsed.error.flatten().fieldErrors });
      }

      const d = parsed.data;
      const isAutosave = Boolean(d.isAutosave);
      const nextName = d.name !== undefined ? d.name.trim() : currentDto.name;
      const nextCategory = d.category ?? currentDto.category;
      const nextSpecialty = d.specialty !== undefined ? d.specialty.trim() : currentDto.specialty;
      const nextDescription = d.description !== undefined ? (d.description?.trim() || null) : currentDto.description;
      const nextVisibility =
        d.visibility && d.visibility !== DocumentTemplateVisibility.PLATFORM
          ? d.visibility
          : currentDto.visibility;
      const nextShared = d.sharedWithUserIds ?? currentDto.sharedWithUserIds;
      const nextHeader = d.headerHtml !== undefined ? sanitizeRichHtml(d.headerHtml) : currentDto.headerHtml;
      const nextBody = d.bodyHtml !== undefined ? sanitizeRichHtml(d.bodyHtml) : currentDto.bodyHtml;
      const nextFooter = d.footerHtml !== undefined ? sanitizeRichHtml(d.footerHtml) : currentDto.footerHtml;
      const nextPageConfig: DocumentPageConfig = d.pageConfig
        ? { ...currentDto.pageConfig, ...d.pageConfig }
        : currentDto.pageConfig;
      const nextClinicalScope =
        nextCategory === DocumentTemplateCategory.ADMINISTRATIVO
          ? DocumentClinicalScope.ADMINISTRATIVE
          : d.clinicalScope ?? currentDto.clinicalScope;
      const nextRequiresSignature = d.requiresSignature ?? currentDto.requiresSignature;
      const nextRecommendedSig = d.recommendedSignatureLevel ?? currentDto.recommendedSignatureLevel;
      const nextVersion = isAutosave ? currentDto.version : currentDto.version + 1;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE document_templates
           SET name = ?, category = ?, specialty = ?, description = ?, clinical_scope = ?,
               visibility = ?, shared_with_user_ids_json = ?, requires_signature = ?,
               recommended_signature_level = ?, header_html = ?, body_html = ?, footer_html = ?,
               page_config_json = ?, version = ?, last_autosaved_at = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            nextName,
            nextCategory,
            nextSpecialty,
            nextDescription,
            nextClinicalScope,
            nextVisibility,
            JSON.stringify(nextShared),
            nextRequiresSignature ? 1 : 0,
            nextRecommendedSig,
            nextHeader,
            nextBody,
            nextFooter,
            JSON.stringify(nextPageConfig),
            nextVersion,
            isAutosave ? nowIso : currentDto.lastAutosavedAt,
            nowIso,
            currentDto.id,
            tenantId,
          ]
        );

        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            currentDto.id,
            nextVersion,
            isAutosave ? 'AUTOSAVE' : 'UPDATED',
            auth.userId,
            auth.name,
            d.changeSummary || (isAutosave ? 'Salvamento automático do editor' : 'Atualização manual do modelo'),
            JSON.stringify({
              name: nextName,
              category: nextCategory,
              specialty: nextSpecialty,
              description: nextDescription,
              headerHtml: nextHeader,
              bodyHtml: nextBody,
              footerHtml: nextFooter,
              pageConfig: nextPageConfig,
            }),
            nowIso,
          ]
        );
      });

      const updated = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [currentDto.id]);
      res.json({ template: toTemplateDto(updated!) });
    })
  );

  router.post(
    '/templates/:templateId/clone',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const sourceRow = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!sourceRow) return res.status(404).json({ error: 'Modelo de origem não encontrado.' });

      const sourceDto = toTemplateDto(sourceRow);
      if (!canReadTemplate(sourceDto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para clonar este modelo.' });
      }

      const id = `doc-tpl-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const visibility =
        auth.activeRole === UserRole.CLINIC_MANAGER
          ? DocumentTemplateVisibility.CLINIC
          : DocumentTemplateVisibility.PRIVATE;
      const clonedName =
        typeof req.body?.name === 'string' && req.body.name.trim().length >= 3
          ? req.body.name.trim()
          : `${sourceDto.name} (Personalizado)`;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO document_templates (
             id, tenant_id, library_type, name, category, specialty, description, clinical_scope,
             visibility, shared_with_user_ids_json, owner_user_id, owner_professional_id, owner_name,
             version, status, is_configurable, requires_signature, recommended_signature_level,
             legal_validation_status, legal_validation_notes, header_html, body_html, footer_html,
             page_config_json, last_autosaved_at, created_at, updated_at
           ) VALUES (?, ?, 'CUSTOM', ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, 1, 'DRAFT', 1, ?, ?, 'PENDING_VALIDATION', ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            id,
            tenantId,
            clonedName,
            sourceDto.category,
            sourceDto.specialty,
            sourceDto.description,
            sourceDto.clinicalScope,
            visibility,
            auth.userId,
            auth.professionalId ?? null,
            auth.name,
            sourceDto.requiresSignature ? 1 : 0,
            sourceDto.recommendedSignatureLevel,
            `Copiado a partir de "${sourceDto.name}" v${sourceDto.version}. Revise antes de publicar.`,
            sourceDto.headerHtml,
            sourceDto.bodyHtml,
            sourceDto.footerHtml,
            JSON.stringify(sourceDto.pageConfig),
            nowIso,
            nowIso,
          ]
        );

        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, 1, 'CREATED', ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            id,
            auth.userId,
            auth.name,
            `Cópia personalizável criada a partir de ${sourceDto.name}.`,
            JSON.stringify({
              name: clonedName,
              category: sourceDto.category,
              specialty: sourceDto.specialty,
              description: sourceDto.description,
              headerHtml: sourceDto.headerHtml,
              bodyHtml: sourceDto.bodyHtml,
              footerHtml: sourceDto.footerHtml,
              pageConfig: sourceDto.pageConfig,
            }),
            nowIso,
          ]
        );
      });

      const created = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [id]);
      res.status(201).json({ template: toTemplateDto(created!) });
    })
  );

  router.post(
    '/templates/:templateId/publish',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Modelo não encontrado.' });
      const dto = toTemplateDto(row);
      if (!canEditTemplate(dto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para publicar este modelo.' });
      }

      const nowIso = new Date().toISOString();
      const nextVersion = dto.version + 1;
      await withTransaction(db, async (tx) => {
        await tx.execute(
          'UPDATE document_templates SET status = ?, version = ?, updated_at = ? WHERE id = ?',
          [DocumentTemplateStatus.PUBLISHED, nextVersion, nowIso, dto.id]
        );
        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            dto.id,
            nextVersion,
            auth.userId,
            auth.name,
            'Modelo publicado para uso na biblioteca.',
            JSON.stringify({
              name: dto.name,
              category: dto.category,
              specialty: dto.specialty,
              description: dto.description,
              headerHtml: dto.headerHtml,
              bodyHtml: dto.bodyHtml,
              footerHtml: dto.footerHtml,
              pageConfig: dto.pageConfig,
            }),
            nowIso,
          ]
        );
        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'DOCUMENT_TEMPLATE_PUBLISHED',
          resourceType: 'DOCUMENT_TEMPLATE',
          resourceId: dto.id,
          outcome: 'ALLOWED',
          details: { version: nextVersion },
        });
      });

      const updated = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [dto.id]);
      res.json({ template: toTemplateDto(updated!) });
    })
  );

  router.post(
    '/templates/:templateId/archive',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Modelo não encontrado.' });
      const dto = toTemplateDto(row);
      if (!canEditTemplate(dto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para arquivar este modelo.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute(
          'UPDATE document_templates SET status = ?, updated_at = ? WHERE id = ?',
          [DocumentTemplateStatus.ARCHIVED, nowIso, dto.id]
        );
        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, ?, 'ARCHIVED', ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            dto.id,
            dto.version,
            auth.userId,
            auth.name,
            'Modelo arquivado.',
            JSON.stringify({
              name: dto.name,
              category: dto.category,
              specialty: dto.specialty,
              description: dto.description,
              headerHtml: dto.headerHtml,
              bodyHtml: dto.bodyHtml,
              footerHtml: dto.footerHtml,
              pageConfig: dto.pageConfig,
            }),
            nowIso,
          ]
        );
      });

      const updated = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [dto.id]);
      res.json({ template: toTemplateDto(updated!) });
    })
  );

  router.post(
    '/templates/:templateId/restore-version/:versionId',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Modelo não encontrado.' });
      const dto = toTemplateDto(row);
      if (!canEditTemplate(dto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para restaurar versão deste modelo.' });
      }

      const ver = await db.queryOne<{ version: number; snapshot_json: string }>(
        'SELECT version, snapshot_json FROM document_template_versions WHERE id = ? AND template_id = ? AND tenant_id = ?',
        [req.params.versionId, dto.id, tenantId]
      );
      if (!ver) return res.status(404).json({ error: 'Versão não encontrada.' });

      const snap = safeParseJson<DocumentTemplateVersionDTO['snapshot'] | null>(ver.snapshot_json, null);
      if (!snap) return res.status(400).json({ error: 'Snapshot da versão inválido.' });

      const nextVersion = dto.version + 1;
      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE document_templates
           SET name = ?, category = ?, specialty = ?, description = ?, header_html = ?, body_html = ?,
               footer_html = ?, page_config_json = ?, version = ?, updated_at = ?
           WHERE id = ?`,
          [
            snap.name,
            snap.category,
            snap.specialty,
            snap.description,
            sanitizeRichHtml(snap.headerHtml),
            sanitizeRichHtml(snap.bodyHtml),
            sanitizeRichHtml(snap.footerHtml),
            JSON.stringify(snap.pageConfig),
            nextVersion,
            nowIso,
            dto.id,
          ]
        );
        await tx.execute(
          `INSERT INTO document_template_versions (
             id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
             change_summary, snapshot_json, created_at
           ) VALUES (?, ?, ?, ?, 'RESTORED', ?, ?, ?, ?, ?)`,
          [
            `doc-tpl-ver-${crypto.randomUUID().slice(0, 8)}`,
            tenantId,
            dto.id,
            nextVersion,
            auth.userId,
            auth.name,
            `Restaurada a partir da v${ver.version}`,
            ver.snapshot_json,
            nowIso,
          ]
        );
      });

      const updated = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [dto.id]);
      res.json({ template: toTemplateDto(updated!) });
    })
  );

  router.post(
    '/templates/:templateId/legal-validation',
    requirePermission(db, 'documents:templates:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = legalValidationTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de validação inválidos.' });
      }
      const row = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [req.params.templateId, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Modelo não encontrado.' });
      const dto = toTemplateDto(row);
      if (!canEditTemplate(dto, auth)) {
        return res.status(403).json({ error: 'Sem permissão para validar este modelo.' });
      }

      const nowIso = new Date().toISOString();
      await db.execute(
        `UPDATE document_templates
         SET legal_validation_status = ?, legal_validation_notes = ?, validated_by_name = ?, validated_at = ?, updated_at = ?
         WHERE id = ?`,
        [
          parsed.data.legalValidationStatus,
          parsed.data.legalValidationNotes?.trim() || null,
          auth.name,
          nowIso,
          nowIso,
          dto.id,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'DOCUMENT_TEMPLATE_VALIDATED',
        resourceType: 'DOCUMENT_TEMPLATE',
        resourceId: dto.id,
        outcome: 'ALLOWED',
        details: { legalValidationStatus: parsed.data.legalValidationStatus },
      });

      const updated = await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [dto.id]);
      res.json({ template: toTemplateDto(updated!) });
    })
  );

  // -----------------------------------------------------------------------
  // 3. PREENCHIMENTO DINÂMICO COM CONTROLE DE AUTORIZAÇÃO
  // -----------------------------------------------------------------------
  router.post(
    '/dynamic-fill',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = dynamicFillDocumentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Parâmetros inválidos para preenchimento.' });
      }

      const d = parsed.data;
      const tplRow = await db.queryOne<TemplateRow>(
        'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
        [d.templateId, tenantId]
      );
      if (!tplRow) return res.status(404).json({ error: 'Modelo não encontrado.' });
      const tpl = toTemplateDto(tplRow);

      if (!canReadTemplate(tpl, auth)) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'DOCUMENT_DYNAMIC_FILL_DENIED',
          resourceType: 'DOCUMENT_TEMPLATE',
          resourceId: tpl.id,
          outcome: 'DENIED',
        });
        return res.status(403).json({
          error: 'Sem autorização para utilizar este modelo na emissão.',
          code: 'TEMPLATE_ACCESS_DENIED',
        });
      }

      if (tpl.clinicalScope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({
          error: 'Apenas profissionais de saúde habilitados podem preencher e emitir documentos clínicos.',
          code: 'CLINICAL_DOCUMENT_FORBIDDEN',
        });
      }

      const patient = await db.queryOne<{
        id: string;
        full_name: string;
        social_name: string | null;
        cpf_masked: string | null;
        birth_date: string;
        phone: string;
      }>(
        'SELECT id, full_name, social_name, cpf_masked, birth_date, phone FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [d.patientId, tenantId]
      );
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      // Se profissional, verifica vínculo ou compartilhamento válido para o paciente
      if (auth.activeRole === UserRole.PROFESSIONAL && auth.professionalId) {
        const nowIso = new Date().toISOString();
        const patAuth = await db.queryOne<{ id: string }>(
          `SELECT id FROM appointments WHERE tenant_id = ? AND patient_id = ? AND professional_id = ?
           UNION
           SELECT id FROM clinical_records WHERE tenant_id = ? AND patient_id = ? AND professional_id = ?
           UNION
           SELECT id FROM clinical_shares WHERE tenant_id = ? AND patient_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?
           LIMIT 1`,
          [
            tenantId,
            patient.id,
            auth.professionalId,
            tenantId,
            patient.id,
            auth.professionalId,
            tenantId,
            patient.id,
            auth.professionalId,
            nowIso,
          ]
        );
        if (!patAuth) {
          return res.status(403).json({
            error: 'Profissional sem vínculo assistencial ou compartilhamento autorizado com este paciente.',
            code: 'PATIENT_ACCESS_DENIED',
          });
        }
      }

      const clinic = await loadClinicBranding(tenantId);

      let profInfo = {
        full_name: auth.name,
        specialty: tpl.specialty,
        council_type: 'Clínica',
        council_number: '',
        council_uf: '',
      };

      let apptStartAt: string | null = null;
      if (d.appointmentId) {
        const appt = await db.queryOne<{
          id: string;
          patient_id: string;
          professional_id: string;
          start_at_utc: string;
        }>(
          'SELECT id, patient_id, professional_id, start_at_utc FROM appointments WHERE id = ? AND tenant_id = ?',
          [d.appointmentId, tenantId]
        );
        if (!appt || appt.patient_id !== patient.id) {
          return res.status(404).json({ error: 'Atendimento não encontrado para o paciente selecionado.' });
        }
        apptStartAt = appt.start_at_utc;
        const apptProf = await db.queryOne<typeof profInfo>(
          'SELECT full_name, specialty, council_type, council_number, council_uf FROM professionals WHERE id = ?',
          [appt.professional_id]
        );
        if (apptProf) profInfo = apptProf;
      } else if (auth.professionalId) {
        const selfProf = await db.queryOne<typeof profInfo>(
          'SELECT full_name, specialty, council_type, council_number, council_uf FROM professionals WHERE id = ?',
          [auth.professionalId]
        );
        if (selfProf) profInfo = selfProf;
      }

      let clinicalFields: Record<string, string> = {
        '{{atendimento.queixa_principal}}': '[Dado clínico disponível somente com prontuário autorizado vinculado]',
        '{{atendimento.avaliacao}}': '[Dado clínico disponível somente com prontuário autorizado vinculado]',
        '{{atendimento.conduta}}': '[Dado clínico disponível somente com prontuário autorizado vinculado]',
      };

      if (d.clinicalRecordId) {
        const recAccess = await canAccessClinicalRecordForDoc(tenantId, auth, d.clinicalRecordId);
        if (!recAccess.allowed || !recAccess.record) {
          await recordAudit(db, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'DOCUMENT_CLINICAL_DATA_FILL_DENIED',
            resourceType: 'CLINICAL_RECORD',
            resourceId: d.clinicalRecordId,
            outcome: 'DENIED',
          });
          return res.status(403).json({
            error: recAccess.reason || 'Sem autorização para ler os dados clínicos informados.',
            code: 'CLINICAL_DATA_UNAUTHORIZED',
          });
        }
        if (recAccess.record.patient_id !== patient.id) {
          return res.status(400).json({ error: 'O prontuário informado pertence a outro paciente.' });
        }
        clinicalFields = {
          '{{atendimento.queixa_principal}}': recAccess.record.chief_complaint || 'Não registrada.',
          '{{atendimento.avaliacao}}': recAccess.record.assessment || 'Não registrada.',
          '{{atendimento.conduta}}': recAccess.record.conduct_plan || 'Não registrada.',
        };
      }

      const nowIso = new Date().toISOString();
      const variables: Record<string, string> = {
        '{{paciente.nome}}': patient.full_name,
        '{{paciente.nome_social}}': patient.social_name || patient.full_name,
        '{{paciente.cpf}}': patient.cpf_masked || 'Não informado',
        '{{paciente.nascimento}}': formatDateBR(patient.birth_date),
        '{{paciente.telefone}}': patient.phone,
        '{{profissional.nome}}': profInfo.full_name,
        '{{profissional.especialidade}}': profInfo.specialty,
        '{{profissional.conselho}}': profInfo.council_type,
        '{{profissional.registro}}': profInfo.council_number
          ? `${profInfo.council_number}/${profInfo.council_uf}`
          : 'Administrativo',
        '{{clinica.nome}}': clinic.fantasyName,
        '{{clinica.cnpj}}': clinic.cnpj,
        '{{clinica.endereco}}': clinic.address,
        '{{clinica.telefone}}': clinic.phone,
        '{{atendimento.data}}': apptStartAt ? formatDateBR(apptStartAt) : formatDateBR(nowIso),
        '{{atendimento.horario}}': apptStartAt ? formatTimeBR(apptStartAt) : formatTimeBR(nowIso),
        ...clinicalFields,
        '{{documento.data_atual}}': formatDateBR(nowIso),
        '{{documento.codigo_verificacao}}': 'Será gerado na conclusão',
        ...(d.customVariables || {}),
      };

      const renderedBody = replacePlaceholders(tpl.bodyHtml, variables);
      const renderedHeader = replacePlaceholders(tpl.headerHtml, variables);
      const renderedFooter = replacePlaceholders(tpl.footerHtml, variables);

      res.json({
        template: tpl,
        title: `${tpl.name} — ${patient.full_name}`,
        renderedHeader,
        renderedHtml: renderedBody,
        renderedFooter,
        resolvedVariables: variables,
      });
    })
  );

  // -----------------------------------------------------------------------
  // 4. IA DOCUMENTAL (SUGESTÃO, ORGANIZAÇÃO, CLAREZA E CAMPOS AUSENTES)
  // -----------------------------------------------------------------------
  router.post(
    '/ai/assist',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = documentAiAssistSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Parâmetros inválidos para assistência de IA.' });
      }
      const d = parsed.data;
      const category = d.category || DocumentTemplateCategory.ORIENTACAO;
      if (
        auth.activeRole === UserRole.RECEPTION &&
        category !== DocumentTemplateCategory.ADMINISTRATIVO
      ) {
        return res.status(403).json({
          error: 'A recepção pode solicitar apoio documental apenas para documentos administrativos.',
        });
      }

      const authorizedContext: Record<string, string> = {};
      const clinic = await loadClinicBranding(tenantId);
      authorizedContext['Clínica'] = `${clinic.fantasyName} (${clinic.cnpj})`;
      authorizedContext['Responsável'] = auth.name;

      if (d.patientId) {
        const patient = await db.queryOne<{
          id: string;
          full_name: string;
          birth_date: string;
          cpf_masked: string | null;
        }>('SELECT id, full_name, birth_date, cpf_masked FROM patients WHERE id = ? AND tenant_id = ?', [
          d.patientId,
          tenantId,
        ]);
        if (patient) {
          authorizedContext['Paciente'] = `${patient.full_name} (Nasc.: ${formatDateBR(patient.birth_date)}, CPF: ${patient.cpf_masked || 'não informado'})`;
        }
      }

      if (d.clinicalRecordId) {
        const recAccess = await canAccessClinicalRecordForDoc(tenantId, auth, d.clinicalRecordId);
        if (!recAccess.allowed || !recAccess.record) {
          return res.status(403).json({
            error: recAccess.reason || 'Sem autorização para enviar dados clínicos à IA documental.',
          });
        }
        if (recAccess.record.chief_complaint) {
          authorizedContext['Queixa principal registrada'] = recAccess.record.chief_complaint;
        }
        if (recAccess.record.assessment) {
          authorizedContext['Avaliação clínica autorizada'] = recAccess.record.assessment;
        }
        if (recAccess.record.conduct_plan) {
          authorizedContext['Conduta / plano autorizado'] = recAccess.record.conduct_plan;
        }
      }

      try {
        const result = await documentAiService.assist({
          action: d.action,
          category,
          specialty: d.specialty || 'Geral',
          currentHtml: d.currentHtml,
          dictatedOrNotesText: d.dictatedOrNotesText,
          objective: d.objective,
          authorizedContext,
        });

        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'DOCUMENT_AI_ASSISTED',
          resourceType: 'DOCUMENT_AI',
          resourceId: d.templateId || d.clinicalRecordId || 'draft',
          outcome: 'ALLOWED',
          details: { action: d.action, category, model: result.model },
        });

        res.json({ result });
      } catch (err: unknown) {
        if (err instanceof DocumentAiError) {
          return res.status(err.statusCode).json({ error: err.message, code: err.code });
        }
        throw err;
      }
    })
  );

  // -----------------------------------------------------------------------
  // 5. EMISSÃO, GERAÇÃO DE PDF, ASSINATURA, INTEGRIDADE E LIBERAÇÃO
  // -----------------------------------------------------------------------
  router.get(
    '/issued',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const patientIdFilter = typeof req.query.patientId === 'string' ? req.query.patientId : '';

      const conditions: string[] = ['idoc.tenant_id = ?'];
      const params: SqlParam[] = [tenantId];

      if (patientIdFilter) {
        conditions.push('idoc.patient_id = ?');
        params.push(patientIdFilter);
      }

      if (auth.activeRole === UserRole.RECEPTION || auth.activeRole === UserRole.CLINIC_MANAGER) {
        conditions.push(`idoc.clinical_scope = 'ADMINISTRATIVE'`);
      } else if (auth.activeRole === UserRole.PROFESSIONAL && auth.professionalId) {
        const nowIso = new Date().toISOString();
        conditions.push(
          `(idoc.clinical_scope = 'ADMINISTRATIVE'
            OR idoc.professional_id = ?
            OR idoc.issued_by_user_id = ?
            OR EXISTS (
              SELECT 1 FROM clinical_shares cs
              WHERE cs.tenant_id = idoc.tenant_id
                AND cs.patient_id = idoc.patient_id
                AND cs.target_professional_id = ?
                AND cs.status = 'ACTIVE'
                AND cs.valid_until > ?
            ))`
        );
        params.push(auth.professionalId, auth.userId, auth.professionalId, nowIso);
      }

      const rows = await db.queryAll<IssuedDocumentRow>(
        `SELECT idoc.*, p.full_name AS patient_name, pr.full_name AS professional_name
         FROM issued_documents idoc
         JOIN patients p ON p.id = idoc.patient_id
         LEFT JOIN professionals pr ON pr.id = idoc.professional_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY idoc.created_at DESC
         LIMIT 100`,
        params
      );

      const sigMap = await loadSignaturesMap(
        tenantId,
        rows.map((r) => r.id)
      );

      res.json({
        documents: rows.map((r) => toIssuedDto(r, sigMap.get(r.id) || [])),
      });
    })
  );

  router.get(
    '/issued/:issuedId',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (
        row.clinical_scope === DocumentClinicalScope.CLINICAL &&
        auth.activeRole !== UserRole.PROFESSIONAL
      ) {
        return res.status(403).json({
          error: 'Documentos clínicos são protegidos por sigilo profissional.',
          code: 'CLINICAL_DOCUMENT_FORBIDDEN',
        });
      }

      if (
        auth.activeRole === UserRole.PROFESSIONAL &&
        row.clinical_scope === DocumentClinicalScope.CLINICAL &&
        row.professional_id !== auth.professionalId &&
        row.issued_by_user_id !== auth.userId
      ) {
        const nowIso = new Date().toISOString();
        const share = await db.queryOne<{ id: string }>(
          `SELECT id FROM clinical_shares
           WHERE tenant_id = ? AND patient_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?
           LIMIT 1`,
          [tenantId, row.patient_id, auth.professionalId || '', nowIso]
        );
        if (!share) {
          return res.status(403).json({ error: 'Sem autorização para acessar este documento clínico.' });
        }
      }

      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      res.json({ document: toIssuedDto(row, sigMap.get(row.id) || []) });
    })
  );

  router.post(
    '/issued',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createIssuedDocumentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados inválidos para criação de documento.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      let tpl: DocumentTemplateDTO | null = null;
      if (d.templateId) {
        const tplRow = await db.queryOne<TemplateRow>(
          'SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?',
          [d.templateId, tenantId]
        );
        if (!tplRow) return res.status(404).json({ error: 'Modelo de documento não encontrado.' });
        tpl = toTemplateDto(tplRow);
        if (!canReadTemplate(tpl, auth)) {
          return res.status(403).json({ error: 'Sem permissão para usar este modelo.' });
        }
      }

      const category = tpl?.category ?? d.category ?? DocumentTemplateCategory.ADMINISTRATIVO;
      const clinicalScope = CLINICAL_CATEGORIES.has(category)
        ? DocumentClinicalScope.CLINICAL
        : tpl?.clinicalScope ?? d.clinicalScope ?? DocumentClinicalScope.ADMINISTRATIVE;
      const specialty = tpl?.specialty ?? d.specialty?.trim() ?? 'Geral';

      if (clinicalScope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'CLINICAL_DOCUMENT_ISSUANCE_BLOCKED',
          resourceType: 'ISSUED_DOCUMENT',
          resourceId: d.templateId || 'new',
          outcome: 'DENIED',
        });
        return res.status(403).json({
          error: 'Secretaria ou gestor não podem emitir documentos clínicos em nome de profissionais.',
          code: 'CLINICAL_DOCUMENT_FORBIDDEN',
        });
      }

      if (auth.activeRole === UserRole.RECEPTION && d.clinicalRecordId) {
        return res.status(403).json({
          error: 'Secretaria não pode vincular documentos a prontuário clínico.',
        });
      }

      const patient = await db.queryOne<{ id: string }>(
        'SELECT id FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [d.patientId, tenantId]
      );
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      if (d.clinicalRecordId) {
        const recAccess = await canAccessClinicalRecordForDoc(tenantId, auth, d.clinicalRecordId);
        if (!recAccess.allowed) {
          return res.status(403).json({ error: recAccess.reason || 'Sem autorização para o prontuário informado.' });
        }
      }

      const renderedHtml = sanitizeRichHtml(d.renderedHtml);
      const renderedText = stripHtmlToPlainText(renderedHtml);
      const pageConfig = d.pageConfig
        ? { ...DEFAULT_DOCUMENT_PAGE_CONFIG, ...d.pageConfig }
        : tpl?.pageConfig ?? DEFAULT_DOCUMENT_PAGE_CONFIG;
      const id = `doc-issued-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const reviewConfirmed =
        auth.activeRole === UserRole.PROFESSIONAL && Boolean(d.clinicalReviewConfirmed);

      await db.execute(
        `INSERT INTO issued_documents (
           id, tenant_id, template_id, template_name, template_version, category, specialty,
           clinical_scope, patient_id, professional_id, appointment_id, clinical_record_id,
           title, status, rendered_html, rendered_text, page_config_json, resolved_variables_json,
           clinical_review_confirmed, reviewed_by_user_id, reviewed_by_name, reviewed_at,
           issued_by_user_id, issued_by_name, issued_by_role, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tenantId,
          tpl?.id ?? null,
          tpl?.name ?? 'Documento Personalizado Avulso',
          tpl?.version ?? 1,
          category,
          specialty,
          clinicalScope,
          patient.id,
          auth.professionalId ?? null,
          d.appointmentId ?? null,
          d.clinicalRecordId ?? null,
          d.title.trim(),
          renderedHtml,
          renderedText,
          JSON.stringify(pageConfig),
          JSON.stringify(d.resolvedVariables || {}),
          reviewConfirmed ? 1 : 0,
          reviewConfirmed ? auth.userId : null,
          reviewConfirmed ? auth.name : null,
          reviewConfirmed ? nowIso : null,
          auth.userId,
          auth.name,
          auth.activeRole,
          nowIso,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'ISSUED_DOCUMENT_DRAFT_CREATED',
        resourceType: 'ISSUED_DOCUMENT',
        resourceId: id,
        outcome: 'ALLOWED',
        details: { clinicalScope, category, patientId: patient.id },
      });

      const created = await loadIssuedRow(tenantId, id);
      res.status(201).json({ document: toIssuedDto(created!, []) });
    })
  );

  router.put(
    '/issued/:issuedId',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({ error: 'Apenas o profissional responsável pode alterar documentos clínicos.' });
      }

      if (row.status === IssuedDocumentStatus.SIGNED || row.status === IssuedDocumentStatus.REVOKED) {
        await recordAudit(db, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'SIGNED_DOCUMENT_MODIFICATION_BLOCKED',
          resourceType: 'ISSUED_DOCUMENT',
          resourceId: row.id,
          outcome: 'DENIED',
        });
        return res.status(409).json({
          error: 'Documentos assinados ou revogados são imutáveis e não podem ser alterados.',
          code: 'DOCUMENT_SIGNED_IMMUTABLE',
        });
      }

      const parsed = updateIssuedDocumentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const nextHtml = d.renderedHtml !== undefined ? sanitizeRichHtml(d.renderedHtml) : row.rendered_html;
      const nextText = stripHtmlToPlainText(nextHtml);
      const nextTitle = d.title !== undefined ? d.title.trim() : row.title;
      const nextPage = d.pageConfig
        ? { ...safeParseJson(row.page_config_json, DEFAULT_DOCUMENT_PAGE_CONFIG), ...d.pageConfig }
        : safeParseJson(row.page_config_json, DEFAULT_DOCUMENT_PAGE_CONFIG);
      const nextReview =
        auth.activeRole === UserRole.PROFESSIONAL && d.clinicalReviewConfirmed !== undefined
          ? d.clinicalReviewConfirmed
          : Boolean(row.clinical_review_confirmed);
      const nowIso = new Date().toISOString();

      await db.execute(
        `UPDATE issued_documents
         SET title = ?, rendered_html = ?, rendered_text = ?, page_config_json = ?,
             clinical_review_confirmed = ?, reviewed_by_user_id = ?, reviewed_by_name = ?, reviewed_at = ?,
             status = 'DRAFT', updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          nextTitle,
          nextHtml,
          nextText,
          JSON.stringify(nextPage),
          nextReview ? 1 : 0,
          nextReview ? auth.userId : null,
          nextReview ? auth.name : null,
          nextReview ? nowIso : null,
          nowIso,
          row.id,
          tenantId,
        ]
      );

      const updated = await loadIssuedRow(tenantId, row.id);
      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      res.json({ document: toIssuedDto(updated!, sigMap.get(row.id) || []) });
    })
  );

  async function buildAndArchivePdfForIssuedDoc(
    tenantId: string,
    row: IssuedDocumentRow,
    signatures: DocumentSignatureDTO[],
    actor: NonNullable<AuthedRequest['auth']>
  ) {
    const clinic = await loadClinicBranding(tenantId);
    const tplRow = row.template_id
      ? await db.queryOne<TemplateRow>('SELECT * FROM document_templates WHERE id = ?', [row.template_id])
      : undefined;
    const pageConfig: DocumentPageConfig = {
      ...DEFAULT_DOCUMENT_PAGE_CONFIG,
      ...safeParseJson<Partial<DocumentPageConfig>>(row.page_config_json, {}),
    };
    const verificationCode = row.verification_code || createVerificationCode();
    const variables = {
      ...safeParseJson<Record<string, string>>(row.resolved_variables_json, {}),
      '{{documento.codigo_verificacao}}': verificationCode,
    };

    const documentHashSha256 = computeCanonicalDocumentHash({
      issuedDocumentId: row.id,
      tenantId,
      patientId: row.patient_id,
      templateId: row.template_id,
      templateVersion: Number(row.template_version),
      title: row.title,
      renderedHtml: row.rendered_html,
      renderedText: row.rendered_text,
    });

    const headerHtml = tplRow ? replacePlaceholders(tplRow.header_html, variables) : '';
    const footerHtml = tplRow
      ? replacePlaceholders(tplRow.footer_html, variables)
      : `GestorClin · Verificação: ${verificationCode}`;

    let profCouncil: string | null = null;
    if (row.professional_id) {
      const pr = await db.queryOne<{
        council_type: string;
        council_number: string;
        council_uf: string;
      }>('SELECT council_type, council_number, council_uf FROM professionals WHERE id = ?', [
        row.professional_id,
      ]);
      if (pr) profCouncil = `${pr.council_type} ${pr.council_number}/${pr.council_uf}`;
    }

    const { buffer, pdfSha256 } = await generateDocumentPdf({
      title: row.title,
      categoryLabel: DOCUMENT_TEMPLATE_CATEGORY_LABELS[row.category] || row.category,
      specialty: row.specialty,
      clinic,
      headerHtml,
      bodyHtml: row.rendered_html,
      footerHtml,
      pageConfig,
      professionalName: row.professional_name || actor.name,
      professionalCouncil: profCouncil,
      verificationCode,
      documentHashSha256,
      signatures,
      issuedAtIso: row.created_at,
    });

    const stored = await storage.storeEncrypted(tenantId, `${row.id}.pdf`, buffer);
    const nowIso = new Date().toISOString();

    let portalDocId = row.portal_document_id;
    const isConfidentialClinical = row.clinical_scope === DocumentClinicalScope.CLINICAL ? 1 : 0;

    if (portalDocId) {
      await db.execute(
        `UPDATE documents
         SET title = ?, storage_key = ?, mime_type = 'application/pdf', size_bytes = ?,
             encryption_iv = ?, encryption_tag = ?, clinical_confidential = ?
         WHERE id = ?`,
        [
          row.title,
          stored.storageKey,
          stored.sizeBytes,
          stored.iv,
          stored.tag,
          isConfidentialClinical,
          portalDocId,
        ]
      );
    } else {
      portalDocId = `doc-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        `INSERT INTO documents (
           id, tenant_id, patient_id, uploaded_by_user_id, title, category, storage_key, mime_type,
           size_bytes, encryption_iv, encryption_tag, released_to_patient, released_by_user_id,
           released_at, clinical_record_id, appointment_id, clinical_confidential, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          portalDocId,
          tenantId,
          row.patient_id,
          actor.userId,
          row.title,
          row.category,
          stored.storageKey,
          stored.sizeBytes,
          stored.iv,
          stored.tag,
          row.released_to_patient ? 1 : 0,
          row.released_by_user_id,
          row.released_at,
          row.clinical_record_id,
          row.appointment_id,
          isConfidentialClinical,
          nowIso,
        ]
      );
    }

    return {
      verificationCode,
      documentHashSha256,
      pdfSha256,
      stored,
      portalDocId,
      nowIso,
    };
  }

  router.post(
    '/issued/:issuedId/generate',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({
          error: 'Apenas o profissional responsável pode gerar documentos clínicos.',
          code: 'CLINICAL_DOCUMENT_FORBIDDEN',
        });
      }

      if (row.status === IssuedDocumentStatus.SIGNED || row.status === IssuedDocumentStatus.REVOKED) {
        return res.status(409).json({
          error: 'Documento já assinado ou revogado.',
          code: 'DOCUMENT_SIGNED_IMMUTABLE',
        });
      }

      const parsed = generateIssuedDocumentSchema.safeParse(req.body || {});
      const confirmedNow = parsed.success && parsed.data.clinicalReviewConfirmed === true;
      const reviewOk = Boolean(row.clinical_review_confirmed) || confirmedNow;

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && !reviewOk) {
        return res.status(400).json({
          error: 'Toda emissão clínica exige revisão e confirmação explícita do profissional responsável.',
          code: 'CLINICAL_REVIEW_REQUIRED',
        });
      }

      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      const archived = await buildAndArchivePdfForIssuedDoc(
        tenantId,
        row,
        sigMap.get(row.id) || [],
        auth
      );

      await db.execute(
        `UPDATE issued_documents
         SET status = 'GENERATED',
             clinical_review_confirmed = ?,
             reviewed_by_user_id = COALESCE(reviewed_by_user_id, ?),
             reviewed_by_name = COALESCE(reviewed_by_name, ?),
             reviewed_at = COALESCE(reviewed_at, ?),
             document_hash_sha256 = ?,
             pdf_hash_sha256 = ?,
             verification_code = ?,
             pdf_storage_key = ?,
             pdf_encryption_iv = ?,
             pdf_encryption_tag = ?,
             pdf_size_bytes = ?,
             portal_document_id = ?,
             updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          reviewOk ? 1 : 0,
          reviewOk ? auth.userId : null,
          reviewOk ? auth.name : null,
          reviewOk ? archived.nowIso : null,
          archived.documentHashSha256,
          archived.pdfSha256,
          archived.verificationCode,
          archived.stored.storageKey,
          archived.stored.iv,
          archived.stored.tag,
          archived.stored.sizeBytes,
          archived.portalDocId,
          archived.nowIso,
          row.id,
          tenantId,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'DOCUMENT_ISSUED_GENERATED',
        resourceType: 'ISSUED_DOCUMENT',
        resourceId: row.id,
        outcome: 'ALLOWED',
        details: {
          verificationCode: archived.verificationCode,
          documentHashSha256: archived.documentHashSha256,
          pdfHashSha256: archived.pdfSha256,
        },
      });

      const updated = await loadIssuedRow(tenantId, row.id);
      res.json({ document: toIssuedDto(updated!, sigMap.get(row.id) || []) });
    })
  );

  router.post(
    '/issued/:issuedId/sign',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = signIssuedDocumentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados de assinatura inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (row.status === IssuedDocumentStatus.REVOKED) {
        return res.status(409).json({ error: 'Documento revogado não pode receber assinatura.' });
      }

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL) {
        if (auth.activeRole !== UserRole.PROFESSIONAL) {
          await recordAudit(db, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'CLINICAL_DOCUMENT_SIGNATURE_BLOCKED',
            resourceType: 'ISSUED_DOCUMENT',
            resourceId: row.id,
            outcome: 'DENIED',
          });
          return res.status(403).json({
            error: 'Apenas profissionais de saúde habilitados podem assinar documentos clínicos.',
            code: 'CLINICAL_SIGNATURE_FORBIDDEN',
          });
        }
        if (!row.clinical_review_confirmed) {
          return res.status(400).json({
            error: 'Confirme a revisão clínica antes de assinar o documento.',
            code: 'CLINICAL_REVIEW_REQUIRED',
          });
        }
      } else if (auth.activeRole === UserRole.RECEPTION) {
        return res.status(403).json({
          error: 'A secretaria prepara documentos administrativos; a assinatura formal requer gestor ou profissional autorizado.',
          code: 'SIGNATURE_ROLE_FORBIDDEN',
        });
      }

      const d = parsed.data;
      let reauthMethod: DocumentSignatureDTO['reauthMethod'] = 'SESSION';
      let providerName = 'GestorClin Assinatura Eletrônica';
      let providerReference: string | null = null;
      let providerStatus: DocumentSignatureDTO['providerStatus'] = 'RECORDED_ELECTRONIC';
      let certificateSubject: string | null = null;
      let certificateSerial: string | null = null;

      if (d.signatureLevel === SignatureLevel.ADVANCED) {
        const userRow = await db.queryOne<{
          password_hash: string;
          mfa_enabled: number;
          mfa_secret: string | null;
        }>('SELECT password_hash, mfa_enabled, mfa_secret FROM users WHERE id = ?', [auth.userId]);
        if (!userRow) return res.status(401).json({ error: 'Usuário não encontrado.' });

        if (d.totpCode && userRow.mfa_enabled && userRow.mfa_secret) {
          if (!verifyTotpCode(userRow.mfa_secret, d.totpCode)) {
            return res.status(401).json({
              error: 'Código MFA inválido para confirmar assinatura avançada.',
              code: 'SIGNATURE_REAUTH_FAILED',
            });
          }
          reauthMethod = 'TOTP_MFA';
        } else if (d.passwordConfirmation) {
          if (!verifyPassword(d.passwordConfirmation, userRow.password_hash)) {
            return res.status(401).json({
              error: 'Senha de confirmação incorreta para assinatura eletrônica avançada.',
              code: 'SIGNATURE_REAUTH_FAILED',
            });
          }
          reauthMethod = 'PASSWORD';
        } else {
          return res.status(400).json({
            error: 'Assinatura Eletrônica Avançada requer confirmação de identidade (senha atual ou código MFA).',
            code: 'SIGNATURE_REAUTH_REQUIRED',
          });
        }
        providerName = 'GestorClin Assinatura Eletrônica Avançada (HMAC + Reautenticação)';
      }

      // Garante PDF e hash canônico gerados antes do registro de assinatura
      let currentRow = row;
      if (!currentRow.document_hash_sha256 || !currentRow.verification_code || !currentRow.pdf_storage_key) {
        const preArchive = await buildAndArchivePdfForIssuedDoc(tenantId, currentRow, [], auth);
        await db.execute(
          `UPDATE issued_documents
           SET status = 'GENERATED', document_hash_sha256 = ?, pdf_hash_sha256 = ?, verification_code = ?,
               pdf_storage_key = ?, pdf_encryption_iv = ?, pdf_encryption_tag = ?, pdf_size_bytes = ?,
               portal_document_id = ?, updated_at = ?
           WHERE id = ?`,
          [
            preArchive.documentHashSha256,
            preArchive.pdfSha256,
            preArchive.verificationCode,
            preArchive.stored.storageKey,
            preArchive.stored.iv,
            preArchive.stored.tag,
            preArchive.stored.sizeBytes,
            preArchive.portalDocId,
            preArchive.nowIso,
            currentRow.id,
          ]
        );
        currentRow = (await loadIssuedRow(tenantId, currentRow.id))!;
      }

      let signerCouncil: string | null = null;
      if (auth.professionalId) {
        const pr = await db.queryOne<{
          council_type: string;
          council_number: string;
          council_uf: string;
        }>('SELECT council_type, council_number, council_uf FROM professionals WHERE id = ?', [
          auth.professionalId,
        ]);
        if (pr) signerCouncil = `${pr.council_type} ${pr.council_number}/${pr.council_uf}`;
      }

      if (d.signatureLevel === SignatureLevel.QUALIFIED_ICP_BRASIL) {
        reauthMethod = 'ICP_EXTERNAL_PROVIDER';
        try {
          const icpResult = await qualifiedProvider.initiateOrCompleteSignature({
            tenantId,
            issuedDocumentId: currentRow.id,
            signerUserId: auth.userId,
            signerName: auth.name,
            signerCouncil,
            documentHashSha256: currentRow.document_hash_sha256!,
            pdfHashSha256: currentRow.pdf_hash_sha256,
            providerName: d.providerName,
          });
          providerName = icpResult.providerName;
          providerReference = icpResult.providerReference;
          providerStatus = icpResult.providerStatus;
          certificateSubject = icpResult.certificateSubject;
          certificateSerial = icpResult.certificateSerial;
        } catch (err: unknown) {
          if (err instanceof QualifiedSignatureProviderError) {
            await recordAudit(db, {
              tenantId,
              actorUserId: auth.userId,
              actorRole: auth.activeRole,
              action: 'QUALIFIED_SIGNATURE_PROVIDER_REQUIRED',
              resourceType: 'ISSUED_DOCUMENT',
              resourceId: currentRow.id,
              outcome: 'DENIED',
              details: { code: err.code },
            });
            return res.status(err.statusCode).json({ error: err.message, code: err.code });
          }
          throw err;
        }
      }

      const signedAt = new Date().toISOString();
      const sigId = `doc-sig-${crypto.randomUUID().slice(0, 8)}`;
      const sealHmac = computeSignatureSealHmac(signingSecret, {
        issuedDocumentId: currentRow.id,
        signatureLevel: d.signatureLevel,
        signerUserId: auth.userId,
        documentHashSha256: currentRow.document_hash_sha256!,
        pdfHashSha256: currentRow.pdf_hash_sha256,
        signedAt,
      });

      const newSigDto: DocumentSignatureDTO = {
        id: sigId,
        issuedDocumentId: currentRow.id,
        signatureLevel: d.signatureLevel,
        signerUserId: auth.userId,
        signerName: auth.name,
        signerRole: auth.activeRole,
        signerCouncil,
        intentConfirmed: true,
        intentStatement: d.intentStatement,
        reauthMethod,
        providerName,
        providerReference,
        providerStatus,
        certificateSubject,
        certificateSerial,
        documentHashSha256: currentRow.document_hash_sha256!,
        pdfHashSha256: currentRow.pdf_hash_sha256,
        signatureSealHmac: sealHmac,
        verificationCode: currentRow.verification_code!,
        signedAt,
      };

      const existingSigs = (await loadSignaturesMap(tenantId, [currentRow.id])).get(currentRow.id) || [];
      const allSigs = [...existingSigs, newSigDto];

      // Atualiza PDF arquivado com o selo e metadados da assinatura vinculada
      const finalArchive = await buildAndArchivePdfForIssuedDoc(tenantId, currentRow, allSigs, auth);
      const isEffectivelySigned =
        providerStatus === 'RECORDED_ELECTRONIC' || providerStatus === 'COMPLETED_BY_PROVIDER';

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO document_signatures (
             id, tenant_id, issued_document_id, signature_level, signer_user_id, signer_name,
             signer_role, signer_council, intent_confirmed, intent_statement, reauth_method,
             provider_name, provider_reference, provider_status, certificate_subject, certificate_serial,
             document_hash_sha256, pdf_hash_sha256, signature_seal_hmac, verification_code, signed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sigId,
            tenantId,
            currentRow.id,
            d.signatureLevel,
            auth.userId,
            auth.name,
            auth.activeRole,
            signerCouncil,
            d.intentStatement,
            reauthMethod,
            providerName,
            providerReference,
            providerStatus,
            certificateSubject,
            certificateSerial,
            currentRow.document_hash_sha256!,
            currentRow.pdf_hash_sha256,
            sealHmac,
            currentRow.verification_code!,
            signedAt,
          ]
        );

        await tx.execute(
          `UPDATE issued_documents
           SET status = ?, pdf_hash_sha256 = ?, pdf_storage_key = ?, pdf_encryption_iv = ?,
               pdf_encryption_tag = ?, pdf_size_bytes = ?, portal_document_id = ?, updated_at = ?
           WHERE id = ?`,
          [
            isEffectivelySigned ? IssuedDocumentStatus.SIGNED : currentRow.status,
            finalArchive.pdfSha256,
            finalArchive.stored.storageKey,
            finalArchive.stored.iv,
            finalArchive.stored.tag,
            finalArchive.stored.sizeBytes,
            finalArchive.portalDocId,
            signedAt,
            currentRow.id,
          ]
        );

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'DOCUMENT_SIGNED',
          resourceType: 'ISSUED_DOCUMENT',
          resourceId: currentRow.id,
          outcome: 'ALLOWED',
          details: {
            signatureId: sigId,
            signatureLevel: d.signatureLevel,
            reauthMethod,
            providerName,
            providerStatus,
            documentHashSha256: currentRow.document_hash_sha256,
            verificationCode: currentRow.verification_code,
          },
        });
      });

      const updated = await loadIssuedRow(tenantId, currentRow.id);
      const updatedSigs = (await loadSignaturesMap(tenantId, [currentRow.id])).get(currentRow.id) || [];
      res.json({ document: toIssuedDto(updated!, updatedSigs), signature: newSigDto });
    })
  );

  router.get(
    '/issued/:issuedId/pdf',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (auth.activeRole === UserRole.PATIENT) {
        if (row.patient_id !== auth.patientId || !row.released_to_patient) {
          await recordAudit(db, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'UNRELEASED_DOCUMENT_PDF_BLOCKED',
            resourceType: 'ISSUED_DOCUMENT',
            resourceId: row.id,
            outcome: 'DENIED',
          });
          return res.status(403).json({ error: 'Documento não liberado para visualização do paciente.' });
        }
      } else if (row.clinical_scope === DocumentClinicalScope.CLINICAL) {
        if (auth.activeRole !== UserRole.PROFESSIONAL) {
          return res.status(403).json({ error: 'PDF clínico restrito a profissionais autorizados.' });
        }
        if (row.professional_id !== auth.professionalId && row.issued_by_user_id !== auth.userId) {
          const nowIso = new Date().toISOString();
          const share = await db.queryOne<{ id: string }>(
            `SELECT id FROM clinical_shares
             WHERE tenant_id = ? AND patient_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?
             LIMIT 1`,
            [tenantId, row.patient_id, auth.professionalId || '', nowIso]
          );
          if (!share) {
            return res.status(403).json({ error: 'Sem autorização para baixar PDF deste documento clínico.' });
          }
        }
      } else if (![UserRole.PROFESSIONAL, UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never)) {
        return res.status(403).json({ error: 'Sem permissão para baixar este documento.' });
      }

      if (!row.pdf_storage_key || !row.pdf_encryption_iv || !row.pdf_encryption_tag) {
        return res.status(404).json({ error: 'PDF ainda não gerado para este documento.' });
      }

      const pdfBuffer = await storage.readDecrypted(
        row.pdf_storage_key,
        row.pdf_encryption_iv,
        row.pdf_encryption_tag
      );
      const safeFileName = row.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `inline; filename="${safeFileName || row.id}.pdf"`);
      res.send(pdfBuffer);
    })
  );

  router.post(
    '/issued/:issuedId/release',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = releaseIssuedDocumentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Parâmetro inválido.' });

      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento emitido não encontrado.' });

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({
          error: 'Apenas o profissional responsável pode liberar documentos clínicos ao paciente.',
        });
      }

      if (!row.pdf_storage_key) {
        return res.status(400).json({
          error: 'Gere o documento final antes de disponibilizá-lo ao portal do paciente.',
        });
      }

      const release = parsed.data.releasedToPatient;
      const nowIso = new Date().toISOString();

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE issued_documents
           SET released_to_patient = ?, released_by_user_id = ?, released_at = ?, updated_at = ?
           WHERE id = ?`,
          [release ? 1 : 0, release ? auth.userId : null, release ? nowIso : null, nowIso, row.id]
        );
        if (row.portal_document_id) {
          await tx.execute(
            `UPDATE documents
             SET released_to_patient = ?, released_by_user_id = ?, released_at = ?
             WHERE id = ?`,
            [release ? 1 : 0, release ? auth.userId : null, release ? nowIso : null, row.portal_document_id]
          );
        }
        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: release ? 'ISSUED_DOCUMENT_RELEASED_TO_PATIENT' : 'ISSUED_DOCUMENT_WITHHELD',
          resourceType: 'ISSUED_DOCUMENT',
          resourceId: row.id,
          outcome: 'ALLOWED',
          details: { patientId: row.patient_id, portalDocumentId: row.portal_document_id },
        });
      });

      const updated = await loadIssuedRow(tenantId, row.id);
      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      res.json({ document: toIssuedDto(updated!, sigMap.get(row.id) || []) });
    })
  );

  router.post(
    '/issued/:issuedId/archive',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });

      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({ error: 'Sem permissão para arquivar documento clínico.' });
      }
      if (!row.pdf_storage_key) {
        return res.status(400).json({ error: 'Gere o documento antes de arquivá-lo.' });
      }

      const nowIso = new Date().toISOString();
      await db.execute(
        'UPDATE issued_documents SET status = ?, updated_at = ? WHERE id = ?',
        [IssuedDocumentStatus.ARCHIVED, nowIso, row.id]
      );
      const updated = await loadIssuedRow(tenantId, row.id);
      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      res.json({ document: toIssuedDto(updated!, sigMap.get(row.id) || []) });
    })
  );

  router.post(
    '/issued/:issuedId/revoke',
    requirePermission(db, 'documents:library:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = revokeIssuedDocumentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Informe o motivo da revogação.' });

      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });
      if (row.clinical_scope === DocumentClinicalScope.CLINICAL && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({ error: 'Apenas o profissional pode revogar documento clínico.' });
      }

      const nowIso = new Date().toISOString();
      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE issued_documents
           SET status = 'REVOKED', revoke_reason = ?, released_to_patient = 0, updated_at = ?
           WHERE id = ?`,
          [parsed.data.reason.trim(), nowIso, row.id]
        );
        if (row.portal_document_id) {
          await tx.execute(
            'UPDATE documents SET released_to_patient = 0, released_at = NULL WHERE id = ?',
            [row.portal_document_id]
          );
        }
        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'ISSUED_DOCUMENT_REVOKED',
          resourceType: 'ISSUED_DOCUMENT',
          resourceId: row.id,
          outcome: 'ALLOWED',
          details: { reason: parsed.data.reason.trim() },
        });
      });

      const updated = await loadIssuedRow(tenantId, row.id);
      const sigMap = await loadSignaturesMap(tenantId, [row.id]);
      res.json({ document: toIssuedDto(updated!, sigMap.get(row.id) || []) });
    })
  );

  async function verifyIssuedRowIntegrity(
    row: IssuedDocumentRow,
    tenantId: string,
    auth: NonNullable<AuthedRequest['auth']>
  ) {
    const recomputedDocumentHash = computeCanonicalDocumentHash({
      issuedDocumentId: row.id,
      tenantId,
      patientId: row.patient_id,
      templateId: row.template_id,
      templateVersion: Number(row.template_version),
      title: row.title,
      renderedHtml: row.rendered_html,
      renderedText: row.rendered_text,
    });

    const documentHashMatches =
      Boolean(row.document_hash_sha256) && recomputedDocumentHash === row.document_hash_sha256;

    let pdfHashMatches = false;
    if (row.pdf_storage_key && row.pdf_encryption_iv && row.pdf_encryption_tag && row.pdf_hash_sha256) {
      const pdfBuf = await storage.readDecrypted(
        row.pdf_storage_key,
        row.pdf_encryption_iv,
        row.pdf_encryption_tag
      );
      const recomputedPdfSha = crypto.createHash('sha256').update(pdfBuf).digest('hex');
      pdfHashMatches = recomputedPdfSha === row.pdf_hash_sha256;
    }

    const sigs = (await loadSignaturesMap(tenantId, [row.id])).get(row.id) || [];
    let sealMatches = sigs.length === 0 ? documentHashMatches : true;
    for (const s of sigs) {
      const expectedSeal = computeSignatureSealHmac(signingSecret, {
        issuedDocumentId: row.id,
        signatureLevel: s.signatureLevel,
        signerUserId: s.signerUserId,
        documentHashSha256: s.documentHashSha256,
        pdfHashSha256: s.pdfHashSha256,
        signedAt: s.signedAt,
      });
      if (s.documentHashSha256 !== recomputedDocumentHash || s.signatureSealHmac !== expectedSeal) {
        sealMatches = false;
        break;
      }
    }

    const valid = documentHashMatches && pdfHashMatches && sealMatches;
    await recordAudit(db, {
      tenantId,
      actorUserId: auth.userId,
      actorRole: auth.activeRole,
      action: valid ? 'DOCUMENT_INTEGRITY_VERIFIED' : 'DOCUMENT_INTEGRITY_MISMATCH',
      resourceType: 'ISSUED_DOCUMENT',
      resourceId: row.id,
      outcome: valid ? 'ALLOWED' : 'DENIED',
      details: {
        verificationCode: row.verification_code,
        documentHashMatches,
        pdfHashMatches,
        sealMatches,
      },
    });

    return {
      valid,
      tamperDetected: !valid,
      documentHashMatches,
      pdfHashMatches,
      sealMatches,
      expectedDocumentHash: row.document_hash_sha256,
      recomputedDocumentHash,
      verificationCode: row.verification_code,
      status: row.status,
      title: row.title,
      patientName: row.patient_name,
      signatures: sigs,
      checkedAt: new Date().toISOString(),
    };
  }

  router.post(
    '/issued/:issuedId/verify',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const row = await loadIssuedRow(tenantId, req.params.issuedId);
      if (!row) return res.status(404).json({ error: 'Documento não encontrado.' });

      if (auth.activeRole === UserRole.PATIENT) {
        if (row.patient_id !== auth.patientId || !row.released_to_patient) {
          return res.status(403).json({ error: 'Sem autorização para verificar este documento.' });
        }
      } else if (![UserRole.PROFESSIONAL, UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never)) {
        return res.status(403).json({ error: 'Sem permissão para verificar integridade.' });
      }

      const verification = await verifyIssuedRowIntegrity(row, tenantId, auth);
      res.json({ verification });
    })
  );

  router.get(
    '/verify/:verificationCode',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const code = req.params.verificationCode.trim().toUpperCase();
      const row = await db.queryOne<IssuedDocumentRow>(
        `SELECT idoc.*, p.full_name AS patient_name, pr.full_name AS professional_name
         FROM issued_documents idoc
         JOIN patients p ON p.id = idoc.patient_id
         LEFT JOIN professionals pr ON pr.id = idoc.professional_id
         WHERE idoc.verification_code = ? AND idoc.tenant_id = ?`,
        [code, tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Código de verificação não localizado nesta clínica.' });

      if (auth.activeRole === UserRole.PATIENT && (row.patient_id !== auth.patientId || !row.released_to_patient)) {
        return res.status(403).json({ error: 'Sem autorização para verificar este código.' });
      }

      const verification = await verifyIssuedRowIntegrity(row, tenantId, auth);
      res.json({ verification });
    })
  );

  return router;
}
