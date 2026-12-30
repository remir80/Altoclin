import { GoogleGenAI, Type } from '@google/genai';
import type {
  DocumentAiAssistAction,
  DocumentAiAssistResultDTO,
  DocumentTemplateCategory,
} from '../../../../packages/shared/src/index.ts';

export interface DocumentAiAssistInput {
  action: DocumentAiAssistAction;
  category: DocumentTemplateCategory;
  specialty: string;
  templateName?: string;
  currentHtml?: string;
  dictatedOrNotesText?: string;
  objective?: string;
  authorizedContext?: Record<string, string>;
}

export interface DocumentAiService {
  assist(input: DocumentAiAssistInput): Promise<DocumentAiAssistResultDTO>;
}

export class DocumentAiError extends Error {
  readonly code: string;
  readonly statusCode: number;
  constructor(code: string, message: string, statusCode = 503) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.name = 'DocumentAiError';
  }
}

export class GeminiDocumentAiService implements DocumentAiService {
  private readonly apiKey?: string;
  private readonly model = 'gemini-4-hydrogen';

  constructor(apiKey = process.env.GEMINI_API_KEY) {
    this.apiKey = apiKey?.trim() || undefined;
  }

  async assist(input: DocumentAiAssistInput): Promise<DocumentAiAssistResultDTO> {
    if (!this.apiKey) {
      throw new DocumentAiError(
        'AI_NOT_CONFIGURED',
        'Serviço de IA documental não configurado no servidor (GEMINI_API_KEY ausente). Edite o modelo ou documento manualmente.',
        503
      );
    }

    const ai = new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const authorizedLines = input.authorizedContext
      ? Object.entries(input.authorizedContext)
          .filter(([, v]) => Boolean(v && v.trim()))
          .map(([k, v]) => `- ${k}: ${v}`)
          .join('\n')
      : 'Nenhum dado adicional fornecido.';

    const actionDirective: Record<DocumentAiAssistAction, string> = {
      SUGGEST_TEMPLATE_STRUCTURE:
        'Sugira uma estrutura HTML limpa (h1, h2, p, ul, table) de modelo reutilizável usando placeholders {{paciente.nome}}, {{profissional.nome}}, {{profissional.conselho}}, {{profissional.registro}}, {{clinica.nome}}, {{atendimento.data}}, {{documento.data_atual}}.',
      ORGANIZE_DICTATED_TEXT:
        'Organize o texto ditado/anotado em seções clínicas/administrativas claras em HTML sem acrescentar nenhum fato novo.',
      IMPROVE_CLARITY:
        'Melhore a clareza, coesão e formalidade técnica do HTML atual preservando exatamente todos os fatos informados.',
      FILL_DRAFT_FROM_AUTHORIZED_DATA:
        'Preencha um rascunho em HTML usando exclusivamente os dados autorizados informados abaixo. Onde faltar informação, deixe marcador explícito [PREENCHER: ...] e liste em missingFields.',
      FLAG_MISSING_FIELDS:
        'Analise o HTML atual e os dados autorizados sem alterar fatos; liste todos os campos pendentes, placeholders não substituídos ou informações essenciais ausentes em missingFields e reviewWarnings.',
    };

    const prompt = [
      `Você é assistente de redação documental clínica e administrativa do sistema GestorClin.`,
      `Ação solicitada: ${input.action} — ${actionDirective[input.action]}`,
      `Categoria: ${input.category} | Especialidade: ${input.specialty}`,
      input.templateName ? `Modelo: ${input.templateName}` : '',
      input.objective ? `Objetivo informado: ${input.objective}` : '',
      '',
      'REGRAS INVIOLÁVEIS:',
      '1. NUNCA invente resultados de exames, diagnósticos, CID-10, datas, doses ou fatos clínicos não presentes nos dados autorizados.',
      '2. Se faltar qualquer informação obrigatória ou clínica, NÃO complete por suposição: registre em missingFields e mantenha marcador explícito.',
      '3. Retorne apenas HTML seguro e estruturado (h1, h2, h3, p, ul, ol, li, table, thead, tbody, tr, th, td, strong, em). Nunca inclua <script> ou eventos inline.',
      '4. Toda sugestão exige revisão humana obrigatória pelo profissional responsável.',
      '',
      'DADOS AUTORIZADOS DISPONÍVEIS:',
      authorizedLines,
      '',
      input.dictatedOrNotesText
        ? `TEXTO DITADO / ANOTAÇÕES INFORMADAS:\n"""\n${input.dictatedOrNotesText}\n"""`
        : '',
      input.currentHtml
        ? `HTML ATUAL DO DOCUMENTO:\n"""\n${input.currentHtml}\n"""`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const resp = await ai.models.generateContent({
        model: this.model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTitle: {
                type: Type.STRING,
                description: 'Título sugerido para o modelo ou documento, se aplicável.',
              },
              suggestedHtml: {
                type: Type.STRING,
                description: 'HTML estruturado resultante (sem scripts).',
              },
              missingFields: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Campos obrigatórios ou informações ausentes que o profissional precisa preencher.',
              },
              reviewWarnings: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Alertas de revisão ética, jurídica ou clínica para conferência humana.',
              },
            },
            required: ['suggestedHtml', 'missingFields', 'reviewWarnings'],
          },
        },
      });

      const parsed = JSON.parse((resp.text || '{}').trim()) as {
        suggestedTitle?: string;
        suggestedHtml?: string;
        missingFields?: string[];
        reviewWarnings?: string[];
      };

      const safeHtml = String(parsed.suggestedHtml || input.currentHtml || '<p></p>')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '');

      return {
        provider: 'google-gemini',
        model: this.model,
        action: input.action,
        suggestedTitle: parsed.suggestedTitle?.trim() || undefined,
        suggestedHtml: safeHtml,
        missingFields: Array.isArray(parsed.missingFields)
          ? parsed.missingFields.map((m) => String(m).trim()).filter(Boolean)
          : [],
        reviewWarnings: Array.isArray(parsed.reviewWarnings)
          ? parsed.reviewWarnings.map((w) => String(w).trim()).filter(Boolean)
          : ['Revisão humana obrigatória antes de gerar ou assinar o documento.'],
        requiresProfessionalReview: true,
      };
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : 'Erro desconhecido na IA documental';
      throw new DocumentAiError(
        'AI_DOCUMENT_ASSIST_ERROR',
        `Não foi possível concluir a assistência de IA documental (${detail}). Prossiga com a edição manual.`,
        502
      );
    }
  }
}
