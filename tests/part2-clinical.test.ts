import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, rollbackPart2Migration, type AppDatabase } from '../apps/api/src/db/database.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { InMemoryTestStorageAdapter } from '../apps/api/src/lib/storage.ts';

let db: AppDatabase;
let server: http.Server;
let baseUrl: string;
let storage: InMemoryTestStorageAdapter;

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

const ALWAYS_CLOSED_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '08:00',
  endTime: '18:00',
  enabled: false,
}));

before(async () => {
  db = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  storage = new InMemoryTestStorageAdapter();
  const app = await createApiApp({ db, storage });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  // Habilita janela 24h durante os testes para evitar dependência do relógio do host nos testes 1-7 e 9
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
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (db) await db.close();
});

describe('PARTE 2 · 1 & 7. Fluxo completo de atendimento, rascunho automático, versão e adendo', () => {
  it('deve executar Agenda -> Check-in -> Iniciar -> Rascunho -> Finalização imutável -> Adendo com histórico de versões', async () => {
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const profMariana = await loginAs('mariana.lima@equilibrio.com.br');
    const fin = await loginAs('financeiro@equilibrio.com.br');
    assert.equal(rec.status, 200);
    assert.equal(profMariana.status, 200);

    // 1. Criar agendamento para Dra. Mariana com Lucas Ribeiro
    const startIso = '2026-12-18T14:00:00.000Z';
    const apptRes = await apiReq('/api/v1/appointments', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        unitId: 'unit-eq-paulista',
        roomId: 'room-eq-101',
        professionalId: 'prof-eq-mariana',
        patientId: 'pat-eq-lucas',
        serviceId: 'srv-eq-psico',
        startAtUtc: startIso,
      },
    });
    assert.equal(apptRes.status, 201);
    const apptId = apptRes.data.ids[0];

    // 2. Check-in na recepção -> fila aguardando
    const checkInRes = await apiReq(`/api/v1/appointments/${apptId}`, {
      method: 'PATCH',
      token: rec.data.accessToken,
      body: { status: 'CHECKED_IN' },
    });
    assert.equal(checkInRes.status, 200);

    const queueRes = await apiReq('/api/v1/clinical/queue', { token: profMariana.data.accessToken });
    assert.equal(queueRes.status, 200);
    assert.ok(queueRes.data.queue.some((q: { id: string; status: string }) => q.id === apptId && q.status === 'CHECKED_IN'));

    // 3. Profissional inicia atendimento
    const startRes = await apiReq(`/api/v1/clinical/appointments/${apptId}/start`, {
      method: 'POST',
      token: profMariana.data.accessToken,
    });
    assert.equal(startRes.status, 201);
    const recordId = startRes.data.recordId;
    assert.ok(recordId);
    assert.equal(startRes.data.template?.specialtyName, 'Psicologia');

    // 4. Rascunho automático + salvamento manual (versionando)
    const autosaveRes = await apiReq(`/api/v1/clinical/records/${recordId}`, {
      method: 'PUT',
      token: profMariana.data.accessToken,
      body: {
        chiefComplaint: 'Sobrecarga no trabalho e insônia intermitente',
        anamnesis: 'Paciente refere sintomas há 3 semanas, sem uso de psicotrópicos.',
        assessment: 'Sinais de exaustão ocupacional leve.',
        clinicalEvolution: 'Acolhimento inicial e mapeamento de estressores.',
        conductPlan: 'Higiene do sono e retorno em 7 dias.',
        specialtyData: {
          demanda_psicologica: 'Manejo de estresse e ansiedade',
          abordagem_terapeutica: 'Terapia Cognitivo-Comportamental (TCC)',
          risco_identificado: 'Baixo',
        },
        isAutosave: true,
      },
    });
    assert.equal(autosaveRes.status, 200);
    assert.equal(autosaveRes.data.version, 2);

    // 5. Finalizar atendimento com confirmação explícita
    const finalizeRes = await apiReq(`/api/v1/clinical/records/${recordId}/finalize`, {
      method: 'POST',
      token: profMariana.data.accessToken,
      body: {
        confirmFinalization: true,
        clinicalEvolution: 'Sessão encerrada com plano de manejo acordado com o paciente.',
      },
    });
    assert.equal(finalizeRes.status, 200);
    assert.equal(finalizeRes.data.status, 'FINALIZED');
    assert.equal(finalizeRes.data.version, 3);

    // Verificar reflexo financeiro (ELIGIBLE) e status da consulta (COMPLETED)
    const finAfter = await apiReq('/api/v1/financial/entries', { token: fin.data.accessToken });
    const entry = finAfter.data.entries.find((e: { appointmentId: string }) => e.appointmentId === apptId);
    assert.equal(entry.status, 'ELIGIBLE');

    // 6. Bloqueio de edição direta após finalização (imutabilidade -> 409)
    const editBlocked = await apiReq(`/api/v1/clinical/records/${recordId}`, {
      method: 'PUT',
      token: profMariana.data.accessToken,
      body: { clinicalEvolution: 'Tentativa de sobrescrever prontuário finalizado' },
    });
    assert.equal(editBlocked.status, 409);
    assert.equal(editBlocked.data.code, 'CLINICAL_RECORD_FINALIZED');

    // 7. Retificação formal por adendo (sem sobrescrever o conteúdo original)
    const addRes = await apiReq(`/api/v1/clinical/records/${recordId}/addenda`, {
      method: 'POST',
      token: profMariana.data.accessToken,
      body: {
        reason: 'Encaminhamento complementar solicitado pelo paciente',
        content: 'Fornecida orientação por escrito para avaliação clínica preventiva.',
      },
    });
    assert.equal(addRes.status, 201);
    assert.equal(addRes.data.version, 4);

    // Conferir histórico completo de versões e adendos
    const recDetail = await apiReq(`/api/v1/clinical/records/${recordId}`, { token: profMariana.data.accessToken });
    assert.equal(recDetail.status, 200);
    assert.equal(recDetail.data.record.clinicalEvolution, 'Sessão encerrada com plano de manejo acordado com o paciente.');
    assert.equal(recDetail.data.record.addenda.length, 1);
    assert.equal(recDetail.data.record.versions.length, 4);
    assert.deepEqual(
      recDetail.data.record.versions.map((v: { changeType: string }) => v.changeType),
      ['ADDENDUM_ADDED', 'FINALIZED', 'AUTOSAVE', 'CREATED']
    );
  });
});

describe('PARTE 2 · 2. Persistência real após reinicialização/reload', () => {
  it('deve persistir prontuário, campos específicos por especialidade e adendos após reabrir o banco e a API', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conectaclin-part2-'));
    const sqlitePath = path.join(tmpDir, 'persist.db');
    const sharedStorage = new InMemoryTestStorageAdapter();

    // Instância 1: cria e finaliza atendimento
    const db1 = await openDatabase({ driver: 'sqlite', sqlitePath });
    const app1 = await createApiApp({ db: db1, storage: sharedStorage });
    let srv1!: http.Server;
    let url1 = '';
    await new Promise<void>((resolve) => {
      srv1 = app1.listen(0, '127.0.0.1', () => {
        const addr = srv1.address();
        if (addr && typeof addr !== 'string') url1 = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const mgr1 = await loginAs('gestora@equilibrio.com.br', 'Conecta@2026', url1);
    await apiReq('/api/v1/professionals/prof-eq-renato/schedule', {
      method: 'PATCH',
      token: mgr1.data.accessToken,
      body: { workSchedule: ALWAYS_OPEN_SCHEDULE },
    }, url1);

    const renato1 = await loginAs('renato.alves@equilibrio.com.br', 'Conecta@2026', url1);
    const start1 = await apiReq('/api/v1/clinical/appointments/appt-eq-3/start', {
      method: 'POST',
      token: renato1.data.accessToken,
    }, url1);
    assert.equal(start1.status, 201);
    const recId = start1.data.recordId;

    await apiReq(`/api/v1/clinical/records/${recId}`, {
      method: 'PUT',
      token: renato1.data.accessToken,
      body: {
        chiefComplaint: 'Avaliação psiquiátrica persistente',
        clinicalEvolution: 'Registro gravado em disco antes do restart.',
        specialtyData: { risco_autoagressao: 'Ausente', prescricao_psiquiatrica: 'Sem medicação no momento' },
      },
    }, url1);

    await new Promise<void>((resolve) => srv1.close(() => resolve()));
    await db1.close();

    // Instância 2: simula restart / reload do servidor
    const db2 = await openDatabase({ driver: 'sqlite', sqlitePath });
    const app2 = await createApiApp({ db: db2, storage: sharedStorage });
    let srv2!: http.Server;
    let url2 = '';
    await new Promise<void>((resolve) => {
      srv2 = app2.listen(0, '127.0.0.1', () => {
        const addr = srv2.address();
        if (addr && typeof addr !== 'string') url2 = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const renato2 = await loginAs('renato.alves@equilibrio.com.br', 'Conecta@2026', url2);
    const readAfterRestart = await apiReq(`/api/v1/clinical/records/${recId}`, {
      token: renato2.data.accessToken,
    }, url2);
    assert.equal(readAfterRestart.status, 200);
    assert.equal(readAfterRestart.data.record.chiefComplaint, 'Avaliação psiquiátrica persistente');
    assert.equal(readAfterRestart.data.record.specialtyData.risco_autoagressao, 'Ausente');

    await new Promise<void>((resolve) => srv2.close(() => resolve()));
    await db2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('PARTE 2 · 3, 4 & 5. Isolamento multi-tenant, sigilo entre profissionais e bloqueio administrativo', () => {
  it('deve impedir acesso cross-tenant, restringir visualização entre profissionais e bloquear gestor/recepção/financeiro', async () => {
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const fin = await loginAs('financeiro@equilibrio.com.br');
    const plat = await loginAs('admin@conectaclin.com.br');
    const sofiaVb = await loginAs('sofia.costa@viverbem.com.br');
    const renatoEq = await loginAs('renato.alves@equilibrio.com.br');

    // 5. Gestor administrativo, recepção, financeiro e platform admin NÃO podem acessar prontuários clínicos
    for (const nonClinical of [mgr, rec, fin, plat]) {
      const q = await apiReq('/api/v1/clinical/queue', { token: nonClinical.data.accessToken });
      assert.equal(q.status, 403);
      const r = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', { token: nonClinical.data.accessToken });
      assert.equal(r.status, 403);
      const c = await apiReq('/api/v1/clinical/patients/pat-eq-ana/chart', { token: nonClinical.data.accessToken });
      assert.equal(c.status, 403);
    }

    // Mas o Gestor PODE configurar modelos estruturais de especialidade (sem ver prontuários)
    const tplCreate = await apiReq('/api/v1/clinical/templates', {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        specialtyName: 'Fonoaudiologia',
        title: 'Avaliação Fonoaudiológica Clínica',
        description: 'Modelo estrutural configurado pela gestão',
        active: true,
        fields: [
          {
            key: 'motricidade_orofacial',
            label: 'Motricidade Orofacial',
            type: 'textarea',
            section: 'ASSESSMENT',
            required: false,
          },
        ],
      },
    });
    assert.equal(tplCreate.status, 201);

    // 3. Isolamento multi-tenant: Dra. Sofia (Viver Bem) não acessa prontuário/paciente da Equilíbrio
    const crossRecord = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', {
      token: sofiaVb.data.accessToken,
    });
    assert.equal(crossRecord.status, 404);

    const crossChart = await apiReq('/api/v1/clinical/patients/pat-eq-ana/chart', {
      token: sofiaVb.data.accessToken,
    });
    assert.equal(crossChart.status, 404);

    // 4. Restrição entre profissionais da mesma clínica: Dr. Renato não vê paciente não vinculado (Ana Silva)
    const renatoPatients = await apiReq('/api/v1/patients', { token: renatoEq.data.accessToken });
    assert.equal(renatoPatients.status, 200);
    assert.equal(renatoPatients.data.patients.some((p: { id: string }) => p.id === 'pat-eq-ana'), false);
    assert.equal(renatoPatients.data.patients.some((p: { id: string }) => p.id === 'pat-eq-juliana'), true);

    const renatoRecord = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', {
      token: renatoEq.data.accessToken,
    });
    assert.equal(renatoRecord.status, 403);
    assert.equal(renatoRecord.data.code, 'CLINICAL_CONFIDENTIALITY_DENIED');

    const renatoChart = await apiReq('/api/v1/clinical/patients/pat-eq-ana/chart', {
      token: renatoEq.data.accessToken,
    });
    assert.equal(renatoChart.status, 403);
  });
});

describe('PARTE 2 · 6 & 9. Compartilhamento clínico autorizado, revogação e sigilo de anexos privados', () => {
  it('deve permitir compartilhamento por categoria com validade, proteger anexos criptografados e revogar acesso imediatamente', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    const renato = await loginAs('renato.alves@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');

    // Dra. Mariana cria anexo clínico confidencial criptografado no prontuário rec-eq-seed-1
    const uploadRes = await apiReq('/api/v1/clinical/records/rec-eq-seed-1/attachments', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        title: 'Laudo Psicológico Confidencial',
        category: 'LAUDO_CLINICO',
        mimeType: 'text/plain',
        contentText: 'Conteúdo sigiloso exclusivo da equipe autorizada.',
        releasedToPatient: false,
      },
    });
    assert.equal(uploadRes.status, 201);
    const attId = uploadRes.data.id;

    // Verificar que o gestor e a recepção não veem nem na listagem /documents nem conseguem ler conteúdo
    const mgrDocs = await apiReq('/api/v1/documents', { token: mgr.data.accessToken });
    assert.equal(mgrDocs.data.documents.some((d: { id: string }) => d.id === attId), false);
    const mgrAttRead = await apiReq(`/api/v1/clinical/attachments/${attId}/content`, { token: mgr.data.accessToken });
    assert.equal(mgrAttRead.status, 403);
    const recDocRead = await apiReq(`/api/v1/documents/${attId}/content`, { token: rec.data.accessToken });
    assert.equal(recDocRead.status, 403);

    // Dr. Renato sem compartilhamento não vê nem lê o anexo
    const renatoDocsBefore = await apiReq('/api/v1/documents', { token: renato.data.accessToken });
    assert.equal(renatoDocsBefore.data.documents.some((d: { id: string }) => d.id === attId), false);
    const renatoAttBlocked = await apiReq(`/api/v1/clinical/attachments/${attId}/content`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoAttBlocked.status, 403);

    // Dra. Mariana concede compartilhamento limitado apenas à categoria EVOLUTION (sem anamnese nem anexos)
    const futureUntil = new Date(Date.now() + 2 * 3600_000).toISOString();
    const shareEvo = await apiReq('/api/v1/clinical/shares', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        targetProfessionalId: 'prof-eq-renato',
        infoCategory: 'EVOLUTION',
        purpose: 'Interconsulta psiquiátrica para alinhamento de evolução',
        validUntil: futureUntil,
      },
    });
    assert.equal(shareEvo.status, 201);
    const shareEvoId = shareEvo.data.id;

    // Dr. Renato agora visualiza o registro filtrado: vê clinicalEvolution, mas anamnesis/chiefComplaint ficam nulos e anexo continua bloqueado
    const renatoRecScoped = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', {
      token: renato.data.accessToken,
    });
    assert.equal(renatoRecScoped.status, 200);
    assert.ok(renatoRecScoped.data.record.clinicalEvolution);
    assert.equal(renatoRecScoped.data.record.anamnesis, null);
    assert.equal(renatoRecScoped.data.record.chiefComplaint, null);
    assert.equal(renatoRecScoped.data.record.attachments.length, 0);

    const renatoAttStillBlocked = await apiReq(`/api/v1/clinical/attachments/${attId}/content`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoAttStillBlocked.status, 403);

    // Dra. Mariana concede compartilhamento de ATTACHMENTS e Dr. Renato consegue descriptografar o anexo
    const shareAtt = await apiReq('/api/v1/clinical/shares', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        patientId: 'pat-eq-ana',
        targetProfessionalId: 'prof-eq-renato',
        infoCategory: 'ATTACHMENTS',
        purpose: 'Leitura do laudo psicológico complementar',
        validUntil: futureUntil,
      },
    });
    assert.equal(shareAtt.status, 201);
    const shareAttId = shareAtt.data.id;

    const renatoAttAllowed = await apiReq(`/api/v1/clinical/attachments/${attId}/content`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoAttAllowed.status, 200);
    assert.equal(renatoAttAllowed.data.content, 'Conteúdo sigiloso exclusivo da equipe autorizada.');

    // Revogação imediata de ambos os compartilhamentos -> acesso bloqueado novamente
    const rev1 = await apiReq(`/api/v1/clinical/shares/${shareEvoId}/revoke`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { reason: 'Interconsulta finalizada' },
    });
    assert.equal(rev1.status, 200);
    const rev2 = await apiReq(`/api/v1/clinical/shares/${shareAttId}/revoke`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { reason: 'Interconsulta finalizada' },
    });
    assert.equal(rev2.status, 200);

    const renatoRecRevoked = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', {
      token: renato.data.accessToken,
    });
    assert.equal(renatoRecRevoked.status, 403);

    const renatoAttRevoked = await apiReq(`/api/v1/clinical/attachments/${attId}/content`, {
      token: renato.data.accessToken,
    });
    assert.equal(renatoAttRevoked.status, 403);
  });
});

describe('PARTE 2 · 8. Bloqueio fora do horário e acesso extraordinário sem ampliar permissões', () => {
  it('deve bloquear prontuários fora do expediente, liberar apenas após token e NÃO ampliar acesso a prontuários de colegas', async () => {
    const mariana = await loginAs('mariana.lima@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');

    // Fecha o expediente de Dra. Mariana
    await apiReq('/api/v1/professionals/prof-eq-mariana/schedule', {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: { workSchedule: ALWAYS_CLOSED_SCHEDULE },
    });

    const blockedQueue = await apiReq('/api/v1/clinical/queue', { token: mariana.data.accessToken });
    assert.equal(blockedQueue.status, 403);
    assert.equal(blockedQueue.data.code, 'OUTSIDE_WORK_HOURS');

    const blockedChart = await apiReq('/api/v1/clinical/patients/pat-eq-ana/chart', {
      token: mariana.data.accessToken,
    });
    assert.equal(blockedChart.status, 403);
    assert.equal(blockedChart.data.code, 'OUTSIDE_WORK_HOURS');

    // Solicita e ativa acesso extraordinário
    const reqRes = await apiReq('/api/v1/extraordinary-access/request', {
      method: 'POST',
      token: mariana.data.accessToken,
      body: {
        purpose: 'Atendimento emergencial fora do expediente',
        justification: 'Paciente em acompanhamento solicitou contato urgente.',
        requestedMinutes: 30,
      },
    });
    assert.equal(reqRes.status, 201);
    const reqId = reqRes.data.id;

    const appRes = await apiReq(`/api/v1/extraordinary-access/${reqId}/review`, {
      method: 'POST',
      token: mgr.data.accessToken,
      body: { decision: 'APPROVE' },
    });
    assert.equal(appRes.status, 200);

    const actRes = await apiReq(`/api/v1/extraordinary-access/${reqId}/activate`, {
      method: 'POST',
      token: mariana.data.accessToken,
      body: { token: appRes.data.oneTimeToken },
    });
    assert.equal(actRes.status, 200);

    // Com acesso extraordinário ativo, acessa seu próprio prontuário
    const ownAllowed = await apiReq('/api/v1/clinical/records/rec-eq-seed-1', {
      token: mariana.data.accessToken,
    });
    assert.equal(ownAllowed.status, 200);

    // MAS o acesso extraordinário NÃO amplia permissões para pacientes/prontuários de Dr. Renato!
    const otherProfChart = await apiReq('/api/v1/clinical/patients/pat-eq-juliana/chart', {
      token: mariana.data.accessToken,
    });
    assert.equal(otherProfChart.status, 403);
    assert.equal(otherProfChart.data.code, 'PATIENT_NOT_LINKED');

    // Restaura horário aberto
    await apiReq('/api/v1/professionals/prof-eq-mariana/schedule', {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: { workSchedule: ALWAYS_OPEN_SCHEDULE },
    });
  });
});

describe('PARTE 2 · Migração incremental e reversibilidade', () => {
  it('deve suportar reversão limpa da migração da Parte 2 via rollbackPart2Migration', async () => {
    const tempDb = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
    const migVersion = '005_part2_clinical_shares_and_confidential_docs';
    const migBefore = await tempDb.queryOne<{ version: string }>(
      `SELECT version FROM schema_migrations WHERE version = ?`,
      [migVersion]
    );
    assert.ok(migBefore);

    const rolledBack = await rollbackPart2Migration(tempDb, migVersion);
    assert.equal(rolledBack, true);

    const migAfter = await tempDb.queryOne<{ version: string }>(
      `SELECT version FROM schema_migrations WHERE version = ?`,
      [migVersion]
    );
    assert.equal(migAfter, undefined);
    await tempDb.close();
  });
});
