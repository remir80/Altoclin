import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase, toPgSql, type AppDatabase } from '../apps/api/src/db/database.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { parseServerConfig, SECURITY_DEFAULTS } from '../apps/api/src/config/env.ts';
import { InMemoryTestStorageAdapter, SupabaseStorageAdapter } from '../apps/api/src/lib/storage.ts';
import {
  computeTotpCode,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from '../apps/api/src/lib/crypto.ts';
import { hasPermission, UserRole } from '../packages/shared/src/index.ts';

let db: AppDatabase;
let server: http.Server;
let baseUrl: string;

async function apiReq(
  pathname: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginAs(email: string, password = 'Conecta@2026', totpCode?: string) {
  return apiReq('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password, ...(totpCode ? { totpCode } : {}) },
  });
}

before(async () => {
  db = await openDatabase({ driver: 'sqlite', sqlitePath: ':memory:' });
  const app = await createApiApp({ db, storage: new InMemoryTestStorageAdapter() });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

describe('0. Validação Condicional de Ambiente, PostgreSQL e Supabase Storage', () => {
  const validAuthSecret = 'a'.repeat(48);
  const validCsrfSecret = 'b'.repeat(48);

  it('deve usar PostgreSQL + Supabase por padrão sem exigir SQLITE_DB_PATH nem S3_*', () => {
    const res = parseServerConfig({
      DATABASE_URL: 'postgresql://postgres:secret@db.exemplo.supabase.co:5432/postgres',
      AUTH_SECRET: validAuthSecret,
      CSRF_SECRET: validCsrfSecret,
      SUPABASE_URL: 'https://exemplo.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_teste_exclusivo_backend_123456',
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.config.databaseDriver, 'postgresql');
      assert.equal(res.config.storageDriver, 'supabase');
      assert.equal(res.config.sqliteDbPath, undefined);
      assert.equal(res.config.s3, undefined);
      assert.equal(res.config.supabase?.bucket, SECURITY_DEFAULTS.supabaseStorageBucket);
      assert.equal(res.config.sessionTtlHours, 12);
      assert.equal(res.config.extraordinaryTokenTtlMinutes, 15);
    }
  });

  it('deve exigir AUTH_SECRET, CSRF_SECRET, DATABASE_URL e SUPABASE_SECRET_KEY quando DATABASE_DRIVER=postgresql', () => {
    const res = parseServerConfig({
      DATABASE_DRIVER: 'postgresql',
      STORAGE_DRIVER: 'supabase',
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.missingVariables.includes('DATABASE_URL'), true);
      assert.equal(res.missingVariables.includes('AUTH_SECRET'), true);
      assert.equal(res.missingVariables.includes('CSRF_SECRET'), true);
      assert.equal(res.missingVariables.includes('SUPABASE_URL'), true);
      assert.equal(res.missingVariables.includes('SUPABASE_SECRET_KEY'), true);
      assert.equal(res.missingVariables.includes('SQLITE_DB_PATH'), false);
      assert.equal(res.missingVariables.includes('S3_BUCKET'), false);
    }
  });

  it('deve rejeitar chave pública sb_publishable_ em SUPABASE_SECRET_KEY', () => {
    const res = parseServerConfig({
      DATABASE_URL: 'postgresql://postgres:secret@db.exemplo.supabase.co:5432/postgres',
      AUTH_SECRET: validAuthSecret,
      CSRF_SECRET: validCsrfSecret,
      SUPABASE_URL: 'https://exemplo.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_publishable_chave_publica_invalida',
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.missingVariables.includes('SUPABASE_SECRET_KEY'), true);
    }
  });

  it('deve exigir S3_* somente quando STORAGE_DRIVER=s3', () => {
    const res = parseServerConfig({
      DATABASE_URL: 'postgresql://postgres:secret@db.exemplo.supabase.co:5432/postgres',
      AUTH_SECRET: validAuthSecret,
      CSRF_SECRET: validCsrfSecret,
      STORAGE_DRIVER: 's3',
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.missingVariables.includes('S3_ENDPOINT'), true);
      assert.equal(res.missingVariables.includes('S3_REGION'), true);
      assert.equal(res.missingVariables.includes('S3_BUCKET'), true);
      assert.equal(res.missingVariables.includes('S3_ACCESS_KEY'), true);
      assert.equal(res.missingVariables.includes('S3_SECRET_KEY'), true);
      assert.equal(res.missingVariables.includes('SUPABASE_URL'), false);
    }
  });

  it('deve converter placeholders SQL para formato PostgreSQL ($1, $2) ignorando literais', () => {
    const pgSql = toPgSql(`SELECT id, 'texto?literal' AS tag FROM users WHERE tenant_id = ? AND status = ?`);
    assert.equal(pgSql, `SELECT id, 'texto?literal' AS tag FROM users WHERE tenant_id = $1 AND status = $2`);
  });

  it('deve criptografar e descriptografar arquivo via SupabaseStorageAdapter usando sb_secret_ no cabeçalho apikey', async () => {
    const objects = new Map<string, Uint8Array>();
    const originalFetch = globalThis.fetch;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      assert.equal(url.startsWith('https://exemplo.supabase.co/storage/v1/object/conectaclin-private-docs/'), true);
      assert.equal(headers.apikey, 'sb_secret_teste_exclusivo_backend_123456');
      assert.equal(headers.Authorization, undefined);

      if (init?.method === 'POST') {
        objects.set(url, init.body as Uint8Array);
        return new Response(JSON.stringify({ Key: url }), { status: 200 });
      }
      const stored = objects.get(url);
      if (!stored) return new Response('Not Found', { status: 404 });
      return new Response(Buffer.from(stored), { status: 200 });
    }) as typeof fetch;

    try {
      const adapter = new SupabaseStorageAdapter({
        url: 'https://exemplo.supabase.co',
        secretKey: 'sb_secret_teste_exclusivo_backend_123456',
        bucket: 'conectaclin-private-docs',
        authSecret: validAuthSecret,
      });

      const meta = await adapter.storeEncrypted('tenant-eq', 'laudo.txt', Buffer.from('Conteúdo sigiloso AES-256-GCM'));
      assert.equal(meta.driver, 'supabase');
      const rawUploaded = Array.from(objects.values())[0];
      assert.equal(Buffer.from(rawUploaded).toString('utf8').includes('sigiloso'), false);

      const decrypted = await adapter.readDecrypted(meta.storageKey, meta.iv, meta.tag);
      assert.equal(decrypted.toString('utf8'), 'Conteúdo sigiloso AES-256-GCM');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('1. Unitários de Segurança, Criptografia e Permissões', () => {
  it('deve validar hash scrypt de senha e TOTP RFC 6238', () => {
    const hash = hashPassword('SenhaForte@123');
    assert.equal(verifyPassword('SenhaForte@123', hash), true);
    assert.equal(verifyPassword('SenhaErrada', hash), false);

    const secret = generateTotpSecret();
    const code = computeTotpCode(secret);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpCode(secret, code), true);
    assert.equal(verifyTotpCode(secret, '000000'), false);
  });

  it('deve impedir acesso clínico por perfis administrativos e financeiros na matriz RBAC', () => {
    assert.equal(hasPermission(UserRole.PLATFORM_ADMIN, 'clinical:read'), false);
    assert.equal(hasPermission(UserRole.CLINIC_MANAGER, 'clinical:read'), false);
    assert.equal(hasPermission(UserRole.RECEPTION, 'clinical:read'), false);
    assert.equal(hasPermission(UserRole.FINANCIAL, 'clinical:read'), false);
    assert.equal(hasPermission(UserRole.RECEPTION, 'approvals:professional:review'), false);
    assert.equal(hasPermission(UserRole.CLINIC_MANAGER, 'approvals:professional:review'), true);
  });
});

describe('2. Isolamento Multi-Tenant e Proteção IDOR', () => {
  it('deve bloquear tentativa de clínica B acessar dados ou aprovações da clínica A', async () => {
    const vbMgr = await loginAs('gestor@viverbem.com.br');
    assert.equal(vbMgr.status, 200);
    const tokenB = vbMgr.data.accessToken;

    const patientsB = await apiReq('/api/v1/patients', { token: tokenB });
    assert.equal(patientsB.status, 200);
    const idsB = patientsB.data.patients.map((p: { id: string }) => p.id);
    assert.equal(idsB.includes('pat-eq-ana'), false);

    const idorPatient = await apiReq('/api/v1/patients/pat-eq-ana/admin-history', { token: tokenB });
    assert.equal(idorPatient.status, 404);

    const idorApprove = await apiReq('/api/v1/approvals/registrations/reg-pend-pat/review', {
      method: 'POST',
      token: tokenB,
      body: { decision: 'APPROVE' },
    });
    assert.equal(idorApprove.status, 403);
  });

  it('deve bloquear Platform Admin de acessar rotas clínicas e de pacientes', async () => {
    const pa = await loginAs('admin@conectaclin.com.br');
    assert.equal(pa.status, 200);
    const clinical = await apiReq('/api/v1/clinical/modules', { token: pa.data.accessToken });
    assert.equal(clinical.status, 403);
    const patients = await apiReq('/api/v1/patients', { token: pa.data.accessToken });
    assert.equal(patients.status, 403);
  });
});

describe('3. Autocadastro, Status Pendente e Aprovação Exclusiva', () => {
  it('deve criar autocadastro pendente, bloquear login até aprovação e exigir conferência manual para profissional', async () => {
    const regProf = await apiReq('/api/v1/auth/register', {
      method: 'POST',
      body: {
        userType: 'PROFESSIONAL',
        tenantId: 'tenant-equilibrio',
        fullName: 'Dr. Tiago Oliveira',
        email: 'tiago.fisio@teste.com.br',
        password: 'Teste@2026',
        phone: '(11) 99888-1122',
        specialty: 'Fisioterapia',
        councilType: 'CREFITO',
        councilNumber: '123456-F',
        councilUf: 'SP',
      },
    });
    assert.equal(regProf.status, 201);
    assert.equal(regProf.data.status, 'PENDING_APPROVAL');

    const blockedLogin = await loginAs('tiago.fisio@teste.com.br', 'Teste@2026');
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.data.code, 'PENDING_APPROVAL');

    const recLogin = await loginAs('recepcao@equilibrio.com.br');
    const recTry = await apiReq(`/api/v1/approvals/registrations/${regProf.data.registrationId}/review`, {
      method: 'POST',
      token: recLogin.data.accessToken,
      body: { decision: 'APPROVE', councilCheckedManually: true, verificationEvidence: 'Tentativa' },
    });
    assert.equal(recTry.status, 403);

    const mgrLogin = await loginAs('gestora@equilibrio.com.br');
    const mgrNoCheck = await apiReq(`/api/v1/approvals/registrations/${regProf.data.registrationId}/review`, {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: { decision: 'APPROVE' },
    });
    assert.equal(mgrNoCheck.status, 400);
    assert.equal(mgrNoCheck.data.code, 'MANUAL_COUNCIL_VERIFICATION_REQUIRED');

    const mgrOk = await apiReq(`/api/v1/approvals/registrations/${regProf.data.registrationId}/review`, {
      method: 'POST',
      token: mgrLogin.data.accessToken,
      body: {
        decision: 'APPROVE',
        councilCheckedManually: true,
        verificationEvidence: 'Portal CREFITO-3 consultado em 12/11/2026, situação Ativa.',
      },
    });
    assert.equal(mgrOk.status, 200);

    const okLogin = await loginAs('tiago.fisio@teste.com.br', 'Teste@2026');
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.user.verificationStatus, 'VERIFIED');
  });
});

describe('4. Agenda Inteligente, Prevenção de Conflitos e Financeiro Integrado', () => {
  it('deve impedir conflitos de horário e integrar agendamento -> cobrança prevista -> pagamento -> estorno', async () => {
    const rec = await loginAs('recepcao@equilibrio.com.br');
    const fin = await loginAs('financeiro@equilibrio.com.br');
    const startIso = '2026-12-10T14:00:00.000Z';

    const appt1 = await apiReq('/api/v1/appointments', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        unitId: 'unit-eq-paulista',
        roomId: 'room-eq-101',
        professionalId: 'prof-eq-mariana',
        patientId: 'pat-eq-ana',
        serviceId: 'srv-eq-psico',
        startAtUtc: startIso,
      },
    });
    assert.equal(appt1.status, 201);
    const apptId = appt1.data.ids[0];

    const conflict = await apiReq('/api/v1/appointments', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        unitId: 'unit-eq-paulista',
        roomId: 'room-eq-102',
        professionalId: 'prof-eq-mariana',
        patientId: 'pat-eq-lucas',
        serviceId: 'srv-eq-psico',
        startAtUtc: startIso,
      },
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.code, 'APPOINTMENT_CONFLICT_PROFESSIONAL');

    const finList = await apiReq('/api/v1/financial/entries', { token: fin.data.accessToken });
    const linkedEntry = finList.data.entries.find((e: { appointmentId: string }) => e.appointmentId === apptId);
    assert.ok(linkedEntry);
    assert.equal(linkedEntry.status, 'PLANNED');

    await apiReq(`/api/v1/appointments/${apptId}`, {
      method: 'PATCH',
      token: rec.data.accessToken,
      body: { status: 'COMPLETED' },
    });
    const finAfterComp = await apiReq('/api/v1/financial/entries', { token: fin.data.accessToken });
    const eligibleEntry = finAfterComp.data.entries.find((e: { id: string }) => e.id === linkedEntry.id);
    assert.equal(eligibleEntry.status, 'ELIGIBLE');

    const payRes = await apiReq(`/api/v1/financial/entries/${linkedEntry.id}/confirm-payment`, {
      method: 'POST',
      token: fin.data.accessToken,
      body: { paymentMethod: 'PIX', discountCents: 0, installmentsCount: 1 },
    });
    assert.equal(payRes.status, 200);
    assert.ok(payRes.data.receiptCode);

    const refRes = await apiReq(`/api/v1/financial/entries/${linkedEntry.id}/refund`, {
      method: 'POST',
      token: fin.data.accessToken,
      body: { reason: 'Solicitação de estorno em teste automatizado' },
    });
    assert.equal(refRes.status, 200);
  });
});

describe('5. Acesso Extraordinário por Token e Bloqueio Fora do Expediente', () => {
  it('deve bloquear rota clínica fora do horário, impedir autoaprovação e liberar após token de uso único', async () => {
    const prof = await loginAs('mariana.lima@equilibrio.com.br');
    const mgr = await loginAs('gestora@equilibrio.com.br');
    const rec = await loginAs('recepcao@equilibrio.com.br');

    const closedSchedule = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      dayOfWeek: d,
      startTime: '08:00',
      endTime: '18:00',
      enabled: false,
    }));
    await apiReq('/api/v1/professionals/prof-eq-mariana/schedule', {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: { workSchedule: closedSchedule },
    });

    const blockedClin = await apiReq('/api/v1/clinical/modules', { token: prof.data.accessToken });
    assert.equal(blockedClin.status, 403);
    assert.equal(blockedClin.data.code, 'OUTSIDE_WORK_HOURS');

    const reqRes = await apiReq('/api/v1/extraordinary-access/request', {
      method: 'POST',
      token: prof.data.accessToken,
      body: {
        purpose: 'Intercorrência clínica urgente',
        justification: 'Necessário consultar dados de acompanhamento após expediente.',
        requestedMinutes: 45,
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
    const oneTimeToken = appRes.data.oneTimeToken;
    assert.ok(oneTimeToken);

    const dbRow = await db.queryOne<{ token_hash: string }>(
      'SELECT token_hash FROM extraordinary_access_requests WHERE id = ?',
      [reqId]
    );
    assert.notEqual(dbRow?.token_hash, oneTimeToken);

    const badAct = await apiReq(`/api/v1/extraordinary-access/${reqId}/activate`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: { token: 'ERRADO12' },
    });
    assert.equal(badAct.status, 401);

    const goodAct = await apiReq(`/api/v1/extraordinary-access/${reqId}/activate`, {
      method: 'POST',
      token: prof.data.accessToken,
      body: { token: oneTimeToken },
    });
    assert.equal(goodAct.status, 200);
    assert.equal(goodAct.data.status, 'ACTIVE');

    const allowedClin = await apiReq('/api/v1/clinical/modules', { token: prof.data.accessToken });
    assert.equal(allowedClin.status, 200);
    assert.equal(allowedClin.data.accessMode, 'EXTRAORDINARY_ACTIVE');

    await apiReq(`/api/v1/extraordinary-access/${reqId}/revoke`, {
      method: 'POST',
      token: mgr.data.accessToken,
    });
    const reblockedClin = await apiReq('/api/v1/clinical/modules', { token: prof.data.accessToken });
    assert.equal(reblockedClin.status, 403);

    const recClin = await apiReq('/api/v1/clinical/modules', { token: rec.data.accessToken });
    assert.equal(recClin.status, 403);
  });
});

describe('6. Portal do Paciente, Documentos Liberados e Mesclagem Segura', () => {
  it('deve impedir paciente de visualizar documento não liberado e permitir mesclagem segura de pacientes', async () => {
    const pat = await loginAs('ana.silva@paciente.com.br');
    assert.equal(pat.status, 200);

    const docs = await apiReq('/api/v1/documents', { token: pat.data.accessToken });
    assert.equal(docs.status, 200);
    assert.equal(docs.data.documents.some((d: { id: string }) => d.id === 'doc-eq-private'), false);
    assert.equal(docs.data.documents.some((d: { id: string }) => d.id === 'doc-eq-released'), true);

    const forbiddenDoc = await apiReq('/api/v1/documents/doc-eq-private/content', { token: pat.data.accessToken });
    assert.equal(forbiddenDoc.status, 403);

    const rec = await loginAs('recepcao@equilibrio.com.br');
    const dupPat = await apiReq('/api/v1/patients', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        fullName: 'Lucas Ribeiro Duplicado',
        birthDate: '1988-09-12',
        phone: '(11) 98234-0000',
      },
    });
    assert.equal(dupPat.status, 201);

    const mergeRes = await apiReq('/api/v1/patients/merge', {
      method: 'POST',
      token: rec.data.accessToken,
      body: {
        primaryPatientId: 'pat-eq-lucas',
        duplicatePatientId: dupPat.data.id,
        reason: 'Cadastro duplicado identificado na recepção',
      },
    });
    assert.equal(mergeRes.status, 200);
  });
});

describe('7. Perfil da Clínica, Identidade, Unidades Editáveis e Perfil do Usuário', () => {
  it('deve salvar identidade/dados gerais, refletir no /me, preencher/editar unidades e atualizar perfil próprio', async () => {
    const mgr = await loginAs('gestora@equilibrio.com.br');
    assert.equal(mgr.status, 200);

    const updClinic = await apiReq('/api/v1/clinic/settings', {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: {
        website: 'https://equilibriosaude.com.br',
        slogan: 'Saúde integrada e humana',
        logoUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        socialLinks: { instagram: '@equilibrio.saude' },
      },
    });
    assert.equal(updClinic.status, 200);

    const meRes = await apiReq('/api/v1/auth/me', { token: mgr.data.accessToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.clinicSlogan, 'Saúde integrada e humana');
    assert.ok(String(meRes.data.user.clinicLogoUrl).startsWith('data:image/png;base64,'));

    const unitCreate = await apiReq('/api/v1/clinic/units', {
      method: 'POST',
      token: mgr.data.accessToken,
      body: {
        name: 'Unidade Moema',
        address: 'Av. Ibirapuera, 2100 - SP',
        phone: '(11) 3344-5566',
      },
    });
    assert.equal(unitCreate.status, 201);
    const unitId = unitCreate.data.id;

    const overview = await apiReq('/api/v1/clinic/overview', { token: mgr.data.accessToken });
    const createdUnit = overview.data.units.find((u: { id: string }) => u.id === unitId);
    assert.equal(createdUnit.cnpj, '12.345.678/0001-90');
    assert.equal(createdUnit.website, 'https://equilibriosaude.com.br');

    const unitPatch = await apiReq(`/api/v1/clinic/units/${unitId}`, {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: {
        name: 'Unidade Moema Sul',
        corporateName: 'Equilíbrio Moema Ltda',
        cnpj: '12.345.678/0002-71',
        address: 'Av. Ibirapuera, 2200 - SP',
        phone: '(11) 3344-5577',
        email: 'moema@equilibriosaude.com.br',
        active: true,
      },
    });
    assert.equal(unitPatch.status, 200);

    const vbMgr = await loginAs('gestor@viverbem.com.br');
    const crossTenantEdit = await apiReq(`/api/v1/clinic/units/${unitId}`, {
      method: 'PATCH',
      token: vbMgr.data.accessToken,
      body: {
        name: 'Tentativa IDOR',
        address: 'Rua X, 1',
        phone: '(31) 9999-0000',
      },
    });
    assert.equal(crossTenantEdit.status, 404);

    const profileGet = await apiReq('/api/v1/auth/profile', { token: mgr.data.accessToken });
    assert.equal(profileGet.status, 200);
    assert.equal(profileGet.data.profile.email, 'gestora@equilibrio.com.br');

    const profUpdate = await apiReq('/api/v1/auth/profile', {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: {
        name: 'Clara Vasconcelos Silva',
        email: 'gestora@equilibrio.com.br',
        phone: '(11) 99123-4999',
      },
    });
    assert.equal(profUpdate.status, 200);

    const meAfter = await apiReq('/api/v1/auth/me', { token: mgr.data.accessToken });
    assert.equal(meAfter.data.user.name, 'Clara Vasconcelos Silva');
    assert.equal(meAfter.data.user.phone, '(11) 99123-4999');

    const clinProf = await loginAs('mariana.lima@equilibrio.com.br');
    assert.equal(clinProf.status, 200);
    const clinProfGet = await apiReq('/api/v1/auth/profile', { token: clinProf.data.accessToken });
    assert.equal(clinProfGet.status, 200);
    assert.ok(clinProfGet.data.professional);

    const clinProfPatch = await apiReq('/api/v1/auth/profile', {
      method: 'PATCH',
      token: clinProf.data.accessToken,
      body: {
        name: 'Dra. Mariana Lima Souza',
        email: 'mariana.lima@equilibrio.com.br',
        phone: '(11) 99444-1122',
        specialty: 'Psicologia Clínica',
        councilType: 'CRP',
        councilNumber: '06/145820',
        councilUf: 'SP',
      },
    });
    assert.equal(clinProfPatch.status, 200);

    const clinProfGetAfter = await apiReq('/api/v1/auth/profile', { token: clinProf.data.accessToken });
    assert.equal(clinProfGetAfter.data.professional.specialty, 'Psicologia Clínica');

    const usersRes = await apiReq('/api/v1/users', { token: mgr.data.accessToken });
    assert.equal(usersRes.status, 200);
    const recUser = usersRes.data.users.find((u: { email: string }) => u.email === 'recepcao@equilibrio.com.br');
    assert.ok(recUser);

    const assignRoles = await apiReq(`/api/v1/users/${recUser.id}/roles`, {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: { roles: ['RECEPTION', 'FINANCIAL'] },
    });
    assert.equal(assignRoles.status, 200);
    assert.deepEqual(assignRoles.data.roles, ['RECEPTION', 'FINANCIAL']);

    const selfDemote = await apiReq(`/api/v1/users/${meAfter.data.user.id}/roles`, {
      method: 'PATCH',
      token: mgr.data.accessToken,
      body: { roles: ['RECEPTION'] },
    });
    assert.equal(selfDemote.status, 400);

    const crossTenantRoles = await apiReq(`/api/v1/users/${recUser.id}/roles`, {
      method: 'PATCH',
      token: vbMgr.data.accessToken,
      body: { roles: ['RECEPTION'] },
    });
    assert.equal(crossTenantRoles.status, 404);
  });
});

