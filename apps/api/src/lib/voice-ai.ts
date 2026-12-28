import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  SpecialtyFieldDefinition,
  VoiceStructuredOutput,
} from '../../../../packages/shared/src/index.ts';

export interface VoiceTranscriptionAndStructureInput {
  audioBuffer: Buffer;
  mimeType: string;
  specialtyName: string;
  templateTitle: string;
  templateFields: SpecialtyFieldDefinition[];
}

export interface VoiceTranscriptionAndStructureResult {
  provider: string;
  transcriptionModel: string;
  structuringModel: string;
  transcriptText: string;
  structured: VoiceStructuredOutput;
  uncertainExcerpts: string[];
}

export interface ClinicalVoiceAiService {
  transcribeAndStructure(
    input: VoiceTranscriptionAndStructureInput
  ): Promise<VoiceTranscriptionAndStructureResult>;
}

export class VoiceAiProcessingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'VoiceAiProcessingError';
  }
}

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  return base || 'audio/webm';
}

function isModelNotFoundOrUnsupportedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const msg = String(err || '');
    return msg.includes('NOT_FOUND') || msg.includes('404') || msg.includes('is not found for API version');
  }
  const status = (err as { status?: number; code?: number }).status ?? (err as { code?: number }).code;
  const message = err instanceof Error ? err.message : JSON.stringify(err);
  if (status === 404) return true;
  return (
    message.includes('"code":404') ||
    message.includes('NOT_FOUND') ||
    message.includes('is not found for API version') ||
    message.includes('is not supported for generateContent')
  );
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

function buildSpecialtyFieldsSchema(fields: SpecialtyFieldDefinition[]): Schema | null {
  if (!fields || fields.length === 0) return null;
  const properties: Record<string, Schema> = {};
  for (const field of fields) {
    if (field.type === 'number') {
      properties[field.key] = {
        type: Type.NUMBER,
        description: `${field.label}. Deixe null ou omita se não mencionado explicitamente.`,
        nullable: true,
      };
    } else if (field.type === 'checkbox') {
      properties[field.key] = {
        type: Type.BOOLEAN,
        description: `${field.label}. Apenas true/false se confirmado na fala; caso contrário null.`,
        nullable: true,
      };
    } else {
      properties[field.key] = {
        type: Type.STRING,
        description: `${field.label}${field.options?.length ? ` (opções possíveis: ${field.options.join(', ')})` : ''}. Deixe string vazia "" se não mencionado.`,
      };
    }
  }
  return {
    type: Type.OBJECT,
    properties,
  };
}

export interface GeminiVoiceAiOptions {
  apiKey?: string;
  clientFactory?: (apiVersion: 'v1beta' | 'v1') => GoogleGenAI;
}

export class GeminiClinicalVoiceAiService implements ClinicalVoiceAiService {
  private readonly apiKey?: string;
  private readonly clientFactory?: (apiVersion: 'v1beta' | 'v1') => GoogleGenAI;
  private readonly transcriptionModel = 'gemini-3.5-transcribe';
  private readonly structuringModel = 'gemini-4-hydrogen';

  constructor(apiKeyOrOptions: string | GeminiVoiceAiOptions = process.env.GEMINI_API_KEY || '') {
    if (typeof apiKeyOrOptions === 'string') {
      this.apiKey = apiKeyOrOptions.trim() || undefined;
    } else {
      this.apiKey = (apiKeyOrOptions.apiKey ?? process.env.GEMINI_API_KEY)?.trim() || undefined;
      this.clientFactory = apiKeyOrOptions.clientFactory;
    }
  }

  private createClient(apiVersion: 'v1beta' | 'v1' = 'v1beta'): GoogleGenAI {
    if (this.clientFactory) {
      return this.clientFactory(apiVersion);
    }
    if (!this.apiKey) {
      throw new VoiceAiProcessingError(
        'AI_NOT_CONFIGURED',
        'Serviço de IA clínica não configurado no servidor (GEMINI_API_KEY ausente). Utilize a documentação manual ou solicite ativação administrativa.'
      );
    }
    return new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: {
        apiVersion,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  async transcribeAndStructure(
    input: VoiceTranscriptionAndStructureInput
  ): Promise<VoiceTranscriptionAndStructureResult> {
    const mimeType = normalizeAudioMimeType(input.mimeType);
    const base64AudioString = input.audioBuffer.toString('base64');

    const transcriptionPrompt = [
      'Transcreva fielmente em português brasileiro este áudio clínico de anamnese/atendimento.',
      'Regras obrigatórias:',
      '1) Transcreva literalmente o que foi falado sem resumir, corrigir fatos clínicos ou inventar palavras.',
      '2) Quando distinguir falas, identifique quando aplicável (ex: Relato do paciente / Profissional).',
      '3) Caso algum trecho esteja abafado, ambíguo ou inaudível, marque exatamente como [trecho incerto: ...].',
    ].join('\n');

    const transcriptionAttempts: Array<{ model: string; apiVersion: 'v1beta' | 'v1' }> = [
      { model: this.transcriptionModel, apiVersion: 'v1beta' },
      { model: 'gemini-4-hydrogen', apiVersion: 'v1beta' },
      { model: 'gemini-4-hydrogen', apiVersion: 'v1' },
      { model: 'gemini-3.1-flash-lite', apiVersion: 'v1beta' },
    ];

    let transcriptText = '';
    let usedTranscriptionModel = this.transcriptionModel;
    let lastTranscriptionErr: unknown = null;

    for (let i = 0; i < transcriptionAttempts.length; i += 1) {
      const attempt = transcriptionAttempts[i];
      const ai = this.createClient(attempt.apiVersion);
      const hasMore = i < transcriptionAttempts.length - 1;
      try {
        const transcribeResp = await ai.models.generateContent({
          model: attempt.model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64AudioString,
                },
              },
              {
                text: transcriptionPrompt,
              },
            ],
          },
        });
        const directText = (transcribeResp.text || '').trim();
        const partText =
          directText ||
          (transcribeResp.candidates?.[0]?.content?.parts
            ?.map((p) => (typeof p.text === 'string' ? p.text : ''))
            .join('')
            .trim() ??
            '');
        transcriptText = partText;
        usedTranscriptionModel = attempt.model;
        lastTranscriptionErr = null;
        if (!transcriptText) {
          console.warn('[VoiceAI] Empty transcript from attempt:', {
            model: attempt.model,
            apiVersion: attempt.apiVersion,
            mimeType,
            bytes: input.audioBuffer.length,
            finishReason: transcribeResp.candidates?.[0]?.finishReason,
          });
          if (hasMore) {
            continue;
          }
        }
        break;
      } catch (err: unknown) {
        lastTranscriptionErr = err;
        console.warn('[VoiceAI] Transcription attempt failed:', {
          model: attempt.model,
          apiVersion: attempt.apiVersion,
          message: err instanceof Error ? err.message : String(err),
        });
        if (hasMore && isModelNotFoundOrUnsupportedError(err)) {
          continue;
        }
        break;
      }
    }

    if (lastTranscriptionErr) {
      const detail =
        lastTranscriptionErr instanceof Error ? lastTranscriptionErr.message : 'Falha na transcrição de áudio';
      throw new VoiceAiProcessingError(
        'AI_TRANSCRIPTION_ERROR',
        `Não foi possível transcrever o áudio no momento (${detail}). O áudio permanece salvo de forma segura para nova tentativa ou preenchimento manual.`
      );
    }

    if (!transcriptText) {
      throw new VoiceAiProcessingError(
        'AI_EMPTY_TRANSCRIPT',
        'A transcrição retornou vazia ou sem fala inteligível. Verifique o microfone, tente reprocessar ou utilize a documentação manual.'
      );
    }

    const specialtySchema = buildSpecialtyFieldsSchema(input.templateFields);
    const rootProperties: Record<string, Schema> = {
      chiefComplaint: {
        type: Type.STRING,
        description: 'Queixa principal relatada pelo paciente ou motivo da consulta citado na fala.',
      },
      historyPresentIllness: {
        type: Type.STRING,
        description: 'História da condição atual conforme relatado, mantendo atribuição ("Paciente relata que...").',
      },
      reportedHistory: {
        type: Type.STRING,
        description: 'Antecedentes pessoais, familiares ou clínicos relatados na transcrição.',
      },
      mentionedMedications: {
        type: Type.STRING,
        description: 'Medicamentos e posologias citados (ou alergias medicamentosas mencionadas).',
      },
      reportedSymptoms: {
        type: Type.STRING,
        description: 'Sintomas, duração, intensidade e fatores relatados pelo paciente.',
      },
      relevantInfo: {
        type: Type.STRING,
        description: 'Outras informações contextuais relevantes mencionadas (hábitos, exames trazidos, contexto psicossocial).',
      },
      professionalObservationsAndPlan: {
        type: Type.STRING,
        description: 'Observações clínicas, hipóteses explicitamente ditadas como hipóteses e plano/conduta ditados exclusivamente pelo profissional.',
      },
      uncertainExcerpts: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Lista de trechos incertos, ambíguos, inaudíveis ([trecho incerto]), valores imprecisos ou dados que exigem conferência do profissional.',
      },
    };

    const requiredFields = [
      'chiefComplaint',
      'historyPresentIllness',
      'reportedHistory',
      'mentionedMedications',
      'reportedSymptoms',
      'relevantInfo',
      'professionalObservationsAndPlan',
      'uncertainExcerpts',
    ];

    if (specialtySchema) {
      rootProperties.specialtyFields = specialtySchema;
      requiredFields.push('specialtyFields');
    }

    const specialtyCatalogText =
      input.templateFields.length > 0
        ? input.templateFields
            .map(
              (f) =>
                `- chave "${f.key}" (${f.label}, tipo ${f.type}${f.options?.length ? `, opções: ${f.options.join(' | ')}` : ''})`
            )
            .join('\n')
        : 'Nenhum campo específico adicional definido.';

    const prompt = [
      `Você é um assistente de documentação clínica para a especialidade "${input.specialtyName}" (modelo "${input.templateTitle}").`,
      'Você NÃO é responsável por decisões clínicas e NÃO realiza diagnósticos.',
      'REGRAS INVIOLÁVEIS DE SEGURANÇA CLÍNICA:',
      '1. NUNCA invente, deduza ou complete informações ausentes da transcrição. Se algo não foi dito, deixe vazio ("" ou null).',
      '2. NUNCA crie diagnósticos ou CID-10 não mencionados explicitamente pelo profissional.',
      '3. NUNCA apresente hipóteses clínicas como fatos confirmados (use sempre "hipótese relatada/cogitada" quando o profissional citar uma suspeita).',
      '4. Preserve estritamente a distinção entre relato subjetivo do paciente ("Paciente refere...") e observação/conduta do profissional ("Profissional observa/orienta...").',
      '5. Liste em uncertainExcerpts todo trecho com marcação [trecho incerto], áudio confuso, número/dose ambígua ou informação contraditória.',
      '',
      'Campos específicos da especialidade disponíveis para preenchimento SOMENTE se explicitamente mencionados:',
      specialtyCatalogText,
      '',
      'TRANSCRIÇÃO DO ATENDIMENTO PARA ESTRUTURAÇÃO:',
      '"""',
      transcriptText,
      '"""',
    ].join('\n');

    const structuringAttempts: Array<{ model: string; apiVersion: 'v1beta' | 'v1' }> = [
      { model: this.structuringModel, apiVersion: 'v1beta' },
      { model: this.structuringModel, apiVersion: 'v1' },
      { model: 'gemini-3.1-flash-lite', apiVersion: 'v1beta' },
    ];

    let parsed: Partial<VoiceStructuredOutput> | null = null;
    let usedStructuringModel = this.structuringModel;
    let lastStructErr: unknown = null;

    for (let i = 0; i < structuringAttempts.length; i += 1) {
      const attempt = structuringAttempts[i];
      const ai = this.createClient(attempt.apiVersion);
      try {
        const structResp = await ai.models.generateContent({
          model: attempt.model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: rootProperties,
              required: requiredFields,
            },
          },
        });

        const rawText = stripJsonCodeFences(structResp.text || '');
        parsed = JSON.parse(rawText) as Partial<VoiceStructuredOutput>;
        usedStructuringModel = attempt.model;
        lastStructErr = null;
        break;
      } catch (err: unknown) {
        lastStructErr = err;
        const hasMore = i < structuringAttempts.length - 1;
        if (hasMore && isModelNotFoundOrUnsupportedError(err)) {
          continue;
        }
        break;
      }
    }

    if (lastStructErr || !parsed) {
      const detail = lastStructErr instanceof Error ? lastStructErr.message : 'Falha na estruturação clínica';
      throw new VoiceAiProcessingError(
        'AI_STRUCTURING_ERROR',
        `Transcrição obtida, mas ocorreu falha ao estruturar o texto clínico (${detail}). Você pode revisar a transcrição bruta ou reprocessar.`
      );
    }

    const uncertain = Array.isArray(parsed.uncertainExcerpts)
      ? parsed.uncertainExcerpts.map((u) => String(u).trim()).filter(Boolean)
      : [];

    const structured: VoiceStructuredOutput = {
      chiefComplaint: String(parsed.chiefComplaint || '').trim(),
      historyPresentIllness: String(parsed.historyPresentIllness || '').trim(),
      reportedHistory: String(parsed.reportedHistory || '').trim(),
      mentionedMedications: String(parsed.mentionedMedications || '').trim(),
      reportedSymptoms: String(parsed.reportedSymptoms || '').trim(),
      relevantInfo: String(parsed.relevantInfo || '').trim(),
      professionalObservationsAndPlan: String(parsed.professionalObservationsAndPlan || '').trim(),
      uncertainExcerpts: uncertain,
      specialtyFields:
        parsed.specialtyFields && typeof parsed.specialtyFields === 'object' ? parsed.specialtyFields : {},
    };

    return {
      provider: 'google-gemini',
      transcriptionModel: usedTranscriptionModel,
      structuringModel: usedStructuringModel,
      transcriptText,
      structured,
      uncertainExcerpts: uncertain,
    };
  }
}
