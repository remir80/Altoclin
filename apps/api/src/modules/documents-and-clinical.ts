import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import type { PrivateFileStorage } from '../lib/storage.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  asyncRoute,
  authenticateSession,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import { UserRole } from '../../../../packages/shared/src/index.ts';

export function createDocumentsAndClinicalRouter(db: AppDatabase, storage: PrivateFileStorage): Router {
  const router = Router();
  router.use(authenticateSession(db));

  router.get(
    '/documents',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Restrito à clínica.' });

      if (auth.activeRole === UserRole.PATIENT) {
        if (!auth.patientId) return res.json({ documents: [] });
        const docs = await db.queryAll(
          `SELECT d.id, d.title, d.category, d.mime_type AS "mimeType", d.size_bytes AS "sizeBytes",
                  d.released_at AS "releasedAt", d.created_at AS "createdAt",
                  idoc.id AS "issuedDocumentId", idoc.status AS "issuedStatus",
                  idoc.verification_code AS "verificationCode",
                  idoc.document_hash_sha256 AS "documentHashSha256",
                  (SELECT COUNT(*) FROM document_signatures ds WHERE ds.issued_document_id = idoc.id) AS "signatureCount"
           FROM documents d
           LEFT JOIN issued_documents idoc ON idoc.portal_document_id = d.id AND idoc.tenant_id = d.tenant_id
           WHERE d.tenant_id = ? AND d.patient_id = ? AND d.released_to_patient = 1
           ORDER BY d.created_at DESC`,
          [auth.tenantId, auth.patientId]
        );
        return res.json({ documents: docs });
      }

      if (![UserRole.CLINIC_MANAGER, UserRole.PROFESSIONAL, UserRole.RECEPTION].includes(auth.activeRole as never)) {
        return res.status(403).json({ error: 'Sem permissão para listar documentos.' });
      }

      const onlyReleasedForReception = auth.activeRole === UserRole.RECEPTION ? 'AND d.released_to_patient = 1' : '';
      const nowIso = new Date().toISOString();
      const confidentialityClause =
        auth.activeRole !== UserRole.PROFESSIONAL
          ? 'AND COALESCE(d.clinical_confidential, 0) = 0'
          : `AND (
               COALESCE(d.clinical_confidential, 0) = 0
               OR d.uploaded_by_user_id = ?
               OR EXISTS (
                 SELECT 1 FROM clinical_shares cs
                 LEFT JOIN clinical_records cr ON cr.id = d.clinical_record_id
                 WHERE cs.tenant_id = d.tenant_id
                   AND cs.patient_id = d.patient_id
                   AND cs.target_professional_id = ?
                   AND (cr.professional_id IS NULL OR cs.source_professional_id = cr.professional_id)
                   AND cs.info_category IN ('ALL', 'ATTACHMENTS')
                   AND cs.status = 'ACTIVE'
                   AND cs.valid_until > ?
               )
             )`;
      const queryParams =
        auth.activeRole === UserRole.PROFESSIONAL
          ? [auth.tenantId, auth.userId, auth.professionalId || '', nowIso]
          : [auth.tenantId];

      const docs = await db.queryAll<Record<string, unknown>>(
        `SELECT d.id, d.patient_id AS "patientId", pt.full_name AS "patientName", d.title, d.category,
                d.mime_type AS "mimeType", d.size_bytes AS "sizeBytes", d.released_to_patient AS "releasedToPatient",
                COALESCE(d.clinical_confidential, 0) AS "clinicalConfidential",
                d.clinical_record_id AS "clinicalRecordId",
                d.released_at AS "releasedAt", d.created_at AS "createdAt"
         FROM documents d
         JOIN patients pt ON pt.id = d.patient_id
         WHERE d.tenant_id = ? ${onlyReleasedForReception} ${confidentialityClause}
         ORDER BY d.created_at DESC`,
        queryParams
      );

      res.json({
        documents: docs.map((d) => ({
          ...d,
          releasedToPatient: Boolean(d.releasedToPatient),
          clinicalConfidential: Boolean(d.clinicalConfidential),
        })),
      });
    })
  );

  // Upload criptografado via adaptador de armazenamento privado (Supabase Storage / S3)
  router.post(
    '/documents',
    requirePermission(db, 'documents:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const { patientId, title, category, contentText, releasedToPatient } = req.body || {};
      if (!patientId || !title || !contentText) {
        return res.status(400).json({ error: 'Paciente, título e conteúdo do documento são obrigatórios.' });
      }

      const patient = await db.queryOne('SELECT id FROM patients WHERE id = ? AND tenant_id = ?', [
        patientId,
        auth.tenantId!,
      ]);
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      const buf = Buffer.from(String(contentText), 'utf8');
      const stored = await storage.storeEncrypted(auth.tenantId!, `${title}.txt`, buf);
      const id = `doc-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      const isReleased = Boolean(releasedToPatient);

      await db.execute(
        `INSERT INTO documents (
           id, tenant_id, patient_id, uploaded_by_user_id, title, category, storage_key, mime_type,
           size_bytes, encryption_iv, encryption_tag, released_to_patient, released_by_user_id, released_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'text/plain', ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          auth.tenantId!,
          patientId,
          auth.userId,
          title,
          category || 'DOCUMENTO',
          stored.storageKey,
          stored.sizeBytes,
          stored.iv,
          stored.tag,
          isReleased ? 1 : 0,
          isReleased ? auth.userId : null,
          isReleased ? nowIso : null,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'DOCUMENT_UPLOADED_ENCRYPTED',
        resourceType: 'DOCUMENT',
        resourceId: id,
        outcome: 'ALLOWED',
        details: { releasedToPatient: isReleased, storageDriver: stored.driver },
      });

      res.status(201).json({ id, message: 'Documento armazenado com criptografia.' });
    })
  );

  router.patch(
    '/documents/:documentId/release',
    requirePermission(db, 'documents:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const doc = await db.queryOne<{ id: string; clinical_confidential: number; uploaded_by_user_id: string }>(
        'SELECT id, COALESCE(clinical_confidential, 0) AS clinical_confidential, uploaded_by_user_id FROM documents WHERE id = ? AND tenant_id = ?',
        [req.params.documentId, auth.tenantId!]
      );
      if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });

      if (doc.clinical_confidential && auth.activeRole !== UserRole.PROFESSIONAL) {
        return res.status(403).json({ error: 'Apenas o profissional responsável pode liberar anexos clínicos confidenciais.' });
      }

      const release = Boolean(req.body?.releasedToPatient);
      await db.execute(
        'UPDATE documents SET released_to_patient = ?, released_by_user_id = ?, released_at = ? WHERE id = ?',
        [release ? 1 : 0, release ? auth.userId : null, release ? new Date().toISOString() : null, req.params.documentId]
      );

      res.json({ message: release ? 'Documento liberado ao portal do paciente.' : 'Documento retido.' });
    })
  );

  router.get(
    '/documents/:documentId/content',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const doc = await db.queryOne<{
        id: string;
        patient_id: string;
        uploaded_by_user_id: string;
        clinical_record_id: string | null;
        clinical_confidential: number;
        title: string;
        mime_type: string;
        storage_key: string;
        encryption_iv: string | null;
        encryption_tag: string | null;
        released_to_patient: number;
      }>('SELECT * FROM documents WHERE id = ? AND tenant_id = ?', [req.params.documentId, auth.tenantId!]);

      if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });

      if (auth.activeRole === UserRole.PATIENT) {
        if (doc.patient_id !== auth.patientId || !doc.released_to_patient) {
          await recordAudit(db, {
            tenantId: auth.tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'UNRELEASED_DOCUMENT_ACCESS_BLOCKED',
            resourceType: 'DOCUMENT',
            resourceId: String(doc.id),
            outcome: 'DENIED',
          });
          return res.status(403).json({ error: 'Documento não liberado para visualização.' });
        }
      } else if (doc.clinical_confidential) {
        if (auth.activeRole !== UserRole.PROFESSIONAL || !auth.professionalId) {
          await recordAudit(db, {
            tenantId: auth.tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'CLINICAL_ATTACHMENT_ACCESS_DENIED',
            resourceType: 'DOCUMENT',
            resourceId: String(doc.id),
            outcome: 'DENIED',
          });
          return res.status(403).json({ error: 'Anexo clínico protegido por sigilo profissional.' });
        }
        const isAuthor = doc.uploaded_by_user_id === auth.userId;
        if (!isAuthor) {
          const nowIso = new Date().toISOString();
          const share = await db.queryOne<{ id: string }>(
            `SELECT cs.id FROM clinical_shares cs
             LEFT JOIN clinical_records cr ON cr.id = ?
             WHERE cs.tenant_id = ?
               AND cs.patient_id = ?
               AND cs.target_professional_id = ?
               AND (cr.professional_id IS NULL OR cs.source_professional_id = cr.professional_id)
               AND cs.info_category IN ('ALL', 'ATTACHMENTS')
               AND cs.status = 'ACTIVE'
               AND cs.valid_until > ?
             LIMIT 1`,
            [doc.clinical_record_id, auth.tenantId!, doc.patient_id, auth.professionalId, nowIso]
          );
          if (!share) {
            await recordAudit(db, {
              tenantId: auth.tenantId,
              actorUserId: auth.userId,
              actorRole: auth.activeRole,
              action: 'CLINICAL_ATTACHMENT_ACCESS_DENIED',
              resourceType: 'DOCUMENT',
              resourceId: String(doc.id),
              outcome: 'DENIED',
            });
            return res.status(403).json({ error: 'Sem autorização ou compartilhamento válido para este anexo clínico.' });
          }
        }
      } else if (![UserRole.PROFESSIONAL, UserRole.CLINIC_MANAGER].includes(auth.activeRole as never)) {
        return res.status(403).json({ error: 'Sem permissão para acessar conteúdo de documentos.' });
      }

      if (doc.encryption_iv && doc.encryption_tag) {
        const content = await storage.readDecrypted(
          String(doc.storage_key),
          String(doc.encryption_iv),
          String(doc.encryption_tag)
        );
        const isText = doc.mime_type.startsWith('text/') || doc.mime_type === 'application/json';
        return res.json({
          id: doc.id,
          title: doc.title,
          mimeType: doc.mime_type,
          content: isText ? content.toString('utf8') : undefined,
          contentBase64: !isText ? content.toString('base64') : undefined,
        });
      }

      res.json({
        id: doc.id,
        title: doc.title,
        mimeType: doc.mime_type,
        content:
          'Declaração administrativa de comparecimento emitida pela clínica. Documento disponível no portal do paciente.',
      });
    })
  );

  return router;
}
