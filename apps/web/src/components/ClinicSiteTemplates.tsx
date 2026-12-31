import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Baby,
  Building2,
  Calendar,
  ChevronDown,
  Clock,
  Facebook,
  Globe,
  Heart,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Monitor,
  Phone,
  ShieldCheck,
  Smile,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import siteHeroDoctorEmerald from '@/src/assets/images/site_hero_doctor_emerald_1798738216277.jpg';
import siteHeroFamilyWarm from '@/src/assets/images/site_hero_family_warm_1798738214334.jpg';
import siteReceptionWood from '@/src/assets/images/site_reception_wood_1798738215121.jpg';
import siteSpecMedical from '@/src/assets/images/site_spec_medical_1798738216202.jpg';
import siteSpecTherapy from '@/src/assets/images/site_spec_therapy_1798738214945.jpg';
import siteCtaHandsHeart from '@/src/assets/images/site_cta_hands_heart_1798738216823.jpg';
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
    subtitle: 'Hero esmeralda com faixa de diferenciais, cards com foto e rodapé escuro',
    bestFor: 'Clínicas integradas, atendimento humanizado e especialidades',
    defaultImage: siteHeroDoctorEmerald,
  },
  {
    key: 'ESPECIALIDADES',
    name: 'Multiespecialidades',
    subtitle: 'Hero claro em azul-marinho e dourado com barra flutuante e equipe em destaque',
    bestFor: 'Clínicas completas com múltiplas áreas e foco familiar',
    defaultImage: siteHeroFamilyWarm,
  },
  {
    key: 'ACOLHEDOR',
    name: 'Acolhedor & Humanizado',
    subtitle: 'Padrão editorial Vitta harmonizado com as cores da clínica',
    bestFor: 'Fonoaudiologia, psicologia, pediatria e reabilitação',
    defaultImage: heroHumanized,
  },
  {
    key: 'CONSULTORIO',
    name: 'Consultório Direto',
    subtitle: 'Padrão editorial VidaPlena harmonizado com as cores da clínica',
    bestFor: 'Consultórios compactos e clínicas com identidade própria',
    defaultImage: heroModernReception,
  },
];

export function getTemplateDefaultImage(key: ClinicSiteTemplateKey): string {
  return SITE_TEMPLATE_CATALOG.find((t) => t.key === key)?.defaultImage ?? siteHeroDoctorEmerald;
}

const SPECIALTY_PHOTOS = [
  siteSpecMedical,
  heroHumanized,
  siteSpecTherapy,
  heroMultidisciplinary,
  heroMinimal,
  siteReceptionWood,
];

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

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return hexA;
  const clamped = Math.max(0, Math.min(1, ratioB));
  const mix = (x: number, y: number) => Math.round(x * (1 - clamped) + y * clamped);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}

function rgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(11, 67, 59, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function getReadableTextOnColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#FFFFFF';
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return lum > 0.5 ? '#12211E' : '#FFFFFF';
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

function getSpecialtyIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('cardio') || lower.includes('coração') || lower.includes('coracao')) return Heart;
  if (lower.includes('pediatr') || lower.includes('infantil') || lower.includes('crianç')) return Baby;
  if (lower.includes('odonto') || lower.includes('dent')) return Smile;
  if (lower.includes('fisio') || lower.includes('orto') || lower.includes('reab') || lower.includes('fono')) {
    return Activity;
  }
  return Stethoscope;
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

function HeartBrandEmblem({
  color,
  size = 'md',
}: {
  color: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'lg' ? 'w-12 h-12' : size === 'sm' ? 'w-7 h-7' : 'w-9 h-9';
  return (
    <svg
      viewBox="0 0 48 44"
      fill="none"
      aria-hidden="true"
      className={`${dim} shrink-0`}
    >
      <path
        d="M24 40C24 40 6 28.4 6 14.8C6 9.3 10.3 5 15.8 5C19.3 5 22.4 6.8 24 9.6C25.6 6.8 28.7 5 32.2 5C37.7 5 42 9.3 42 14.8C42 28.4 24 40 24 40Z"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 19.5C18.8 17.3 21.8 17.3 24 20.1C26.2 17.3 29.2 17.3 31 19.5"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <circle cx="24" cy="14" r="2.2" fill={color} />
    </svg>
  );
}

function ClinicBrandLockup({
  name,
  logoUrl,
  primaryColor,
  onDark = false,
  compact = false,
}: {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
  onDark?: boolean;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const safeLogo = !failed ? safeImgSrc(logoUrl) : null;

  if (safeLogo) {
    return (
      <a
        href="#topo"
        aria-label={name}
        className="inline-flex items-center whitespace-nowrap shrink-0"
      >
        <img
          src={safeLogo}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={
            compact
              ? 'h-12 sm:h-14 w-auto max-w-[200px] sm:max-w-[240px] object-contain shrink-0'
              : `h-14 sm:h-16 w-auto max-w-[220px] object-contain shrink-0 ${
                  onDark ? 'rounded-lg bg-white/95 px-2.5 py-1.5' : ''
                }`
          }
        />
      </a>
    );
  }

  return (
    <a
      href="#topo"
      className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
    >
      <HeartBrandEmblem
        color={onDark ? '#FFFFFF' : primaryColor}
        size={compact ? 'sm' : 'md'}
      />
      <span
        className={`font-['Playfair_Display',serif] font-bold tracking-tight truncate max-w-[180px] sm:max-w-[230px] ${
          compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'
        } ${onDark ? 'text-white' : 'text-[#132925]'}`}
      >
        {name}
      </span>
    </a>
  );
}

function buildNavItems(site: PublicClinicSiteBundle['site']): Array<{ href: string; label: string }> {
  const items: Array<{ href: string; label: string }> = [{ href: '#topo', label: 'Início' }];
  if (site.showAbout) items.push({ href: '#sobre', label: 'A Clínica' });
  if (site.showSpecialties) items.push({ href: '#especialidades', label: 'Especialidades' });
  if (site.showProfessionals) items.push({ href: '#equipe', label: 'Profissionais' });
  items.push({ href: '#contato', label: 'Contato' });
  return items.slice(0, 5);
}

function EditorialHeader({
  clinicName,
  logoUrl,
  navItems,
  ctaLabel,
  registerUrl,
  brandColor,
  ctaBg,
  ctaText,
  activeUnderlineColor,
  isPreview = false,
}: {
  clinicName: string;
  logoUrl: string | null;
  navItems: Array<{ href: string; label: string }>;
  ctaLabel: string;
  registerUrl: string;
  brandColor: string;
  ctaBg: string;
  ctaText: string;
  activeUnderlineColor: string;
  isPreview?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header
      className={`${
        isPreview ? 'relative' : 'sticky top-0 z-30'
      } bg-white/98 backdrop-blur-sm border-b border-[#E7ECE9]`}
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 h-20 flex items-center justify-between gap-6">
        <ClinicBrandLockup
          name={clinicName}
          logoUrl={logoUrl}
          primaryColor={brandColor}
          compact
        />

        <nav className="hidden lg:flex items-center gap-7 text-[15px] font-medium text-[#243632]">
          {navItems.map((item, idx) => (
            <a
              key={item.href}
              href={item.href}
              className="relative py-1 whitespace-nowrap shrink-0 transition-colors hover:opacity-75"
              style={idx === 0 ? { color: brandColor, fontWeight: 600 } : undefined}
            >
              {item.label}
              {idx === 0 && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-0.5 h-[2.5px] rounded-full"
                  style={{ backgroundColor: activeUnderlineColor }}
                />
              )}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={isPreview ? '#contato' : registerUrl}
            onClick={(e) => {
              if (isPreview) e.preventDefault();
            }}
            style={{ backgroundColor: ctaBg, color: ctaText }}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full shadow-sm hover:opacity-92 transition-opacity whitespace-nowrap shrink-0"
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span>{ctaLabel}</span>
          </a>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Abrir menu"
            className="lg:hidden p-2 rounded-full text-[#182825] hover:bg-[#F2F5F4] shrink-0"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav className="lg:hidden px-5 pb-4 pt-2 border-t border-[#E7ECE9] bg-white flex flex-col gap-2.5 text-sm font-medium text-[#243632]">
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="py-1.5"
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

function FaqAccordion({
  items,
  accentColor,
  borderColor = 'border-[#E2E9E5]',
}: {
  items: ClinicSiteFaqItem[];
  accentColor: string;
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
              className="w-full py-4.5 flex items-center justify-between gap-4 text-left cursor-pointer group"
            >
              <span className="text-[15px] font-semibold text-[#152825] group-hover:opacity-80 transition-opacity">
                {item.question}
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                  isOpen ? 'rotate-180' : ''
                }`}
                style={{ color: accentColor }}
              />
            </button>
            {isOpen && (
              <p className="pb-4.5 text-[15px] leading-relaxed text-[#4E5F5A] max-w-[68ch]">
                {item.answer}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function UnitsCards({
  units,
  clinic,
  accentColor,
  titleColor,
}: {
  units: PublicClinicSiteBundle['units'];
  clinic: PublicClinicSiteBundle['clinic'];
  accentColor: string;
  titleColor: string;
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
    <div
      className={`grid grid-cols-1 ${
        displayUnits.length > 1 ? 'md:grid-cols-2' : 'md:grid-cols-1 max-w-xl mx-auto'
      } gap-6`}
    >
      {displayUnits.map((u) => (
        <div
          key={u.id}
          className="p-6 rounded-2xl border border-[#E4EBE8] bg-white shadow-[0_6px_20px_rgba(0,0,0,0.04)] space-y-3"
        >
          <h3 className="font-['Playfair_Display',serif] text-xl font-bold" style={{ color: titleColor }}>
            {u.name}
          </h3>
          <div className="space-y-2.5 text-sm text-[#4A5B56]">
            <p className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: accentColor }} />
              <span>{u.address}</span>
            </p>
            <p className="flex items-center gap-2.5 tabular-nums">
              <Phone className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
              <span>{u.phone}</span>
            </p>
            {u.email && (
              <p className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
                <span className="truncate">{u.email}</span>
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function EditorialFooter({
  data,
  footerBg,
  accentStripeColor,
  loginUrl,
  registerUrl,
  whatsappUrl,
  isPreview = false,
}: {
  data: PublicClinicSiteBundle;
  footerBg: string;
  accentStripeColor?: string;
  loginUrl: string;
  registerUrl: string;
  whatsappUrl: string | null;
  isPreview?: boolean;
}) {
  const { clinic } = data;
  const ig = safeHref(clinic.socialLinks.instagram);
  const fb = safeHref(clinic.socialLinks.facebook);
  const li = safeHref(clinic.socialLinks.linkedin);
  const web = safeHref(clinic.website);
  const hasSocial = Boolean(ig || fb || li || web);

  return (
    <footer
      id="contato"
      style={{ backgroundColor: footerBg }}
      className="relative overflow-hidden text-white"
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 sm:py-14 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-0 items-center md:divide-x md:divide-white/15">
          {/* Col 1: Brand + Slogan */}
          <div className="md:col-span-3 md:pr-7 space-y-3">
            <ClinicBrandLockup
              name={clinic.fantasyName}
              logoUrl={clinic.logoUrl}
              primaryColor="#FFFFFF"
              onDark
            />
            <p className="text-sm text-white/75 leading-relaxed">
              {clinic.slogan || 'Cuidado que faz bem em todas as fases da vida.'}
            </p>
          </div>

          {/* Col 2: Address + Phone + WhatsApp */}
          <div className="md:col-span-4 md:px-8 space-y-2.5 text-sm text-white/90">
            <p className="flex items-start gap-3">
              <MapPin className="w-4 h-4 mt-0.5 text-white/80 shrink-0" />
              <span>{clinic.address}</span>
            </p>
            <p className="flex items-center gap-3 tabular-nums">
              <Phone className="w-4 h-4 text-white/80 shrink-0" />
              <span>{clinic.phone}</span>
            </p>
            {whatsappUrl && (
              <a
                href={isPreview ? '#contato' : whatsappUrl}
                target={isPreview ? undefined : '_blank'}
                rel={isPreview ? undefined : 'noopener noreferrer'}
                onClick={(e) => isPreview && e.preventDefault()}
                className="flex items-center gap-3 tabular-nums hover:text-white transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-white/80 shrink-0" />
                <span>{data.site.whatsappNumber || clinic.phone}</span>
              </a>
            )}
          </div>

          {/* Col 3: Social + Portal */}
          <div className="md:col-span-2 md:px-8 space-y-3">
            <p className="text-sm font-semibold text-white">Siga-nos:</p>
            {hasSocial ? (
              <div className="flex items-center gap-3.5 text-white/85">
                {ig && (
                  <a
                    href={ig}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagram"
                    className="hover:text-white transition-colors"
                  >
                    <Instagram className="w-5 h-5" />
                  </a>
                )}
                {fb && (
                  <a
                    href={fb}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Facebook"
                    className="hover:text-white transition-colors"
                  >
                    <Facebook className="w-5 h-5" />
                  </a>
                )}
                {li && (
                  <a
                    href={li}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="LinkedIn"
                    className="hover:text-white transition-colors"
                  >
                    <Linkedin className="w-5 h-5" />
                  </a>
                )}
                {web && (
                  <a
                    href={web}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Site"
                    className="hover:text-white transition-colors"
                  >
                    <Globe className="w-5 h-5" />
                  </a>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-1.5 text-xs text-white/80">
                <a
                  href={isPreview ? '#topo' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="hover:underline"
                >
                  Cadastro do paciente
                </a>
                <a
                  href={isPreview ? '#topo' : loginUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="hover:underline"
                >
                  Portal do paciente
                </a>
              </div>
            )}
          </div>

          {/* Col 4: Copyright + Portal link */}
          <div className="md:col-span-3 md:pl-8 space-y-2 text-xs text-white/75">
            <p>© {new Date().getFullYear()} {clinic.fantasyName}.</p>
            <p>Todos os direitos reservados.</p>
            <div className="pt-1 flex flex-wrap items-center gap-3 text-white/85">
              <a
                href={isPreview ? '#topo' : loginUrl}
                onClick={(e) => isPreview && e.preventDefault()}
                className="underline underline-offset-2 hover:text-white"
              >
                Portal do paciente
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Diagonal warm accent ribbon at bottom (VidaPlena signature) */}
      {accentStripeColor && (
        <div aria-hidden="true" className="relative h-5 w-full overflow-hidden">
          <svg
            viewBox="0 0 1440 36"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <path d="M0 36 L1440 4 L1440 16 L0 36 Z" fill={accentStripeColor} />
          </svg>
        </div>
      )}
    </footer>
  );
}

// =========================================================================
// MASTER LAYOUT A — PADRÃO VITTA (MODERNA & ACOLHEDOR)
// =========================================================================
function EditorialEmeraldLayout({
  data,
  isPreview,
  primaryHex,
  softBgHex,
  footerHex,
  heroPhoto,
  registerUrl,
  loginUrl,
  whatsappUrl,
  floatingWhatsapp,
}: {
  data: PublicClinicSiteBundle;
  isPreview: boolean;
  primaryHex: string;
  softBgHex: string;
  footerHex: string;
  heroPhoto: string;
  registerUrl: string;
  loginUrl: string;
  whatsappUrl: string | null;
  floatingWhatsapp: React.ReactNode;
}) {
  const { clinic, site, specialties, professionals, units, services } = data;
  const primaryText = getReadableTextOnColor(primaryHex);
  const navItems = buildNavItems(site);
  const ctaLabel = site.ctaLabel || 'Agendar consulta';

  const displaySpecialties =
    specialties.length > 0
      ? specialties
      : [
          { id: 'sp-1', name: 'Clínica Integrada', councilType: 'Cuidado integral e acompanhamento da sua saúde.' },
          { id: 'sp-2', name: 'Saúde Preventiva', councilType: 'Avaliações completas para prevenir e cuidar melhor.' },
          { id: 'sp-3', name: 'Reabilitação & Bem-estar', councilType: 'Movimento, autonomia e cuidado em todas as fases.' },
        ];

  return (
    <div id="topo" className="min-h-screen bg-white text-[#1A2E2A] flex flex-col font-['DM_Sans',sans-serif]">
      <EditorialHeader
        clinicName={clinic.fantasyName}
        logoUrl={clinic.logoUrl}
        navItems={navItems}
        ctaLabel={ctaLabel}
        registerUrl={registerUrl}
        brandColor={primaryHex}
        ctaBg={primaryHex}
        ctaText={primaryText}
        activeUnderlineColor={primaryHex}
        isPreview={isPreview}
      />

      <main className="flex-1">
        {/* 1. Full-bleed Hero with dark emerald left scrim and smiling professional on right */}
        <section className="relative overflow-hidden" style={{ backgroundColor: footerHex }}>
          <ResilientPhoto
            src={heroPhoto}
            alt={clinic.fantasyName}
            className="absolute inset-0 w-full h-full object-cover object-[74%_22%]"
            fallbackBg={primaryHex}
            fallbackLabel={clinic.fantasyName}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background: `linear-gradient(90deg, ${rgba(footerHex, 0.96)} 0%, ${rgba(primaryHex, 0.90)} 36%, ${rgba(primaryHex, 0.48)} 62%, ${rgba(footerHex, 0.08)} 100%)`,
            }}
          />
          <div className="relative max-w-7xl mx-auto px-5 sm:px-8 py-20 sm:py-28 lg:py-32">
            <div className="max-w-xl space-y-6">
              <div className="flex items-center gap-4 text-[11px] sm:text-xs font-semibold tracking-[0.18em] uppercase text-white/90">
                <span className="whitespace-nowrap">Saúde · Cuidado · Bem-estar</span>
                <span className="hidden sm:block h-px flex-1 max-w-[110px] bg-white/45" aria-hidden="true" />
              </div>

              <h1
                className="font-['Playfair_Display',serif] font-bold text-white leading-[1.06] tracking-tight"
                style={{ fontSize: 'clamp(2.5rem, 4.6vw, 4rem)', textWrap: 'balance' }}
              >
                {site.heroTitle}
              </h1>

              <p className="text-base sm:text-lg text-white/90 leading-relaxed max-w-[46ch]">
                {site.heroSubtitle}
              </p>

              <div className="pt-2">
                <a
                  href={isPreview ? '#sobre' : site.showAbout ? '#sobre' : registerUrl}
                  onClick={(e) => {
                    if (isPreview && !site.showAbout) e.preventDefault();
                  }}
                  className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-white text-sm font-bold shadow-md hover:bg-[#F3F8F6] transition-colors"
                  style={{ color: footerHex }}
                >
                  <span>{site.showAbout ? 'Conheça nossa clínica' : ctaLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 2. 3-Column Trust Strip on soft sage-mint band */}
        <section style={{ backgroundColor: softBgHex }} className="border-b border-[#DCE7E1]">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#C9D9D1]">
              {[
                { icon: Users, title: 'Atendimento humanizado', desc: 'Cuidado individualizado' },
                { icon: ShieldCheck, title: 'Equipe especializada', desc: 'Profissionais qualificados' },
                { icon: Building2, title: 'Estrutura moderna', desc: 'Conforto e tecnologia' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-center justify-center gap-4 py-4 md:py-2 px-4"
                  >
                    <Icon className="w-9 h-9 shrink-0" strokeWidth={1.5} style={{ color: primaryHex }} />
                    <div>
                      <p className="text-[15px] font-bold text-[#152825] leading-tight">{item.title}</p>
                      <p className="text-xs text-[#4F635D] mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. Nossas Especialidades — 3-col photo cards */}
        {site.showSpecialties && (
          <section id="especialidades" className="bg-white py-16 sm:py-20">
            <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-10">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <p
                  className="text-xs font-bold tracking-[0.2em] uppercase"
                  style={{ color: primaryHex }}
                >
                  Nossas Especialidades
                </p>
                <h2
                  className="font-['Playfair_Display',serif] font-bold tracking-tight"
                  style={{ fontSize: 'clamp(1.9rem, 3vw, 2.75rem)', color: footerHex, textWrap: 'balance' }}
                >
                  Saúde em boas mãos.
                </h2>
                <p className="text-sm sm:text-base text-[#4C5F5A]">
                  Excelência e cuidado para todas as fases da sua vida.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {displaySpecialties.map((s, idx) => {
                  const relatedServices = services
                    .filter((sv) => sv.specialtyName === s.name)
                    .slice(0, 2)
                    .map((sv) => sv.name);
                  const description =
                    relatedServices.length > 0
                      ? relatedServices.join(' · ')
                      : s.councilType || 'Atendimento especializado e acompanhamento contínuo.';
                  const photo = SPECIALTY_PHOTOS[idx % SPECIALTY_PHOTOS.length];

                  return (
                    <article
                      key={s.id}
                      className="rounded-xl overflow-hidden bg-white border border-[#E2EAE6] shadow-[0_8px_24px_rgba(11,67,59,0.06)] flex flex-col group"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden bg-[#EEF3F0]">
                        <ResilientPhoto
                          src={photo}
                          alt={s.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          fallbackBg={primaryHex}
                          fallbackLabel={s.name}
                        />
                      </div>
                      <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-1.5">
                          <h3 className="text-lg font-bold text-[#142723]">{s.name}</h3>
                          <p className="text-sm text-[#4F615C] leading-relaxed">{description}</p>
                        </div>
                        <a
                          href={isPreview ? '#contato' : registerUrl}
                          onClick={(e) => isPreview && e.preventDefault()}
                          className="inline-flex items-center gap-1.5 text-sm font-bold hover:opacity-75 transition-opacity w-fit"
                          style={{ color: primaryHex }}
                        >
                          <span>Saiba mais</span>
                          <ArrowRight className="w-4 h-4" />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 4. Sobre Nós — Asymmetric split on soft sage-mint band */}
        {site.showAbout && (
          <section id="sobre" style={{ backgroundColor: softBgHex }} className="overflow-hidden">
            <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-6">
                <ResilientPhoto
                  src={siteReceptionWood}
                  alt={`Recepção da ${clinic.fantasyName}`}
                  className="w-full h-72 sm:h-96 lg:h-full lg:min-h-[450px] object-cover lg:rounded-r-[28px]"
                  fallbackBg={primaryHex}
                  fallbackLabel={clinic.fantasyName}
                />
              </div>
              <div className="lg:col-span-6 flex items-center px-6 sm:px-12 lg:px-16 py-14 sm:py-20">
                <div className="max-w-lg space-y-5">
                  <p
                    className="text-xs font-bold tracking-[0.2em] uppercase"
                    style={{ color: primaryHex }}
                  >
                    Sobre Nós
                  </p>
                  <h2
                    className="font-['Playfair_Display',serif] font-bold leading-[1.12] tracking-tight"
                    style={{ fontSize: 'clamp(1.9rem, 3vw, 2.75rem)', color: footerHex, textWrap: 'balance' }}
                  >
                    {site.aboutTitle}
                  </h2>
                  <p className="text-[15px] sm:text-base leading-relaxed text-[#384B46] whitespace-pre-line">
                    {site.aboutText}
                  </p>
                  <div className="pt-2">
                    <a
                      href={isPreview ? '#contato' : registerUrl}
                      onClick={(e) => isPreview && e.preventDefault()}
                      style={{ backgroundColor: primaryHex, color: primaryText }}
                      className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full text-sm font-semibold shadow-sm hover:opacity-92 transition-opacity"
                    >
                      <span>{ctaLabel}</span>
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 5. Nossa Equipe — 3-col horizontal portrait cards */}
        {site.showProfessionals && (
          <section id="equipe" className="bg-white py-16 sm:py-20">
            <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-10">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <p
                  className="text-xs font-bold tracking-[0.2em] uppercase"
                  style={{ color: primaryHex }}
                >
                  Nossa Equipe
                </p>
                <h2
                  className="font-['Playfair_Display',serif] font-bold tracking-tight"
                  style={{ fontSize: 'clamp(1.9rem, 3vw, 2.75rem)', color: footerHex, textWrap: 'balance' }}
                >
                  Conheça quem cuida de você.
                </h2>
              </div>

              {professionals.length === 0 ? (
                <p className="text-center text-sm text-[#566862]">
                  Nossa equipe clínica está sendo atualizada. Entre em contato para conhecer os profissionais disponíveis.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {professionals.map((p) => {
                    const avatar = safeImgSrc(p.avatarUrl);
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl overflow-hidden bg-[#F2F5F3] border border-[#E4ECE8] flex items-stretch min-h-[126px]"
                      >
                        <div className="w-[36%] shrink-0 bg-[#E1EAE5] overflow-hidden flex items-center justify-center">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt={p.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <div
                              className="w-full h-full flex items-center justify-center text-lg font-bold"
                              style={{ backgroundColor: rgba(primaryHex, 0.14), color: primaryHex }}
                            >
                              {getInitials(p.fullName)}
                            </div>
                          )}
                        </div>
                        <div
                          aria-hidden="true"
                          className="w-px my-5 shrink-0"
                          style={{ backgroundColor: rgba(primaryHex, 0.4) }}
                        />
                        <div className="flex-1 flex flex-col justify-center px-4 py-3 min-w-0">
                          <h3 className="text-[15px] font-bold text-[#142723] truncate">{p.fullName}</h3>
                          <p className="text-xs text-[#435651] mt-0.5 truncate">{p.specialty}</p>
                          <p className="text-xs text-[#6B7E78] mt-1 tabular-nums">
                            {p.councilType} {p.councilNumber}/{p.councilUf}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 6. Mid-CTA Banner with hands holding heart */}
        <section className="relative overflow-hidden" style={{ backgroundColor: footerHex }}>
          <ResilientPhoto
            src={siteCtaHandsHeart}
            alt="Cuidado em saúde"
            className="absolute inset-0 w-full h-full object-cover object-right"
            fallbackBg={footerHex}
            fallbackLabel={clinic.fantasyName}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background: `linear-gradient(90deg, ${rgba(footerHex, 0.94)} 0%, ${rgba(primaryHex, 0.85)} 45%, ${rgba(primaryHex, 0.42)} 75%, ${rgba(footerHex, 0.72)} 100%)`,
            }}
          />
          <div className="relative max-w-7xl mx-auto px-5 sm:px-8 py-12 sm:py-14 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-5 text-center md:text-left">
              <div className="hidden sm:flex shrink-0 opacity-85">
                <HeartBrandEmblem color="#FFFFFF" size="lg" />
              </div>
              <div className="space-y-1">
                <h2
                  className="font-['Playfair_Display',serif] font-bold text-white leading-tight"
                  style={{ fontSize: 'clamp(1.6rem, 2.8vw, 2.25rem)' }}
                >
                  Seu cuidado começa aqui.
                </h2>
                <p className="text-sm sm:text-[15px] text-white/90">
                  Agende sua consulta e dê o próximo passo para uma vida mais saudável.
                </p>
              </div>
            </div>

            <a
              href={isPreview ? '#contato' : registerUrl}
              onClick={(e) => isPreview && e.preventDefault()}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-white text-sm font-bold shadow-md hover:bg-[#F3F8F6] transition-colors whitespace-nowrap shrink-0"
              style={{ color: footerHex }}
            >
              <Calendar className="w-4 h-4 shrink-0" />
              <span>Agendar atendimento</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </a>
          </div>
        </section>

        {/* Optional Units (when enabled) */}
        {site.showUnits && (
          <section id="unidades" style={{ backgroundColor: softBgHex }} className="py-14 sm:py-16">
            <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
              <div className="text-center space-y-1.5">
                <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: primaryHex }}>
                  Unidades
                </p>
                <h2
                  className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-bold"
                  style={{ color: footerHex }}
                >
                  Onde nos encontrar
                </h2>
              </div>
              <UnitsCards units={units} clinic={clinic} accentColor={primaryHex} titleColor={footerHex} />
            </div>
          </section>
        )}

        {/* Optional FAQ (when enabled and populated) */}
        {site.showFaq && site.faq.length > 0 && (
          <section id="faq" className="bg-white py-14 sm:py-16">
            <div className="max-w-3xl mx-auto px-5 sm:px-8 space-y-6">
              <div className="text-center space-y-1.5">
                <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: primaryHex }}>
                  Dúvidas Frequentes
                </p>
                <h2
                  className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-bold"
                  style={{ color: footerHex }}
                >
                  Perguntas frequentes
                </h2>
              </div>
              <FaqAccordion items={site.faq} accentColor={primaryHex} />
            </div>
          </section>
        )}
      </main>

      <EditorialFooter
        data={data}
        footerBg={footerHex}
        loginUrl={loginUrl}
        registerUrl={registerUrl}
        whatsappUrl={whatsappUrl}
        isPreview={isPreview}
      />
      {floatingWhatsapp}
    </div>
  );
}

// =========================================================================
// MASTER LAYOUT B — PADRÃO VIDAPLENA (ESPECIALIDADES & CONSULTÓRIO)
// =========================================================================
function EditorialNavyGoldLayout({
  data,
  isPreview,
  navyHex,
  footerHex,
  goldHex,
  heroPhoto,
  registerUrl,
  loginUrl,
  whatsappUrl,
  floatingWhatsapp,
}: {
  data: PublicClinicSiteBundle;
  isPreview: boolean;
  navyHex: string;
  footerHex: string;
  goldHex: string;
  heroPhoto: string;
  registerUrl: string;
  loginUrl: string;
  whatsappUrl: string | null;
  floatingWhatsapp: React.ReactNode;
}) {
  const { clinic, site, specialties, professionals, units, services } = data;
  const goldText = getReadableTextOnColor(goldHex);
  const navyText = getReadableTextOnColor(navyHex);
  const navItems = buildNavItems(site);
  const ctaLabel = site.ctaLabel || 'Agendar consulta';

  const displaySpecialties =
    specialties.length > 0
      ? specialties
      : [
          { id: 'sp-1', name: 'Clínica Médica', councilType: 'Consulta' },
          { id: 'sp-2', name: 'Odontologia', councilType: 'Prevenção' },
          { id: 'sp-3', name: 'Fisioterapia', councilType: 'Reabilitação' },
          { id: 'sp-4', name: 'Cardiologia', councilType: 'Acompanhamento' },
          { id: 'sp-5', name: 'Pediatria', councilType: 'Cuidado infantil' },
        ];

  const hasFaq = site.showFaq && site.faq.length > 0;
  const primaryUnit = units[0] ?? {
    id: 'main',
    name: 'Unidade Principal',
    address: clinic.address,
    phone: clinic.phone,
    email: clinic.email,
  };

  return (
    <div id="topo" className="min-h-screen bg-white text-[#14273C] flex flex-col font-['DM_Sans',sans-serif]">
      <EditorialHeader
        clinicName={clinic.fantasyName}
        logoUrl={clinic.logoUrl}
        navItems={navItems}
        ctaLabel={ctaLabel}
        registerUrl={registerUrl}
        brandColor={navyHex}
        ctaBg={goldHex}
        ctaText={goldText}
        activeUnderlineColor={goldHex}
        isPreview={isPreview}
      />

      <main className="flex-1">
        {/* 1. Light Full-Bleed Hero with warm family photo on right */}
        <section className="relative overflow-hidden bg-[#F9F9F6]">
          <ResilientPhoto
            src={heroPhoto}
            alt={clinic.fantasyName}
            className="absolute inset-0 w-full h-full object-cover object-[78%_20%]"
            fallbackBg="#EEF2F6"
            fallbackLabel={clinic.fantasyName}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, #FFFFFF 0%, #FFFFFF 36%, rgba(255,255,255,0.92) 48%, rgba(255,255,255,0.35) 66%, rgba(255,255,255,0.02) 100%)',
            }}
          />
          <div className="relative max-w-7xl mx-auto px-5 sm:px-8 pt-16 sm:pt-24 pb-24 sm:pb-32">
            <div className="max-w-xl space-y-5">
              <p
                className="text-xs font-bold tracking-[0.2em] uppercase"
                style={{ color: navyHex }}
              >
                Saúde · Qualidade · Vida
              </p>

              <div className="space-y-2">
                <h1
                  className="font-['Playfair_Display',serif] font-bold leading-[1.05] tracking-tight"
                  style={{ fontSize: 'clamp(2.5rem, 4.7vw, 4.1rem)', color: navyHex, textWrap: 'balance' }}
                >
                  {site.heroTitle}
                </h1>
                <svg
                  viewBox="0 0 280 14"
                  fill="none"
                  aria-hidden="true"
                  className="w-56 sm:w-64 h-3.5"
                >
                  <path
                    d="M3 10 Q 130 0 277 7"
                    stroke={goldHex}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <p className="text-base sm:text-lg text-[#364759] leading-relaxed max-w-[44ch]">
                {site.heroSubtitle}
              </p>

              <div className="pt-2">
                <a
                  href={isPreview ? '#contato' : registerUrl}
                  onClick={(e) => isPreview && e.preventDefault()}
                  style={{ backgroundColor: navyHex, color: navyText }}
                  className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full text-sm font-semibold shadow-md hover:opacity-92 transition-opacity"
                >
                  <Calendar className="w-4 h-4 shrink-0" />
                  <span>{ctaLabel}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Floating Overlapping 4-Column Trust Bar */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 -mt-12 relative z-10">
          <div className="bg-white rounded-2xl shadow-[0_14px_40px_rgba(7,42,78,0.10)] border border-[#E7EDF3] px-4 sm:px-8 py-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E3E8EE]">
              {[
                { icon: Heart, line1: 'Atendimento', line2: 'Humanizado' },
                { icon: ShieldCheck, line1: 'Profissionais', line2: 'Especializados' },
                { icon: Clock, line1: 'Agilidade', line2: 'no Atendimento' },
                { icon: Monitor, line1: 'Estrutura', line2: 'Moderna' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.line1}
                    className="flex items-center justify-center gap-3.5 py-3 lg:py-1 px-3"
                  >
                    <Icon className="w-8 h-8 shrink-0" strokeWidth={1.7} style={{ color: goldHex }} />
                    <div className="text-sm font-bold leading-snug" style={{ color: navyHex }}>
                      <p>{item.line1}</p>
                      <p>{item.line2}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. Sobre Nós — Asymmetric split with warm gold accent wave */}
        {site.showAbout && (
          <section id="sobre" className="bg-white pt-16 sm:pt-20 pb-12 overflow-hidden relative">
            <svg
              viewBox="0 0 280 280"
              fill="none"
              aria-hidden="true"
              className="hidden lg:block absolute right-0 bottom-0 w-72 h-72 opacity-15 pointer-events-none"
            >
              <path
                d="M140 260C140 260 20 185 20 96C20 56 50 24 88 24C112 24 130 36 140 54C150 36 168 24 192 24C230 24 260 56 260 96C260 185 140 260 140 260Z"
                fill={goldHex}
              />
            </svg>
            <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 items-stretch gap-8 lg:gap-0 relative z-10">
              <div className="lg:col-span-6">
                <ResilientPhoto
                  src={siteReceptionWood}
                  alt={`Recepção da ${clinic.fantasyName}`}
                  className="w-full h-72 sm:h-96 lg:h-full lg:min-h-[430px] object-cover lg:rounded-r-[28px]"
                  fallbackBg={navyHex}
                  fallbackLabel={clinic.fantasyName}
                />
              </div>
              <div className="lg:col-span-6 flex items-center px-6 sm:px-12 lg:px-16 py-6 sm:py-12">
                <div className="max-w-lg space-y-5">
                  <p
                    className="text-xs font-bold tracking-[0.2em] uppercase"
                    style={{ color: goldHex }}
                  >
                    Sobre Nós
                  </p>
                  <h2
                    className="font-['Playfair_Display',serif] font-bold leading-[1.12] tracking-tight"
                    style={{ fontSize: 'clamp(1.9rem, 3vw, 2.75rem)', color: navyHex, textWrap: 'balance' }}
                  >
                    {site.aboutTitle}
                  </h2>
                  <p className="text-[15px] sm:text-base leading-relaxed text-[#3E5063] whitespace-pre-line">
                    {site.aboutText}
                  </p>
                  <div className="pt-2">
                    <a
                      href={isPreview ? '#contato' : registerUrl}
                      onClick={(e) => isPreview && e.preventDefault()}
                      style={{ backgroundColor: goldHex, color: goldText }}
                      className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full text-sm font-semibold shadow-sm hover:opacity-92 transition-opacity"
                    >
                      <span>Conheça nossa clínica</span>
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. Nossas Especialidades — 5-column compact photo cards */}
        {site.showSpecialties && (
          <section id="especialidades" className="bg-white py-14 sm:py-20">
            <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-9">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <p
                  className="text-xs font-bold tracking-[0.2em] uppercase"
                  style={{ color: goldHex }}
                >
                  Nossas Especialidades
                </p>
                <h2
                  className="font-['Playfair_Display',serif] font-bold tracking-tight"
                  style={{ fontSize: 'clamp(1.85rem, 3vw, 2.6rem)', color: navyHex, textWrap: 'balance' }}
                >
                  Tudo o que você precisa em um só lugar.
                </h2>
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 ${
                  displaySpecialties.length >= 5
                    ? 'lg:grid-cols-5'
                    : displaySpecialties.length === 4
                      ? 'lg:grid-cols-4'
                      : 'lg:grid-cols-3'
                } gap-5`}
              >
                {displaySpecialties.map((s, idx) => {
                  const Icon = getSpecialtyIcon(s.name);
                  const photo = SPECIALTY_PHOTOS[idx % SPECIALTY_PHOTOS.length];
                  const relatedCount = services.filter((sv) => sv.specialtyName === s.name).length;

                  return (
                    <article
                      key={s.id}
                      className="rounded-2xl overflow-hidden bg-white border border-[#E6ECF2] shadow-[0_6px_20px_rgba(7,42,78,0.06)] flex flex-col group"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-[#EEF2F6]">
                        <ResilientPhoto
                          src={photo}
                          alt={s.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          fallbackBg={navyHex}
                          fallbackLabel={s.name}
                        />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <Icon
                            className="w-5 h-5 mt-0.5 shrink-0"
                            strokeWidth={1.8}
                            style={{ color: idx % 2 === 0 ? navyHex : goldHex }}
                          />
                          <div className="min-w-0">
                            <h3 className="text-[15px] font-bold leading-snug" style={{ color: navyHex }}>
                              {s.name}
                            </h3>
                            {relatedCount > 0 && (
                              <p className="text-[11px] text-[#66788A] mt-0.5 tabular-nums">
                                {relatedCount} serviço(s)
                              </p>
                            )}
                          </div>
                        </div>
                        <a
                          href={isPreview ? '#contato' : registerUrl}
                          onClick={(e) => isPreview && e.preventDefault()}
                          className="inline-flex items-center gap-1 text-xs font-bold hover:opacity-75 transition-opacity w-fit"
                          style={{ color: goldHex }}
                        >
                          <span>Saiba mais</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 5. Nossa Equipe — Dark rounded-3xl navy container */}
        {site.showProfessionals && (
          <section id="equipe" className="px-5 sm:px-8 py-4 sm:py-6">
            <div
              className="max-w-7xl mx-auto rounded-[28px] p-7 sm:p-10 lg:p-12 shadow-[0_18px_48px_rgba(5,31,58,0.18)]"
              style={{ backgroundColor: navyHex }}
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-4 space-y-4 text-white">
                  <p
                    className="text-xs font-bold tracking-[0.2em] uppercase"
                    style={{ color: goldHex }}
                  >
                    Nossa Equipe
                  </p>
                  <h2
                    className="font-['Playfair_Display',serif] font-bold leading-[1.12]"
                    style={{ fontSize: 'clamp(1.8rem, 2.8vw, 2.45rem)', textWrap: 'balance' }}
                  >
                    Profissionais que fazem a diferença.
                  </h2>
                  <p className="text-sm sm:text-[15px] text-white/80 leading-relaxed max-w-[34ch]">
                    Uma equipe comprometida com a sua saúde, com experiência e muito cuidado.
                  </p>
                  <div className="pt-2">
                    <a
                      href={isPreview ? '#contato' : registerUrl}
                      onClick={(e) => isPreview && e.preventDefault()}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-semibold border transition-colors hover:bg-white/10"
                      style={{ borderColor: goldHex, color: '#FFFFFF' }}
                    >
                      <span>Agendar com a equipe</span>
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-8">
                  {professionals.length === 0 ? (
                    <div className="rounded-2xl bg-white/10 p-6 text-sm text-white/85">
                      Nossa equipe clínica está sendo atualizada. Entre em contato para consultar disponibilidade.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                      {professionals.slice(0, 6).map((p) => {
                        const avatar = safeImgSrc(p.avatarUrl);
                        return (
                          <div
                            key={p.id}
                            className="bg-white rounded-2xl overflow-hidden shadow-md flex flex-col"
                          >
                            <div className="aspect-[4/3] w-full bg-[#EAF0F5] overflow-hidden flex items-center justify-center">
                              {avatar ? (
                                <img
                                  src={avatar}
                                  alt={p.fullName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover object-top"
                                />
                              ) : (
                                <div
                                  className="w-full h-full flex items-center justify-center text-2xl font-bold"
                                  style={{ backgroundColor: rgba(navyHex, 0.1), color: navyHex }}
                                >
                                  {getInitials(p.fullName)}
                                </div>
                              )}
                            </div>
                            <div className="p-4">
                              <h3 className="text-[15px] font-bold truncate" style={{ color: navyHex }}>
                                {p.fullName}
                              </h3>
                              <p className="text-xs text-[#435668] mt-0.5 truncate">{p.specialty}</p>
                              <p className="text-xs text-[#6B7E90] mt-1 tabular-nums">
                                {p.councilType} {p.councilNumber}/{p.councilUf}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 6. Dual Bottom Row — Real FAQ or Unit info + Navy CTA Card */}
        <section id={hasFaq ? 'faq' : 'unidades'} className="max-w-7xl mx-auto px-5 sm:px-8 py-14 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
              {hasFaq ? (
                <>
                  <div className="space-y-1.5">
                    <p
                      className="text-xs font-bold tracking-[0.2em] uppercase"
                      style={{ color: goldHex }}
                    >
                      Dúvidas Frequentes
                    </p>
                    <h2
                      className="font-['Playfair_Display',serif] font-bold leading-tight"
                      style={{ fontSize: 'clamp(1.7rem, 2.6vw, 2.2rem)', color: navyHex }}
                    >
                      Informações para sua consulta.
                    </h2>
                  </div>
                  <FaqAccordion
                    items={site.faq}
                    accentColor={goldHex}
                    borderColor="border-[#E4EAF0]"
                  />
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <p
                      className="text-xs font-bold tracking-[0.2em] uppercase"
                      style={{ color: goldHex }}
                    >
                      Atendimento
                    </p>
                    <h2
                      className="font-['Playfair_Display',serif] font-bold leading-tight"
                      style={{ fontSize: 'clamp(1.7rem, 2.6vw, 2.2rem)', color: navyHex }}
                    >
                      Estrutura preparada para receber você.
                    </h2>
                  </div>
                  <div className="space-y-3 text-sm sm:text-[15px] text-[#3F5265] pt-1">
                    <p className="flex items-start gap-3">
                      <MapPin className="w-5 h-5 mt-0.5 shrink-0" style={{ color: goldHex }} />
                      <span>{primaryUnit.address}</span>
                    </p>
                    <p className="flex items-center gap-3 tabular-nums">
                      <Phone className="w-5 h-5 shrink-0" style={{ color: goldHex }} />
                      <span>{primaryUnit.phone}</span>
                    </p>
                    <p className="flex items-center gap-3">
                      <Clock className="w-5 h-5 shrink-0" style={{ color: goldHex }} />
                      <span>{site.openingHoursText || 'Segunda a sexta, com hora marcada'}</span>
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="lg:col-span-6">
              <div
                className="relative overflow-hidden h-full rounded-[24px] p-8 sm:p-10 text-white flex flex-col justify-center gap-6 shadow-[0_14px_36px_rgba(5,31,58,0.16)]"
                style={{ backgroundColor: navyHex }}
              >
                <div aria-hidden="true" className="absolute right-6 bottom-6 opacity-10 pointer-events-none">
                  <HeartBrandEmblem color="#FFFFFF" size="lg" />
                </div>

                <div className="flex items-start gap-4 relative z-10">
                  <div className="p-3 rounded-2xl bg-white/10 shrink-0">
                    <Calendar className="w-8 h-8 text-white" strokeWidth={1.7} />
                  </div>
                  <div className="space-y-1.5">
                    <h2
                      className="font-['Playfair_Display',serif] font-bold leading-tight"
                      style={{ fontSize: 'clamp(1.6rem, 2.5vw, 2.15rem)' }}
                    >
                      Agende sua consulta hoje!
                    </h2>
                    <p className="text-sm sm:text-[15px] text-white/85">
                      Cuide da sua saúde com quem se importa.
                    </p>
                  </div>
                </div>

                <div className="relative z-10">
                  <a
                    href={isPreview ? '#contato' : registerUrl}
                    onClick={(e) => isPreview && e.preventDefault()}
                    style={{ backgroundColor: goldHex, color: goldText }}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full text-sm font-bold shadow-md hover:opacity-92 transition-opacity"
                  >
                    <span>Agendar atendimento</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Additional units if more than 1 */}
        {site.showUnits && units.length > 1 && (
          <section className="bg-[#F6F8FB] border-t border-[#E6ECF2] py-14">
            <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-8">
              <div className="text-center space-y-1">
                <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: goldHex }}>
                  Nossas Unidades
                </p>
                <h2
                  className="font-['Playfair_Display',serif] text-2xl sm:text-3xl font-bold"
                  style={{ color: navyHex }}
                >
                  Endereços de atendimento
                </h2>
              </div>
              <UnitsCards units={units} clinic={clinic} accentColor={goldHex} titleColor={navyHex} />
            </div>
          </section>
        )}
      </main>

      <EditorialFooter
        data={data}
        footerBg={footerHex}
        accentStripeColor={goldHex}
        loginUrl={loginUrl}
        registerUrl={registerUrl}
        whatsappUrl={whatsappUrl}
        isPreview={isPreview}
      />
      {floatingWhatsapp}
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
  const { clinic, site } = data;
  const heroPhoto = site.heroImageUrl || getTemplateDefaultImage(site.templateKey);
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

  // TEMPLATE 2: MULTIESPECIALIDADES — Exact VidaPlena standard (Deep Navy + Gold)
  if (site.templateKey === 'ESPECIALIDADES') {
    return (
      <EditorialNavyGoldLayout
        data={data}
        isPreview={isPreview}
        navyHex="#072A4E"
        footerHex="#051F3A"
        goldHex="#C88F2D"
        heroPhoto={heroPhoto}
        registerUrl={registerUrl}
        loginUrl={loginUrl}
        whatsappUrl={whatsappUrl}
        floatingWhatsapp={floatingWhatsapp}
      />
    );
  }

  // TEMPLATE 4: CONSULTÓRIO DIRETO — VidaPlena standard harmonized with clinic colors
  if (site.templateKey === 'CONSULTORIO') {
    const clinicPrimary = clinic.primaryColor || '#072A4E';
    const clinicAccent = clinic.accentColor || '#C88F2D';
    const deepPrimary = mixHex(clinicPrimary, '#031320', 0.25);
    const footerColor = mixHex(clinicPrimary, '#020B14', 0.45);
    return (
      <EditorialNavyGoldLayout
        data={data}
        isPreview={isPreview}
        navyHex={deepPrimary}
        footerHex={footerColor}
        goldHex={clinicAccent}
        heroPhoto={heroPhoto}
        registerUrl={registerUrl}
        loginUrl={loginUrl}
        whatsappUrl={whatsappUrl}
        floatingWhatsapp={floatingWhatsapp}
      />
    );
  }

  // TEMPLATE 3: ACOLHEDOR & HUMANIZADO — Vitta standard harmonized with clinic colors
  if (site.templateKey === 'ACOLHEDOR') {
    const clinicPrimary = clinic.primaryColor || '#0B433B';
    const softBg = mixHex(clinicPrimary, '#FFFFFF', 0.91);
    const footerColor = mixHex(clinicPrimary, '#031613', 0.38);
    return (
      <EditorialEmeraldLayout
        data={data}
        isPreview={isPreview}
        primaryHex={clinicPrimary}
        softBgHex={softBg}
        footerHex={footerColor}
        heroPhoto={heroPhoto}
        registerUrl={registerUrl}
        loginUrl={loginUrl}
        whatsappUrl={whatsappUrl}
        floatingWhatsapp={floatingWhatsapp}
      />
    );
  }

  // TEMPLATE 1 (DEFAULT): CLÍNICA MODERNA — Exact Vitta standard (Deep Emerald + Sage Mint)
  return (
    <EditorialEmeraldLayout
      data={data}
      isPreview={isPreview}
      primaryHex="#0B433B"
      softBgHex="#EAF3EE"
      footerHex="#08332D"
      heroPhoto={heroPhoto}
      registerUrl={registerUrl}
      loginUrl={loginUrl}
      whatsappUrl={whatsappUrl}
      floatingWhatsapp={floatingWhatsapp}
    />
  );
}
