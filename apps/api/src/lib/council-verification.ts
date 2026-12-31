import {
  inferCouncilTypeFromSpecialty,
  validateCouncilRegistration,
  type CouncilType,
} from '../../../../packages/shared/src/index.ts';

export interface CouncilLookupResult {
  validated: boolean;
  status: 'VALIDATED' | 'UNVERIFIED' | 'INVALID_FORMAT';
  councilType: CouncilType;
  councilNumber: string;
  councilUf: string;
  source: 'EXTERNAL_PROVIDER' | 'NO_PROVIDER_AVAILABLE' | 'FORMAT_CHECK';
  message: string;
  detail?: string;
  portalUrl?: string;
}

const CRFA_REGION_PORTALS: Record<string, string> = {
  PI: 'https://crefono8.conselho24horas.com.br/pesquisaprofissional',
  CE: 'https://crefono8.conselho24horas.com.br/pesquisaprofissional',
  MA: 'https://crefono8.conselho24horas.com.br/pesquisaprofissional',
  RN: 'https://crefono8.conselho24horas.com.br/pesquisaprofissional',
  SP: 'https://www.fonosp.org.br/',
  RJ: 'https://www.crefono1.gov.br/',
  ES: 'https://www.crefono1.gov.br/',
  RS: 'https://www.crefono7.org.br/',
  PR: 'https://www.crefono3.org.br/',
  SC: 'https://www.crefono3.org.br/',
};

export function getOfficialCouncilPortalUrl(councilType: CouncilType, councilUf: string): string | undefined {
  const uf = (councilUf || '').trim().toUpperCase();
  switch (councilType) {
    case 'CRFa':
      return CRFA_REGION_PORTALS[uf] || 'https://cffa-br.implanta.net.br/ServicosOnline/Publico/Pessoas/';
    case 'CRM':
      return 'https://portal.cfm.org.br/busca-medicos/';
    case 'CRP':
      return 'https://cadastro.cfp.org.br/';
    case 'CRN':
      return 'https://www.cfn.org.br/';
    case 'CREFITO':
    case 'COFFITO':
      return 'https://www.coffito.gov.br/';
    case 'COREN':
      return 'https://www.cofen.gov.br/';
    default:
      return undefined;
  }
}

/**
 * Checks a professional council registration.
 *
 * IMPORTANT: Most Brazilian health councils (CRP, CRFa, CRN, CREFITO, COFFITO, COREN)
 * do not expose a free, unauthenticated official REST API for automated verification.
 * When `COUNCIL_VERIFICATION_API_URL` is configured (HTTPS, with optional `COUNCIL_VERIFICATION_API_KEY`),
 * this function queries the configured provider; otherwise it validates format and honestly returns
 * `validated: false` (`UNVERIFIED`) along with the official portal URL for manual verification.
 */
export async function checkCouncilRegistrationOnline(params: {
  specialty?: string | null;
  councilType?: string | null;
  councilNumber?: string | null;
  councilUf?: string | null;
  customSpecialties?: ReadonlyArray<{ name: string; councilType?: string | null }>;
}): Promise<CouncilLookupResult> {
  const councilType =
    params.councilType && params.councilType.trim()
      ? (params.councilType.trim() as CouncilType)
      : inferCouncilTypeFromSpecialty(params.specialty, params.customSpecialties);
  const councilNumber = (params.councilNumber || '').trim();
  const councilUf = (params.councilUf || '').trim().toUpperCase();
  const portalUrl = getOfficialCouncilPortalUrl(councilType, councilUf);

  const formatCheck = validateCouncilRegistration(councilType, councilNumber, councilUf);
  if (!formatCheck.valid) {
    return {
      validated: false,
      status: 'INVALID_FORMAT',
      councilType,
      councilNumber,
      councilUf,
      source: 'FORMAT_CHECK',
      message: 'O sistema não conseguiu validar o registro',
      detail: formatCheck.error,
      portalUrl,
    };
  }

  const providerUrl = process.env.COUNCIL_VERIFICATION_API_URL?.trim();
  if (providerUrl && /^https:\/\//i.test(providerUrl)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const target = new URL(providerUrl);
      target.searchParams.set('councilType', councilType);
      target.searchParams.set('councilNumber', councilNumber);
      target.searchParams.set('councilUf', councilUf);

      const headers: Record<string, string> = { Accept: 'application/json' };
      const apiKey = process.env.COUNCIL_VERIFICATION_API_KEY?.trim();
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const resp = await fetch(target.toString(), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (resp.ok) {
        const body = (await resp.json().catch(() => null)) as
          | { valid?: boolean; regular?: boolean; active?: boolean; message?: string }
          | null;
        if (body && (body.valid === true || body.regular === true || body.active === true)) {
          return {
            validated: true,
            status: 'VALIDATED',
            councilType,
            councilNumber,
            councilUf,
            source: 'EXTERNAL_PROVIDER',
            message: `Registro validado no ${councilType}/${councilUf}.`,
            portalUrl,
          };
        }
        return {
          validated: false,
          status: 'UNVERIFIED',
          councilType,
          councilNumber,
          councilUf,
          source: 'EXTERNAL_PROVIDER',
          message: 'O sistema não conseguiu validar o registro',
          detail: body?.message || `Não foi possível confirmar situação regular no ${councilType}/${councilUf}.`,
          portalUrl,
        };
      }
    } catch {
      // Provider unreachable or timed out — fall through to honest unverified state.
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    validated: false,
    status: 'UNVERIFIED',
    councilType,
    councilNumber,
    councilUf,
    source: 'NO_PROVIDER_AVAILABLE',
    message: 'O sistema não conseguiu validar o registro',
    detail: `O conselho ${councilType}/${councilUf} não disponibiliza consulta automática pública aberta. Verifique diretamente no portal oficial.`,
    portalUrl,
  };
}
