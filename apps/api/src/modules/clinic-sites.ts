import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { AppDatabase } from '../db/database.ts';
import { recordAudit } from '../lib/audit.ts';
import {
  asyncRoute,
  authenticateSession,
  createRateLimiter,
  requirePermission,
  type AuthedRequest,
} from '../middleware/security.ts';
import { imageDataOrUrlSchema } from '../../../../packages/shared/src/index.ts';

export type ClinicSiteTemplateKey = 'MODERNA' | 'ESPECIALIDADES' | 'ACOLHEDOR' | 'CONSULTORIO';

export interface ClinicSiteFaqItem {
  question: string;
  answer: string;
}

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'assets',
  'auth',
  'clinic',
  'clinicas',
  'config',
  'dashboard',
  'health',
  'login',
  'logout',
  'public',
  'register',
  's',
  'site',
  'sites',
  'static',
  'webhooks',
]);

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const faqItemSchema = z.object({
  question: z.string().trim().min(3, 'Pergunta muito curta.').max(200),
  answer: z.string().trim().min(3, 'Resposta muito curta.').max(1000),
});

const clinicSiteUpdateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'O endereço (slug) deve ter pelo menos 2 caracteres.')
    .max(64, 'O endereço (slug) deve ter no máximo 64 caracteres.')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use apenas letras minúsculas, números e hífens no endereço.'),
  isPublished: z.boolean().optional(),
  templateKey: z.enum(['MODERNA', 'ESPECIALIDADES', 'ACOLHEDOR', 'CONSULTORIO']),
  heroTitle: z.string().trim().max(140).optional().nullable(),
  heroSubtitle: z.string().trim().max(420).optional().nullable(),
  heroImageUrl: imageDataOrUrlSchema,
  ctaLabel: z.string().trim().max(60).optional().nullable(),
  aboutTitle: z.string().trim().max(120).optional().nullable(),
  aboutText: z.string().trim().max(2400).optional().nullable(),
  openingHoursText: z.string().trim().max(300).optional().nullable(),
  whatsappNumber: z.string().trim().max(40).optional().nullable(),
  showAbout: z.boolean(),
  showSpecialties: z.boolean(),
  showProfessionals: z.boolean(),
  showUnits: z.boolean(),
  showFaq: z.boolean(),
  showWhatsappButton: z.boolean(),
  faq: z.array(faqItemSchema).max(12).default([]),
  seoTitle: z.string().trim().max(120).optional().nullable(),
  seoDescription: z.string().trim().max(260).optional().nullable(),
  customDomain: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine(
      (v) => !v || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v),
      'Informe um domínio válido sem http:// (ex.: www.suaclinica.com.br).'
    )
    .optional()
    .nullable(),
});

const publishSchema = z.object({
  isPublished: z.boolean(),
});

export function slugifyClinicName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!base || base.length < 2 || RESERVED_SLUGS.has(base)) {
    return `clinica-${crypto.randomBytes(2).toString('hex')}`;
  }
  return base;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeSocialLinks(raw: string | null | undefined): {
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  whatsapp: string | null;
} {
  const parsed = safeJsonParse<Record<string, unknown>>(raw, {});
  const pick = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    instagram: pick(parsed.instagram),
    facebook: pick(parsed.facebook),
    linkedin: pick(parsed.linkedin),
    whatsapp: pick(parsed.whatsapp),
  };
}

function defaultFaqForClinic(fantasyName: string): ClinicSiteFaqItem[] {
  return [
    {
      question: 'Como faço para agendar uma consulta?',
      answer: `Você pode solicitar seu agendamento pelo botão "Agendar consulta" nesta página, criando seu acesso de paciente na ${fantasyName}, ou entrando em contato pelo WhatsApp.`,
    },
    {
      question: 'Quais são os horários de atendimento?',
      answer: 'Atendemos com horário marcado de segunda a sexta-feira. Confira os telefones e endereços das nossas unidades logo acima para confirmar disponibilidade.',
    },
    {
      question: 'Como acompanho meus documentos e consultas?',
      answer: 'Após aprovação do seu cadastro, você acessa o Portal do Paciente para consultar agendamentos, equipe disponível e documentos liberados pela clínica.',
    },
  ];
}

function sanitizeHexColor(value: string | null | undefined, fallback: string): string {
  return value && HEX_COLOR_REGEX.test(value.trim()) ? value.trim() : fallback;
}

interface ClinicRow {
  id: string;
  fantasy_name: string;
  corporate_name: string;
  address: string;
  phone: string;
  email: string;
  website: string | null;
  social_links_json: string | null;
  slogan: string | null;
  logo_url: string | null;
  primary_color: string | null;
  accent_color: string | null;
  subscription_status: string;
}

interface ClinicSiteRow {
  id: string;
  tenant_id: string;
  slug: string;
  is_published: number;
  template_key: ClinicSiteTemplateKey;
  hero_title: string | null;
  hero_subtitle: string | null;
  hero_image_url: string | null;
  cta_label: string | null;
  about_title: string | null;
  about_text: string | null;
  opening_hours_text: string | null;
  whatsapp_number: string | null;
  show_about: number;
  show_specialties: number;
  show_professionals: number;
  show_units: number;
  show_faq: number;
  show_whatsapp_button: number;
  faq_json: string | null;
  seo_title: string | null;
  seo_description: string | null;
  custom_domain: string | null;
  created_at: string;
  updated_at: string;
}

async function loadPublicBundleForClinic(db: AppDatabase, clinic: ClinicRow, siteRow?: ClinicSiteRow) {
  const [units, specialties, professionals, services] = await Promise.all([
    db.queryAll<{
      id: string;
      name: string;
      address: string;
      phone: string;
      email: string | null;
      website: string | null;
      social_links_json: string | null;
    }>(
      `SELECT id, name, address, phone, email, website, social_links_json
       FROM clinic_units
       WHERE tenant_id = ? AND active = 1
       ORDER BY name ASC`,
      [clinic.id]
    ),
    db.queryAll<{
      id: string;
      name: string;
      council_type: string | null;
    }>(
      `SELECT id, name, council_type
       FROM specialties
       WHERE tenant_id = ? AND active = 1
       ORDER BY name ASC`,
      [clinic.id]
    ),
    db.queryAll<{
      id: string;
      full_name: string;
      specialty: string;
      council_type: string;
      council_number: string;
      council_uf: string;
      avatar_url: string | null;
    }>(
      `SELECT id, full_name, specialty, council_type, council_number, council_uf, avatar_url
       FROM professionals
       WHERE tenant_id = ? AND active = 1 AND verification_status = 'VERIFIED'
       ORDER BY full_name ASC`,
      [clinic.id]
    ),
    db.queryAll<{
      id: string;
      specialty_name: string;
      name: string;
      duration_minutes: number;
    }>(
      `SELECT id, specialty_name, name, duration_minutes
       FROM services
       WHERE tenant_id = ? AND active = 1
       ORDER BY specialty_name ASC, name ASC`,
      [clinic.id]
    ),
  ]);

  const socialLinks = normalizeSocialLinks(clinic.social_links_json);
  const defaultWhatsapp = socialLinks.whatsapp || clinic.phone || '';
  const defaultSlug = slugifyClinicName(clinic.fantasy_name);

  const parsedFaq = siteRow?.faq_json
    ? safeJsonParse<ClinicSiteFaqItem[]>(siteRow.faq_json, defaultFaqForClinic(clinic.fantasy_name))
    : defaultFaqForClinic(clinic.fantasy_name);

  const site = {
    configured: Boolean(siteRow),
    slug: siteRow?.slug ?? defaultSlug,
    isPublished: Boolean(siteRow?.is_published),
    templateKey: (siteRow?.template_key ?? 'MODERNA') as ClinicSiteTemplateKey,
    heroTitle: siteRow?.hero_title ?? `Cuidado integrado em saúde na ${clinic.fantasy_name}`,
    heroSubtitle:
      siteRow?.hero_subtitle ??
      clinic.slogan ??
      'Atendimento multiprofissional com acolhimento, horário marcado e portal do paciente integrado.',
    heroImageUrl: siteRow?.hero_image_url ?? null,
    ctaLabel: siteRow?.cta_label ?? 'Agendar consulta',
    aboutTitle: siteRow?.about_title ?? `Sobre a ${clinic.fantasy_name}`,
    aboutText:
      siteRow?.about_text ??
      'Reunimos profissionais qualificados em um ambiente pensado para oferecer acolhimento, clareza no acompanhamento e facilidade no agendamento de consultas.',
    openingHoursText: siteRow?.opening_hours_text ?? 'Segunda a sexta, das 08h às 18h',
    whatsappNumber: siteRow?.whatsapp_number ?? defaultWhatsapp,
    showAbout: siteRow ? Boolean(siteRow.show_about) : true,
    showSpecialties: siteRow ? Boolean(siteRow.show_specialties) : true,
    showProfessionals: siteRow ? Boolean(siteRow.show_professionals) : true,
    showUnits: siteRow ? Boolean(siteRow.show_units) : true,
    showFaq: siteRow ? Boolean(siteRow.show_faq) : true,
    showWhatsappButton: siteRow ? Boolean(siteRow.show_whatsapp_button) : true,
    faq: Array.isArray(parsedFaq) ? parsedFaq : [],
    seoTitle: siteRow?.seo_title ?? clinic.fantasy_name,
    seoDescription:
      siteRow?.seo_description ??
      clinic.slogan ??
      `Conheça a ${clinic.fantasy_name}, especialidades, equipe e como agendar sua consulta.`,
    customDomain: siteRow?.custom_domain ?? null,
    updatedAt: siteRow?.updated_at ?? null,
  };

  return {
    clinic: {
      id: clinic.id,
      fantasyName: clinic.fantasy_name,
      slogan: clinic.slogan ?? null,
      logoUrl: clinic.logo_url ?? null,
      primaryColor: sanitizeHexColor(clinic.primary_color, '#134E52'),
      accentColor: sanitizeHexColor(clinic.accent_color, '#388D72'),
      address: clinic.address,
      phone: clinic.phone,
      email: clinic.email,
      website: clinic.website ?? null,
      socialLinks,
    },
    site,
    units: units.map((u) => ({
      id: u.id,
      name: u.name,
      address: u.address,
      phone: u.phone,
      email: u.email ?? null,
      website: u.website ?? null,
      socialLinks: normalizeSocialLinks(u.social_links_json),
    })),
    specialties: specialties.map((s) => ({
      id: s.id,
      name: s.name,
      councilType: s.council_type ?? null,
    })),
    professionals: professionals.map((p) => ({
      id: p.id,
      fullName: p.full_name,
      specialty: p.specialty,
      councilType: p.council_type,
      councilNumber: p.council_number,
      councilUf: p.council_uf,
      avatarUrl: p.avatar_url ?? null,
    })),
    services: services.map((sv) => ({
      id: sv.id,
      specialtyName: sv.specialty_name,
      name: sv.name,
      durationMinutes: Number(sv.duration_minutes ?? 50),
    })),
  };
}

export function createPublicClinicSitesRouter(db: AppDatabase): Router {
  const router = Router();
  const publicLimiter = createRateLimiter(120, 60_000);

  router.get(
    '/:slug',
    publicLimiter,
    asyncRoute(async (req, res) => {
      const slug = String(req.params.slug || '')
        .trim()
        .toLowerCase();
      if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        return res.status(404).json({ error: 'Site não encontrado.' });
      }

      const siteRow = await db.queryOne<ClinicSiteRow>(
        'SELECT * FROM clinic_sites WHERE slug = ? AND is_published = 1',
        [slug]
      );
      if (!siteRow) {
        return res.status(404).json({ error: 'Site não encontrado ou ainda não publicado.' });
      }

      const clinic = await db.queryOne<ClinicRow>(
        `SELECT id, fantasy_name, corporate_name, address, phone, email, website,
                social_links_json, slogan, logo_url, primary_color, accent_color,
                subscription_status
         FROM clinics
         WHERE id = ? AND subscription_status IN ('ACTIVE', 'TRIAL')`,
        [siteRow.tenant_id]
      );
      if (!clinic) {
        return res.status(404).json({ error: 'Site temporariamente indisponível.' });
      }

      const bundle = await loadPublicBundleForClinic(db, clinic, siteRow);
      res.setHeader('Cache-Control', 'no-store');
      res.json(bundle);
    })
  );

  return router;
}

export function createClinicSiteManagerRouter(db: AppDatabase): Router {
  const router = Router();

  router.use(authenticateSession(db));
  router.use(requirePermission(db, 'clinic:settings:manage'));

  router.get(
    '/',
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Esta operação exige uma clínica vinculada.' });
      }

      const clinic = await db.queryOne<ClinicRow>(
        `SELECT id, fantasy_name, corporate_name, address, phone, email, website,
                social_links_json, slogan, logo_url, primary_color, accent_color,
                subscription_status
         FROM clinics WHERE id = ?`,
        [tenantId]
      );
      if (!clinic) {
        return res.status(404).json({ error: 'Clínica não encontrada.' });
      }

      const siteRow = await db.queryOne<ClinicSiteRow>(
        'SELECT * FROM clinic_sites WHERE tenant_id = ?',
        [tenantId]
      );

      const bundle = await loadPublicBundleForClinic(db, clinic, siteRow);
      res.json(bundle);
    })
  );

  router.put(
    '/',
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Esta operação exige uma clínica vinculada.' });
      }

      const parsed = clinicSiteUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Dados do site inválidos.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      if (RESERVED_SLUGS.has(d.slug)) {
        return res.status(400).json({
          error: `O endereço "${d.slug}" é reservado pelo sistema. Escolha outro slug.`,
        });
      }

      const conflict = await db.queryOne<{ tenant_id: string }>(
        'SELECT tenant_id FROM clinic_sites WHERE slug = ? AND tenant_id <> ?',
        [d.slug, tenantId]
      );
      if (conflict) {
        return res.status(409).json({
          error: `O endereço "/s/${d.slug}" já está sendo usado por outra clínica.`,
        });
      }

      const existing = await db.queryOne<ClinicSiteRow>(
        'SELECT * FROM clinic_sites WHERE tenant_id = ?',
        [tenantId]
      );
      const nowIso = new Date().toISOString();
      const nextPublished = d.isPublished !== undefined ? (d.isPublished ? 1 : 0) : existing?.is_published ?? 0;

      if (existing) {
        await db.execute(
          `UPDATE clinic_sites
           SET slug = ?,
               is_published = ?,
               template_key = ?,
               hero_title = ?,
               hero_subtitle = ?,
               hero_image_url = ?,
               cta_label = ?,
               about_title = ?,
               about_text = ?,
               opening_hours_text = ?,
               whatsapp_number = ?,
               show_about = ?,
               show_specialties = ?,
               show_professionals = ?,
               show_units = ?,
               show_faq = ?,
               show_whatsapp_button = ?,
               faq_json = ?,
               seo_title = ?,
               seo_description = ?,
               custom_domain = ?,
               updated_at = ?
           WHERE tenant_id = ?`,
          [
            d.slug,
            nextPublished,
            d.templateKey,
            d.heroTitle || null,
            d.heroSubtitle || null,
            d.heroImageUrl || null,
            d.ctaLabel || null,
            d.aboutTitle || null,
            d.aboutText || null,
            d.openingHoursText || null,
            d.whatsappNumber || null,
            d.showAbout ? 1 : 0,
            d.showSpecialties ? 1 : 0,
            d.showProfessionals ? 1 : 0,
            d.showUnits ? 1 : 0,
            d.showFaq ? 1 : 0,
            d.showWhatsappButton ? 1 : 0,
            JSON.stringify(d.faq),
            d.seoTitle || null,
            d.seoDescription || null,
            d.customDomain || null,
            nowIso,
            tenantId,
          ]
        );
      } else {
        await db.execute(
          `INSERT INTO clinic_sites (
             id, tenant_id, slug, is_published, template_key,
             hero_title, hero_subtitle, hero_image_url, cta_label,
             about_title, about_text, opening_hours_text, whatsapp_number,
             show_about, show_specialties, show_professionals, show_units,
             show_faq, show_whatsapp_button, faq_json,
             seo_title, seo_description, custom_domain, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            tenantId,
            d.slug,
            nextPublished,
            d.templateKey,
            d.heroTitle || null,
            d.heroSubtitle || null,
            d.heroImageUrl || null,
            d.ctaLabel || null,
            d.aboutTitle || null,
            d.aboutText || null,
            d.openingHoursText || null,
            d.whatsappNumber || null,
            d.showAbout ? 1 : 0,
            d.showSpecialties ? 1 : 0,
            d.showProfessionals ? 1 : 0,
            d.showUnits ? 1 : 0,
            d.showFaq ? 1 : 0,
            d.showWhatsappButton ? 1 : 0,
            JSON.stringify(d.faq),
            d.seoTitle || null,
            d.seoDescription || null,
            d.customDomain || null,
            nowIso,
            nowIso,
          ]
        );
      }

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: 'CLINIC_SITE_UPDATED',
        resourceType: 'CLINIC_SITE',
        resourceId: d.slug,
        outcome: 'ALLOWED',
        ipAddress: req.ip,
        details: { templateKey: d.templateKey, isPublished: Boolean(nextPublished) },
      });

      const clinic = await db.queryOne<ClinicRow>(
        `SELECT id, fantasy_name, corporate_name, address, phone, email, website,
                social_links_json, slogan, logo_url, primary_color, accent_color,
                subscription_status
         FROM clinics WHERE id = ?`,
        [tenantId]
      );
      const updated = await db.queryOne<ClinicSiteRow>(
        'SELECT * FROM clinic_sites WHERE tenant_id = ?',
        [tenantId]
      );

      res.json({
        message: 'Site público salvo com sucesso.',
        ...(await loadPublicBundleForClinic(db, clinic!, updated)),
      });
    })
  );

  router.post(
    '/publish',
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId;
      if (!tenantId) {
        return res.status(400).json({ error: 'Esta operação exige uma clínica vinculada.' });
      }
      const parsed = publishSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Parâmetro inválido.' });
      }

      const existing = await db.queryOne<ClinicSiteRow>(
        'SELECT * FROM clinic_sites WHERE tenant_id = ?',
        [tenantId]
      );
      if (!existing) {
        return res.status(400).json({
          error: 'Salve as configurações do site antes de publicar.',
        });
      }

      const nowIso = new Date().toISOString();
      await db.execute(
        'UPDATE clinic_sites SET is_published = ?, updated_at = ? WHERE tenant_id = ?',
        [parsed.data.isPublished ? 1 : 0, nowIso, tenantId]
      );

      await recordAudit(db, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.activeRole,
        action: parsed.data.isPublished ? 'CLINIC_SITE_PUBLISHED' : 'CLINIC_SITE_UNPUBLISHED',
        resourceType: 'CLINIC_SITE',
        resourceId: existing.slug,
        outcome: 'ALLOWED',
        ipAddress: req.ip,
      });

      res.json({
        message: parsed.data.isPublished
          ? `Site publicado em /s/${existing.slug}.`
          : 'Site ocultado do acesso público.',
        isPublished: parsed.data.isPublished,
        slug: existing.slug,
      });
    })
  );

  return router;
}
