import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { hashPassword } from '../lib/crypto.ts';
import { recordAudit } from '../lib/audit.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  AccountStatus,
  clinicUnitSchema,
  CouncilType,
  createClinicSchema,
  DEFAULT_SPECIALTY_TEMPLATES,
  imageDataOrUrlSchema,
  socialLinksSchema,
  SubscriptionStatus,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createTenantsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  // Platform Admin: listar todas as clínicas (sem dados clínicos!)
  router.get(
    '/platform/clinics',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (_req, res) => {
      const clinics = await db.queryAll(
        `SELECT c.id, c.fantasy_name AS "fantasyName", c.corporate_name AS "corporateName", c.cnpj,
                c.address, c.phone, c.email, c.logo_url AS "logoUrl", c.slogan, c.timezone,
                c.subscription_status AS "subscriptionStatus", c.created_at AS "createdAt",
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id) AS "usersCount",
                (SELECT COUNT(*) FROM professionals p WHERE p.tenant_id = c.id) AS "professionalsCount",
                (SELECT COUNT(*) FROM clinic_units cu WHERE cu.tenant_id = c.id) AS "unitsCount"
         FROM clinics c ORDER BY c.created_at DESC`
      );
      res.json({ clinics });
    })
  );

  // Platform Admin: cadastrar nova clínica
  router.post(
    '/platform/clinics',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const parsed = createClinicSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados da clínica inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const dup = await db.queryOne('SELECT id FROM clinics WHERE cnpj = ?', [d.cnpj]);
      if (dup) return res.status(409).json({ error: 'CNPJ já cadastrado na plataforma.' });

      const clinicId = `tenant-${crypto.randomUUID().slice(0, 8)}`;
      const unitId = `unit-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      const defaultSchedule = [
        { dayOfWeek: 0, startTime: '00:00', endTime: '00:00', enabled: false },
        { dayOfWeek: 1, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 2, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 3, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 4, startTime: '08:00', endTime: '18:00', enabled: true },
        { dayOfWeek: 5, startTime: '08:00', endTime: '17:00', enabled: true },
        { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', enabled: false },
      ];
      const defaultSettings = {
        cancellationPolicyHours: 24,
        noShowFeePercent: 50,
        allowPatientSelfSchedule: true,
        extraordinaryAccess: {
          receptionCanApprove: true,
          receptionMaxMinutes: 60,
          managerMaxMinutes: 240,
          activationDeadlineMinutes: 15,
          maxActivationAttempts: 5,
          inactivityTimeoutMinutes: 30,
          requireMfaWhenEnabled: true,
        },
        retentionPolicyDays: 1825,
        voiceAudioRetentionHours: 24,
        backupSchedule: 'Diário às 02:00 UTC',
      };
      const socialJson = JSON.stringify(d.socialLinks || {});

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `INSERT INTO clinics (
             id, fantasy_name, corporate_name, cnpj, address, phone, email,
             website, social_links_json, slogan, logo_url, primary_color, accent_color,
             timezone, business_hours_json, settings_json, subscription_status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            clinicId,
            d.fantasyName,
            d.corporateName,
            d.cnpj,
            d.address,
            d.phone,
            d.email,
            d.website || null,
            socialJson,
            d.slogan || null,
            d.logoUrl || null,
            d.primaryColor || '#134E52',
            d.accentColor || '#388D72',
            d.timezone,
            JSON.stringify(defaultSchedule),
            JSON.stringify(defaultSettings),
            d.subscriptionStatus,
            nowIso,
          ]
        );

        await tx.execute(
          `INSERT INTO clinic_units (
             id, tenant_id, name, corporate_name, cnpj, address, phone, email, website, social_links_json, active
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            unitId,
            clinicId,
            'Unidade Matriz',
            d.corporateName,
            d.cnpj,
            d.address,
            d.phone,
            d.email,
            d.website || null,
            socialJson,
          ]
        );

        if (d.managerEmail && d.managerName) {
          const mgrId = crypto.randomUUID();
          await tx.execute(
            `INSERT INTO users (id, tenant_id, name, email, password_hash, status, email_verified, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
            [mgrId, clinicId, d.managerName, d.managerEmail.toLowerCase(), hashPassword('Conecta@2026'), AccountStatus.ACTIVE, nowIso]
          );
          await tx.execute(
            'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [crypto.randomUUID(), mgrId, clinicId, UserRole.CLINIC_MANAGER, req.auth!.userId, nowIso]
          );
        }

        for (const tpl of DEFAULT_SPECIALTY_TEMPLATES) {
          await tx.execute(
            `INSERT INTO clinical_specialty_templates (
               id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, created_by, updated_at, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
            [
              `tpl-${clinicId.replace(/^tenant-/, '')}-${tpl.specialtyName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
              clinicId,
              tpl.specialtyName,
              tpl.title,
              tpl.description,
              JSON.stringify(tpl.fields),
              req.auth!.userId,
              nowIso,
              nowIso,
            ]
          );
        }

        await recordAudit(tx, {
          tenantId: clinicId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.activeRole,
          action: 'CLINIC_CREATED',
          resourceType: 'CLINIC',
          resourceId: clinicId,
          outcome: 'ALLOWED',
          details: { fantasyName: d.fantasyName, cnpj: d.cnpj },
        });
      });

      res.status(201).json({ id: clinicId, message: 'Clínica criada com isolamento dedicado.' });
    })
  );

  // Platform Admin: atualizar status SaaS da assinatura
  router.patch(
    '/platform/clinics/:clinicId/subscription',
    requirePermission(db, 'platform:tenants:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { clinicId } = req.params;
      const status = req.body?.subscriptionStatus;
      if (!Object.values(SubscriptionStatus).includes(status)) {
        return res.status(400).json({ error: 'Status de assinatura inválido.' });
      }
      await db.execute('UPDATE clinics SET subscription_status = ? WHERE id = ?', [status, clinicId]);
      await recordAudit(db, {
        tenantId: clinicId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_SUBSCRIPTION_UPDATED',
        resourceType: 'CLINIC',
        resourceId: clinicId,
        outcome: 'ALLOWED',
        details: { subscriptionStatus: status },
      });
      res.json({ message: 'Assinatura atualizada.' });
    })
  );

  // Clínica atual: ler configurações, unidades, salas, especialidades e serviços
  router.get(
    '/clinic/overview',
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Usuário de plataforma não está vinculado a uma clínica específica.' });
      }
      const clinic = (await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]))!;
      const rawUnits = await db.queryAll<Record<string, unknown>>(
        `SELECT id, name, corporate_name AS "corporateName", cnpj, address, phone, email, website,
                social_links_json AS "socialLinksJson", active
         FROM clinic_units WHERE tenant_id = ? ORDER BY name`,
        [tenantId]
      );
      const clinicSocialLinks = safeParseJson(clinic.social_links_json, {});
      const units = rawUnits.map((u) => ({
        id: String(u.id),
        name: String(u.name),
        corporateName: u.corporateName ? String(u.corporateName) : String(clinic.corporate_name || ''),
        cnpj: u.cnpj ? String(u.cnpj) : String(clinic.cnpj || ''),
        address: String(u.address),
        phone: String(u.phone),
        email: u.email ? String(u.email) : String(clinic.email || ''),
        website: u.website !== null && u.website !== undefined ? String(u.website) : (clinic.website ? String(clinic.website) : ''),
        socialLinks: u.socialLinksJson ? safeParseJson(u.socialLinksJson, clinicSocialLinks) : clinicSocialLinks,
        active: Boolean(u.active),
      }));

      const rooms = await db.queryAll(
        'SELECT id, unit_id AS "unitId", name, resource, active FROM clinic_rooms WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );
      const specialties = await db.queryAll(
        'SELECT id, name, council_type AS "councilType", active FROM specialties WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );
      const services = await db.queryAll(
        'SELECT id, specialty_name AS "specialtyName", name, duration_minutes AS "durationMinutes", price_cents AS "priceCents", active FROM services WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );

      res.json({
        clinic: {
          id: clinic.id,
          fantasyName: clinic.fantasy_name,
          corporateName: clinic.corporate_name,
          cnpj: clinic.cnpj,
          address: clinic.address,
          phone: clinic.phone,
          email: clinic.email,
          website: clinic.website ?? '',
          socialLinks: clinicSocialLinks,
          slogan: clinic.slogan ?? '',
          logoUrl: clinic.logo_url ?? null,
          primaryColor: clinic.primary_color,
          accentColor: clinic.accent_color,
          timezone: clinic.timezone,
          businessHours: JSON.parse(String(clinic.business_hours_json)),
          settings: JSON.parse(String(clinic.settings_json)),
          subscriptionStatus: clinic.subscription_status,
        },
        units,
        rooms,
        specialties,
        services,
      });
    })
  );

  router.patch(
    '/clinic/settings',
    requirePermission(db, 'clinic:settings:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const current = (await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]))!;
      const body = req.body || {};

      if (body.logoUrl !== undefined) {
        const logoValidation = imageDataOrUrlSchema.safeParse(body.logoUrl);
        if (!logoValidation.success) {
          return res.status(400).json({ error: logoValidation.error.issues[0]?.message || 'Logo inválida.' });
        }
      }
      if (body.socialLinks !== undefined) {
        const socialValidation = socialLinksSchema.safeParse(body.socialLinks);
        if (!socialValidation.success) {
          return res.status(400).json({ error: 'Redes sociais inválidas.' });
        }
      }

      const rawSettings = {
        ...JSON.parse(String(current.settings_json)),
        ...(body.settings || {}),
      };
      if (rawSettings.voiceAudioRetentionHours !== undefined) {
        const hrs = Number(rawSettings.voiceAudioRetentionHours);
        if (!Number.isFinite(hrs) || hrs < 1 || hrs > 720) {
          return res.status(400).json({ error: 'A retenção temporária de áudio deve estar entre 1 e 720 horas.' });
        }
        rawSettings.voiceAudioRetentionHours = Math.trunc(hrs);
      }
      const nextSettings = rawSettings;
      const nextSocial =
        body.socialLinks !== undefined
          ? JSON.stringify(body.socialLinks || {})
          : (current.social_links_json ? String(current.social_links_json) : '{}');

      await db.execute(
        `UPDATE clinics SET
           fantasy_name = ?,
           corporate_name = ?,
           cnpj = ?,
           address = ?,
           phone = ?,
           email = ?,
           website = ?,
           social_links_json = ?,
           slogan = ?,
           logo_url = ?,
           timezone = ?,
           primary_color = ?,
           accent_color = ?,
           settings_json = ?
         WHERE id = ?`,
        [
          body.fantasyName !== undefined ? String(body.fantasyName).trim() || String(current.fantasy_name) : String(current.fantasy_name),
          body.corporateName !== undefined ? String(body.corporateName).trim() || String(current.corporate_name) : String(current.corporate_name),
          body.cnpj !== undefined ? String(body.cnpj).trim() || String(current.cnpj) : String(current.cnpj),
          body.address !== undefined ? String(body.address).trim() || String(current.address) : String(current.address),
          body.phone !== undefined ? String(body.phone).trim() || String(current.phone) : String(current.phone),
          body.email !== undefined ? String(body.email).trim() || String(current.email) : String(current.email),
          body.website !== undefined ? (body.website ? String(body.website).trim() : null) : (current.website ? String(current.website) : null),
          nextSocial,
          body.slogan !== undefined ? (body.slogan ? String(body.slogan).trim() : null) : (current.slogan ? String(current.slogan) : null),
          body.logoUrl !== undefined ? (body.logoUrl || null) : (current.logo_url ? String(current.logo_url) : null),
          body.timezone || String(current.timezone),
          body.primaryColor || String(current.primary_color),
          body.accentColor || String(current.accent_color),
          JSON.stringify(nextSettings),
          tenantId,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_SETTINGS_UPDATED',
        resourceType: 'CLINIC',
        resourceId: tenantId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Configurações da clínica atualizadas.' });
    })
  );

  router.post(
    '/clinic/units',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const parsed = clinicUnitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados da unidade inválidos.' });
      }
      const d = parsed.data;
      const clinic = await db.queryOne<Record<string, unknown>>('SELECT * FROM clinics WHERE id = ?', [tenantId]);
      const id = `unit-${crypto.randomUUID().slice(0, 8)}`;

      await db.execute(
        `INSERT INTO clinic_units (
           id, tenant_id, name, corporate_name, cnpj, address, phone, email, website, social_links_json, active
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tenantId,
          d.name.trim(),
          d.corporateName?.trim() || (clinic?.corporate_name ? String(clinic.corporate_name) : null),
          d.cnpj?.trim() || (clinic?.cnpj ? String(clinic.cnpj) : null),
          d.address.trim(),
          d.phone.trim(),
          d.email?.trim() || (clinic?.email ? String(clinic.email) : null),
          d.website?.trim() || (clinic?.website ? String(clinic.website) : null),
          JSON.stringify(d.socialLinks || safeParseJson(clinic?.social_links_json, {})),
          d.active === false ? 0 : 1,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_UNIT_CREATED',
        resourceType: 'CLINIC_UNIT',
        resourceId: id,
        outcome: 'ALLOWED',
      });
      res.status(201).json({ id });
    })
  );

  router.patch(
    '/clinic/units/:unitId',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { unitId } = req.params;
      const existing = await db.queryOne<{ id: string; tenant_id: string }>(
        'SELECT id, tenant_id FROM clinic_units WHERE id = ?',
        [unitId]
      );
      if (!existing || existing.tenant_id !== tenantId) {
        return res.status(404).json({ error: 'Unidade não encontrada nesta clínica.' });
      }
      const parsed = clinicUnitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados da unidade inválidos.' });
      }
      const d = parsed.data;

      await db.execute(
        `UPDATE clinic_units SET
           name = ?,
           corporate_name = ?,
           cnpj = ?,
           address = ?,
           phone = ?,
           email = ?,
           website = ?,
           social_links_json = ?,
           active = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          d.name.trim(),
          d.corporateName?.trim() || null,
          d.cnpj?.trim() || null,
          d.address.trim(),
          d.phone.trim(),
          d.email?.trim() || null,
          d.website?.trim() || null,
          JSON.stringify(d.socialLinks || {}),
          d.active === false ? 0 : 1,
          unitId,
          tenantId,
        ]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_UNIT_UPDATED',
        resourceType: 'CLINIC_UNIT',
        resourceId: unitId,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Unidade atualizada com sucesso.' });
    })
  );

  router.post(
    '/clinic/rooms',
    requirePermission(db, 'clinic:units:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { unitId, name, resource } = req.body || {};
      const unit = await db.queryOne('SELECT id FROM clinic_units WHERE id = ? AND tenant_id = ?', [unitId, tenantId]);
      if (!unit) return res.status(404).json({ error: 'Unidade não encontrada nesta clínica.' });
      const id = `room-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO clinic_rooms (id, tenant_id, unit_id, name, resource, active) VALUES (?, ?, ?, ?, ?, 1)',
        [id, tenantId, unitId, name, resource || null]
      );
      res.status(201).json({ id });
    })
  );

  router.post(
    '/clinic/specialties',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const name = String(req.body?.name || '').trim();
      const rawCouncil = String(req.body?.councilType || '').trim();
      const allowedCouncils = new Set<string>(Object.values(CouncilType));
      const councilType = rawCouncil ? (allowedCouncils.has(rawCouncil) ? rawCouncil : null) : CouncilType.OUTRO;
      if (name.length < 2) return res.status(400).json({ error: 'Informe o nome da especialização.' });
      if (!councilType) return res.status(400).json({ error: 'Tipo de registro profissional inválido.' });
      const existing = await db.queryOne<{ id: string }>(
        'SELECT id FROM specialties WHERE tenant_id = ? AND LOWER(name) = LOWER(?)',
        [tenantId, name]
      );
      if (existing) {
        return res.status(409).json({ error: 'Esta especialização já está cadastrada nesta clínica.' });
      }
      const id = `spec-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO specialties (id, tenant_id, name, council_type, active) VALUES (?, ?, ?, ?, 1)',
        [id, tenantId, name, councilType]
      );
      res.status(201).json({ id, name, councilType, active: true });
    })
  );

  router.patch(
    '/clinic/specialties/:id',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { id } = req.params;
      const current = await db.queryOne<{ id: string; name: string; council_type: string | null; active: number }>(
        'SELECT id, name, council_type, active FROM specialties WHERE id = ? AND tenant_id = ?',
        [id, tenantId]
      );
      if (!current) return res.status(404).json({ error: 'Especialização não encontrada nesta clínica.' });

      const nextName = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
      if (nextName.length < 2) return res.status(400).json({ error: 'Informe o nome da especialização.' });

      const allowedCouncils = new Set<string>(Object.values(CouncilType));
      let nextCouncil = current.council_type || CouncilType.OUTRO;
      if (req.body?.councilType !== undefined) {
        const candidate = String(req.body.councilType || '').trim();
        if (!allowedCouncils.has(candidate)) {
          return res.status(400).json({ error: 'Tipo de registro profissional inválido.' });
        }
        nextCouncil = candidate;
      }

      const duplicate = await db.queryOne<{ id: string }>(
        'SELECT id FROM specialties WHERE tenant_id = ? AND LOWER(name) = LOWER(?) AND id <> ?',
        [tenantId, nextName, id]
      );
      if (duplicate) {
        return res.status(409).json({ error: 'Já existe outra especialização com este nome nesta clínica.' });
      }

      const nextActive = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(current.active);
      await db.execute(
        'UPDATE specialties SET name = ?, council_type = ?, active = ? WHERE id = ? AND tenant_id = ?',
        [nextName, nextCouncil, nextActive, id, tenantId]
      );
      res.json({ id, name: nextName, councilType: nextCouncil, active: Boolean(nextActive) });
    })
  );

  router.post(
    '/clinic/services',
    requirePermission(db, 'clinic:services:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { specialtyName, name, durationMinutes, priceCents } = req.body || {};
      if (!specialtyName || !name || !durationMinutes || priceCents == null) {
        return res.status(400).json({ error: 'Dados do serviço incompletos.' });
      }
      const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        'INSERT INTO services (id, tenant_id, specialty_name, name, duration_minutes, price_cents, active) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [id, tenantId, specialtyName, name, Number(durationMinutes), Number(priceCents)]
      );
      res.status(201).json({ id });
    })
  );

  return router;
}
