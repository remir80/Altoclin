import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { sha256 } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import { createPatientSchema, maskCPF, mergePatientSchema, normalizeDigits, UserRole } from '../../../../packages/shared/src/index.ts';

export function createPatientsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  // Listar pacientes da clínica (dados exclusivamente cadastrais/administrativos!)
  router.get(
    '/patients',
    requirePermission(db, 'patients:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const q = String(req.query.q || '').trim().toLowerCase();

      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT p.id, p.user_id AS "userId", p.full_name AS "fullName", p.social_name AS "socialName", p.birth_date AS "birthDate",
                p.cpf_masked AS "cpfMasked", p.phone, p.email, p.address, p.emergency_contact AS "emergencyContact",
                p.legal_guardian AS "legalGuardian", p.contact_preference AS "contactPreference",
                p.communication_consent AS "communicationConsent", p.insurance_info AS "insuranceInfo", p.created_at AS "createdAt"
         FROM patients p
         WHERE p.tenant_id = ? AND p.merged_into_patient_id IS NULL
         ORDER BY p.full_name ASC`,
        [tenantId]
      );

      let authorizedRows = rows;
      if (auth.activeRole === UserRole.PROFESSIONAL) {
        if (!auth.professionalId) {
          return res.json({ patients: [] });
        }
        const nowIso = new Date().toISOString();
        const linked = await db.queryAll<{ patient_id: string }>(
          `SELECT DISTINCT patient_id FROM appointments
           WHERE tenant_id = ? AND professional_id = ?
           UNION
           SELECT DISTINCT patient_id FROM clinical_shares
           WHERE tenant_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?`,
          [tenantId, auth.professionalId, tenantId, auth.professionalId, nowIso]
        );
        const allowedIds = new Set(linked.map((r) => r.patient_id));
        authorizedRows = rows.filter((p) => allowedIds.has(String(p.id)));
      }

      const filtered = q
        ? authorizedRows.filter(
            (p) =>
              String(p.fullName).toLowerCase().includes(q) ||
              String(p.socialName || '').toLowerCase().includes(q) ||
              String(p.phone).toLowerCase().includes(q) ||
              String(p.email || '').toLowerCase().includes(q)
          )
        : authorizedRows;

      res.json({
        patients: filtered.map((p) => ({
          ...p,
          communicationConsent: Boolean(p.communicationConsent),
        })),
      });
    })
  );

  // Buscar possíveis duplicados antes de cadastrar
  router.get(
    '/patients/duplicates',
    requirePermission(db, 'patients:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const fullName = String(req.query.fullName || '').trim().toLowerCase();
      const cpfDigits = normalizeDigits(String(req.query.cpf || ''));
      const phoneDigits = normalizeDigits(String(req.query.phone || ''));

      const all = await db.queryAll<{
        id: string;
        fullName: string;
        birthDate: string;
        cpfMasked: string | null;
        cpfHash: string | null;
        phone: string;
        email: string | null;
      }>(
        `SELECT id, full_name AS "fullName", birth_date AS "birthDate", cpf_masked AS "cpfMasked", cpf_hash AS "cpfHash", phone, email
         FROM patients WHERE tenant_id = ? AND merged_into_patient_id IS NULL`,
        [tenantId]
      );

      const cpfHash = cpfDigits.length === 11 ? sha256(cpfDigits) : null;
      const matches = all.filter((p) => {
        if (cpfHash && p.cpfHash === cpfHash) return true;
        if (phoneDigits.length >= 8 && normalizeDigits(p.phone) === phoneDigits) return true;
        if (fullName.length >= 4 && p.fullName.toLowerCase().includes(fullName)) return true;
        return false;
      });

      res.json({
        duplicates: matches.map(({ cpfHash: _ignored, ...rest }) => rest),
      });
    })
  );

  // Histórico administrativo do paciente (consultas + cobranças, ZERO notas clínicas)
  router.get(
    '/patients/:patientId/admin-history',
    requirePermission(db, 'patients:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const patient = await db.queryOne<{ id: string; tenant_id: string; fullName: string }>(
        'SELECT id, tenant_id, full_name AS "fullName" FROM patients WHERE id = ?',
        [req.params.patientId]
      );

      if (!patient || patient.tenant_id !== auth.tenantId) {
        return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });
      }

      if (auth.activeRole === UserRole.PROFESSIONAL) {
        if (!auth.professionalId) {
          return res.status(403).json({ error: 'Profissional sem vínculo com este paciente.' });
        }
        const nowIso = new Date().toISOString();
        const link = await db.queryOne<{ id: string }>(
          `SELECT id FROM appointments WHERE tenant_id = ? AND patient_id = ? AND professional_id = ?
           UNION ALL
           SELECT id FROM clinical_shares WHERE tenant_id = ? AND patient_id = ? AND target_professional_id = ? AND status = 'ACTIVE' AND valid_until > ?
           LIMIT 1`,
          [auth.tenantId, patient.id, auth.professionalId, auth.tenantId, patient.id, auth.professionalId, nowIso]
        );
        if (!link) {
          return res.status(403).json({ error: 'Paciente não vinculado aos seus atendimentos ou compartilhamentos autorizados.' });
        }
      }

      const appointments = await db.queryAll(
        `SELECT a.id, a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc", a.status,
                p.full_name AS "professionalName", p.specialty, s.name AS "serviceName", u.name AS "unitName"
         FROM appointments a
         JOIN professionals p ON p.id = a.professional_id
         JOIN services s ON s.id = a.service_id
         JOIN clinic_units u ON u.id = a.unit_id
         WHERE a.tenant_id = ? AND a.patient_id = ?
         ORDER BY a.start_at_utc DESC`,
        [auth.tenantId, patient.id]
      );

      res.json({ patient, appointments });
    })
  );

  // Cadastrar paciente com verificação opcional de duplicidade
  router.post(
    '/patients',
    requirePermission(db, 'patients:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createPatientSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do paciente inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const cpfDigits = d.cpf ? normalizeDigits(d.cpf) : '';
      const cpfHash = cpfDigits.length === 11 ? sha256(cpfDigits) : null;

      if (cpfHash && !req.body?.ignoreDuplicateWarning) {
        const existing = await db.queryOne<{ id: string; full_name: string }>(
          'SELECT id, full_name FROM patients WHERE tenant_id = ? AND cpf_hash = ? AND merged_into_patient_id IS NULL',
          [tenantId, cpfHash]
        );
        if (existing) {
          return res.status(409).json({
            error: `Possível cadastro duplicado encontrado: ${existing.full_name}. Utilize a mesclagem segura se necessário.`,
            code: 'DUPLICATE_PATIENT_DETECTED',
            existingPatientId: existing.id,
          });
        }
      }

      const id = `pat-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      await db.execute(
        `INSERT INTO patients (
           id, tenant_id, full_name, social_name, birth_date, cpf_masked, cpf_hash, phone, email, address,
           emergency_contact, legal_guardian, contact_preference, communication_consent, insurance_info, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tenantId,
          d.fullName.trim(),
          d.socialName?.trim() || null,
          d.birthDate,
          d.cpf ? maskCPF(d.cpf) : null,
          cpfHash,
          d.phone.trim(),
          d.email ? d.email.trim().toLowerCase() : null,
          d.address?.trim() || null,
          d.emergencyContact?.trim() || null,
          d.legalGuardian?.trim() || null,
          d.contactPreference,
          d.communicationConsent ? 1 : 0,
          d.insuranceInfo?.trim() || null,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PATIENT_CREATED',
        resourceType: 'PATIENT',
        resourceId: id,
        outcome: 'ALLOWED',
      });

      res.status(201).json({ id, message: 'Paciente cadastrado com sucesso.' });
    })
  );

  router.patch(
    '/patients/:patientId',
    requirePermission(db, 'patients:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const current = await db.queryOne<{
        full_name: string;
        social_name: string | null;
        phone: string;
        email: string | null;
        address: string | null;
        emergency_contact: string | null;
        legal_guardian: string | null;
        contact_preference: string;
        communication_consent: number;
        insurance_info: string | null;
      }>('SELECT * FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL', [
        req.params.patientId,
        auth.tenantId!,
      ]);

      if (!current) return res.status(404).json({ error: 'Paciente não encontrado.' });

      const parsed = createPatientSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      await db.execute(
        `UPDATE patients
         SET full_name = ?, social_name = ?, phone = ?, email = ?, address = ?, emergency_contact = ?,
             legal_guardian = ?, contact_preference = ?, communication_consent = ?, insurance_info = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          d.fullName ?? current.full_name,
          d.socialName !== undefined ? d.socialName : current.social_name,
          d.phone ?? current.phone,
          d.email !== undefined ? d.email : current.email,
          d.address !== undefined ? d.address : current.address,
          d.emergencyContact !== undefined ? d.emergencyContact : current.emergency_contact,
          d.legalGuardian !== undefined ? d.legalGuardian : current.legal_guardian,
          d.contactPreference ?? current.contact_preference,
          d.communicationConsent !== undefined ? (d.communicationConsent ? 1 : 0) : current.communication_consent,
          d.insuranceInfo !== undefined ? d.insuranceInfo : current.insurance_info,
          req.params.patientId,
          auth.tenantId!,
        ]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PATIENT_UPDATED',
        resourceType: 'PATIENT',
        resourceId: req.params.patientId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Cadastro do paciente atualizado.' });
    })
  );

  // Procedimento seguro e transacional de mesclagem de cadastros duplicados
  router.post(
    '/patients/merge',
    requirePermission(db, 'patients:merge'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = mergePatientSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de mesclagem inválidos.' });
      }
      const { primaryPatientId, duplicatePatientId, reason } = parsed.data;
      if (primaryPatientId === duplicatePatientId) {
        return res.status(400).json({ error: 'Selecione dois pacientes diferentes para mesclar.' });
      }

      const primary = await db.queryOne(
        'SELECT id FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [primaryPatientId, tenantId]
      );
      const duplicate = await db.queryOne(
        'SELECT id FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [duplicatePatientId, tenantId]
      );

      if (!primary || !duplicate) {
        return res.status(404).json({ error: 'Um ou ambos os pacientes não foram encontrados nesta clínica.' });
      }

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE appointments SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE waiting_list SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE financial_entries SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE documents SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE clinical_records SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE clinical_shares SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE clinical_voice_consents SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE clinical_voice_sessions SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE issued_documents SET patient_id = ? WHERE patient_id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);
        await tx.execute('UPDATE patients SET merged_into_patient_id = ? WHERE id = ? AND tenant_id = ?', [
          primaryPatientId,
          duplicatePatientId,
          tenantId,
        ]);

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'PATIENT_MERGED',
          resourceType: 'PATIENT',
          resourceId: primaryPatientId,
          outcome: 'ALLOWED',
          details: { mergedFromPatientId: duplicatePatientId, reason },
        });
      });

      res.json({ message: 'Cadastros mesclados com integridade e trilha de auditoria.' });
    })
  );

  return router;
}
