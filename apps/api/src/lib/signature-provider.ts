import crypto from 'node:crypto';
import type { SignatureLevel } from '../../../../packages/shared/src/index.ts';

export interface QualifiedSignatureChallengeInput {
  tenantId: string;
  issuedDocumentId: string;
  signerUserId: string;
  signerName: string;
  signerCouncil: string | null;
  documentHashSha256: string;
  pdfHashSha256: string | null;
  providerName?: string;
}

export interface QualifiedSignatureChallengeResult {
  providerName: string;
  providerReference: string;
  providerStatus: 'PENDING_EXTERNAL_SIGNATURE' | 'COMPLETED_BY_PROVIDER';
  certificateSubject: string | null;
  certificateSerial: string | null;
}

export interface QualifiedSignatureProviderAdapter {
  readonly configured: boolean;
  readonly providerName: string;
  initiateOrCompleteSignature(
    input: QualifiedSignatureChallengeInput
  ): Promise<QualifiedSignatureChallengeResult>;
}

export class QualifiedSignatureProviderError extends Error {
  readonly code: string;
  readonly statusCode: number;
  constructor(code: string, message: string, statusCode = 422) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.name = 'QualifiedSignatureProviderError';
  }
}

export class UnconfiguredQualifiedSignatureProvider implements QualifiedSignatureProviderAdapter {
  readonly configured = false;
  readonly providerName = 'ICP-Brasil (Provedor Externo Não Configurado)';

  async initiateOrCompleteSignature(): Promise<QualifiedSignatureChallengeResult> {
    throw new QualifiedSignatureProviderError(
      'QUALIFIED_PROVIDER_NOT_CONFIGURED',
      'Assinatura Digital Qualificada (ICP-Brasil) exige integração com provedor certificador externo credenciado (ex.: VIDaaS, BirdID, Soluti, Certisign ou Serpro). O GestorClin não simula validade jurídica ICP-Brasil localmente. Configure QUALIFIED_SIGNATURE_PROVIDER, QUALIFIED_SIGNATURE_API_URL e QUALIFIED_SIGNATURE_API_KEY no servidor, ou utilize Assinatura Eletrônica Avançada/Simples quando legalmente aplicável.',
      422
    );
  }
}

export class RemoteQualifiedSignatureProvider implements QualifiedSignatureProviderAdapter {
  readonly configured = true;
  readonly providerName: string;
  private readonly apiUrl: string;
  private readonly apiKey: string;

  constructor(providerName: string, apiUrl: string, apiKey: string) {
    this.providerName = providerName;
    this.apiUrl = apiUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
  }

  async initiateOrCompleteSignature(
    input: QualifiedSignatureChallengeInput
  ): Promise<QualifiedSignatureChallengeResult> {
    const res = await fetch(`${this.apiUrl}/signatures/pades-hash`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        externalId: input.issuedDocumentId,
        signerName: input.signerName,
        signerCouncil: input.signerCouncil,
        documentHashSha256: input.documentHashSha256,
        pdfHashSha256: input.pdfHashSha256,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new QualifiedSignatureProviderError(
        'QUALIFIED_PROVIDER_HTTP_ERROR',
        `Falha ao comunicar com provedor ICP-Brasil (${this.providerName}): HTTP ${res.status} ${text}`.trim(),
        502
      );
    }

    const payload = (await res.json()) as {
      referenceId?: string;
      status?: 'PENDING_EXTERNAL_SIGNATURE' | 'COMPLETED_BY_PROVIDER';
      certificateSubject?: string;
      certificateSerial?: string;
    };

    return {
      providerName: this.providerName,
      providerReference: payload.referenceId || `icp-${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: payload.status || 'PENDING_EXTERNAL_SIGNATURE',
      certificateSubject: payload.certificateSubject || null,
      certificateSerial: payload.certificateSerial || null,
    };
  }
}

export function createQualifiedSignatureProviderFromEnv(
  config?: { configured: boolean; provider?: string; apiUrl?: string; apiKey?: string }
): QualifiedSignatureProviderAdapter {
  if (config?.configured && config.provider && config.apiUrl && config.apiKey) {
    return new RemoteQualifiedSignatureProvider(config.provider, config.apiUrl, config.apiKey);
  }
  return new UnconfiguredQualifiedSignatureProvider();
}

export function computeCanonicalDocumentHash(payload: {
  issuedDocumentId: string;
  tenantId: string;
  patientId: string;
  templateId: string | null;
  templateVersion: number;
  title: string;
  renderedHtml: string;
  renderedText: string;
}): string {
  const canonical = JSON.stringify({
    issuedDocumentId: payload.issuedDocumentId,
    tenantId: payload.tenantId,
    patientId: payload.patientId,
    templateId: payload.templateId,
    templateVersion: payload.templateVersion,
    title: payload.title,
    renderedHtml: payload.renderedHtml,
    renderedText: payload.renderedText,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function computeSignatureSealHmac(
  secret: string,
  payload: {
    issuedDocumentId: string;
    signatureLevel: SignatureLevel;
    signerUserId: string;
    documentHashSha256: string;
    pdfHashSha256: string | null;
    signedAt: string;
  }
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(
      `${payload.issuedDocumentId}|${payload.signatureLevel}|${payload.signerUserId}|${payload.documentHashSha256}|${payload.pdfHashSha256 || ''}|${payload.signedAt}`
    )
    .digest('hex');
}
