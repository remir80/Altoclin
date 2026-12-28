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
  GeminiClinicalVoiceAiService,
  VoiceAiProcessingError,
  type ClinicalVoiceAiService,
  type VoiceTranscriptionAndStructureInput,
} from '../apps/api/src/lib/voice-ai.ts';
import type { GoogleGenAI } from '@google/genai';

let db: AppDatabase;
let server: http.Server;
let baseUrl: string;
let storage: InMemoryTestStorageAdapter;
let currentNow = new Date('2026-12-20T14:00:00.000Z');
let simulateAiFailure = false;

const mockVoiceAiService: ClinicalVoiceAiService = {
  async transcribeAndStructure(input: VoiceTranscriptionAndStructureInput) {
    if (simulateAiFailure) {
      throw new VoiceAiProcessingError(
        'AI_TRANSCRIPTION_ERROR',
        'Falha simulada no provedor de transcrição durante teste automatizado.'
      );
    }

    return {
      provider: 'google-gemini-test-stub',
      transcriptionModel: 'gemini-3.5-transcribe',
      structuringModel: 'gemini-4-hydrogen',
      transcriptText:
        'Paciente fictício relata insônia há três semanas após sobrecarga no trabalho. Menciona uso eventual de melatonina [trecho incerto: dosagem não audível]. Profissional observa discurso organizado, sem ideação suicida, e orienta higiene do sono.',
      uncertainExcerpts: ['dosagem não audível da melatonina mencionada'],
      structured: {
        chiefComplaint: 'Insônia e sobrecarga laboral há três semanas.',
        historyPresentIllness:
          'Paciente refere dificuldade para iniciar o sono e despertar precoce há cerca de três semanas, associados a aumento de demanda profissional.',
        reportedHistory: 'Nega internações prévias ou comorbidades clínicas relatadas nesta escuta.',
        mentionedMedications: 'Melatonina eventual [trecho incerto: dose não audível].',
        reportedSymptoms: 'Insônia inicial, fadiga diurna e tensão emocional.',
        relevantInfo: 'Mantém rede de apoio familiar preservada.',
        professionalObservationsAndPlan:
          'Observado afeto congruente e discurso coerente. Orientado registro de rotina de sono e técnicas de regulação emocional para próxima sessão.',
        uncertainExcerpts: ['dosagem não audível da melatonina mencionada'],
        specialtyFields: {
          sessionType: 'Individual Presencial',
          emotionalState: 'Ansioso de grau leve, discurso organizado.',
          psychosocialContext: 'Sobrecarga recente no ambiente de trabalho.',
          therapeuticInterventions: 'Escuta ativa e psicoeducação sobre higiene do sono.',
          clinicalGoals: 'Regular ciclo sono-vigília nas próximas 2 semanas.',
          specialtySeen: input.specialtyName,
        },
      },
    };
  },
};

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
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginAs(email: string, password = 'Conecta@2026', customBase = baseUrl) {
  return apiReq('/api/v1/auth/login', { method: 'POST', body: { email, password } }, customBase);
}

const ALWAYS_OPEN_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '00:00',
  endTime: '23:59',
  enabled: true,
}));

const FICTITIOUS_AUDIO_B64 = Buffer.from('FICTITIOUS-WEBM-AUDIO-PAYLOAD-PART3-TEST', 'utf8').toString('base64');

let sharedRecordId = '';
let sharedFinalizedRecordId = '';

before(async () => {
  db = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  storage = new InMemoryTestStorageAdapter();
  const app = await createApiApp({
    db,
    storage,
    voiceAiService: mockVoiceAiService,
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

  const mgrVb = await loginAs('gestor@viverbem.com.br');
  await apiReq('/api/v1/professionals/prof-vb-sofia/schedule', {
    method: 'PATCH',
    token: mgrVb.data.accessToken,
    body: { workSchedule: ALWAYS_OPEN_SCHEDULE },
  });

  // Criar dois atendimentos para Dra. Mariana (um em rascunho e outro finalizado)
  const rec = await loginAs('recepcao@equilibrio.com.br');
  const prof = await loginAs('mariana.lima@equilibrio.com.br');

  const appt1 = await apiReq('/api/v1/appointments', {
    method: 'POST',
    token: rec.data.accessToken,
    body: {
      unitId: 'unit-eq-paulista',
      roomId: 'room-eq-101',
      professionalId: 'prof-eq-mariana',
      patientId: 'pat-eq-lucas',
      serviceId: 'srv-eq-psico',
      startAtUtc: '2026-12-20T14:00:00.000Z',
    },
  });
  assert.equal(appt1.status, 201);
  const start1 = await apiReq(`/api/v1/clinical/appointments/${appt1.data.ids[0]}/start`, {
    method: 'POST',
    token: prof.data.accessToken,
  });
  assert.equal(start1.status, 201);
  sharedRecordId = start1.data.recordId;

  const appt2 = await apiReq('/api/v1/appointments', {
    method: 'POST',
    token: rec.data.accessToken,
    body: {
      unitId: 'unit-eq-paulista',
      roomId: 'room-eq-101',
      professionalId: 'prof-eq-mariana',
      patientId: 'pat-eq-lucas',
      serviceId: 'srv-eq-psico',
      startAtUtc: '2026-12-20T16:00:00.000Z',
    },
  });
  assert.equal(appt2.status, 201);
  const start2 = await apiReq(`/api/v1/clinical/appointments/${appt2.data.ids[0]}/start`, {
    method: 'POST',
    token: prof.data.accessToken,
  });
  assert.equal(start2.status, 201);
  sharedFinalizedRecordId = start2.data.recordId;

  const fin = await apiReq(`/api/v1/clinical/records/${sharedFinalizedRecordId}/finalize`, {
    method: 'POST',
    token: prof.data.accessToken,
    body: {
      confirmFinalization: true,
      chiefComplaint: 'Queixa inicial já finalizada',
      clinicalEvolution: 'Evolução original selada antes de anamnese por voz.',
    },
  });
  assert.equal(fin.status, 200);
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (db) await db.close();
});

describe('PARTE 3 · 1. Consentimento, privacidade e bloqueio de gravação', () => {
  it('deve bloquear gravação sem consentimento explícito e separar base legal clínica da autorização de áudio', async () => {
    const prof = await loginAs('mariana.lima@equilibrio.com.br');

    // Tentativa sem consentId -> 403 VOICE_CONSENT_REQUIRED
    const blocked1 = await apiReq('/api/v1/clinical/voice/sessions', {
      method: 'POST',
      token: prof.data.accessToken,
      body: { clinicalRecordId: sharedRecordId, consentId: '' },
    });
    assert.equal(blocked1.status, 403);
    assert.equal(blocked1.data.code, 'VOICE_CONSENT_REQUIRED');

    // Consentimento sem aceitar aviso de privacidade -> 400
    const missingNotice = await apiReq('/api/v1/clinical/voice/consents', {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        patientId: 'pat-eq-lucas',
        clinicalRecordId: sharedRecordId,
        signerType: 'PATIENT',
        signerName: 'Lucas Ribeiro',
        acceptedPrivacyNotice: false,
      },
    });
    assert.equal(missingNotice.status, 400);

    // Registrar consentimento válido
    const consentRes = await apiReq('/api/v1/clinical/voice/consents', {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        patientId: 'pat-eq-lucas',
        clinicalRecordId: sharedRecordId,
        signerType: 'PATIENT',
        signerName: 'Lucas Ribeiro (Fictício)',
        signerDocument: '12345678900',
        acceptedPrivacyNotice: true,
      },
    });
    assert.equal(consentRes.status, 201);
    assert.equal(consentRes.data.consent.status, 'GRANTED');
    assert.equal(consentRes.data.consent.signerDocumentMasked, '*******8900');
    assert.ok(consentRes.data.consent.legalBasisClinical.includes('LGPD'));

    // Revogar consentimento -> bloqueia nova gravação com VOICE_CONSENT_REVOKED
    const revRes = await apiReq(`/api/v1/clinical/voice/consents/${consentRes.data.consent.id}/revoke`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: { reason: 'Paciente preferiu prosseguir apenas com anotação manual.' },
    });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.data.consent.status, 'REVOKED');

    const blockedAfterRevoke = await apiReq('/api/v1/clinical/voice/sessions', {
      method: 'POST',
      token: prof.data.accessToken,
      body: { clinicalRecordId: sharedRecordId, consentId: consentRes.data.consent.id },
    });
    assert.equal(blockedAfterRevoke.status, 403);
    assert.equal(blockedAfterRevoke.data.code, 'VOICE_CONSENT_REVOKED');
  });
});

describe('PARTE 3 · 2, 3 & 4. Gravação, armazenamento criptografado, falha de IA, transcrição e estruturação', () => {
  it('deve enviar áudio criptografado, emitir URL temporária assinada, tratar falha da IA e estruturar por especialidade sem auto-finalizar', async () => {
    const prof = await loginAs('mariana.lima@equilibrio.com.br');

    // Novo consentimento por responsável legal
    const consentRes = await apiReq('/api/v1/clinical/voice/consents', {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        patientId: 'pat-eq-lucas',
        clinicalRecordId: sharedRecordId,
        signerType: 'LEGAL_GUARDIAN',
        signerName: 'Clara Ribeiro (Responsável Fictícia)',
        acceptedPrivacyNotice: true,
        retentionHours: 12,
      },
    });
    assert.equal(consentRes.status, 201);
    const consentId = consentRes.data.consent.id;

    // Criar sessão
    const sessRes = await apiReq('/api/v1/clinical/voice/sessions', {
      method: 'POST',
      token: prof.data.accessToken,
      body: { clinicalRecordId: sharedRecordId, consentId },
    });
    assert.equal(sessRes.status, 201);
    const sessionId = sessRes.data.session.id;

    // Pausar e atualizar duração
    const pauseRes = await apiReq(`/api/v1/clinical/voice/sessions/${sessionId}/draft`, {
      method: 'PUT',
      token: prof.data.accessToken,
      body: { status: 'PAUSED', durationSeconds: 42 },
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.data.session.status, 'PAUSED');

    // Upload criptografado do áudio fictício
    const uploadRes = await apiReq(`/api/v1/clinical/voice/sessions/${sessionId}/audio`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        mimeType: 'audio/webm',
        audioBase64: FICTITIOUS_AUDIO_B64,
        durationSeconds: 95,
      },
    });
    assert.equal(uploadRes.status, 200);
    assert.equal(uploadRes.data.session.status, 'UPLOADED');
    assert.equal(uploadRes.data.session.hasAudio, true);

    // Emitir link temporário e baixar áudio privado descriptografado
    const linkRes = await apiReq(`/api/v1/clinical/voice/sessions/${sessionId}/audio-link`, {
      token: prof.data.accessToken,
    });
    assert.equal(linkRes.status, 200);
    assert.ok(linkRes.data.url.includes('/api/v1/clinical/voice/audio/'));

    const streamRes = await fetch(`${baseUrl}${linkRes.data.url}`, {
      headers: { Authorization: `Bearer ${prof.data.accessToken}` },
    });
    assert.equal(streamRes.status, 200);
    assert.ok((streamRes.headers.get('cache-control') || '').includes('no-store'));
    const downloadedText = await streamRes.text();
    assert.equal(downloadedText, 'FICTITIOUS-WEBM-AUDIO-PAYLOAD-PART3-TEST');

    // Simular falha no processamento de IA -> status FAILED e histórico preservado
    simulateAiFailure = true;
    const failRes = await apiReq(`/api/v1/clinical/voice/sessions/${sessionId}/process`, {
      method: 'POST',
      token: prof.data.accessToken,
    });
    assert.equal(failRes.status, 502);
    assert.equal(failRes.data.code, 'AI_TRANSCRIPTION_ERROR');
    assert.equal(failRes.data.session.status, 'FAILED');
    assert.ok(failRes.data.session.processingHistory.some((h: { status: string }) => h.status === 'ERROR'));

    // Reprocessar com sucesso -> estruturação conforme Psicologia e trechos incertos
    simulateAiFailure = false;
    const okRes = await apiReq(`/api/v1/clinical/voice/sessions/${sessionId}/process`, {
      method: 'POST',
      token: prof.data.accessToken,
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.session.status, 'COMPLETED');
    assert.equal(okRes.data.session.aiTranscriptionModel, 'gemini-3.5-transcribe');
    assert.equal(okRes.data.session.aiStructuringModel, 'gemini-4-hydrogen');
    assert.equal(okRes.data.session.uncertainExcerpts.length, 1);
    assert.equal(okRes.data.session.structured.specialtyFields.sessionType, 'Individual Presencial');

    // Garantia crítica: prontuário clínico continua DRAFT e vazio até revisão clínica obrigatória
    const recordBeforeReview = await apiReq(`/api/v1/clinical/records/${sharedRecordId}`, {
      token: prof.data.accessToken,
    });
    assert.equal(recordBeforeReview.status, 200);
    assert.equal(recordBeforeReview.data.record.status, 'DRAFT');
    assert.equal(recordBeforeReview.data.record.chiefComplaint, '');
  });
});

describe('PARTE 3 · 5. Revisão clínica obrigatória, incorporação ao prontuário e proteção de imutabilidade', () => {
  it('deve bloquear incorporação sem os 5 passos da revisão, registrar revisor/data e respeitar adendo em prontuário finalizado', async () => {
    const prof = await loginAs('mariana.lima@equilibrio.com.br');
    const ctx = await apiReq(`/api/v1/clinical/voice/records/${sharedRecordId}/context`, {
      token: prof.data.accessToken,
    });
    assert.equal(ctx.status, 200);
    const session = ctx.data.sessions[0];
    assert.ok(session);

    // Tentar inserir com checklist incompleto -> 400 VOICE_REVIEW_INCOMPLETE
    const incomplete = await apiReq(`/api/v1/clinical/voice/sessions/${session.id}/approve-and-insert`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        editedTranscript: session.editedTranscript,
        editedStructured: session.editedStructured,
        reviewChecklist: {
          checkedTranscript: true,
          correctedErrors: true,
          reviewedStructuring: false,
          confirmedFidelity: true,
          approvedFinalVersion: false,
        },
        insertMode: 'UPDATE_DRAFT',
      },
    });
    assert.equal(incomplete.status, 400);
    assert.equal(incomplete.data.code, 'VOICE_REVIEW_INCOMPLETE');

    // Aprovar todas as 5 etapas e inserir no rascunho do prontuário
    const approved = await apiReq(`/api/v1/clinical/voice/sessions/${session.id}/approve-and-insert`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        editedTranscript: `${session.editedTranscript}\n[Revisado pela Dra. Mariana: melatonina 3mg confirmada]`,
        editedStructured: {
          ...session.editedStructured,
          mentionedMedications: 'Melatonina 3mg (confirmado com o paciente em revisão).',
        },
        reviewChecklist: {
          checkedTranscript: true,
          correctedErrors: true,
          reviewedStructuring: true,
          confirmedFidelity: true,
          approvedFinalVersion: true,
        },
        insertMode: 'UPDATE_DRAFT',
      },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.session.status, 'INSERTED');
    assert.ok(approved.data.session.reviewedByName.includes('Mariana'));
    assert.ok(approved.data.session.reviewedAt);

    // Conferir prontuário atualizado em DRAFT (nunca auto-finalizado!)
    const recAfter = await apiReq(`/api/v1/clinical/records/${sharedRecordId}`, {
      token: prof.data.accessToken,
    });
    assert.equal(recAfter.status, 200);
    assert.equal(recAfter.data.record.status, 'DRAFT');
    assert.ok(recAfter.data.record.chiefComplaint.includes('Insônia'));
    assert.ok(recAfter.data.record.anamnesis.includes('Melatonina 3mg'));
    assert.equal(recAfter.data.record.specialtyData.sessionType, 'Individual Presencial');

    // Testar proteção de prontuário já FINALIZED (exige CREATE_ADDENDUM)
    const consentId = ctx.data.activeConsent.id;
    const sessFin = await apiReq('/api/v1/clinical/voice/sessions', {
      method: 'POST',
      token: prof.data.accessToken,
      body: { clinicalRecordId: sharedFinalizedRecordId, consentId },
    });
    assert.equal(sessFin.status, 201);
    await apiReq(`/api/v1/clinical/voice/sessions/${sessFin.data.session.id}/audio`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: { mimeType: 'audio/webm', audioBase64: FICTITIOUS_AUDIO_B64, durationSeconds: 20 },
    });
    const procFin = await apiReq(`/api/v1/clinical/voice/sessions/${sessFin.data.session.id}/process`, {
      method: 'POST',
      token: prof.data.accessToken,
    });
    assert.equal(procFin.status, 200);

    const overwriteBlocked = await apiReq(
      `/api/v1/clinical/voice/sessions/${sessFin.data.session.id}/approve-and-insert`,
      {
        method: 'POST',
        token: prof.data.accessToken,
        body: {
          editedTranscript: procFin.data.session.transcriptText,
          editedStructured: procFin.data.session.structured,
          reviewChecklist: {
            checkedTranscript: true,
            correctedErrors: true,
            reviewedStructuring: true,
            confirmedFidelity: true,
            approvedFinalVersion: true,
          },
          insertMode: 'UPDATE_DRAFT',
        },
      }
    );
    assert.equal(overwriteBlocked.status, 409);
    assert.equal(overwriteBlocked.data.code, 'CLINICAL_RECORD_FINALIZED');

    const addendumOk = await apiReq(
      `/api/v1/clinical/voice/sessions/${sessFin.data.session.id}/approve-and-insert`,
      {
        method: 'POST',
        token: prof.data.accessToken,
        body: {
          editedTranscript: procFin.data.session.transcriptText,
          editedStructured: procFin.data.session.structured,
          reviewChecklist: {
            checkedTranscript: true,
            correctedErrors: true,
            reviewedStructuring: true,
            confirmedFidelity: true,
            approvedFinalVersion: true,
          },
          insertMode: 'CREATE_ADDENDUM',
          addendumReason: 'Complemento pós-consulta via ditado revisado',
        },
      }
    );
    assert.equal(addendumOk.status, 200);

    const finRec = await apiReq(`/api/v1/clinical/records/${sharedFinalizedRecordId}`, {
      token: prof.data.accessToken,
    });
    assert.equal(finRec.data.record.chiefComplaint, 'Queixa inicial já finalizada');
    assert.equal(finRec.data.record.addenda.length, 1);
  });
});

describe('PARTE 3 · 6 & 7. Segurança, sigilo contra perfis administrativos e isolamento entre clínicas', () => {
  it('deve negar acesso a Gestor, Recepção, Financeiro, Admin, outro profissional e outra clínica', async () => {
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const fin = await loginAs('financeiro@equilibrio.com.br');
    const admin = await loginAs('admin@conectaclin.com.br');
    const pat = await loginAs('ana.silva@paciente.com.br');
    const renato = await loginAs('renato.alves@equilibrio.com.br');
    const sofiaVb = await loginAs('sofia.costa@viverbem.com.br');

    for (const actor of [mgr, rec, fin, admin, pat, renato, sofiaVb]) {
      assert.equal(actor.status, 200);
      assert.ok(actor.data.accessToken);
    }

    for (const actor of [mgr, rec, fin, admin, pat]) {
      const r = await apiReq(`/api/v1/clinical/voice/records/${sharedRecordId}/context`, {
        token: actor.data.accessToken,
      });
      assert.equal(r.status, 403);
    }

    // Outro profissional da mesma clínica não é dono do registro -> 403 VOICE_OWNER_REQUIRED
    const renatoCtx = await apiReq(`/api/v1/clinical/voice/records/${sharedRecordId}/context`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoCtx.status, 403);
    assert.equal(renatoCtx.data.code, 'VOICE_OWNER_REQUIRED');

    // Profissional de outra clínica -> 404 isolamento multi-tenant
    const sofiaCtx = await apiReq(`/api/v1/clinical/voice/records/${sharedRecordId}/context`, {
      token: sofiaVb.data.accessToken,
    });
    assert.equal(sofiaCtx.status, 404);
  });
});

describe('PARTE 3 · 8. Política de retenção temporária, exclusão de áudio, auditoria e persistência', () => {
  it('deve excluir áudios expirados do storage privado preservando prontuário, consentimento e auditoria', async () => {
    const prof = await loginAs('mariana.lima@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');

    // Verificar row com audio_storage_key antes do vencimento
    const rowsBefore = await db.queryAll<{ id: string; audio_storage_key: string | null }>(
      'SELECT id, audio_storage_key FROM clinical_voice_sessions WHERE clinical_record_id = ? AND audio_storage_key IS NOT NULL',
      [sharedRecordId]
    );
    assert.ok(rowsBefore.length >= 1);
    const keyToExpire = rowsBefore[0].audio_storage_key!;
    assert.equal(storage.has(keyToExpire), true);

    // Avançar relógio em +25 horas para expirar janela de 12h
    currentNow = new Date('2026-12-21T15:00:00.000Z');
    const purgeRes = await apiReq('/api/v1/clinical/voice/retention/purge-expired', {
      method: 'POST',
      token: prof.data.accessToken,
    });
    assert.equal(purgeRes.status, 200);
    assert.ok(purgeRes.data.purgedCount >= 1);

    // Áudio criptografado removido definitivamente do storage
    assert.equal(storage.has(keyToExpire), false);

    // Link temporário retorna 410 Gone após exclusão
    const linkAfterPurge = await apiReq(`/api/v1/clinical/voice/sessions/${rowsBefore[0].id}/audio-link`, {
      token: prof.data.accessToken,
    });
    assert.equal(linkAfterPurge.status, 410);

    // Prontuário revisado permanece íntegro
    const recStillIntact = await apiReq(`/api/v1/clinical/records/${sharedRecordId}`, {
      token: prof.data.accessToken,
    });
    assert.equal(recStillIntact.status, 200);
    assert.ok(recStillIntact.data.record.anamnesis.includes('Melatonina 3mg'));

    // Auditoria registra consentimento, processamento, revisão, link temporário e expurgo
    const auditRes = await apiReq('/api/v1/audit-logs?action=VOICE_&pageSize=50', { token: mgr.data.accessToken });
    assert.equal(auditRes.status, 200);
    const actions = new Set(auditRes.data.logs.map((l: { action: string }) => l.action));
    assert.ok(actions.has('VOICE_CONSENT_GRANTED'));
    assert.ok(actions.has('VOICE_AI_PROCESSED'));
    assert.ok(actions.has('VOICE_REVIEW_APPROVED_AND_INSERTED'));
    assert.ok(actions.has('VOICE_AUDIO_TEMP_LINK_ISSUED'));
    assert.ok(actions.has('VOICE_AUDIO_RETENTION_PURGED'));
  });

  it('deve persistir dados de anamnese por voz em disco após reinicialização e suportar rollback da migração 006', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conectaclin-part3-persist-'));
    const dbPath = path.join(tmpDir, 'voice-persist.db');

    let diskDb = await openDatabase({ driver: 'sqlite', sqlitePath: dbPath });
    let app1 = await createApiApp({
      db: diskDb,
      storage: new InMemoryTestStorageAdapter(),
      voiceAiService: mockVoiceAiService,
    });
    let srv1 = await new Promise<http.Server>((resolve) => {
      const s = app1.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr1 = srv1.address();
    const url1 = typeof addr1 === 'object' && addr1 ? `http://127.0.0.1:${addr1.port}` : '';

    const mgr1 = await loginAs('gestora@equilibrio.com.br', 'Conecta@2026', url1);
    await apiReq(
      '/api/v1/professionals/prof-eq-mariana/schedule',
      { method: 'PATCH', token: mgr1.data.accessToken, body: { workSchedule: ALWAYS_OPEN_SCHEDULE } },
      url1
    );
    const rec1 = await loginAs('recepcao@equilibrio.com.br', 'Conecta@2026', url1);
    const prof1 = await loginAs('mariana.lima@equilibrio.com.br', 'Conecta@2026', url1);

    const appt = await apiReq(
      '/api/v1/appointments',
      {
        method: 'POST',
        token: rec1.data.accessToken,
        body: {
          unitId: 'unit-eq-paulista',
          roomId: 'room-eq-101',
          professionalId: 'prof-eq-mariana',
          patientId: 'pat-eq-lucas',
          serviceId: 'srv-eq-psico',
          startAtUtc: '2026-12-22T14:00:00.000Z',
        },
      },
      url1
    );
    const started = await apiReq(
      `/api/v1/clinical/appointments/${appt.data.ids[0]}/start`,
      { method: 'POST', token: prof1.data.accessToken },
      url1
    );
    const recordId = started.data.recordId;
    const consent = await apiReq(
      '/api/v1/clinical/voice/consents',
      {
        method: 'POST',
        token: prof1.data.accessToken,
        body: {
          patientId: 'pat-eq-lucas',
          clinicalRecordId: recordId,
          signerType: 'PATIENT',
          signerName: 'Lucas Ribeiro',
          acceptedPrivacyNotice: true,
        },
      },
      url1
    );
    assert.equal(consent.status, 201);

    await new Promise<void>((resolve) => srv1.close(() => resolve()));
    await diskDb.close();

    // Reiniciar banco e servidor
    diskDb = await openDatabase({ driver: 'sqlite', sqlitePath: dbPath });
    app1 = await createApiApp({
      db: diskDb,
      storage: new InMemoryTestStorageAdapter(),
      voiceAiService: mockVoiceAiService,
    });
    srv1 = await new Promise<http.Server>((resolve) => {
      const s = app1.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr2 = srv1.address();
    const url2 = typeof addr2 === 'object' && addr2 ? `http://127.0.0.1:${addr2.port}` : '';

    const prof2 = await loginAs('mariana.lima@equilibrio.com.br', 'Conecta@2026', url2);
    const ctx2 = await apiReq(
      `/api/v1/clinical/voice/records/${recordId}/context`,
      { token: prof2.data.accessToken },
      url2
    );
    assert.equal(ctx2.status, 200);
    assert.equal(ctx2.data.activeConsent.id, consent.data.consent.id);

    // Testar reversibilidade da migração 006
    const rolledBack = await rollbackPart2Migration(diskDb, '006_part3_voice_anamnesis_consent_retention');
    assert.equal(rolledBack, true);

    await new Promise<void>((resolve) => srv1.close(() => resolve()));
    await diskDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('deve usar apiVersion v1beta e realizar fallback automático de gemini-3.5-transcribe para gemini-4-hydrogen quando receber 404 NOT_FOUND', async () => {
    const calls: Array<{ apiVersion: string; model: string }> = [];

    const service = new GeminiClinicalVoiceAiService({
      apiKey: 'test-key',
      clientFactory: (apiVersion) =>
        ({
          models: {
            generateContent: async (params: { model: string }) => {
              calls.push({ apiVersion, model: params.model });
              if (params.model === 'gemini-3.5-transcribe') {
                const err = new Error(
                  '{"error":{"code":404,"message":"models/gemini-3.5-transcribe is not found for API version v1, or is not supported for generateContent.","status":"NOT_FOUND"}}'
                ) as Error & { status?: number };
                err.status = 404;
                throw err;
              }
              if (calls.filter((c) => c.model === 'gemini-4-hydrogen').length === 1) {
                return { text: 'Paciente relata cefaleia há dois dias.' };
              }
              return {
                text: JSON.stringify({
                  chiefComplaint: 'Cefaleia há dois dias.',
                  historyPresentIllness: 'Paciente relata cefaleia há dois dias.',
                  reportedHistory: '',
                  mentionedMedications: '',
                  reportedSymptoms: 'Cefaleia',
                  relevantInfo: '',
                  professionalObservationsAndPlan: '',
                  uncertainExcerpts: [],
                  specialtyFields: {},
                }),
              };
            },
          },
        }) as unknown as GoogleGenAI,
    });

    const result = await service.transcribeAndStructure({
      audioBuffer: Buffer.from('AUDIO'),
      mimeType: 'audio/webm',
      specialtyName: 'Medicina',
      templateTitle: 'Clínica Médica',
      templateFields: [],
    });

    assert.equal(calls[0].apiVersion, 'v1beta');
    assert.equal(calls[0].model, 'gemini-3.5-transcribe');
    assert.equal(calls[1].apiVersion, 'v1beta');
    assert.equal(calls[1].model, 'gemini-4-hydrogen');
    assert.equal(result.transcriptionModel, 'gemini-4-hydrogen');
    assert.equal(result.structuringModel, 'gemini-4-hydrogen');
    assert.equal(result.structured.chiefComplaint, 'Cefaleia há dois dias.');
  });

  it('deve realizar fallback para gemini-4-hydrogen quando gemini-3.5-transcribe retornar transcrição vazia', async () => {
    const calls: string[] = [];

    const service = new GeminiClinicalVoiceAiService({
      apiKey: 'test-key',
      clientFactory: () =>
        ({
          models: {
            generateContent: async (params: { model: string }) => {
              calls.push(params.model);
              if (params.model === 'gemini-3.5-transcribe') {
                return { text: '' };
              }
              if (calls.filter((m) => m === 'gemini-4-hydrogen').length === 1) {
                return { text: 'Paciente refere tontura leve ao levantar.' };
              }
              return {
                text: JSON.stringify({
                  chiefComplaint: 'Tontura leve ao levantar.',
                  historyPresentIllness: 'Paciente refere tontura leve ao levantar.',
                  reportedHistory: '',
                  mentionedMedications: '',
                  reportedSymptoms: 'Tontura',
                  relevantInfo: '',
                  professionalObservationsAndPlan: '',
                  uncertainExcerpts: [],
                  specialtyFields: {},
                }),
              };
            },
          },
        }) as unknown as GoogleGenAI,
    });

    const result = await service.transcribeAndStructure({
      audioBuffer: Buffer.from('AUDIO'),
      mimeType: 'audio/mpeg',
      specialtyName: 'Medicina',
      templateTitle: 'Clínica Médica',
      templateFields: [],
    });

    assert.deepEqual(calls, ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-4-hydrogen']);
    assert.equal(result.transcriptionModel, 'gemini-4-hydrogen');
    assert.equal(result.transcriptText, 'Paciente refere tontura leve ao levantar.');
  });
});
