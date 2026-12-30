import React, { useEffect, useState } from 'react';
import { ArrowLeft, Globe } from 'lucide-react';
import {
  ClinicSiteRenderer,
  type PublicClinicSiteBundle,
} from '../components/ClinicSiteTemplates.tsx';

export function PublicClinicSiteView({ slug }: { slug: string }) {
  const [data, setData] = useState<PublicClinicSiteBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetch(`/api/v1/public/sites/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || 'Site não encontrado ou ainda não publicado.');
        }
        return json as PublicClinicSiteBundle;
      })
      .then((bundle) => {
        if (!active) return;
        setData(bundle);
        document.title = bundle.site.seoTitle || bundle.clinic.fantasyName;
        const desc = bundle.site.seoDescription || bundle.clinic.slogan || '';
        const metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc && desc) metaDesc.setAttribute('content', desc);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar este site.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9F8] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-[#134E52]">
          <span className="w-5 h-5 border-2 border-[#134E52] border-t-transparent rounded-full animate-spin" />
          <span>Carregando página da clínica...</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F7F9F8] flex items-center justify-center px-5">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E3EAE6] p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#EEF3F0] text-[#134E52] flex items-center justify-center mx-auto">
            <Globe className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#18231F]">Página não encontrada</h1>
          <p className="text-sm text-[#5A6862] leading-relaxed">
            {error || 'Verifique o endereço digitado ou confirme se o site da clínica já foi publicado.'}
          </p>
          <a
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#134E52] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao acesso</span>
          </a>
        </div>
      </div>
    );
  }

  return <ClinicSiteRenderer data={data} />;
}
