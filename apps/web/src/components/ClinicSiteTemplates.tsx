import React, { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Clock,
  Globe,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Stethoscope,
  X,
} from 'lucide-react';
import heroModernReception from '@/src/assets/images/clinic_hero_modern_reception_1798634166267.jpg';
import heroMultidisciplinary from '@/src/assets/images/clinic_hero_multidisciplinary_1798634167970.jpg';
import heroHumanized from '@/src/assets/images/clinic_hero_humanized_1798634166758.jpg';
import heroMinimal from '@/src/assets/images/clinic_hero_minimal_1798634166910.jpg';

export type ClinicSiteTemplateKey = 'MODERNA' | 'ESPECIALIDADES' | 'ACOLHEDOR' | 'CONSULTORIO';

export interface ClinicSiteFaqItem {
  question: string;
  answer: string;
}

export interface ClinicSocialLinks {
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  whatsapp: string | null;
}

export interface PublicClinicSiteBundle {
  clinic: {
    id: string;
    fantasyName: string;
    slogan: string | null;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
    address: string;
    phone: string;
    email: string;
    website: string | null;
    socialLinks: ClinicSocialLinks;
  };
  site: {
    configured: boolean;
    slug: string;
    isPublished: boolean;
    templateKey: ClinicSiteTemplateKey;
    heroTitle: string;
    heroSubtitle: string;
    heroImageUrl: string | null;
    ctaLabel: string;
    aboutTitle: string;
    aboutText: string;
    openingHoursText: string;
    whatsappNumber: string;
    showAbout: boolean;
    showSpecialties: boolean;
    showProfessionals: boolean;
    showUnits: boolean;
    showFaq: boolean;
    showWhatsappButton: boolean;
    faq: ClinicSiteFaqItem[];
    seoTitle: string;
    seoDescription: string;
    customDomain: string | null;
    updatedAt: string | null;
  };
  units: Array<{
    id: string;
    name: string;
    address: string;
    phone: string;
    email: string | null;
    website: string | null;
    socialLinks: ClinicSocialLinks;
  }>;
  specialties: Array<{
    id: string;
    name: string;
    councilType: string | null;
  }>;
  professionals: Array<{
    id: string;
    fullName: string;
    specialty: string;
    councilType: string;
    councilNumber: string;
    councilUf: string;
    avatarUrl: string | null;
  }>;
  services: Array<{
    id: string;
    specialtyName: string;
    name: string;
    durationMinutes: number;
  }>;
}

export interface SiteTemplateMeta {
  key: ClinicSiteTemplateKey;
  name: string;
  subtitle: string;
  bestFor: string;
  defaultImage: string;
}

export const SITE_TEMPLATE_CATALOG: SiteTemplateMeta[] = [
  {
    key: 'MODERNA',
    name: 'Clínica Moderna',
    subtitle: 'Arquitetura limpa e foco em agendamento',
    bestFor: 'Clínicas urbanas, diagnósticos e atendimento particular',
    defaultImage: heroModernReception,
  },
  {
    key: 'ESPECIALIDADES',
    name: 'Multiespecialidades',
    subtitle: 'Faixa institucional escura e catálogo numerado',
    bestFor: 'Centros integrados com diversas áreas e equipes',
    defaultImage: heroMultidisciplinary,
  },
  {
    key: 'ACOLHEDOR',
    name: 'Acolhedor & Humanizado',
    subtitle: 'Tipografia editorial serena e ritmo amplo',
    bestFor: 'Fonoaudiologia, psicologia, pediatria e reabilitação',
    defaultImage: heroHumanized,
  },
  {
    key: 'CONSULTORIO',
    name: 'Consultório Direto',
    subtitle: 'Página enxuta com informações e ação rápida',
    bestFor: 'Consultórios individuais ou equipes compactas',
    defaultImage: heroMinimal,
  },
];

export function getTemplateDefaultImage(key: ClinicSiteTemplateKey): string {
  return SITE_TEMPLATE_CATALOG.find((t) => t.key === key)?.defaultImage ?? heroModernReception;
}

function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return trimmed;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed)) return `https://${trimmed}`;
  return null;
}

function safeImgSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/') ||
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

function digitsOnly(value: string | null | undefined): string {
  return (value || '').replace(/\D+/g, '');
}

function buildWhatsappUrl(rawPhone: string | null | undefined, clinicName: string): string | null {
  const digits = digitsOnly(rawPhone);
  if (digits.length < 10) return null;
  const withCountry = digits.startsWith('55') || digits.length > 11 ? digits : `55${digits}`;
  const text = encodeURIComponent(`Olá! Gostaria de agendar um atendimento na ${clinicName}.`);
  return `https://wa.me/${withCountry}?text=${text}`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const match = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!match) return null;
  const intVal = parseInt(match[1], 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

function getReadableTextOnColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#FFFFFF';
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return lum > 0.45 ? '#15221E' : '#FFFFFF';
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ResilientPhoto({
  src,
  alt,
  className,
  fallbackBg,
  fallbackLabel,
}: {
  src: string | null;
  alt: string;
  className: string;
  fallbackBg: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  const valid = !failed ? safeImgSrc(src) : null;
  if (!valid) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center p-6 text-center`}
        style={{ backgroundColor: fallbackBg }}
        role="img"
        aria-label={alt}
      >
        <Stethoscope className="w-8 h-8 text-white/80 mb-2" />
        <p className="text-sm font-medium text-white/90">{fallbackLabel}</p>
      </div>
    );
  }
  return (
    <img
      src={valid}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function ClinicBrandMark({
  name,
  logoUrl,
  onDark = false,
  fontClass = '',
}: {
  name: string;
  logoUrl: string | null;
  onDark?: boolean;
  fontClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeLogo = !failed ? safeImgSrc(logoUrl) : null;

  return (
    <a
      href="#topo"
      className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 text-base sm:text-lg font-bold tracking-tight ${
        onDark ? 'text-white' : 'text-[#18231F]'
      } ${fontClass}`}
    >
      {safeLogo && (
        <img
          src={safeLogo}
          alt={`Logo ${name}`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-8 h-8 object-contain rounded-md bg-white/90 p-0.5 shrink-0"
        />
      )}
      <span className="truncate max-w-[200px] sm:max-w-[260px]">{name}</span>
    </a>
  );
}

function FaqAccordion({
  items,
  borderColor = 'border-[#E2E8E5]',
}: {
  items: ClinicSiteFaqItem[];
  borderColor?: string;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  if (items.length === 0) return null;

  return (
    <div className={`divide-y ${borderColor} border-y`}>
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={`${idx}-${item.question}`}>
            <button
              type="button"
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              aria-expanded={isOpen}
              className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer group"
            >
              <span className="text-base font-semibold text-[#18231F] group-hover:text-[#0F3F42] transition-colors">
                {item.question}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#5D6B65] shrink-0 transition-transform duration-200 ${
                  isOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {isOpen && (
              <p className="pb-5 text-[15px] leading-relaxed text-[#4F5D57] max-w-[70ch]">
                {item.answer}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function PublicHeader({
  clinicName,
  logoUrl,
  navItems,
  ctaLabel,
  registerUrl,
  primaryColor,
  primaryText,
  onDark = false,
  fontClass = '',
  isPreview = false,
}: {
  clinicName: string;
  logoUrl: string | null;
  navItems: Array<{ href: string; label: string }>;
  ctaLabel: string;
  registerUrl: string;
  primaryColor: string;
  primaryText: string;
  onDark?: boolean;
  fontClass?: string;
  isPreview?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header
      className={`${isPreview ? 'relative' : 'sticky top-0 z-30'} border-b ${
        onDark
          ? 'border-white/15 bg-[#0F2F31]/95 backdrop-blur-sm'
          : 'border-[#E4EAE7] bg-white/95 backdrop-blur-sm'
      }`}
    >
      <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
        <ClinicBrandMark name={clinicName} logoUrl={logoUrl} onDark={onDark} fontClass={fontClass} />

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {navItems.slice(0, 5).map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={`whitespace-nowrap shrink-0 transition-colors hover:underline underline-offset-4 ${
                onDark ? 'text-white/85 hover:text-white' : 'text-[#4F5D57] hover:text-[#18231F]'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={isPreview ? '#contato' : registerUrl}
            onClick={(e) => {
              if (isPreview) e.preventDefault();
            }}
            style={onDark ? { backgroundColor: '#FFFFFF', color: '#142624' } : { backgroundColor: primaryColor, color: primaryText }}
            className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
          >
            {ctaLabel}
          </a>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Abrir menu"
            className={`md:hidden p-2 rounded-lg shrink-0 ${
              onDark ? 'text-white hover:bg-white/10' : 'text-[#18231F] hover:bg-[#F2F5F3]'
            }`}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          className={`md:hidden px-5 pb-4 pt-2 border-t flex flex-col gap-3 text-sm font-medium ${
            onDark ? 'border-white/15 bg-[#0F2F31]' : 'border-[#E4EAE7] bg-white'
          }`}
        >
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={onDark ? 'text-white/90 py-1' : 'text-[#2C3A34] py-1'}
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

function PublicFooter({
  data,
  loginUrl,
  registerUrl,
  isPreview,
  dark = false,
}: {
  data: PublicClinicSiteBundle;
  loginUrl: string;
  registerUrl: string;
  isPreview?: boolean;
  dark?: boolean;
}) {
  const { clinic, site } = data;
  const ig = safeHref(clinic.socialLinks.instagram);
  const fb = safeHref(clinic.socialLinks.facebook);
  const li = safeHref(clinic.socialLinks.linkedin);
  const web = safeHref(clinic.website);

  return (
    <footer
      className={`border-t ${
        dark ? 'bg-[#102021] text-white border-white/10' : 'bg-[#F7F9F8] text-[#18231F] border-[#E4EAE7]'
      }`}
    >
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="space-y-3">
          <p className="text-base font-bold tracking-tight">{clinic.fantasyName}</p>
          {clinic.slogan && (
            <p className={`text-sm leading-relaxed ${dark ? 'text-white/75' : 'text-[#55635D]'}`}>
              {clinic.slogan}
            </p>
          )}
          <p className={`text-xs ${dark ? 'text-white/60' : 'text-[#6A7771]'}`}>
            {clinic.address}
          </p>
        </div>

        <div className="space-y-2 text-sm">
          <p className="font-semibold mb-3">Contato</p>
          <p className={dark ? 'text-white/80 tabular-nums' : 'text-[#4F5D57] tabular-nums'}>{clinic.phone}</p>
          <p className={dark ? 'text-white/80' : 'text-[#4F5D57]'}>{clinic.email}</p>
          {site.openingHoursText && (
            <p className={dark ? 'text-white/70' : 'text-[#5F6D67]'}>{site.openingHoursText}</p>
          )}
          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium">
            {ig && (
              <a href={ig} target="_blank" rel="noopener noreferrer" className="hover:underline">
                Instagram
              </a>
            )}
            {fb && (
              <a href={fb} target="_blank" rel="noopener noreferrer" className="hover:underline">
                Facebook
              </a>
            )}
            {li && (
              <a href={li} target="_blank" rel="noopener noreferrer" className="hover:underline">
                LinkedIn
              </a>
            )}
            {web && (
              <a href={web} target="_blank" rel="noopener noreferrer" className="hover:underline">
                Site
              </a>
            )}
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <p className="font-semibold mb-3">Acesso do paciente</p>
          <div className="flex flex-col items-start gap-2">
            <a
              href={isPreview ? '#topo' : registerUrl}
              onClick={(e) => {
                if (isPreview) e.preventDefault();
              }}
              className="hover:underline underline-offset-4"
            >
              Criar cadastro de paciente
            </a>
            <a
              href={isPreview ? '#topo' : loginUrl}
              onClick={(e) => {
                if (isPreview) e.preventDefault();
              }}
              className="hover:underline underline-offset-4"
            >
              Entrar no Portal
            </a>
          </div>
        </div>
      </div>

      <div className={`border-t ${dark ? 'border-white/10' : 'border-[#E4EAE7]'}`}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className={dark ? 'text-white/55' : 'text-[#6A7771]'}>
            © {new Date().getFullYear()} {clinic.fantasyName}
          </span>
          <span className={dark ? 'text-white/50' : 'text-[#7A8781]'}>
            Atendimento integrado pelo GestorClin
          </span>
        </div>
      </div>
    </footer>
  );
}

function buildNavItems(site: PublicClinicSiteBundle['site']): Array<{ href: string; label: string }> {
  const items: Array<{ href: string; label: string }> = [];
  if (site.showAbout) items.push({ href: '#sobre', label: 'Sobre' });
  if (site.showSpecialties) items.push({ href: '#especialidades', label: 'Especialidades' });
  if (site.showProfessionals) items.push({ href: '#equipe', label: 'Equipe' });
  if (site.showUnits) items.push({ href: '#unidades', label: 'Unidades' });
  if (site.showFaq && site.faq.length > 0) items.push({ href: '#faq', label: 'Dúvidas' });
  return items.slice(0, 5);
}

function ProfessionalsGrid({
  professionals,
  primaryColor,
  primaryText,
  rounded = 'rounded-xl',
}: {
  professionals: PublicClinicSiteBundle['professionals'];
  primaryColor: string;
  primaryText: string;
  rounded?: string;
}) {
  if (professionals.length === 0) {
    return (
      <p className="text-sm text-[#5F6D67]">
        Nossa equipe clínica está sendo atualizada. Entre em contato para conhecer os profissionais disponíveis.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
      {professionals.map((p) => {
        const avatar = safeImgSrc(p.avatarUrl);
        return (
          <div key={p.id} className={`flex items-center gap-4 p-4 border border-[#E4EAE7] bg-white ${rounded}`}>
            {avatar ? (
              <img
                src={avatar}
                alt={p.fullName}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover shrink-0 border border-[#E4EAE7]"
              />
            ) : (
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                style={{ backgroundColor: primaryColor, color: primaryText }}
              >
                {getInitials(p.fullName)}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#18231F] truncate">{p.fullName}</h3>
              <p className="text-xs text-[#4F5D57] mt-0.5 truncate">{p.specialty}</p>
              <p className="text-xs text-[#707E78] mt-1 tabular-nums">
                {p.councilType} {p.councilNumber}/{p.councilUf}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function UnitsGrid({
  units,
  clinic,
}: {
  units: PublicClinicSiteBundle['units'];
  clinic: PublicClinicSiteBundle['clinic'];
}) {
  const displayUnits =
    units.length > 0
      ? units
      : [
          {
            id: 'main',
            name: 'Unidade Principal',
            address: clinic.address,
            phone: clinic.phone,
            email: clinic.email,
            website: clinic.website,
            socialLinks: clinic.socialLinks,
          },
        ];

  return (
    <div className={`grid grid-cols-1 ${displayUnits.length > 1 ? 'md:grid-cols-2' : 'md:grid-cols-1 max-w-xl'} gap-6`}>
      {displayUnits.map((u) => (
        <div key={u.id} className="p-6 border border-[#E4EAE7] bg-white rounded-xl space-y-3">
          <h3 className="text-base font-semibold text-[#18231F]">{u.name}</h3>
          <div className="space-y-2 text-sm text-[#4F5D57]">
            <p className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#6B7872] mt-0.5 shrink-0" />
              <span>{u.address}</span>
            </p>
            <p className="flex items-center gap-2.5 tabular-nums">
              <Phone className="w-4 h-4 text-[#6B7872] shrink-0" />
              <span>{u.phone}</span>
            </p>
            {u.email && (
              <p className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#6B7872] shrink-0" />
                <span className="truncate">{u.email}</span>
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ClinicSiteRenderer({
  data,
  isPreview = false,
}: {
  data: PublicClinicSiteBundle;
  isPreview?: boolean;
}) {
  const { clinic, site, specialties, professionals, units, services } = data;
  const primaryColor = clinic.primaryColor || '#134E52';
  const accentColor = clinic.accentColor || '#388D72';
  const primaryText = getReadableTextOnColor(primaryColor);
  const heroPhoto = site.heroImageUrl || getTemplateDefaultImage(site.templateKey);
  const navItems = buildNavItems(site);
  const registerUrl = `/?clinic=${encodeURIComponent(clinic.id)}&mode=register`;
  const loginUrl = `/?clinic=${encodeURIComponent(clinic.id)}&mode=login`;
  const whatsappUrl = buildWhatsappUrl(site.whatsappNumber || clinic.phone, clinic.fantasyName);

  const floatingWhatsapp =
    site.showWhatsappButton && whatsappUrl && !isPreview ? (
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar pelo WhatsApp"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full shadow-lg bg-[#1F7A52] text-white text-sm font-semibold hover:bg-[#196342] transition-colors"
      >
        <MessageCircle className="w-5 h-5" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>
    ) : null;

  // ===================== TEMPLATE 2: MULTIESPECIALIDADES =====================
  if (site.templateKey === 'ESPECIALIDADES') {
    return (
      <div id="topo" className="min-h-screen bg-[#F6F8F7] text-[#18231F] flex flex-col">
        <PublicHeader
          clinicName={clinic.fantasyName}
          logoUrl={clinic.logoUrl}
          navItems={navItems}
          ctaLabel={site.ctaLabel || 'Agendar consulta'}
          registerUrl={registerUrl}
          primaryColor={primaryColor}
          primaryText={primaryText}
          onDark
          isPreview={isPreview}
        />

        <main className="flex-1">
          <section className="relative overflow-hidden bg-[#102E30] text-white">
            <ResilientPhoto
              src={heroPhoto}
              alt={clinic.fantasyName}
              className="absolute inset-0 w-full h-full object-cover"
              fallbackBg={primaryColor}
              fallbackLabel={clinic.fantasyName}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B2325]/92 via-[#0B2325]/76 to-[#0B2325]/45" />
            <div className="relative max-w-6xl mx-auto px-5 sm:px-8 py-20 sm:py-28">
              <div className="max-w-2xl space-y-6">
                <p className="text-xs font-medium tracking-wide text-white/80">
                  {clinic.fantasyName} · {site.openingHoursText || 'Atendimento com hora marcada'}
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-white leading-[1.1]"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
                >
                  {site.heroTitle}
                </h1>
                <p className="text-base sm:text-lg text-white/85 leading-relaxed max-w-[58ch]">
                  {site.heroSubtitle}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <a
                    href={isPreview ? '#contato' : registerUrl}
                    onClick={(e) => isPreview && e.preventDefault()}
                    style={{ backgroundColor: '#FFFFFF', color: '#102E30' }}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                  >
                    <span>{site.ctaLabel || 'Agendar consulta'}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </a>
                  <a
                    href={isPreview ? '#topo' : loginUrl}
                    onClick={(e) => isPreview && e.preventDefault()}
                    className="text-sm font-medium text-white/90 hover:text-white underline underline-offset-4"
                  >
                    Já sou paciente
                  </a>
                </div>
              </div>
            </div>
          </section>

          <section className="bg-white border-b border-[#E4EAE7]">
            <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
              <div>
                <p className="text-2xl font-bold tabular-nums" style={{ color: primaryColor }}>
                  {specialties.length || 1}
                </p>
                <p className="text-xs text-[#5D6B65] mt-0.5">Especialidades ativas</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums" style={{ color: primaryColor }}>
                  {professionals.length || 0}
                </p>
                <p className="text-xs text-[#5D6B65] mt-0.5">Profissionais verificados</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums" style={{ color: primaryColor }}>
                  {Math.max(1, units.length)}
                </p>
                <p className="text-xs text-[#5D6B65] mt-0.5">Unidades de atendimento</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums" style={{ color: primaryColor }}>
                  {services.length || 0}
                </p>
                <p className="text-xs text-[#5D6B65] mt-0.5">Serviços catalogados</p>
              </div>
            </div>
          </section>

          {site.showSpecialties && (
            <section id="especialidades" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  Especialidades e áreas de cuidado
                </h2>
                <p className="text-sm sm:text-base text-[#55635D] mt-2">
                  Equipe integrada para acompanhamento completo em um só lugar.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-6 border-t border-[#E4EAE7] pt-8">
                {(specialties.length > 0
                  ? specialties
                  : [{ id: 'default', name: 'Atendimento Clínico', councilType: 'Equipe qualificada' }]
                ).map((s, idx) => (
                  <div key={s.id} className="pb-6 border-b border-[#E4EAE7] space-y-1.5">
                    <span className="text-xs font-mono tabular-nums" style={{ color: accentColor }}>
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <h3 className="text-lg font-semibold text-[#18231F]">{s.name}</h3>
                    {s.councilType && <p className="text-xs text-[#64726C]">{s.councilType}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {site.showAbout && (
            <section id="sobre" className="bg-white border-y border-[#E4EAE7]">
              <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                <h2 className="lg:col-span-4 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  {site.aboutTitle}
                </h2>
                <div className="lg:col-span-8 space-y-4">
                  <p className="text-base leading-relaxed text-[#43504A] whitespace-pre-line max-w-[70ch]">
                    {site.aboutText}
                  </p>
                  {site.openingHoursText && (
                    <p className="inline-flex items-center gap-2 text-sm text-[#5D6B65] pt-2">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>{site.openingHoursText}</span>
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          {site.showProfessionals && (
            <section id="equipe" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  Corpo clínico
                </h2>
                <p className="text-sm sm:text-base text-[#55635D] mt-2">
                  Profissionais com registro ativo e atendimento pela plataforma da clínica.
                </p>
              </div>
              <ProfessionalsGrid
                professionals={professionals}
                primaryColor={primaryColor}
                primaryText={primaryText}
              />
            </section>
          )}

          {site.showUnits && (
            <section id="unidades" className="bg-white border-y border-[#E4EAE7]">
              <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  Unidades e contato
                </h2>
                <UnitsGrid units={units} clinic={clinic} />
              </div>
            </section>
          )}

          {site.showFaq && site.faq.length > 0 && (
            <section id="faq" className="max-w-4xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                Perguntas frequentes
              </h2>
              <FaqAccordion items={site.faq} />
            </section>
          )}
        </main>

        <PublicFooter data={data} loginUrl={loginUrl} registerUrl={registerUrl} isPreview={isPreview} dark />
        {floatingWhatsapp}
      </div>
    );
  }

  // ===================== TEMPLATE 3: ACOLHEDOR & HUMANIZADO =====================
  if (site.templateKey === 'ACOLHEDOR') {
    return (
      <div id="topo" className="min-h-screen bg-[#FAF9F6] text-[#222624] flex flex-col">
        <PublicHeader
          clinicName={clinic.fantasyName}
          logoUrl={clinic.logoUrl}
          navItems={navItems}
          ctaLabel={site.ctaLabel || 'Agendar consulta'}
          registerUrl={registerUrl}
          primaryColor={primaryColor}
          primaryText={primaryText}
          fontClass="font-['Playfair_Display',serif]"
          isPreview={isPreview}
        />

        <main className="flex-1">
          <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-12 pb-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-medium tracking-wide text-[#5C6661]">
                {clinic.fantasyName} · {site.openingHoursText || 'Cuidado próximo e individualizado'}
              </p>
              <h1
                className="font-['Playfair_Display',serif] font-semibold text-[#1D2421] leading-[1.12] tracking-tight"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                {site.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-[#505B56] leading-relaxed max-w-[54ch]">
                {site.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href={isPreview ? '#contato' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  style={{ backgroundColor: primaryColor, color: primaryText }}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  <span>{site.ctaLabel || 'Agendar consulta'}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                {whatsappUrl && (
                  <a
                    href={isPreview ? '#topo' : whatsappUrl}
                    target={isPreview ? undefined : '_blank'}
                    rel={isPreview ? undefined : 'noopener noreferrer'}
                    onClick={(e) => isPreview && e.preventDefault()}
                    className="text-sm font-medium text-[#2F3B36] hover:underline underline-offset-4"
                  >
                    Falar no WhatsApp
                  </a>
                )}
              </div>
            </div>
            <div className="lg:col-span-6">
              <ResilientPhoto
                src={heroPhoto}
                alt={clinic.fantasyName}
                className="w-full h-72 sm:h-96 lg:h-full lg:min-h-[420px] object-cover rounded-3xl"
                fallbackBg={primaryColor}
                fallbackLabel={clinic.fantasyName}
              />
            </div>
          </section>

          {site.showAbout && (
            <section id="sobre" className="bg-white border-y border-[#ECEAE4]">
              <div className="max-w-4xl mx-auto px-5 sm:px-8 py-16 sm:py-20 text-center space-y-5">
                <h2 className="font-['Playfair_Display',serif] text-2xl sm:text-4xl font-semibold text-[#1D2421]">
                  {site.aboutTitle}
                </h2>
                <p className="text-base sm:text-lg leading-relaxed text-[#505B56] whitespace-pre-line">
                  {site.aboutText}
                </p>
              </div>
            </section>
          )}

          {site.showSpecialties && (
            <section id="especialidades" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <div className="text-center max-w-2xl mx-auto">
                <h2 className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-semibold text-[#1D2421]">
                  Áreas de acompanhamento
                </h2>
                <p className="text-sm sm:text-base text-[#5C6661] mt-2">
                  Cada especialidade atua em diálogo para cuidar do paciente de forma integral.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {(specialties.length > 0
                  ? specialties
                  : [{ id: 'default', name: 'Acompanhamento Humanizado', councilType: 'Atendimento particular' }]
                ).map((s) => (
                  <div key={s.id} className="p-6 rounded-2xl bg-white border border-[#ECEAE4] space-y-1.5">
                    <h3 className="text-base font-semibold text-[#1D2421]">{s.name}</h3>
                    {s.councilType && <p className="text-xs text-[#6B7470]">{s.councilType}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {site.showProfessionals && (
            <section id="equipe" className="bg-white border-y border-[#ECEAE4]">
              <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
                <h2 className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-semibold text-[#1D2421] text-center">
                  Quem cuida de você
                </h2>
                <ProfessionalsGrid
                  professionals={professionals}
                  primaryColor={primaryColor}
                  primaryText={primaryText}
                  rounded="rounded-2xl"
                />
              </div>
            </section>
          )}

          {site.showUnits && (
            <section id="unidades" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <h2 className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-semibold text-[#1D2421]">
                Onde nos encontrar
              </h2>
              <UnitsGrid units={units} clinic={clinic} />
            </section>
          )}

          {site.showFaq && site.faq.length > 0 && (
            <section id="faq" className="bg-white border-t border-[#ECEAE4]">
              <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
                <h2 className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-semibold text-[#1D2421]">
                  Dúvidas frequentes
                </h2>
                <FaqAccordion items={site.faq} borderColor="border-[#ECEAE4]" />
              </div>
            </section>
          )}
        </main>

        <PublicFooter data={data} loginUrl={loginUrl} registerUrl={registerUrl} isPreview={isPreview} />
        {floatingWhatsapp}
      </div>
    );
  }

  // ===================== TEMPLATE 4: CONSULTÓRIO DIRETO =====================
  if (site.templateKey === 'CONSULTORIO') {
    return (
      <div id="topo" className="min-h-screen bg-white text-[#18231F] flex flex-col">
        <PublicHeader
          clinicName={clinic.fantasyName}
          logoUrl={clinic.logoUrl}
          navItems={navItems}
          ctaLabel={site.ctaLabel || 'Agendar'}
          registerUrl={registerUrl}
          primaryColor={primaryColor}
          primaryText={primaryText}
          isPreview={isPreview}
        />

        <main className="flex-1">
          <section className="max-w-5xl mx-auto px-5 sm:px-8 py-14 sm:py-20 space-y-10">
            <div className="space-y-5 max-w-3xl">
              <p className="text-xs font-medium text-[#64726C]">
                {clinic.fantasyName} · {clinic.phone}
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#18231F] leading-[1.1]"
                style={{ fontSize: 'clamp(2.15rem, 3.8vw, 3.25rem)', textWrap: 'balance' }}
              >
                {site.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-[#505E58] leading-relaxed max-w-[60ch]">
                {site.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <a
                  href={isPreview ? '#contato' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  style={{ backgroundColor: primaryColor, color: primaryText }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  <span>{site.ctaLabel || 'Agendar consulta'}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <a
                  href={isPreview ? '#topo' : loginUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="text-sm font-medium text-[#4A5852] hover:text-[#18231F] underline underline-offset-4"
                >
                  Portal do paciente
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-7">
                <ResilientPhoto
                  src={heroPhoto}
                  alt={clinic.fantasyName}
                  className="w-full h-64 sm:h-80 lg:h-full lg:min-h-[320px] object-cover rounded-xl"
                  fallbackBg={primaryColor}
                  fallbackLabel={clinic.fantasyName}
                />
              </div>
              <div className="lg:col-span-5 border border-[#E4EAE7] rounded-xl p-6 flex flex-col justify-between gap-6 bg-[#FAFBFB]">
                <div className="space-y-4">
                  <h2 className="text-base font-semibold text-[#18231F]">Informações rápidas</h2>
                  <div className="space-y-3 text-sm text-[#4F5D57]">
                    <p className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-[#6B7872]" />
                      <span>{clinic.address}</span>
                    </p>
                    <p className="flex items-center gap-2.5 tabular-nums">
                      <Phone className="w-4 h-4 shrink-0 text-[#6B7872]" />
                      <span>{clinic.phone}</span>
                    </p>
                    <p className="flex items-center gap-2.5">
                      <Clock className="w-4 h-4 shrink-0 text-[#6B7872]" />
                      <span>{site.openingHoursText || 'Segunda a sexta, com hora marcada'}</span>
                    </p>
                    {clinic.website && (
                      <p className="flex items-center gap-2.5">
                        <Globe className="w-4 h-4 shrink-0 text-[#6B7872]" />
                        <span className="truncate">{clinic.website}</span>
                      </p>
                    )}
                  </div>
                </div>
                {whatsappUrl && (
                  <a
                    href={isPreview ? '#topo' : whatsappUrl}
                    target={isPreview ? undefined : '_blank'}
                    rel={isPreview ? undefined : 'noopener noreferrer'}
                    onClick={(e) => isPreview && e.preventDefault()}
                    className="w-full py-2.5 px-4 rounded-lg border border-[#CED9D4] bg-white hover:bg-[#F3F6F4] text-sm font-semibold text-[#18231F] inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Chamar no WhatsApp</span>
                  </a>
                )}
              </div>
            </div>
          </section>

          {site.showSpecialties && (
            <section id="especialidades" className="border-t border-[#E4EAE7]">
              <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-6">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18231F]">
                  Especialidades e atendimentos
                </h2>
                <div className="divide-y divide-[#E4EAE7] border-y border-[#E4EAE7]">
                  {(specialties.length > 0
                    ? specialties
                    : [{ id: 'default', name: 'Consulta particular', councilType: 'Agendamento prévio' }]
                  ).map((s) => (
                    <div key={s.id} className="py-4 flex items-center justify-between gap-4">
                      <span className="text-sm sm:text-base font-medium text-[#18231F]">{s.name}</span>
                      <span className="text-xs text-[#6B7872]">{s.councilType || 'Consulta'}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {site.showAbout && (
            <section id="sobre" className="border-t border-[#E4EAE7] bg-[#FAFBFB]">
              <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18231F]">{site.aboutTitle}</h2>
                <p className="text-base leading-relaxed text-[#4F5D57] whitespace-pre-line max-w-[72ch]">
                  {site.aboutText}
                </p>
              </div>
            </section>
          )}

          {site.showProfessionals && professionals.length > 0 && (
            <section id="equipe" className="border-t border-[#E4EAE7]">
              <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-6">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18231F]">Equipe</h2>
                <ProfessionalsGrid
                  professionals={professionals}
                  primaryColor={primaryColor}
                  primaryText={primaryText}
                />
              </div>
            </section>
          )}

          {site.showUnits && units.length > 1 && (
            <section id="unidades" className="border-t border-[#E4EAE7] bg-[#FAFBFB]">
              <div className="max-w-5xl mx-auto px-5 sm:px-8 py-14 space-y-6">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18231F]">Unidades</h2>
                <UnitsGrid units={units} clinic={clinic} />
              </div>
            </section>
          )}

          {site.showFaq && site.faq.length > 0 && (
            <section id="faq" className="border-t border-[#E4EAE7]">
              <div className="max-w-3xl mx-auto px-5 sm:px-8 py-14 space-y-6">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18231F]">Dúvidas</h2>
                <FaqAccordion items={site.faq} />
              </div>
            </section>
          )}
        </main>

        <PublicFooter data={data} loginUrl={loginUrl} registerUrl={registerUrl} isPreview={isPreview} />
        {floatingWhatsapp}
      </div>
    );
  }

  // ===================== TEMPLATE 1 (DEFAULT): CLÍNICA MODERNA =====================
  return (
    <div id="topo" className="min-h-screen bg-[#F7F9F8] text-[#18231F] flex flex-col">
      <PublicHeader
        clinicName={clinic.fantasyName}
        logoUrl={clinic.logoUrl}
        navItems={navItems}
        ctaLabel={site.ctaLabel || 'Agendar consulta'}
        registerUrl={registerUrl}
        primaryColor={primaryColor}
        primaryText={primaryText}
        isPreview={isPreview}
      />

      <main className="flex-1">
        {/* Hero Split */}
        <section className="bg-white border-b border-[#E4EAE7]">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-medium text-[#5D6B65]">
                {clinic.fantasyName} · {site.openingHoursText || 'Atendimento agendado'}
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#18231F] leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                {site.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-[#4F5D57] leading-relaxed max-w-[54ch]">
                {site.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href={isPreview ? '#contato' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  style={{ backgroundColor: primaryColor, color: primaryText }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  <span>{site.ctaLabel || 'Agendar consulta'}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <a
                  href={isPreview ? '#topo' : loginUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="text-sm font-semibold text-[#2E3C36] hover:text-[#18231F] underline underline-offset-4"
                >
                  Área do paciente
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <ResilientPhoto
                src={heroPhoto}
                alt={clinic.fantasyName}
                className="w-full h-72 sm:h-96 lg:h-full lg:min-h-[420px] object-cover rounded-2xl"
                fallbackBg={primaryColor}
                fallbackLabel={clinic.fantasyName}
              />
            </div>
          </div>
        </section>

        {/* Highlights row below hero split */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 py-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-[#E4EAE7] pb-8 text-sm">
            <div>
              <p className="font-semibold text-[#18231F]">Horários</p>
              <p className="text-xs text-[#5D6B65] mt-1">{site.openingHoursText || 'Segunda a sexta'}</p>
            </div>
            <div>
              <p className="font-semibold text-[#18231F]">Telefone</p>
              <p className="text-xs text-[#5D6B65] mt-1 tabular-nums">{clinic.phone}</p>
            </div>
            <div>
              <p className="font-semibold text-[#18231F]">Especialidades</p>
              <p className="text-xs text-[#5D6B65] mt-1 tabular-nums">
                {specialties.length > 0 ? `${specialties.length} área(s) ativa(s)` : 'Atendimento clínico'}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#18231F]">Unidades</p>
              <p className="text-xs text-[#5D6B65] mt-1 tabular-nums">
                {Math.max(1, units.length)} endereço(s)
              </p>
            </div>
          </div>
        </section>

        {/* Asymmetric Bento Specialties */}
        {site.showSpecialties && (
          <section id="especialidades" className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  Especialidades oferecidas
                </h2>
                <p className="text-sm sm:text-base text-[#55635D] mt-1.5">
                  Atendimento planejado com registro profissional e acompanhamento pelo portal.
                </p>
              </div>
              <a
                href={isPreview ? '#contato' : registerUrl}
                onClick={(e) => isPreview && e.preventDefault()}
                className="text-sm font-semibold underline underline-offset-4 whitespace-nowrap shrink-0"
                style={{ color: primaryColor }}
              >
                Solicitar agendamento
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {(specialties.length > 0
                ? specialties
                : [{ id: 'default', name: 'Atendimento Multiprofissional', councilType: 'Consulta agendada' }]
              ).map((s, idx) => (
                <div
                  key={s.id}
                  className={`p-6 rounded-xl border border-[#E4EAE7] bg-white flex flex-col justify-between gap-4 ${
                    idx === 0 && specialties.length >= 2 ? 'md:col-span-2' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <span className="text-xs font-mono tabular-nums text-[#6B7872]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <h3 className="text-lg font-semibold text-[#18231F]">{s.name}</h3>
                    {s.councilType && <p className="text-xs text-[#64726C]">{s.councilType}</p>}
                  </div>
                  {services.filter((sv) => sv.specialtyName === s.name).length > 0 && (
                    <p className="text-xs text-[#5A6862] border-t border-[#EEF2F0] pt-3">
                      {services
                        .filter((sv) => sv.specialtyName === s.name)
                        .slice(0, 3)
                        .map((sv) => sv.name)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* About */}
        {site.showAbout && (
          <section id="sobre" className="bg-white border-y border-[#E4EAE7]">
            <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                  {site.aboutTitle}
                </h2>
              </div>
              <div className="lg:col-span-7 space-y-5">
                <p className="text-base leading-relaxed text-[#43504A] whitespace-pre-line max-w-[68ch]">
                  {site.aboutText}
                </p>
                <a
                  href={isPreview ? '#contato' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  style={{ backgroundColor: primaryColor, color: primaryText }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  <span>{site.ctaLabel || 'Agendar consulta'}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              </div>
            </div>
          </section>
        )}

        {/* Team */}
        {site.showProfessionals && (
          <section id="equipe" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                Nossa equipe
              </h2>
              <p className="text-sm sm:text-base text-[#55635D] mt-1.5">
                Especialistas habilitados prontos para cuidar de cada etapa do seu atendimento.
              </p>
            </div>
            <ProfessionalsGrid
              professionals={professionals}
              primaryColor={primaryColor}
              primaryText={primaryText}
            />
          </section>
        )}

        {/* Units */}
        {site.showUnits && (
          <section id="unidades" className="bg-white border-y border-[#E4EAE7]">
            <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
                Unidades e localização
              </h2>
              <UnitsGrid units={units} clinic={clinic} />
            </div>
          </section>
        )}

        {/* FAQ */}
        {site.showFaq && site.faq.length > 0 && (
          <section id="faq" className="max-w-4xl mx-auto px-5 sm:px-8 py-16 sm:py-20 space-y-8">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18231F]">
              Perguntas frequentes
            </h2>
            <FaqAccordion items={site.faq} />
          </section>
        )}
      </main>

      <PublicFooter data={data} loginUrl={loginUrl} registerUrl={registerUrl} isPreview={isPreview} />
      {floatingWhatsapp}
    </div>
  );
}
