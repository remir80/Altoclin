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
}

/**
 * Checks a professional council registration.
 *
 * IMPORTANT: Most Brazilian health councils (CRP, CRFa, CRN, CREFITO, COFFITO, COREN)
 * do not expose a free, unauthenticated official REST API for automated verification.
 * When `COUNCIL_VERIFICATION_API_URL` is configured (with optional `COUNCIL_VERIFICATION_API_KEY`),
 * this function queries the configured provider; otherwise it performs format validation
 * and honestly returns `validated: false` (`UNVERIFIED`) so the manager/user is clearly informed.
 */
export async function checkCouncilRegistrationOnline(params: {
  specialty?: string | null;
  councilType?: string | null;
  councilNumber?: string | null;
  councilUf?: string | null;
  customSpecialties?: ReadonlyArray<{ name: string; councilType?: string | null }>;
}): Promise<CouncilLookupResult> {
  const councilType =
    (params.councilType && params.councilType.trim()
      ? (params.councilType.trim() as CouncilType)
      : inferCouncilTypeFromSpecialty(params.specialty, params.customSpecialties));
  const councilNumber = (params.councilNumber || '').trim();
  const councilUf = (params.councilUf || '').trim().toUpperCase();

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
    detail: `Consulta automática indisponível para o conselho ${councilType}/${councilUf}. Verifique diretamente no portal do conselho.`,
  };
}
