import type { AppDatabase } from './database.ts';
import { hashPassword, sha256 } from '../lib/crypto.ts';
import {
  AccountStatus,
  AppointmentStatus,
  ClinicalRecordStatus,
  CouncilType,
  CouncilVerificationStatus,
  DEFAULT_SPECIALTY_TEMPLATES,
  FinancialEntryStatus,
  FinancialEntryType,
  SubscriptionStatus,
  TOP_BRAZILIAN_INSURANCES,
  UserRole,
} from '../../../../packages/shared/src/index.ts';
import { ensureStandardDocumentTemplatesForTenant } from '../lib/document-catalog.ts';
import type { ClinicSettings, WorkScheduleSlot } from '../../../../packages/shared/src/index.ts';

const DEFAULT_WORK_SCHEDULE: WorkScheduleSlot[] = [
  { dayOfWeek: 0, startTime: '00:00', endTime: '00:00', enabled: false },
  { dayOfWeek: 1, startTime: '08:00', endTime: '18:00', enabled: true },
  { dayOfWeek: 2, startTime: '08:00', endTime: '18:00', enabled: true },
  { dayOfWeek: 3, startTime: '08:00', endTime: '18:00', enabled: true },
  { dayOfWeek: 4, startTime: '08:00', endTime: '18:00', enabled: true },
  { dayOfWeek: 5, startTime: '08:00', endTime: '17:00', enabled: true },
  { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', enabled: true },
];

const DEFAULT_SETTINGS: ClinicSettings = {
  cancellationPolicyHours: 24,
  noShowFeePercent: 50,
  allowPatientSelfSchedule: true,
  extraordinaryAccess: {
    receptionCanApprove: true,
    receptionMaxMinutes: 60,
    managerMaxMinutes: 240,
    activationDeadlineMinutes: 15,
    maxActivationAttempts: 5,
    inactivityTimeoutMinutes: 30,
    requireMfaWhenEnabled: true,
  },
  retentionPolicyDays: 1825,
  voiceAudioRetentionHours: 24,
  backupSchedule: 'Diário às 02:00 UTC (retenção criptografada 30 dias)',
};

export async function ensurePart2Seeded(db: AppDatabase): Promise<void> {
  const clinics = await db.queryAll<{ id: string }>('SELECT id FROM clinics');
  if (clinics.length === 0) return;

  const nowIso = new Date().toISOString();
  for (const clinic of clinics) {
    for (const tpl of DEFAULT_SPECIALTY_TEMPLATES) {
      const exists = await db.queryOne<{ id: string }>(
        'SELECT id FROM clinical_specialty_templates WHERE tenant_id = ? AND specialty_name = ?',
        [clinic.id, tpl.specialtyName]
      );
      if (!exists) {
        const id = `tpl-${clinic.id.replace(/^tenant-/, '')}-${tpl.specialtyName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        await db.execute(
          `INSERT INTO clinical_specialty_templates (
             id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, created_by, updated_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 'system', ?, ?)`,
          [id, clinic.id, tpl.specialtyName, tpl.title, tpl.description, JSON.stringify(tpl.fields), nowIso, nowIso]
        );
      }
    }
  }
  await ensureDefaultInsurancesSeeded(db);
}

export async function ensureDefaultInsurancesSeeded(db: AppDatabase | { queryAll: AppDatabase['queryAll']; queryOne: AppDatabase['queryOne']; execute: AppDatabase['execute'] }): Promise<void> {
  const clinics = await db.queryAll<{ id: string }>('SELECT id FROM clinics');
  if (clinics.length === 0) return;
  const nowIso = new Date().toISOString();
  for (const clinic of clinics) {
    const row = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM clinic_insurances WHERE tenant_id = ?',
      [clinic.id]
    );
    if (Number(row?.cnt ?? 0) === 0) {
      for (let i = 0; i < TOP_BRAZILIAN_INSURANCES.length; i++) {
        const plan = TOP_BRAZILIAN_INSURANCES[i];
        await db.execute(
          `INSERT INTO clinic_insurances (id, tenant_id, name, code, notes, active, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, 'system', ?, ?)`,
          [
            `ins-${clinic.id.replace(/^tenant-/, '')}-top-${i + 1}`,
            clinic.id,
            plan.name,
            plan.code,
            plan.notes,
            nowIso,
            nowIso,
          ]
        );
      }
    }
  }
}

export async function seedIfEmpty(db: AppDatabase): Promise<void> {
  const existing = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM clinics');
  if (Number(existing?.cnt ?? 0) > 0) {
    await ensurePart2Seeded(db);
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const defaultPasswordHash = hashPassword('Conecta@2026');

  const dayOffsetIso = (days: number, hourUtc: number, minute = 0) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + days);
    d.setUTCHours(hourUtc, minute, 0, 0);
    return d.toISOString();
  };

  const todayYmd = nowIso.slice(0, 10);
  const pastYmd = dayOffsetIso(-7, 12).slice(0, 10);
  const overdueYmd = dayOffsetIso(-5, 12).slice(0, 10);
  const futureYmd = dayOffsetIso(2, 12).slice(0, 10);

  await db.transaction(async (tx) => {
    const clinicSql = `
      INSERT INTO clinics (
        id, fantasy_name, corporate_name, cnpj, address, phone, email, primary_color, accent_color,
        timezone, business_hours_json, settings_json, subscription_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    await tx.execute(clinicSql, [
      'tenant-equilibrio',
      'Clínica Equilíbrio Saúde',
      'Equilíbrio Serviços Multiprofissionais em Saúde Ltda.',
      '12.345.678/0001-90',
      'Av. Paulista, 1420, Conj. 84 - Bela Vista, São Paulo - SP',
      '(11) 3284-9100',
      'contato@equilibriosaude.com.br',
      '#134E52',
      '#388D72',
      'America/Sao_Paulo',
      JSON.stringify(DEFAULT_WORK_SCHEDULE),
      JSON.stringify(DEFAULT_SETTINGS),
      SubscriptionStatus.ACTIVE,
      nowIso,
    ]);

    await tx.execute(clinicSql, [
      'tenant-viverbem',
      'Instituto Viver Bem',
      'Instituto Viver Bem Reabilitação e Psicologia S/S',
      '98.765.432/0001-10',
      'Rua Ceará, 880 - Funcionários, Belo Horizonte - MG',
      '(31) 3222-4500',
      'contato@institutoviverbem.com.br',
      '#134E52',
      '#388D72',
      'America/Sao_Paulo',
      JSON.stringify(DEFAULT_WORK_SCHEDULE),
      JSON.stringify(DEFAULT_SETTINGS),
      SubscriptionStatus.ACTIVE,
      nowIso,
    ]);

    const unitSql = 'INSERT INTO clinic_units (id, tenant_id, name, address, phone, active) VALUES (?, ?, ?, ?, ?, 1)';
    await tx.execute(unitSql, ['unit-eq-paulista', 'tenant-equilibrio', 'Unidade Paulista', 'Av. Paulista, 1420 - SP', '(11) 3284-9100']);
    await tx.execute(unitSql, ['unit-eq-pinheiros', 'tenant-equilibrio', 'Unidade Pinheiros', 'Rua dos Pinheiros, 610 - SP', '(11) 3031-2240']);
    await tx.execute(unitSql, ['unit-vb-centro', 'tenant-viverbem', 'Unidade Savassi', 'Rua Ceará, 880 - BH', '(31) 3222-4500']);

    const roomSql = 'INSERT INTO clinic_rooms (id, tenant_id, unit_id, name, resource, active) VALUES (?, ?, ?, ?, ?, 1)';
    await tx.execute(roomSql, ['room-eq-101', 'tenant-equilibrio', 'unit-eq-paulista', 'Consultório 01', 'Acolhimento e Psicoterapia']);
    await tx.execute(roomSql, ['room-eq-102', 'tenant-equilibrio', 'unit-eq-paulista', 'Consultório 02', 'Avaliação Clínica e Bioimpedância']);
    await tx.execute(roomSql, ['room-eq-201', 'tenant-equilibrio', 'unit-eq-pinheiros', 'Sala Fisio 01', 'Maca e Cinesioterapia']);
    await tx.execute(roomSql, ['room-vb-101', 'tenant-viverbem', 'unit-vb-centro', 'Consultório Savassi 01', 'Atendimento Multiprofissional']);

    const specSql = 'INSERT INTO specialties (id, tenant_id, name, council_type, active) VALUES (?, ?, ?, ?, 1)';
    const eqSpecs: Array<[string, string]> = [
      ['Psicologia', 'CRP'],
      ['Psiquiatria', 'CRM'],
      ['Medicina', 'CRM'],
      ['Nutrição', 'CRN'],
      ['Fisioterapia', 'CREFITO'],
      ['Enfermagem', 'COREN'],
      ['Fonoaudiologia', 'CRFa'],
      ['Terapia Ocupacional', 'COFFITO'],
    ];
    for (let i = 0; i < eqSpecs.length; i++) {
      await tx.execute(specSql, [`spec-eq-${i + 1}`, 'tenant-equilibrio', eqSpecs[i][0], eqSpecs[i][1]]);
    }
    await tx.execute(specSql, ['spec-vb-1', 'tenant-viverbem', 'Psicologia', 'CRP']);
    await tx.execute(specSql, ['spec-vb-2', 'tenant-viverbem', 'Fisioterapia', 'CREFITO']);

    const srvSql = 'INSERT INTO services (id, tenant_id, specialty_name, name, duration_minutes, price_cents, active) VALUES (?, ?, ?, ?, ?, ?, 1)';
    await tx.execute(srvSql, ['srv-eq-psico', 'tenant-equilibrio', 'Psicologia', 'Sessão de Psicoterapia Individual', 50, 22000]);
    await tx.execute(srvSql, ['srv-eq-psiq', 'tenant-equilibrio', 'Psiquiatria', 'Consulta Psiquiátrica', 50, 42000]);
    await tx.execute(srvSql, ['srv-eq-nutri', 'tenant-equilibrio', 'Nutrição', 'Avaliação Nutricional Completa', 60, 28000]);
    await tx.execute(srvSql, ['srv-eq-fisio', 'tenant-equilibrio', 'Fisioterapia', 'Sessão de Fisioterapia Motora', 50, 19000]);
    await tx.execute(srvSql, ['srv-vb-psico', 'tenant-viverbem', 'Psicologia', 'Atendimento Psicológico', 50, 20000]);

    const userSql = `
      INSERT INTO users (id, tenant_id, name, email, password_hash, phone, avatar_url, status, email_verified, mfa_enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `;
    const roleSql = 'INSERT INTO user_roles (id, user_id, tenant_id, role, granted_by, created_at) VALUES (?, ?, ?, ?, ?, ?)';

    await tx.execute(userSql, ['usr-platform-admin', null, 'Rafael Mendes', 'admin@conectaclin.com.br', defaultPasswordHash, '(11) 99900-1000', null, AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-pa', 'usr-platform-admin', null, UserRole.PLATFORM_ADMIN, 'system', nowIso]);

    await tx.execute(userSql, ['usr-eq-manager', 'tenant-equilibrio', 'Clara Vasconcelos', 'gestora@equilibrio.com.br', defaultPasswordHash, '(11) 99123-4000', '/src/assets/images/avatar_gestora_clara_1794509161764.jpg', AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-mgr', 'usr-eq-manager', 'tenant-equilibrio', UserRole.CLINIC_MANAGER, 'system', nowIso]);

    await tx.execute(userSql, ['usr-eq-reception', 'tenant-equilibrio', 'Beatriz Nogueira', 'recepcao@equilibrio.com.br', defaultPasswordHash, '(11) 98811-2200', null, AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-rec', 'usr-eq-reception', 'tenant-equilibrio', UserRole.RECEPTION, 'usr-eq-manager', nowIso]);

    await tx.execute(userSql, ['usr-eq-financial', 'tenant-equilibrio', 'Henrique Duarte', 'financeiro@equilibrio.com.br', defaultPasswordHash, '(11) 98745-3300', null, AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-fin', 'usr-eq-financial', 'tenant-equilibrio', UserRole.FINANCIAL, 'usr-eq-manager', nowIso]);

    await tx.execute(userSql, ['usr-eq-prof-mariana', 'tenant-equilibrio', 'Dra. Mariana Lima', 'mariana.lima@equilibrio.com.br', defaultPasswordHash, '(11) 99450-1122', '/src/assets/images/avatar_dra_mariana_1794509160263.jpg', AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-prof1', 'usr-eq-prof-mariana', 'tenant-equilibrio', UserRole.PROFESSIONAL, 'usr-eq-manager', nowIso]);

    await tx.execute(userSql, ['usr-eq-prof-renato', 'tenant-equilibrio', 'Dr. Renato Alves', 'renato.alves@equilibrio.com.br', defaultPasswordHash, '(11) 99320-8877', '/src/assets/images/avatar_dr_renato_1794509161302.jpg', AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-prof2', 'usr-eq-prof-renato', 'tenant-equilibrio', UserRole.PROFESSIONAL, 'usr-eq-manager', nowIso]);

    await tx.execute(userSql, ['usr-eq-pat-ana', 'tenant-equilibrio', 'Ana Carolina Silva', 'ana.silva@paciente.com.br', defaultPasswordHash, '(11) 99771-5544', '/src/assets/images/avatar_paciente_ana_1794509161303.jpg', AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-eq-pat1', 'usr-eq-pat-ana', 'tenant-equilibrio', UserRole.PATIENT, 'usr-eq-reception', nowIso]);

    await tx.execute(userSql, ['usr-vb-manager', 'tenant-viverbem', 'Eduardo Ferreira', 'gestor@viverbem.com.br', defaultPasswordHash, '(31) 99200-1100', null, AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-vb-mgr', 'usr-vb-manager', 'tenant-viverbem', UserRole.CLINIC_MANAGER, 'system', nowIso]);

    await tx.execute(userSql, ['usr-vb-prof', 'tenant-viverbem', 'Dra. Sofia Costa', 'sofia.costa@viverbem.com.br', defaultPasswordHash, '(31) 99444-3322', null, AccountStatus.ACTIVE, nowIso]);
    await tx.execute(roleSql, ['role-vb-prof', 'usr-vb-prof', 'tenant-viverbem', UserRole.PROFESSIONAL, 'usr-vb-manager', nowIso]);

    const profSql = `
      INSERT INTO professionals (
        id, tenant_id, user_id, full_name, specialty, council_type, council_number, council_uf,
        verification_status, verified_by_user_id, verified_at, verification_evidence,
        work_schedule_json, commission_rate_bps, unit_ids_json, avatar_url, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `;

    await tx.execute(profSql, [
      'prof-eq-mariana', 'tenant-equilibrio', 'usr-eq-prof-mariana', 'Dra. Mariana Lima', 'Psicologia',
      CouncilType.CRP, '06/123456', 'SP', CouncilVerificationStatus.VERIFIED, 'usr-eq-manager', nowIso,
      'Conferência manual realizada no portal CRP-SP em cadastro inicial (situação ativa).',
      JSON.stringify(DEFAULT_WORK_SCHEDULE), 6500, JSON.stringify(['unit-eq-paulista', 'unit-eq-pinheiros']),
      '/src/assets/images/avatar_dra_mariana_1794509160263.jpg',
    ]);

    await tx.execute(profSql, [
      'prof-eq-renato', 'tenant-equilibrio', 'usr-eq-prof-renato', 'Dr. Renato Alves', 'Psiquiatria',
      CouncilType.CRM, '145820', 'SP', CouncilVerificationStatus.VERIFIED, 'usr-eq-manager', nowIso,
      'Conferência manual realizada no portal CREMESP em cadastro inicial (CRM ativo).',
      JSON.stringify(DEFAULT_WORK_SCHEDULE), 7000, JSON.stringify(['unit-eq-paulista']),
      '/src/assets/images/avatar_dr_renato_1794509161302.jpg',
    ]);

    await tx.execute(profSql, [
      'prof-vb-sofia', 'tenant-viverbem', 'usr-vb-prof', 'Dra. Sofia Costa', 'Psicologia',
      CouncilType.CRP, '04/55812', 'MG', CouncilVerificationStatus.VERIFIED, 'usr-vb-manager', nowIso,
      'Conferência manual CRP-MG realizada pela gestão.',
      JSON.stringify(DEFAULT_WORK_SCHEDULE), 6000, JSON.stringify(['unit-vb-centro']), null,
    ]);

    const patSql = `
      INSERT INTO patients (
        id, tenant_id, user_id, full_name, social_name, birth_date, cpf_masked, cpf_hash,
        phone, email, address, emergency_contact, legal_guardian, contact_preference,
        communication_consent, insurance_info, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `;

    await tx.execute(patSql, [
      'pat-eq-ana', 'tenant-equilibrio', 'usr-eq-pat-ana', 'Ana Carolina Silva', null, '1995-04-18',
      '***.482.910-**', sha256('39148291088'), '(11) 99771-5544', 'ana.silva@paciente.com.br',
      'Rua Bela Cintra, 940 - Consolação, São Paulo - SP', 'Marcos Silva (irmão) · (11) 99812-0011',
      null, 'WHATSAPP', 'Particular', nowIso,
    ]);

    await tx.execute(patSql, [
      'pat-eq-lucas', 'tenant-equilibrio', null, 'Lucas Ribeiro Andrade', null, '1988-09-12',
      '***.710.234-**', sha256('41271023490'), '(11) 98234-9012', 'lucas.andrade@email.com',
      'Rua Oscar Freire, 1120 - Pinheiros, São Paulo - SP', 'Fernanda Andrade · (11) 98234-9000',
      null, 'EMAIL', 'SulAmérica Saúde', nowIso,
    ]);

    await tx.execute(patSql, [
      'pat-eq-juliana', 'tenant-equilibrio', null, 'Juliana Martins Costa', null, '2011-06-25',
      '***.903.112-**', sha256('52090311201'), '(11) 97654-1188', 'resp.juliana@email.com',
      'Alameda Santos, 500 - São Paulo - SP', 'Patrícia Martins (mãe) · (11) 97654-1188',
      'Patrícia Martins Costa', 'WHATSAPP', 'Particular', nowIso,
    ]);

    await tx.execute(patSql, [
      'pat-vb-carlos', 'tenant-viverbem', null, 'Carlos Eduardo Rocha', null, '1982-02-14',
      '***.331.440-**', sha256('10233144077'), '(31) 99111-2233', 'carlos.rocha@viverbem-pat.com',
      'Av. Afonso Pena, 2300 - BH', 'Lúcia Rocha · (31) 99111-2200',
      null, 'TELEFONE', 'Unimed BH', nowIso,
    ]);

    await tx.execute(userSql, ['usr-pending-pat', 'tenant-equilibrio', 'Gabriel Moreira Santos', 'gabriel.santos@email.com', defaultPasswordHash, '(11) 99555-7788', null, AccountStatus.PENDING_APPROVAL, nowIso]);
    await tx.execute(roleSql, ['role-pend-pat', 'usr-pending-pat', 'tenant-equilibrio', UserRole.PATIENT, 'self-register', nowIso]);

    await tx.execute(userSql, ['usr-pending-prof', 'tenant-equilibrio', 'Dra. Camila Torres', 'camila.torres@nutri.com.br', defaultPasswordHash, '(11) 99333-6611', null, AccountStatus.PENDING_APPROVAL, nowIso]);
    await tx.execute(roleSql, ['role-pend-prof', 'usr-pending-prof', 'tenant-equilibrio', UserRole.PROFESSIONAL, 'self-register', nowIso]);

    const regSql = `
      INSERT INTO self_registrations (
        id, tenant_id, user_id, user_type, full_name, email, phone, cpf_masked, birth_date,
        specialty, council_type, council_number, council_uf, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)
    `;
    await tx.execute(regSql, ['reg-pend-pat', 'tenant-equilibrio', 'usr-pending-pat', 'PATIENT', 'Gabriel Moreira Santos', 'gabriel.santos@email.com', '(11) 99555-7788', '***.612.890-**', '1991-11-03', null, null, null, null, nowIso]);
    await tx.execute(regSql, ['reg-pend-prof', 'tenant-equilibrio', 'usr-pending-prof', 'PROFESSIONAL', 'Dra. Camila Torres', 'camila.torres@nutri.com.br', '(11) 99333-6611', null, null, 'Nutrição', CouncilType.CRN, '34819', 'SP', nowIso]);

    const apptSql = `
      INSERT INTO appointments (
        id, tenant_id, unit_id, room_id, professional_id, patient_id, service_id,
        start_at_utc, end_at_utc, status, is_walk_in, check_in_at, queue_order, notes_admin, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `;

    await tx.execute(apptSql, ['appt-eq-1', 'tenant-equilibrio', 'unit-eq-paulista', 'room-eq-101', 'prof-eq-mariana', 'pat-eq-ana', 'srv-eq-psico', dayOffsetIso(2, 13, 0), dayOffsetIso(2, 13, 50), AppointmentStatus.CONFIRMED, null, null, 'Acompanhamento quinzenal confirmado.', 'usr-eq-reception', nowIso]);
    await tx.execute(apptSql, ['appt-eq-2', 'tenant-equilibrio', 'unit-eq-paulista', 'room-eq-101', 'prof-eq-mariana', 'pat-eq-lucas', 'srv-eq-psico', dayOffsetIso(0, 14, 0), dayOffsetIso(0, 14, 50), AppointmentStatus.CHECKED_IN, nowIso, 1, 'Paciente realizou check-in na recepção.', 'usr-eq-reception', nowIso]);
    await tx.execute(apptSql, ['appt-eq-3', 'tenant-equilibrio', 'unit-eq-paulista', 'room-eq-102', 'prof-eq-renato', 'pat-eq-juliana', 'srv-eq-psiq', dayOffsetIso(0, 16, 0), dayOffsetIso(0, 16, 50), AppointmentStatus.SCHEDULED, null, null, 'Acompanhada pela responsável legal Patrícia Martins.', 'usr-eq-reception', nowIso]);
    await tx.execute(apptSql, ['appt-eq-4', 'tenant-equilibrio', 'unit-eq-paulista', 'room-eq-101', 'prof-eq-mariana', 'pat-eq-ana', 'srv-eq-psico', dayOffsetIso(-7, 13, 0), dayOffsetIso(-7, 13, 50), AppointmentStatus.COMPLETED, dayOffsetIso(-7, 12, 50), 1, 'Atendimento realizado.', 'usr-eq-reception', nowIso]);
    await tx.execute(apptSql, ['appt-vb-1', 'tenant-viverbem', 'unit-vb-centro', 'room-vb-101', 'prof-vb-sofia', 'pat-vb-carlos', 'srv-vb-psico', dayOffsetIso(1, 14, 0), dayOffsetIso(1, 14, 50), AppointmentStatus.CONFIRMED, null, null, 'Atendimento Savassi.', 'usr-vb-manager', nowIso]);

    await tx.execute(
      `INSERT INTO waiting_list (id, tenant_id, unit_id, professional_id, patient_id, service_id, preferred_window, priority, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', ?)`,
      ['wait-eq-1', 'tenant-equilibrio', 'unit-eq-paulista', 'prof-eq-mariana', 'pat-eq-juliana', 'srv-eq-psico', 'Terças ou Quintas · Período da tarde', 'ALTA', nowIso]
    );

    const catSql = 'INSERT INTO financial_categories (id, tenant_id, name, type) VALUES (?, ?, ?, ?)';
    await tx.execute(catSql, ['cat-eq-cons', 'tenant-equilibrio', 'Consultas e Sessões', FinancialEntryType.RECEIVABLE]);
    await tx.execute(catSql, ['cat-eq-aluguel', 'tenant-equilibrio', 'Infraestrutura e Locação', FinancialEntryType.PAYABLE]);
    await tx.execute(catSql, ['cat-eq-insumos', 'tenant-equilibrio', 'Materiais e Sistemas', FinancialEntryType.PAYABLE]);

    const ccSql = 'INSERT INTO cost_centers (id, tenant_id, name) VALUES (?, ?, ?)';
    await tx.execute(ccSql, ['cc-eq-paulista', 'tenant-equilibrio', 'Unidade Paulista']);
    await tx.execute(ccSql, ['cc-eq-admin', 'tenant-equilibrio', 'Administrativo Geral']);

    const finSql = `
      INSERT INTO financial_entries (
        id, tenant_id, unit_id, type, status, description, gross_amount_cents, discount_cents, net_amount_cents,
        due_date, paid_at, payment_method, appointment_id, professional_id, patient_id, category_id, cost_center_id,
        confirmed_by, receipt_code, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    await tx.execute(finSql, ['fin-eq-1', 'tenant-equilibrio', 'unit-eq-paulista', FinancialEntryType.RECEIVABLE, FinancialEntryStatus.PAID, 'Sessão de Psicoterapia · Ana Carolina Silva', 22000, 0, 22000, pastYmd, dayOffsetIso(-7, 14, 0), 'PIX', 'appt-eq-4', 'prof-eq-mariana', 'pat-eq-ana', 'cat-eq-cons', 'cc-eq-paulista', 'usr-eq-financial', 'REC-2026-0001', nowIso]);
    await tx.execute(
      `INSERT INTO professional_repasses (
        id, tenant_id, professional_id, financial_entry_id, appointment_id,
        gross_cents, commission_bps, repasse_cents, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
      ['rep-eq-1', 'tenant-equilibrio', 'prof-eq-mariana', 'fin-eq-1', 'appt-eq-4', 22000, 6500, 14300, nowIso]
    );
    await tx.execute(finSql, ['fin-eq-2', 'tenant-equilibrio', 'unit-eq-paulista', FinancialEntryType.RECEIVABLE, FinancialEntryStatus.PLANNED, 'Sessão de Psicoterapia · Ana Carolina Silva', 22000, 0, 22000, futureYmd, null, null, 'appt-eq-1', 'prof-eq-mariana', 'pat-eq-ana', 'cat-eq-cons', 'cc-eq-paulista', null, null, nowIso]);
    await tx.execute(finSql, ['fin-eq-3', 'tenant-equilibrio', 'unit-eq-paulista', FinancialEntryType.RECEIVABLE, FinancialEntryStatus.ELIGIBLE, 'Consulta Psiquiátrica · Lucas Ribeiro Andrade', 42000, 0, 42000, overdueYmd, null, null, null, 'prof-eq-renato', 'pat-eq-lucas', 'cat-eq-cons', 'cc-eq-paulista', null, null, nowIso]);
    await tx.execute(finSql, ['fin-eq-4', 'tenant-equilibrio', 'unit-eq-paulista', FinancialEntryType.PAYABLE, FinancialEntryStatus.ELIGIBLE, 'Condomínio e Locação Conj. 84 - Paulista', 480000, 0, 480000, todayYmd, null, null, null, null, null, 'cat-eq-aluguel', 'cc-eq-admin', null, null, nowIso]);

    const docSql = `
      INSERT INTO documents (
        id, tenant_id, patient_id, uploaded_by_user_id, title, category, storage_key, mime_type,
        size_bytes, released_to_patient, released_by_user_id, released_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await tx.execute(docSql, ['doc-eq-released', 'tenant-equilibrio', 'pat-eq-ana', 'usr-eq-prof-mariana', 'Declaração de Comparecimento - Sessão Semanal', 'DECLARACAO', 'seed/declaracao-ana.txt', 'text/plain', 420, 1, 'usr-eq-prof-mariana', nowIso, nowIso]);
    await tx.execute(docSql, ['doc-eq-private', 'tenant-equilibrio', 'pat-eq-ana', 'usr-eq-prof-mariana', 'Rascunho Técnico Interno (Não Liberado)', 'LAUDO_RASCUNHO', 'seed/rascunho-interno.txt', 'text/plain', 680, 0, null, null, nowIso]);

    await tx.execute(
      `INSERT INTO notifications (id, tenant_id, user_id, type, title, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['notif-mgr-1', 'tenant-equilibrio', 'usr-eq-manager', 'REGISTRATION_PENDING', 'Novos cadastros aguardando aprovação', 'Há 1 profissional (Dra. Camila Torres - CRN/SP 34819) e 1 paciente aguardando conferência.', nowIso]
    );

    await tx.execute(
      `INSERT INTO audit_logs (id, tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, outcome, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ALLOWED', ?, ?)`,
      ['audit-seed-1', 'tenant-equilibrio', 'usr-eq-manager', UserRole.CLINIC_MANAGER, 'CLINIC_INITIALIZED', 'CLINIC', 'tenant-equilibrio', JSON.stringify({ message: 'Ambiente multiempresa inicializado com isolamento por tenant.' }), nowIso]
    );

    for (const clinicId of ['tenant-equilibrio', 'tenant-viverbem']) {
      for (const tpl of DEFAULT_SPECIALTY_TEMPLATES) {
        const tplId = `tpl-${clinicId.replace(/^tenant-/, '')}-${tpl.specialtyName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        await tx.execute(
          `INSERT INTO clinical_specialty_templates (
             id, tenant_id, specialty_name, title, description, fields_json, is_system_default, active, created_by, updated_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 'system', ?, ?)`,
          [tplId, clinicId, tpl.specialtyName, tpl.title, tpl.description, JSON.stringify(tpl.fields), nowIso, nowIso]
        );
      }
    }

    const recordCreatedAt = dayOffsetIso(-7, 13, 45);
    const seedSpecData = {
      sessionType: 'Individual Presencial',
      emotionalState: 'Humor levemente ansioso, discurso coerente e colaborativo.',
      psychosocialContext: 'Sobrecarga profissional recente; boa rede de apoio familiar.',
      therapeuticInterventions: 'Escuta ativa, psicoeducação e reestruturação cognitiva.',
      clinicalGoals: 'Manter diário de gatilhos ansiosos e técnicas de respiração diafragmática.',
    };
    await tx.execute(
      `INSERT INTO clinical_records (
         id, tenant_id, patient_id, appointment_id, professional_id, specialty_name, template_id, status,
         chief_complaint, anamnesis, assessment, clinical_evolution, conduct_plan, specialty_data_json,
         version, finalized_at, finalized_by_user_id, last_autosaved_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      [
        'rec-eq-seed-1',
        'tenant-equilibrio',
        'pat-eq-ana',
        'appt-eq-4',
        'prof-eq-mariana',
        'Psicologia',
        'tpl-equilibrio-psicologia',
        ClinicalRecordStatus.FINALIZED,
        'Sobrecarga laboral e episódios de ansiedade vespertina.',
        'Paciente relata dificuldade para desacelerar após expediente e sono fragmentado nas últimas duas semanas.',
        'Sem sinais de risco agudo. Vínculo terapêutico preservado e boa capacidade de insight.',
        'Sessão produtiva com identificação de gatilhos cognitivos relacionados a prazos no trabalho.',
        'Continuidade de acompanhamento quinzenal e prática de higiene do sono.',
        JSON.stringify(seedSpecData),
        recordCreatedAt,
        'usr-eq-prof-mariana',
        recordCreatedAt,
        dayOffsetIso(-7, 13, 5),
        recordCreatedAt,
      ]
    );
    await tx.execute(
      `INSERT INTO clinical_record_versions (
         id, tenant_id, clinical_record_id, version, change_type, snapshot_json,
         changed_by_user_id, changed_by_name, changed_by_role, change_summary, created_at
       ) VALUES (?, ?, ?, 1, 'FINALIZED', ?, ?, ?, ?, ?, ?)`,
      [
        'ver-eq-seed-1',
        'tenant-equilibrio',
        'rec-eq-seed-1',
        JSON.stringify({
          status: ClinicalRecordStatus.FINALIZED,
          chiefComplaint: 'Sobrecarga laboral e episódios de ansiedade vespertina.',
          clinicalEvolution: 'Sessão produtiva com identificação de gatilhos cognitivos relacionados a prazos no trabalho.',
          specialtyData: seedSpecData,
        }),
        'usr-eq-prof-mariana',
        'Dra. Mariana Lima',
        UserRole.PROFESSIONAL,
        'Registro clínico finalizado após atendimento.',
        recordCreatedAt,
      ]
    );

    await ensureStandardDocumentTemplatesForTenant(tx, 'tenant-equilibrio');
    await ensureStandardDocumentTemplatesForTenant(tx, 'tenant-viverbem');
    await ensureDefaultInsurancesSeeded(tx);
  });
}
