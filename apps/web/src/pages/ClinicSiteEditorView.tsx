import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  ImagePlus,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client.ts';
import { Button, FormField, inputClassName } from '@conectaclin/ui';
import {
  ClinicSiteRenderer,
  getTemplateDefaultImage,
  SITE_TEMPLATE_CATALOG,
  type ClinicSiteFaqItem,
  type ClinicSiteTemplateKey,
  type PublicClinicSiteBundle,
} from '../components/ClinicSiteTemplates.tsx';

interface ClinicSiteEditorViewProps {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type EditorTab = 'template' | 'content' | 'sections' | 'preview';

async function compressImageToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
    throw new Error('Envie uma imagem PNG, JPG ou WEBP.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const maxW = 1440;
    const scale = Math.min(1, maxW / img.width);
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Falha ao processar a imagem.');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (dataUrl.length > 900_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }
    if (dataUrl.length > 1_150_000) {
      throw new Error('Imagem ainda muito grande após compressão. Escolha uma foto menor.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ClinicSiteEditorView({ onToast }: ClinicSiteEditorViewProps) {
  const [bundle, setBundle] = useState<PublicClinicSiteBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [tab, setTab] = useState<EditorTab>('template');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<{
    slug: string;
    templateKey: ClinicSiteTemplateKey;
    heroTitle: string;
    heroSubtitle: string;
    heroImageUrl: string;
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
    customDomain: string;
  }>({
    slug: '',
    templateKey: 'MODERNA',
    heroTitle: '',
    heroSubtitle: '',
    heroImageUrl: '',
    ctaLabel: 'Agendar consulta',
    aboutTitle: '',
    aboutText: '',
    openingHoursText: '',
    whatsappNumber: '',
    showAbout: true,
    showSpecialties: true,
    showProfessionals: true,
    showUnits: true,
    showFaq: true,
    showWhatsappButton: true,
    faq: [],
    seoTitle: '',
    seoDescription: '',
    customDomain: '',
  });

  const hydrateFromBundle = (b: PublicClinicSiteBundle) => {
    setBundle(b);
    setForm({
      slug: b.site.slug,
      templateKey: b.site.templateKey,
      heroTitle: b.site.heroTitle,
      heroSubtitle: b.site.heroSubtitle,
      heroImageUrl: b.site.heroImageUrl ?? '',
      ctaLabel: b.site.ctaLabel,
      aboutTitle: b.site.aboutTitle,
      aboutText: b.site.aboutText,
      openingHoursText: b.site.openingHoursText,
      whatsappNumber: b.site.whatsappNumber,
      showAbout: b.site.showAbout,
      showSpecialties: b.site.showSpecialties,
      showProfessionals: b.site.showProfessionals,
      showUnits: b.site.showUnits,
      showFaq: b.site.showFaq,
      showWhatsappButton: b.site.showWhatsappButton,
      faq: b.site.faq,
      seoTitle: b.site.seoTitle,
      seoDescription: b.site.seoDescription,
      customDomain: b.site.customDomain ?? '',
    });
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<PublicClinicSiteBundle>('/api/v1/clinic-site')
      .then((res) => {
        if (active) hydrateFromBundle(res);
      })
      .catch((err: unknown) => {
        if (active) {
          onToast(err instanceof Error ? err.message : 'Erro ao carregar configurações do site.', 'error');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const previewBundle = useMemo<PublicClinicSiteBundle | null>(() => {
    if (!bundle) return null;
    return {
      ...bundle,
      site: {
        ...bundle.site,
        slug: form.slug || bundle.site.slug,
        templateKey: form.templateKey,
        heroTitle: form.heroTitle || `Cuidado integrado em saúde na ${bundle.clinic.fantasyName}`,
        heroSubtitle: form.heroSubtitle,
        heroImageUrl: form.heroImageUrl || null,
        ctaLabel: form.ctaLabel || 'Agendar consulta',
        aboutTitle: form.aboutTitle || `Sobre a ${bundle.clinic.fantasyName}`,
        aboutText: form.aboutText,
        openingHoursText: form.openingHoursText,
        whatsappNumber: form.whatsappNumber,
        showAbout: form.showAbout,
        showSpecialties: form.showSpecialties,
        showProfessionals: form.showProfessionals,
        showUnits: form.showUnits,
        showFaq: form.showFaq,
        showWhatsappButton: form.showWhatsappButton,
        faq: form.faq.filter((f) => f.question.trim() && f.answer.trim()),
        seoTitle: form.seoTitle || bundle.clinic.fantasyName,
        seoDescription: form.seoDescription,
        customDomain: form.customDomain || null,
      },
    };
  }, [bundle, form]);

  const publicUrl =
    typeof window !== 'undefined' && form.slug
      ? `${window.location.origin}/s/${form.slug}`
      : `/s/${form.slug}`;

  const handleSave = async (overridePublished?: boolean) => {
    setSaving(true);
    try {
      const payload = {
        slug: form.slug.trim().toLowerCase(),
        ...(overridePublished !== undefined ? { isPublished: overridePublished } : {}),
        templateKey: form.templateKey,
        heroTitle: form.heroTitle.trim() || null,
        heroSubtitle: form.heroSubtitle.trim() || null,
        heroImageUrl: form.heroImageUrl.trim() || null,
        ctaLabel: form.ctaLabel.trim() || null,
        aboutTitle: form.aboutTitle.trim() || null,
        aboutText: form.aboutText.trim() || null,
        openingHoursText: form.openingHoursText.trim() || null,
        whatsappNumber: form.whatsappNumber.trim() || null,
        showAbout: form.showAbout,
        showSpecialties: form.showSpecialties,
        showProfessionals: form.showProfessionals,
        showUnits: form.showUnits,
        showFaq: form.showFaq,
        showWhatsappButton: form.showWhatsappButton,
        faq: form.faq
          .map((item) => ({ question: item.question.trim(), answer: item.answer.trim() }))
          .filter((item) => item.question.length >= 3 && item.answer.length >= 3),
        seoTitle: form.seoTitle.trim() || null,
        seoDescription: form.seoDescription.trim() || null,
        customDomain: form.customDomain.trim().toLowerCase() || null,
      };

      const res = await api.put<PublicClinicSiteBundle & { message: string }>('/api/v1/clinic-site', payload);
      hydrateFromBundle(res);
      onToast(res.message || 'Site público salvo com sucesso.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar site público.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async () => {
    if (!bundle) return;
    if (!bundle.site.configured) {
      await handleSave(!bundle.site.isPublished);
      return;
    }
    setPublishing(true);
    try {
      const nextState = !bundle.site.isPublished;
      const res = await api.post<{ message: string; isPublished: boolean; slug: string }>(
        '/api/v1/clinic-site/publish',
        { isPublished: nextState }
      );
      setBundle((prev) =>
        prev ? { ...prev, site: { ...prev.site, isPublished: res.isPublished, slug: res.slug } } : prev
      );
      onToast(res.message);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar publicação.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      onToast('Endereço do site copiado.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('Não foi possível copiar o link.', 'error');
    }
  };

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setForm((prev) => ({ ...prev, heroImageUrl: dataUrl }));
      onToast('Foto de capa carregada. Clique em "Salvar" para aplicar.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao enviar imagem.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (loading || !bundle) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-10 text-center text-sm text-[#68756F]">
        Carregando configurações do site público...
      </div>
    );
  }

  const isPublished = bundle.site.isPublished;

  return (
    <div className="space-y-6">
      {/* Top Action & Link Summary */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#68756F]">
            <Globe className="w-4 h-4 text-[#134E52] shrink-0" />
            <span className="font-semibold text-[#18231F]">Site Público da Clínica</span>
            <span aria-hidden="true">·</span>
            <span className={isPublished ? 'text-[#247353] font-medium' : 'text-[#9A6820] font-medium'}>
              {isPublished ? 'Publicado' : 'Rascunho (não visível)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <code className="text-xs font-mono text-[#134E52] bg-[#F3F7F5] px-2.5 py-1 rounded-lg truncate max-w-full">
              {publicUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F5D57] hover:text-[#134E52] px-2 py-1 rounded-lg hover:bg-[#F3F7F5] transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>
            {isPublished && (
              <a
                href={`/s/${encodeURIComponent(bundle.site.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#134E52] hover:underline px-2 py-1"
              >
                <span>Abrir site</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={handleTogglePublish} disabled={publishing || saving}>
            <span>{isPublished ? 'Ocultar site' : 'Publicar site'}</span>
          </Button>
          <Button size="sm" onClick={() => handleSave()} disabled={saving}>
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvando...' : 'Salvar alterações'}</span>
          </Button>
        </div>
      </div>

      {/* Editor Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF3F0] rounded-xl w-fit">
        {(
          [
            { id: 'template', label: 'Modelo e Endereço' },
            { id: 'content', label: 'Conteúdo e Capa' },
            { id: 'sections', label: 'Seções e Dúvidas' },
            { id: 'preview', label: 'Pré-visualização' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-white text-[#134E52] shadow-xs'
                : 'text-[#5A6862] hover:text-[#18231F]'
            }`}
          >
            {item.id === 'preview' && <Eye className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />}
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: MODELO & ENDEREÇO */}
      {tab === 'template' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#18231F]">Escolha um modelo</h2>
            <p className="text-xs text-[#68756F]">
              Todos os modelos puxam automaticamente logo, cores de Identidade, unidades, especialidades e profissionais cadastrados.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {SITE_TEMPLATE_CATALOG.map((tpl) => {
              const selected = form.templateKey === tpl.key;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, templateKey: tpl.key }))}
                  className={`text-left rounded-xl border overflow-hidden transition-all cursor-pointer ${
                    selected
                      ? 'border-[#134E52] ring-2 ring-[#134E52]/15 bg-[#F4F8F6]'
                      : 'border-[#E3EAE6] bg-white hover:border-[#BFD0C8]'
                  }`}
                >
                  <div className="aspect-[16/10] w-full overflow-hidden bg-[#EEF3F0]">
                    <img
                      src={tpl.defaultImage}
                      alt={tpl.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#18231F]">{tpl.name}</span>
                      {selected && <Check className="w-4 h-4 text-[#134E52] shrink-0" />}
                    </div>
                    <p className="text-xs text-[#5E6C66] leading-snug">{tpl.subtitle}</p>
                    <p className="text-[11px] text-[#7A8781] pt-1">{tpl.bestFor}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-4 border-t border-[#EEF3F0] grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              label="Endereço público (slug)"
              required
              hint="Use apenas letras minúsculas, números e hífens. Ex.: fonomed"
            >
              <div className="flex items-center">
                <span className="px-3 py-2 text-xs font-mono text-[#68756F] bg-[#F3F7F5] border border-r-0 border-[#D5DFDA] rounded-l-xl">
                  /s/
                </span>
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      slug: e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, '-')
                        .replace(/-+/g, '-'),
                    }))
                  }
                  placeholder="sua-clinica"
                  className={`${inputClassName} rounded-l-none font-mono`}
                />
              </div>
            </FormField>

            <FormField
              label="Domínio próprio (opcional)"
              hint="Apenas registro futuro (ex.: www.suaclinica.com.br)"
            >
              <input
                type="text"
                value={form.customDomain}
                onChange={(e) => setForm((prev) => ({ ...prev, customDomain: e.target.value.trim().toLowerCase() }))}
                placeholder="www.suaclinica.com.br"
                className={inputClassName}
              />
            </FormField>

            <FormField label="Título SEO (aba do navegador)">
              <input
                type="text"
                value={form.seoTitle}
                onChange={(e) => setForm((prev) => ({ ...prev, seoTitle: e.target.value }))}
                placeholder={bundle.clinic.fantasyName}
                className={inputClassName}
              />
            </FormField>

            <FormField label="Descrição SEO (compartilhamento)">
              <input
                type="text"
                value={form.seoDescription}
                onChange={(e) => setForm((prev) => ({ ...prev, seoDescription: e.target.value }))}
                placeholder="Resumo exibido no Google e WhatsApp"
                className={inputClassName}
              />
            </FormField>
          </div>
        </div>
      )}

      {/* TAB 2: CONTEÚDO & CAPA */}
      {tab === 'content' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-sm font-semibold text-[#18231F]">Foto de capa principal</p>
              <div className="aspect-[16/10] w-full rounded-xl overflow-hidden border border-[#E3EAE6] bg-[#EEF3F0]">
                <img
                  src={form.heroImageUrl || getTemplateDefaultImage(form.templateKey)}
                  alt="Capa do site"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleHeroUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Enviar foto</span>
                </Button>
                {form.heroImageUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setForm((prev) => ({ ...prev, heroImageUrl: '' }))}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Usar foto padrão</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <FormField label="Título principal (Hero)">
                <input
                  type="text"
                  value={form.heroTitle}
                  onChange={(e) => setForm((prev) => ({ ...prev, heroTitle: e.target.value }))}
                  className={inputClassName}
                  maxLength={140}
                />
              </FormField>

              <FormField label="Subtítulo de apresentação">
                <textarea
                  rows={3}
                  value={form.heroSubtitle}
                  onChange={(e) => setForm((prev) => ({ ...prev, heroSubtitle: e.target.value }))}
                  className={inputClassName}
                  maxLength={420}
                />
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Texto do botão principal">
                  <input
                    type="text"
                    value={form.ctaLabel}
                    onChange={(e) => setForm((prev) => ({ ...prev, ctaLabel: e.target.value }))}
                    placeholder="Agendar consulta"
                    className={inputClassName}
                    maxLength={60}
                  />
                </FormField>

                <FormField label="WhatsApp (com DDD)">
                  <input
                    type="text"
                    value={form.whatsappNumber}
                    onChange={(e) => setForm((prev) => ({ ...prev, whatsappNumber: e.target.value }))}
                    placeholder="(11) 99999-0000"
                    className={inputClassName}
                  />
                </FormField>
              </div>

              <FormField label="Horário de atendimento exibido">
                <input
                  type="text"
                  value={form.openingHoursText}
                  onChange={(e) => setForm((prev) => ({ ...prev, openingHoursText: e.target.value }))}
                  placeholder="Segunda a sexta, das 08h às 18h"
                  className={inputClassName}
                />
              </FormField>
            </div>
          </div>

          <div className="pt-5 border-t border-[#EEF3F0] space-y-4">
            <FormField label="Título da seção Sobre">
              <input
                type="text"
                value={form.aboutTitle}
                onChange={(e) => setForm((prev) => ({ ...prev, aboutTitle: e.target.value }))}
                className={inputClassName}
              />
            </FormField>

            <FormField label="Texto de apresentação da clínica">
              <textarea
                rows={4}
                value={form.aboutText}
                onChange={(e) => setForm((prev) => ({ ...prev, aboutText: e.target.value }))}
                className={inputClassName}
                maxLength={2400}
              />
            </FormField>
          </div>
        </div>
      )}

      {/* TAB 3: SEÇÕES & FAQ */}
      {tab === 'sections' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#18231F]">Blocos visíveis no site</h2>
              <p className="text-xs text-[#68756F] mt-0.5">
                Escolha quais seções aparecem na página pública.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(
                [
                  { key: 'showAbout', label: 'Seção Sobre a clínica' },
                  { key: 'showSpecialties', label: 'Especialidades e serviços' },
                  { key: 'showProfessionals', label: 'Equipe clínica verificada' },
                  { key: 'showUnits', label: 'Unidades e endereços' },
                  { key: 'showFaq', label: 'Perguntas frequentes' },
                  { key: 'showWhatsappButton', label: 'Botão flutuante do WhatsApp' },
                ] as const
              ).map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#E3EAE6] bg-[#FAFBFB] cursor-pointer hover:bg-[#F3F7F5] transition-colors"
                >
                  <span className="text-sm text-[#26332E]">{toggle.label}</span>
                  <input
                    type="checkbox"
                    checked={form[toggle.key]}
                    onChange={(e) => setForm((prev) => ({ ...prev, [toggle.key]: e.target.checked }))}
                    className="w-4 h-4 accent-[#134E52]"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#18231F]">Perguntas frequentes</h2>
                <p className="text-xs text-[#68756F] mt-0.5">
                  Responda dúvidas comuns para facilitar o primeiro contato do paciente.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    faq: [...prev.faq, { question: '', answer: '' }],
                  }))
                }
                disabled={form.faq.length >= 12}
              >
                <Plus className="w-4 h-4" />
                <span>Adicionar</span>
              </Button>
            </div>

            {form.faq.length === 0 ? (
              <p className="text-xs text-[#68756F]">Nenhuma pergunta cadastrada.</p>
            ) : (
              <div className="space-y-4">
                {form.faq.map((item, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-[#E3EAE6] bg-[#FAFBFB] space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <FormField label={`Pergunta ${idx + 1}`}>
                        <input
                          type="text"
                          value={item.question}
                          onChange={(e) => {
                            const next = [...form.faq];
                            next[idx] = { ...next[idx], question: e.target.value };
                            setForm((prev) => ({ ...prev, faq: next }));
                          }}
                          className={inputClassName}
                          placeholder="Ex.: Atendem convênios?"
                        />
                      </FormField>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            faq: prev.faq.filter((_, i) => i !== idx),
                          }))
                        }
                        aria-label="Remover pergunta"
                        className="mt-6 p-2 text-[#B84141] hover:bg-[#FDF2F2] rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <FormField label="Resposta">
                      <textarea
                        rows={2}
                        value={item.answer}
                        onChange={(e) => {
                          const next = [...form.faq];
                          next[idx] = { ...next[idx], answer: e.target.value };
                          setForm((prev) => ({ ...prev, faq: next }));
                        }}
                        className={inputClassName}
                        placeholder="Explique de forma direta para o paciente."
                      />
                    </FormField>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PRÉ-VISUALIZAÇÃO AO VIVO */}
      {tab === 'preview' && previewBundle && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#5E6C66]">
              Prévia ao vivo com os dados reais da sua clínica. Salve as alterações para publicar.
            </p>
            <div className="inline-flex items-center gap-1 p-1 bg-[#EEF3F0] rounded-lg">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  previewDevice === 'desktop' ? 'bg-white text-[#134E52] shadow-xs' : 'text-[#5A6862]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Computador</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  previewDevice === 'mobile' ? 'bg-white text-[#134E52] shadow-xs' : 'text-[#5A6862]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Celular</span>
              </button>
            </div>
          </div>

          <div
            className={`mx-auto border border-[#D4DFDA] rounded-2xl overflow-hidden bg-white shadow-sm ${
              previewDevice === 'mobile' ? 'max-w-[390px]' : 'w-full'
            }`}
          >
            <div className="max-h-[700px] overflow-y-auto">
              <ClinicSiteRenderer data={previewBundle} isPreview />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
