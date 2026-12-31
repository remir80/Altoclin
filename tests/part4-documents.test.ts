import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, rollbackPart2Migration, type AppDatabase } from '../apps/api/src/db/database.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { InMemoryTestStorageAdapter } from '../apps/api/src/lib/storage.ts';
import {
  DocumentAiError,
  type DocumentAiAssistInput,
  type DocumentAiService,
} from '../apps/api/src/lib/document-ai.ts';
import type {
  QualifiedSignatureChallengeInput,
  QualifiedSignatureProviderAdapter,
} from '../apps/api/src/lib/signature-provider.ts';

let db: AppDatabase;
let server: http.Server;
let baseUrl: string;
let storage: InMemoryTestStorageAdapter;
let currentNow = new Date('2026-12-22T14:00:00.000Z');
let simulateAiFailure = false;

const mockDocumentAiService: DocumentAiService = {
  async assist(input: DocumentAiAssistInput) {
    if (simulateAiFailure) {
      throw new DocumentAiError(
        'AI_PROVIDER_ERROR',
        'Falha simulada do serviço de IA documental durante o teste.',
        502
      );
    }

    if (input.action === 'SUGGEST_TEMPLATE_STRUCTURE') {
      return {
        provider: 'google-gemini-test-stub',
        model: 'gemini-4-hydrogen',
        action: input.action,
        suggestedTitle: `Modelo Estruturado · ${input.specialty}`,
        suggestedHtml:
          '<h1>{{clinica.nome}}</h1><h2>Relatório Técnico</h2><p>Paciente: <strong>{{paciente.nome}}</strong></p><ul><li>Motivo: {{atendimento.queixa}}</li><li>Conduta: {{atendimento.conduta}}</li></ul><p>Profissional: {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>',
        missingFields: ['Assinatura eletrônica do profissional responsável'],
        reviewWarnings: [
          'Sugestão estrutural gerada por IA: validar junto ao responsável técnico e conselho profissional.',
        ],
        requiresProfessionalReview: true,
      };
    }

    if (input.action === 'FILL_DRAFT_FROM_AUTHORIZED_DATA') {
      const patient =
        input.authorizedContext?.['Paciente'] ||
        input.authorizedContext?.['{{paciente.nome}}'] ||
        '[PREENCHER: paciente]';
      return {
        provider: 'google-gemini-test-stub',
        model: 'gemini-4-hydrogen',
        action: input.action,
        suggestedTitle: input.templateName || 'Rascunho preenchido',
        suggestedHtml: `<p>Paciente: <strong>${patient}</strong></p><p>Texto organizado exclusivamente a partir dos dados autorizados.</p>`,
        missingFields: ['CID-10 apenas se autorizado explicitamente pelo paciente'],
        reviewWarnings: ['IA assistiva não inventa fatos clínicos; confirme antes de gerar PDF.'],
        requiresProfessionalReview: true,
      };
    }

    return {
      provider: 'google-gemini-test-stub',
      model: 'gemini-4-hydrogen',
      action: input.action,
      suggestedHtml: `<h1>Documento Organizado</h1><p>${input.dictatedOrNotesText || input.currentHtml || ''}</p>`,
      missingFields: [],
      reviewWarnings: ['Revisão humana obrigatória.'],
      requiresProfessionalReview: true,
    };
  },
};

const ALWAYS_OPEN_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '00:00',
  endTime: '23:59',
  enabled: true,
}));

async function apiReq(
  pathname: string,
  options: { method?: string; token?: string; body?: unknown } = {},
  customBase = baseUrl
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${customBase}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    const ab = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(ab), data: null };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, buffer: null };
}

async function loginAs(email: string, password = 'Conecta@2026', customBase = baseUrl) {
  return apiReq('/api/v1/auth/login', { method: 'POST', body: { email, password } }, customBase);
}

let marianaRecordId = '';
let marianaAppointmentId = '';
let renatoRecordId = '';

before(async () => {
  db = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  storage = new InMemoryTestStorageAdapter();
  const app = await createApiApp({
    db,
    storage,
    documentAiService: mockDocumentAiService,
    // Mantém UnconfiguredQualifiedSignatureProvider por padrão para validar recusa honesta de ICP-Brasil sem provedor
    nowFn: () => currentNow,
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  const mgrEq = await loginAs('gestora@equilibrio.com.br');
  await apiReq('/api/v1/professionals/prof-eq-mariana/schedule', {
    method: 'PATCH',
    token: mgrEq.data.accessToken,
    body: { workSchedule: ALWAYS_OPEN_SCHEDULE },
  });
  await apiReq('/api/v1/professionals/prof-eq-renato/schedule', {
    method: 'PATCH',
    token: mgrEq.data.accessToken,
    body: { workSchedule: ALWAYS_OPEN_SCHEDULE },
  });

  const rec = await loginAs('recepcao@equilibrio.com.br');
  const mariana = await loginAs('mariana.lima@equilibrio.com.br');
  const renato = await loginAs('renato.alves@equilibrio.com.br');

  // Atendimento e prontuário da Dra. Mariana para pat-eq-ana
  const apptM = await apiReq('/api/v1/appointments', {
    method: 'POST',
    token: rec.data.accessToken,
    body: {
      unitId: 'unit-eq-paulista',
      roomId: 'room-eq-101',
      professionalId: 'prof-eq-mariana',
      patientId: 'pat-eq-ana',
      serviceId: 'srv-eq-psico',
      startAtUtc: '2026-12-22T14:00:00.000Z',
    },
  });
  assert.equal(apptM.status, 201);
  marianaAppointmentId = apptM.data.ids[0];

  const startM = await apiReq(`/api/v1/clinical/appointments/${marianaAppointmentId}/start`, {
    method: 'POST',
    token: mariana.data.accessToken,
  });
  assert.equal(startM.status, 201);
  marianaRecordId = startM.data.recordId;

  await apiReq(`/api/v1/clinical/records/${marianaRecordId}`, {
    method: 'PUT',
    token: mariana.data.accessToken,
    body: {
      chiefComplaint: 'Ansiedade relacionada a transição profissional.',
      clinicalEvolution: 'Paciente colaborativa, boa adesão ao plano terapêutico.',
      conductPlan: 'Manter psicoterapia semanal e técnicas de regulação emocional.',
    },
  });

  // Atendimento e prontuário do Dr. Renato para pat-eq-lucas
  const apptR = await apiReq('/api/v1/appointments', {
    method: 'POST',
    token: rec.data.accessToken,
    body: {
      unitId: 'unit-eq-paulista',
      roomId: 'room-eq-102',
      professionalId: 'prof-eq-renato',
      patientId: 'pat-eq-lucas',
      serviceId: 'srv-eq-psiq',
      startAtUtc: '2026-12-22T15:00:00.000Z',
    },
  });
  assert.equal(apptR.status, 201);
  const startR = await apiReq(`/api/v1/clinical/appointments/${apptR.data.ids[0]}/start`, {
    method: 'POST',
    token: renato.data.accessToken,
  });
  assert.equal(startR.status, 201);
  renatoRecordId = startR.data.recordId;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (db) await db.close();
});

describe('PARTE 4 · 1. Biblioteca padronizada, categorias e validação jurídica', () => {
  it('deve disponibilizar todas as categorias padronizadas e impedir que o gestor acesse ou valide modelos clínicos', async () => {
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');

    // Gestor NÃO tem acesso aos modelos clínicos nem à gestão de modelos
    const mgrListRes = await apiReq('/api/v1/document-library/templates?libraryType=STANDARD', {
      token: mgr.data.accessToken,
    });
    assert.equal(mgrListRes.status, 200);
    assert.ok(mgrListRes.data.templates.length > 0);
    assert.ok(
      mgrListRes.data.templates.every(
        (t: { clinicalScope: string; status: string }) =>
          t.clinicalScope === 'ADMINISTRATIVE' && t.status === 'PUBLISHED'
      ),
      'Gestor só pode ler modelos administrativos publicados para emissão administrativa'
    );

    const mgrValBlocked = await apiReq(
      `/api/v1/document-library/templates/${mgrListRes.data.templates[0].id}/legal-validation`,
      {
        method: 'POST',
        token: mgr.data.accessToken,
        body: {
          legalValidationStatus: 'VALIDATED',
          legalValidationNotes: 'Tentativa gestor',
        },
      }
    );
    assert.equal(mgrValBlocked.status, 403);

    // Profissional continua visualizando todas as categorias comuns e de sua competência
    const profListRes = await apiReq('/api/v1/document-library/templates?libraryType=STANDARD', {
      token: mariana.data.accessToken,
    });
    assert.equal(profListRes.status, 200);
    const categories = new Set(profListRes.data.templates.map((t: { category: string }) => t.category));
    for (const reqCategory of [
      'DECLARACAO',
      'ATESTADO',
      'RELATORIO',
      'ENCAMINHAMENTO',
      'SOLICITACAO',
      'ORIENTACAO',
      'TERMO_CONSENTIMENTO',
      'ADMINISTRATIVO',
      'ESPECIALIDADE',
    ]) {
      assert.ok(categories.has(reqCategory), `Categoria padronizada ausente para profissional: ${reqCategory}`);
    }
  });
});

describe('PARTE 4 · 2. Modelos personalizados, editor visual, versões e permissões de visibilidade', () => {
  let privateTemplateId = '';
  let teamTemplateId = '';
  let adminTemplateId = '';

  it('deve criar modelo personalizado, fazer autosave sem inflar versão, salvar nova versão e restaurar histórico', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');

    const createRes = await apiReq('/api/v1/document-library/templates', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        name: 'Relatório Terapêutico Privado da Mariana',
        category: 'RELATORIO',
        specialty: 'Psicologia',
        description: 'Modelo exclusivo com cabeçalho e tabela estruturada.',
        clinicalScope: 'CLINICAL',
        visibility: 'PRIVATE',
        requiresSignature: true,
        recommendedSignatureLevel: 'ADVANCED',
        headerHtml: '<p><strong>{{clinica.nome}}</strong> · Psicologia</p>',
        bodyHtml: '<h1>Relatório</h1><p>Paciente: {{paciente.nome}}</p><table><tr><th>Item</th><th>Observação</th></tr><tr><td>Adesão</td><td>{{atendimento.evolucao}}</td></tr></table>',
        footerHtml: '<p>{{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>',
        pageConfig: { size: 'A4', orientation: 'PORTRAIT', marginTopMm: 22, marginBottomMm: 22 },
      },
    });
    assert.equal(createRes.status, 201);
    privateTemplateId = createRes.data.template.id;
    assert.equal(createRes.data.template.version, 1);
    assert.equal(createRes.data.template.status, 'DRAFT');

    // Autosave preserva versão 1 e atualiza lastAutosavedAt
    const autoRes = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      method: 'PUT',
      token: mariana.data.accessToken,
      body: {
        isAutosave: true,
        bodyHtml: '<h1>Relatório Autosave</h1><p>Paciente: {{paciente.nome}}</p>',
      },
    });
    assert.equal(autoRes.status, 200);
    assert.equal(autoRes.data.template.version, 1);
    assert.ok(autoRes.data.template.lastAutosavedAt);

    // Salvamento manual incrementa versão para 2
    const saveRes = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      method: 'PUT',
      token: mariana.data.accessToken,
      body: {
        isAutosave: false,
        bodyHtml: '<h1>Relatório v2 Revisado</h1><p>Paciente: {{paciente.nome}} · Queixa: {{atendimento.queixa}}</p>',
        changeSummary: 'Inclusão da queixa dinâmica na v2',
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.data.template.version, 2);

    const detailRes = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      token: mariana.data.accessToken,
    });
    assert.equal(detailRes.status, 200);
    assert.ok(detailRes.data.versions.length >= 3);

    const v1Snapshot = detailRes.data.versions.find((v: { version: number; changeType: string }) => v.changeType === 'CREATED');
    assert.ok(v1Snapshot);

    // Restaura versão v1 -> cria v3
    const restoreRes = await apiReq(
      `/api/v1/document-library/templates/${privateTemplateId}/restore-version/${v1Snapshot.id}`,
      { method: 'POST', token: mariana.data.accessToken }
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.template.version, 3);
    assert.match(restoreRes.data.template.bodyHtml, /<table>/);

    // Publicar e arquivar
    const pubRes = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}/publish`, {
      method: 'POST',
      token: mariana.data.accessToken,
    });
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.data.template.status, 'PUBLISHED');
  });

  it('deve aplicar rigorosamente visibilidade PRIVATE, TEAM, CLINIC e isolamento entre clínicas e recepção', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    const renato = await loginAs('renato.alves@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const sofiaVb = await loginAs('sofia.costa@viverbem.com.br');

    // Dr. Renato e Gestora NÃO acessam modelo PRIVATE da Dra. Mariana (403)
    const renatoPrivate = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoPrivate.status, 403);

    const mgrPrivate = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      token: mgr.data.accessToken,
    });
    assert.equal(mgrPrivate.status, 403);

    // Outra clínica -> 404
    const vbPrivate = await apiReq(`/api/v1/document-library/templates/${privateTemplateId}`, {
      token: sofiaVb.data.accessToken,
    });
    assert.equal(vbPrivate.status, 404);

    // Criar modelo TEAM compartilhado com Dr. Renato (usr-eq-prof-renato)
    const teamCreate = await apiReq('/api/v1/document-library/templates', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        name: 'Protocolo Equipe Psicologia-Psiquiatria',
        category: 'ENCAMINHAMENTO',
        specialty: 'Psicologia',
        clinicalScope: 'CLINICAL',
        visibility: 'TEAM',
        sharedWithUserIds: ['usr-eq-prof-renato'],
        bodyHtml: '<p>Encaminhamento interdisciplinar de {{paciente.nome}}</p>',
      },
    });
    assert.equal(teamCreate.status, 201);
    teamTemplateId = teamCreate.data.template.id;

    // Dr. Renato consegue visualizar modelo TEAM compartilhado
    const renatoTeam = await apiReq(`/api/v1/document-library/templates/${teamTemplateId}`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoTeam.status, 200);

    // Recepção NÃO pode criar modelos (403) nem ver modelos clínicos
    const recCreate = await apiReq('/api/v1/document-library/templates', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        name: 'Tentativa Recepção',
        category: 'ADMINISTRATIVO',
        specialty: 'Administrativo',
        clinicalScope: 'ADMINISTRATIVE',
        visibility: 'CLINIC',
        bodyHtml: '<p>Teste</p>',
      },
    });
    assert.equal(recCreate.status, 403);

    const recList = await apiReq('/api/v1/document-library/templates', {
      token: rec.data.accessToken,
    });
    assert.equal(recList.status, 200);
    assert.ok(recList.data.templates.length > 0);
    assert.ok(
      recList.data.templates.every(
        (t: { clinicalScope: string; status: string }) =>
          t.clinicalScope === 'ADMINISTRATIVE' && t.status === 'PUBLISHED'
      ),
      'Recepção só pode enxergar modelos administrativos publicados'
    );

    // Gestor NÃO pode criar ou publicar modelos de documentos (403)
    const admCreate = await apiReq('/api/v1/document-library/templates', {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        name: 'Comprovante Administrativo Personalizado',
        category: 'ADMINISTRATIVO',
        specialty: 'Administrativo',
        clinicalScope: 'ADMINISTRATIVE',
        visibility: 'CLINIC',
        requiresSignature: false,
        recommendedSignatureLevel: 'SIMPLE',
        bodyHtml: '<p>Recebemos {{paciente.nome}} na unidade em {{documento.data_atual}}.</p>',
      },
    });
    assert.equal(admCreate.status, 403);
    adminTemplateId = '';
  });
});

describe('PARTE 4 · 3. Preenchimento dinâmico autorizado, IA documental assistiva e sigilo clínico', () => {
  it('deve preencher campos dinâmicos apenas quando autorizados e bloquear acesso indevido ao prontuário', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');

    const stdList = await apiReq('/api/v1/document-library/templates?libraryType=STANDARD', {
      token: mariana.data.accessToken,
    });
    const relatorioTpl = stdList.data.templates.find((t: { category: string }) => t.category === 'RELATORIO');
    assert.ok(relatorioTpl);

    // Dra. Mariana preenche com seu próprio prontuário -> 200 com dados do atendimento
    const fillOk = await apiReq('/api/v1/document-library/dynamic-fill', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        templateId: relatorioTpl.id,
        patientId: 'pat-eq-ana',
        appointmentId: marianaAppointmentId,
        clinicalRecordId: marianaRecordId,
      },
    });
    assert.equal(fillOk.status, 200);
    assert.match(fillOk.data.renderedHtml, /Ana Carolina Silva/);
    assert.match(fillOk.data.renderedHtml, /Ansiedade relacionada a transição profissional/);

    // Dra. Mariana tenta ler prontuário de outro profissional (Dr. Renato) sem compartilhamento -> 403
    const fillForbiddenOther = await apiReq('/api/v1/document-library/dynamic-fill', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        templateId: relatorioTpl.id,
        patientId: 'pat-eq-lucas',
        clinicalRecordId: renatoRecordId,
      },
    });
    assert.equal(fillForbiddenOther.status, 403);

    // Gestor tentando preencher template clínico / ler prontuário -> 403
    const fillMgrBlocked = await apiReq('/api/v1/document-library/dynamic-fill', {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        templateId: relatorioTpl.id,
        patientId: 'pat-eq-ana',
        clinicalRecordId: marianaRecordId,
      },
    });
    assert.equal(fillMgrBlocked.status, 403);

    // Recepção tentando preencher template clínico -> 403
    const fillRecBlocked = await apiReq('/api/v1/document-library/dynamic-fill', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        templateId: relatorioTpl.id,
        patientId: 'pat-eq-ana',
      },
    });
    assert.equal(fillRecBlocked.status, 403);
  });

  it('deve executar IA documental assistiva exigindo revisão profissional e tratar falhas sem bloquear operação manual', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');

    const aiSuggest = await apiReq('/api/v1/document-library/ai/assist', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        action: 'SUGGEST_TEMPLATE_STRUCTURE',
        category: 'RELATORIO',
        specialty: 'Psicologia',
        objective: 'Relatório de evolução psicológica sem inventar diagnóstico.',
      },
    });
    assert.equal(aiSuggest.status, 200);
    assert.equal(aiSuggest.data.result.requiresProfessionalReview, true);
    assert.match(aiSuggest.data.result.suggestedHtml, /\{\{paciente\.nome\}\}/);
    assert.ok(aiSuggest.data.result.missingFields.length > 0);

    const aiFill = await apiReq('/api/v1/document-library/ai/assist', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        action: 'FILL_DRAFT_FROM_AUTHORIZED_DATA',
        category: 'RELATORIO',
        specialty: 'Psicologia',
        patientId: 'pat-eq-ana',
        clinicalRecordId: marianaRecordId,
        dictatedOrNotesText: 'Solicitar acompanhamento continuado.',
      },
    });
    assert.equal(aiFill.status, 200);
    assert.match(aiFill.data.result.suggestedHtml, /Ana Carolina Silva/);
    assert.equal(aiFill.data.result.requiresProfessionalReview, true);

    // Simular falha no provedor de IA -> erro claro e status 502 sem quebrar sistema
    simulateAiFailure = true;
    const aiFail = await apiReq('/api/v1/document-library/ai/assist', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        action: 'IMPROVE_CLARITY',
        category: 'RELATORIO',
        specialty: 'Psicologia',
        currentHtml: '<p>Texto de teste.</p>',
      },
    });
    simulateAiFailure = false;
    assert.equal(aiFail.status, 502);
    assert.equal(aiFail.data.code, 'AI_PROVIDER_ERROR');
  });
});

describe('PARTE 4 · 4. Emissão, geração de PDF criptografado, assinaturas, imutabilidade, integridade e Portal', () => {
  let issuedClinicalId = '';
  let verificationCode = '';

  it('deve impedir recepção/gestor de emitir/assinar clínicos e permitir administrativo pela recepção + gestor', async () => {
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');

    // Recepção tenta criar documento clínico -> 403 CLINICAL_ISSUANCE_FORBIDDEN
    const recClinical = await apiReq('/api/v1/document-library/issued', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        category: 'ATESTADO',
        clinicalScope: 'CLINICAL',
        title: 'Tentativa de atestado clínico pela recepção',
        renderedHtml: '<p>Atesto 3 dias de repouso.</p>',
      },
    });
    assert.equal(recClinical.status, 403);
    assert.equal(recClinical.data.code, 'CLINICAL_DOCUMENT_FORBIDDEN');

    // Gestor também não pode emitir documento clínico -> 403
    const mgrClinical = await apiReq('/api/v1/document-library/issued', {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        category: 'RELATORIO',
        clinicalScope: 'CLINICAL',
        title: 'Tentativa clínica por gestor',
        renderedHtml: '<p>Conteúdo clínico</p>',
      },
    });
    assert.equal(mgrClinical.status, 403);

    // Recepção cria e gera documento ADMINISTRATIVO permitido
    const recAdm = await apiReq('/api/v1/document-library/issued', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        category: 'ADMINISTRATIVO',
        clinicalScope: 'ADMINISTRATIVE',
        title: 'Declaração Administrativa de Presença na Recepção',
        renderedHtml: '<p>Declaramos comparecimento administrativo de Ana Carolina Silva.</p>',
      },
    });
    assert.equal(recAdm.status, 201);
    const admDocId = recAdm.data.document.id;

    const recGen = await apiReq(`/api/v1/document-library/issued/${admDocId}/generate`, {
      method: 'POST',
      token: rec.data.accessToken,
      body: {},
    });
    assert.equal(recGen.status, 200);
    assert.equal(recGen.data.document.status, 'GENERATED');

    // Recepção NÃO pode assinar formalmente -> 403 SIGNATURE_ROLE_FORBIDDEN
    const recSignBlocked = await apiReq(`/api/v1/document-library/issued/${admDocId}/sign`, {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        signatureLevel: 'SIMPLE',
        intentConfirmed: true,
        intentStatement: 'Tentativa assinatura recepção',
      },
    });
    assert.equal(recSignBlocked.status, 403);
    assert.equal(recSignBlocked.data.code, 'SIGNATURE_ROLE_FORBIDDEN');

    // Gestor assina o documento administrativo em nível SIMPLE
    const mgrSign = await apiReq(`/api/v1/document-library/issued/${admDocId}/sign`, {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        signatureLevel: 'SIMPLE',
        intentConfirmed: true,
        intentStatement: 'Assinatura administrativa simples pela gestão.',
      },
    });
    assert.equal(mgrSign.status, 200);
    assert.equal(mgrSign.data.document.status, 'SIGNED');
  });

  it('deve exigir revisão clínica, gerar PDF válido criptografado, assinar em nível ADVANCED, recusar ICP-Brasil sem provedor, bloquear edição pós-assinatura e integrar com Portal do Paciente', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    const anaPortal = await loginAs('ana.silva@paciente.com.br');

    // 1. Criar rascunho clínico ainda sem confirmação de revisão
    const draftRes = await apiReq('/api/v1/document-library/issued', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        appointmentId: marianaAppointmentId,
        clinicalRecordId: marianaRecordId,
        category: 'RELATORIO',
        clinicalScope: 'CLINICAL',
        title: 'Relatório Psicológico Oficial - Ana Carolina',
        renderedHtml:
          '<h1>Relatório Psicológico</h1><p>Paciente <strong>Ana Carolina Silva</strong> em acompanhamento semanal regular.</p><p>Conduta: manutenção do processo psicoterapêutico.</p>',
        clinicalReviewConfirmed: false,
      },
    });
    assert.equal(draftRes.status, 201);
    issuedClinicalId = draftRes.data.document.id;

    // 2. Tentar gerar sem confirmação de revisão -> 400 CLINICAL_REVIEW_REQUIRED
    const genBlocked = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/generate`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { clinicalReviewConfirmed: false },
    });
    assert.equal(genBlocked.status, 400);
    assert.equal(genBlocked.data.code, 'CLINICAL_REVIEW_REQUIRED');

    // 3. Gerar com revisão confirmada -> PDF real e criptografado no storage privado
    const genOk = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/generate`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { clinicalReviewConfirmed: true },
    });
    assert.equal(genOk.status, 200);
    assert.equal(genOk.data.document.status, 'GENERATED');
    assert.ok(genOk.data.document.documentHashSha256);
    assert.ok(genOk.data.document.pdfHashSha256);
    assert.ok(genOk.data.document.verificationCode);
    verificationCode = genOk.data.document.verificationCode;

    // Confirma PDF real no storage privado criptografado
    const pdfDownload = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/pdf`, {
      token: mariana.data.accessToken,
    });
    assert.equal(pdfDownload.status, 200);
    assert.ok(pdfDownload.buffer);
    assert.equal(pdfDownload.buffer!.subarray(0, 5).toString('utf8'), '%PDF-');
    assert.ok(pdfDownload.buffer!.length > 1000);

    // 4. Antes da liberação ao paciente: Ana NÃO pode baixar nem ver no Portal
    const anaBlockedPdf = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/pdf`, {
      token: anaPortal.data.accessToken,
    });
    assert.equal(anaBlockedPdf.status, 403);

    // 5. Tentativa de ICP-Brasil qualificada sem provedor configurado -> 422 honesto (nunca simula validade)
    const icpUnconfigured = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/sign`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        signatureLevel: 'QUALIFIED_ICP_BRASIL',
        intentConfirmed: true,
        intentStatement: 'Tentativa ICP-Brasil sem provedor',
      },
    });
    assert.equal(icpUnconfigured.status, 422);
    assert.equal(icpUnconfigured.data.code, 'QUALIFIED_PROVIDER_NOT_CONFIGURED');

    // 6. Assinatura ADVANCED exige reautenticação
    const advMissingAuth = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/sign`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        signatureLevel: 'ADVANCED',
        intentConfirmed: true,
        intentStatement: 'Assino este relatório com responsabilidade técnica.',
      },
    });
    assert.equal(advMissingAuth.status, 400);
    assert.equal(advMissingAuth.data.code, 'SIGNATURE_REAUTH_REQUIRED');

    const advWrongPwd = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/sign`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        signatureLevel: 'ADVANCED',
        intentConfirmed: true,
        intentStatement: 'Assino este relatório com responsabilidade técnica.',
        passwordConfirmation: 'SenhaErrada123',
      },
    });
    assert.equal(advWrongPwd.status, 401);
    assert.equal(advWrongPwd.data.code, 'SIGNATURE_REAUTH_FAILED');

    const advOk = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/sign`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        signatureLevel: 'ADVANCED',
        intentConfirmed: true,
        intentStatement: 'Confirmo veracidade técnica deste relatório clínico.',
        passwordConfirmation: 'Conecta@2026',
      },
    });
    assert.equal(advOk.status, 200);
    assert.equal(advOk.data.document.status, 'SIGNED');
    assert.equal(advOk.data.signature.reauthMethod, 'PASSWORD');

    // 7. Documento assinado é imutável -> 409 DOCUMENT_SIGNED_IMMUTABLE
    const editBlocked = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}`, {
      method: 'PUT',
      token: mariana.data.accessToken,
      body: { title: 'Tentativa de adulteração após assinatura' },
    });
    assert.equal(editBlocked.status, 409);
    assert.equal(editBlocked.data.code, 'DOCUMENT_SIGNED_IMMUTABLE');

    // 8. Verificação de integridade íntegra
    const verifyOk = await apiReq(`/api/v1/document-library/verify/${verificationCode}`, {
      token: mariana.data.accessToken,
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.verification.valid, true);
    assert.equal(verifyOk.data.verification.tamperDetected, false);
    assert.equal(verifyOk.data.verification.pdfHashMatches, true);
    assert.equal(verifyOk.data.verification.sealMatches, true);

    // 9. Liberar ao Portal do Paciente -> Ana visualiza na lista, baixa PDF assinado e verifica integridade
    const relRes = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/release`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { releasedToPatient: true },
    });
    assert.equal(relRes.status, 200);
    assert.equal(relRes.data.document.releasedToPatient, true);

    const anaDocs = await apiReq('/api/v1/documents', { token: anaPortal.data.accessToken });
    assert.equal(anaDocs.status, 200);
    const portalItem = anaDocs.data.documents.find(
      (d: { issuedDocumentId?: string }) => d.issuedDocumentId === issuedClinicalId
    );
    assert.ok(portalItem, 'Documento emitido e liberado deve aparecer no Portal do Paciente');
    assert.equal(portalItem.verificationCode, verificationCode);
    assert.equal(portalItem.signatureCount, 1);

    const anaPdf = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/pdf`, {
      token: anaPortal.data.accessToken,
    });
    assert.equal(anaPdf.status, 200);
    assert.equal(anaPdf.buffer!.subarray(0, 5).toString('utf8'), '%PDF-');

    const anaVerify = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/verify`, {
      method: 'POST',
      token: anaPortal.data.accessToken,
    });
    assert.equal(anaVerify.status, 200);
    assert.equal(anaVerify.data.verification.valid, true);

    // 10. Revogar documento -> retira acesso do Portal do Paciente
    const revokeRes = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/revoke`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { reason: 'Emissão substituída por versão atualizada após retorno.' },
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.data.document.status, 'REVOKED');
    assert.equal(revokeRes.data.document.releasedToPatient, false);

    const anaPdfAfterRevoke = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/pdf`, {
      token: anaPortal.data.accessToken,
    });
    assert.equal(anaPdfAfterRevoke.status, 403);
  });

  it('deve detectar adulteração direta no banco durante verificação de integridade', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    // Adultera texto diretamente no DB para provar detecção criptográfica
    await db.execute(
      "UPDATE issued_documents SET rendered_text = 'CONTEUDO ADULTERADO EXTERNAMENTE' WHERE id = ?",
      [issuedClinicalId]
    );
    const verifyTamper = await apiReq(`/api/v1/document-library/issued/${issuedClinicalId}/verify`, {
      method: 'POST',
      token: mariana.data.accessToken,
    });
    assert.equal(verifyTamper.status, 200);
    assert.equal(verifyTamper.data.verification.valid, false);
    assert.equal(verifyTamper.data.verification.tamperDetected, true);
    assert.equal(verifyTamper.data.verification.documentHashMatches, false);
  });
});

describe('PARTE 4 · 5. Provedor externo ICP-Brasil configurado (adapter) + auditoria + persistência em disco + rollback', () => {
  it('deve concluir assinatura qualificada ICP-Brasil quando provedor externo credenciado estiver configurado', async () => {
    const mockQualifiedProvider: QualifiedSignatureProviderAdapter = {
      configured: true,
      providerName: 'VIDaaS ICP-Brasil (Adapter Homologado)',
      async initiateOrCompleteSignature(input: QualifiedSignatureChallengeInput) {
        return {
          providerName: 'VIDaaS ICP-Brasil (Adapter Homologado)',
          providerReference: `vidaas-tx-${input.issuedDocumentId}`,
          providerStatus: 'COMPLETED_BY_PROVIDER',
          certificateSubject: 'CN=MARIANA LIMA:12345678900, OU=CRP-SP, O=ICP-Brasil',
          certificateSerial: '9F8E7D6C5B4A',
        };
      },
    };

    const icpDb = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
    const icpStorage = new InMemoryTestStorageAdapter();
    const icpApp = await createApiApp({
      db: icpDb,
      storage: icpStorage,
      qualifiedSignatureProvider: mockQualifiedProvider,
      documentAiService: mockDocumentAiService,
    });

    let icpServer: http.Server | undefined;
    let icpUrl = '';
    try {
      await new Promise<void>((resolve) => {
        icpServer = icpApp.listen(0, '127.0.0.1', () => {
          const addr = icpServer!.address();
          if (addr && typeof addr !== 'string') icpUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });

      const mariana = await loginAs('mariana.lima@equilibrio.com.br', 'Conecta@2026', icpUrl);
      const draft = await apiReq(
        '/api/v1/document-library/issued',
        {
          method: 'POST',
          token: mariana.data.accessToken,
          body: {
            patientId: 'pat-eq-ana',
            category: 'ATESTADO',
            clinicalScope: 'CLINICAL',
            title: 'Atestado Assinado ICP-Brasil',
            renderedHtml: '<p>Atesto comparecimento clínico de Ana Carolina Silva.</p>',
            clinicalReviewConfirmed: true,
          },
        },
        icpUrl
      );
      assert.equal(draft.status, 201);

      const signIcp = await apiReq(
        `/api/v1/document-library/issued/${draft.data.document.id}/sign`,
        {
          method: 'POST',
          token: mariana.data.accessToken,
          body: {
            signatureLevel: 'QUALIFIED_ICP_BRASIL',
            intentConfirmed: true,
            intentStatement: 'Assinatura com certificado digital ICP-Brasil via provedor externo.',
          },
        },
        icpUrl
      );
      assert.equal(signIcp.status, 200);
      assert.equal(signIcp.data.document.status, 'SIGNED');
      assert.equal(signIcp.data.signature.signatureLevel, 'QUALIFIED_ICP_BRASIL');
      assert.equal(signIcp.data.signature.providerStatus, 'COMPLETED_BY_PROVIDER');
      assert.match(signIcp.data.signature.certificateSubject, /ICP-Brasil/);
    } finally {
      if (icpServer) await new Promise<void>((resolve) => icpServer!.close(() => resolve()));
      await icpDb.close();
    }
  });

  it('deve persistir biblioteca/documentos emitidos em disco após reinício e suportar rollback seguro da migração 007', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conectaclin-part4-'));
    const sqlitePath = path.join(tmpDir, 'part4.sqlite');
    const diskStorage = new InMemoryTestStorageAdapter();

    let diskDb = await openDatabase({ driver: 'sqlite', sqlitePath });
    let diskApp = await createApiApp({
      db: diskDb,
      storage: diskStorage,
      documentAiService: mockDocumentAiService,
    });
    let diskServer: http.Server | undefined;
    let diskUrl = '';

    let persistedDocId = '';
    try {
      await new Promise<void>((resolve) => {
        diskServer = diskApp.listen(0, '127.0.0.1', () => {
          const addr = diskServer!.address();
          if (addr && typeof addr !== 'string') diskUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });

      const mariana = await loginAs('mariana.lima@equilibrio.com.br', 'Conecta@2026', diskUrl);
      const created = await apiReq(
        '/api/v1/document-library/issued',
        {
          method: 'POST',
          token: mariana.data.accessToken,
          body: {
            patientId: 'pat-eq-ana',
            category: 'ORIENTACAO',
            clinicalScope: 'CLINICAL',
            title: 'Orientação Pós-Consulta Persistida',
            renderedHtml: '<p>Seguir plano combinado durante o atendimento.</p>',
            clinicalReviewConfirmed: true,
          },
        },
        diskUrl
      );
      assert.equal(created.status, 201);
      persistedDocId = created.data.document.id;

      await new Promise<void>((resolve) => diskServer!.close(() => resolve()));
      diskServer = undefined;
      await diskDb.close();

      // Reabrir banco em disco
      diskDb = await openDatabase({ driver: 'sqlite', sqlitePath });
      diskApp = await createApiApp({
        db: diskDb,
        storage: diskStorage,
        documentAiService: mockDocumentAiService,
      });
      await new Promise<void>((resolve) => {
        diskServer = diskApp.listen(0, '127.0.0.1', () => {
          const addr = diskServer!.address();
          if (addr && typeof addr !== 'string') diskUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });

      const mariana2 = await loginAs('mariana.lima@equilibrio.com.br', 'Conecta@2026', diskUrl);
      const listAfterRestart = await apiReq('/api/v1/document-library/issued', {
        token: mariana2.data.accessToken,
      }, diskUrl);
      assert.equal(listAfterRestart.status, 200);
      assert.ok(
        listAfterRestart.data.documents.some((d: { id: string }) => d.id === persistedDocId),
        'Documento emitido deve persistir após reinício do servidor/banco'
      );

      // Audit logs devem registrar ações da Parte 4
      const mgr = await loginAs('gestora@equilibrio.com.br', 'Conecta@2026', diskUrl);
      const auditRes = await apiReq('/api/v1/audit-logs', { token: mgr.data.accessToken }, diskUrl);
      assert.equal(auditRes.status, 200);
      assert.ok(
        auditRes.data.logs.some((l: { action: string }) => l.action === 'ISSUED_DOCUMENT_DRAFT_CREATED')
      );

      // Testar rollback reversível da migração 007
      const rolledBack = await rollbackPart2Migration(
        diskDb,
        '007_part4_document_library_templates_signatures'
      );
      assert.equal(rolledBack, true);

      const remainingTable = await diskDb.queryOne<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='issued_documents'"
      );
      assert.equal(remainingTable, undefined);
    } finally {
      if (diskServer) await new Promise<void>((resolve) => diskServer!.close(() => resolve()));
      await diskDb.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
