import React, { useEffect, useState } from 'react';
import { FileText, GitMerge, History, Plus, Search, Users } from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateBR, formatTimeBR, UserRole } from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, TableSkeleton } from '@conectaclin/ui';

interface PatientRow {
  id: string;
  fullName: string;
  socialName: string | null;
  birthDate: string;
  cpfMasked: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  emergencyContact: string | null;
  legalGuardian: string | null;
  contactPreference: string;
  communicationConsent: boolean;
  insuranceInfo: string | null;
}

export function PatientsView({
  activeRole,
  onOpenPatientChart,
  onToast,
}: {
  activeRole: UserRole;
  onOpenPatientChart?: (patientId: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [insurances, setInsurances] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Create patient
  const [createOpen, setCreateOpen] = useState(false);
  const [dupMatches, setDupMatches] = useState<Array<{ id: string; fullName: string; phone: string }>>([]);
  const [form, setForm] = useState({
    fullName: '',
    socialName: '',
    birthDate: '',
    cpf: '',
    phone: '',
    email: '',
    address: '',
    emergencyContact: '',
    legalGuardian: '',
    contactPreference: 'WHATSAPP',
    communicationConsent: true,
    insuranceInfo: 'Particular',
  });

  // Merge modal
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeForm, setMergeForm] = useState({ primaryPatientId: '', duplicatePatientId: '', reason: '' });

  // Admin History modal
  const [historyData, setHistoryData] = useState<{
    patient: { fullName: string };
    appointments: Array<{ id: string; startAtUtc: string; status: string; professionalName: string; serviceName: string; unitName: string }>;
  } | null>(null);

  const canWrite = [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(activeRole as never);

  const loadPatients = async (q = search) => {
    setLoading(true);
    try {
      const res = await api.get<{ patients: PatientRow[] }>(`/api/v1/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      setPatients(res.patients);
      if (res.patients.length >= 2 && !mergeForm.primaryPatientId) {
        setMergeForm((m) => ({
          ...m,
          primaryPatientId: res.patients[0].id,
          duplicatePatientId: res.patients[1].id,
        }));
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao listar pacientes.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPatients('');
    api
      .get<{ insurances: Array<{ id: string; name: string }> }>('/api/v1/financial/insurances?activeOnly=true')
      .then((res) => setInsurances(res.insurances || []))
      .catch(() => {});
  }, []);

  const checkDuplicates = async (nameVal: string, phoneVal: string, cpfVal: string) => {
    if (nameVal.length < 4 && phoneVal.length < 8 && cpfVal.length < 11) {
      setDupMatches([]);
      return;
    }
    try {
      const res = await api.get<{ duplicates: typeof dupMatches }>(
        `/api/v1/patients/duplicates?fullName=${encodeURIComponent(nameVal)}&phone=${encodeURIComponent(phoneVal)}&cpf=${encodeURIComponent(cpfVal)}`
      );
      setDupMatches(res.duplicates);
    } catch {
      // ignore
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/patients', form);
      onToast('Paciente cadastrado com sucesso.');
      setCreateOpen(false);
      setDupMatches([]);
      setForm({
        fullName: '',
        socialName: '',
        birthDate: '',
        cpf: '',
        phone: '',
        email: '',
        address: '',
        emergencyContact: '',
        legalGuardian: '',
        contactPreference: 'WHATSAPP',
        communicationConsent: true,
        insuranceInfo: 'Particular',
      });
      loadPatients();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao cadastrar paciente.', 'error');
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/patients/merge', mergeForm);
      onToast('Cadastros duplicados mesclados com integridade.');
      setMergeOpen(false);
      loadPatients();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao mesclar cadastros.', 'error');
    }
  };

  const handleOpenHistory = async (patientId: string) => {
    try {
      const res = await api.get<typeof historyData>(`/api/v1/patients/${patientId}/admin-history`);
      setHistoryData(res);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar histórico.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#68756F] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              loadPatients(e.target.value);
            }}
            placeholder="Buscar paciente por nome, telefone ou e-mail..."
            className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-[#E3EAE6] rounded-xl focus:outline-none focus:border-[#388D72]"
          />
        </div>
        {canWrite && (
          <div className="flex items-center gap-2">
            {patients.length >= 2 && (
              <Button size="sm" variant="secondary" onClick={() => setMergeOpen(true)}>
                <GitMerge className="w-4 h-4" />
                <span>Mesclar duplicados</span>
              </Button>
            )}
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Novo paciente</span>
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : patients.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Nenhum paciente encontrado"
          description="Cadastre pacientes mantendo dados cadastrais separados de registros clínicos."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                  <th className="py-3 px-5">Paciente</th>
                  <th className="py-3 px-4">Nascimento / CPF</th>
                  <th className="py-3 px-4">Contato</th>
                  <th className="py-3 px-4">Convênio / Emergência</th>
                  <th className="py-3 px-5 text-right">Histórico Adm.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-sm">
                {patients.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#26332E]">{p.socialName || p.fullName}</p>
                      {p.socialName && <p className="text-xs text-[#68756F]">Registro civil: {p.fullName}</p>}
                      {p.legalGuardian && <p className="text-xs text-[#68756F]">Resp. legal: {p.legalGuardian}</p>}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-[#68756F] tabular-nums">
                      <p>{formatDateBR(p.birthDate)}</p>
                      <p>{p.cpfMasked || 'CPF não informado'}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#26332E]">
                      <p>{p.phone} · {p.contactPreference}</p>
                      <p className="text-[#68756F]">{p.email || 'Sem e-mail'}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#68756F]">
                      <p>{p.insuranceInfo || 'Particular'}</p>
                      {p.emergencyContact && <p className="truncate max-w-[220px]">Emerg.: {p.emergencyContact}</p>}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {activeRole === UserRole.PROFESSIONAL && onOpenPatientChart && (
                          <Button size="sm" onClick={() => onOpenPatientChart(p.id)}>
                            <FileText className="w-3.5 h-3.5" />
                            <span>Prontuário</span>
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => handleOpenHistory(p.id)}>
                          <History className="w-3.5 h-3.5" />
                          <span>Atendimentos</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Patient Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Paciente"
        subtitle="Dados cadastrais separados do prontuário clínico, com verificação de duplicidade."
        maxWidth="lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {dupMatches.length > 0 && (
            <div className="p-3 rounded-xl bg-[#FFF8EB] border border-[#F0D9AC] text-xs text-[#7A5311]">
              <strong>Atenção · possíveis cadastros semelhantes:</strong>{' '}
              {dupMatches.map((d) => `${d.fullName} (${d.phone})`).join(', ')}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Nome completo" required>
              <input
                required
                value={form.fullName}
                onChange={(e) => {
                  setForm({ ...form, fullName: e.target.value });
                  checkDuplicates(e.target.value, form.phone, form.cpf);
                }}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Nome social (quando aplicável)">
              <input value={form.socialName} onChange={(e) => setForm({ ...form, socialName: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Data de nascimento" required>
              <input type="date" required value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="CPF (quando necessário)">
              <input
                value={form.cpf}
                onChange={(e) => {
                  setForm({ ...form, cpf: e.target.value });
                  checkDuplicates(form.fullName, form.phone, e.target.value);
                }}
                className={`${inputClassName} font-mono`}
                placeholder="000.000.000-00"
              />
            </FormField>
            <FormField label="Telefone / WhatsApp" required>
              <input
                required
                value={form.phone}
                onChange={(e) => {
                  setForm({ ...form, phone: e.target.value });
                  checkDuplicates(form.fullName, e.target.value, form.cpf);
                }}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="E-mail">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="Preferência de contato">
              <select value={form.contactPreference} onChange={(e) => setForm({ ...form, contactPreference: e.target.value })} className={inputClassName}>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="TELEFONE">Telefone</option>
                <option value="EMAIL">E-mail</option>
                <option value="SMS">SMS</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Contato de emergência">
              <input value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="Responsável legal">
              <input value={form.legalGuardian} onChange={(e) => setForm({ ...form, legalGuardian: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Convênio / Pagamento">
              <select
                value={form.insuranceInfo || 'Particular'}
                onChange={(e) => setForm({ ...form, insuranceInfo: e.target.value })}
                className={inputClassName}
              >
                <option value="Particular">Particular</option>
                {insurances.map((ins) => (
                  <option key={ins.id} value={ins.name}>
                    {ins.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Endereço">
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
            <input type="checkbox" checked={form.communicationConsent} onChange={(e) => setForm({ ...form, communicationConsent: e.target.checked })} />
            <span>Paciente autoriza comunicações administrativas e lembretes de consulta</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button type="submit">Salvar paciente</Button>
          </div>
        </form>
      </Modal>

      {/* Merge Patients Modal */}
      <Modal
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        title="Mesclar Cadastros Duplicados"
        subtitle="Transfere agendamentos, financeiro e documentos para o cadastro principal e registra auditoria."
        maxWidth="md"
      >
        <form onSubmit={handleMerge} className="space-y-4">
          <FormField label="Cadastro Principal (será mantido)" required>
            <select value={mergeForm.primaryPatientId} onChange={(e) => setMergeForm({ ...mergeForm, primaryPatientId: e.target.value })} className={inputClassName}>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.phone})</option>)}
            </select>
          </FormField>
          <FormField label="Cadastro Duplicado (será unificado e arquivado)" required>
            <select value={mergeForm.duplicatePatientId} onChange={(e) => setMergeForm({ ...mergeForm, duplicatePatientId: e.target.value })} className={inputClassName}>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.phone})</option>)}
            </select>
          </FormField>
          <FormField label="Motivo da mesclagem" required>
            <input required minLength={5} value={mergeForm.reason} onChange={(e) => setMergeForm({ ...mergeForm, reason: e.target.value })} className={inputClassName} placeholder="Ex: Cadastro duplicado com mesmo CPF/telefone" />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMergeOpen(false)}>Cancelar</Button>
            <Button type="submit" variant="danger">Executar mesclagem</Button>
          </div>
        </form>
      </Modal>

      {/* Admin History Modal */}
      <Modal
        open={Boolean(historyData)}
        onClose={() => setHistoryData(null)}
        title={`Histórico Administrativo · ${historyData?.patient.fullName || ''}`}
        subtitle="Somente datas, serviços e comparecimentos — conteúdo clínico é isolado."
        maxWidth="md"
      >
        <div className="divide-y divide-[#EEF3F0]">
          {historyData?.appointments.length === 0 ? (
            <p className="text-xs text-[#68756F] py-4">Nenhum atendimento registrado.</p>
          ) : (
            historyData?.appointments.map((a) => (
              <div key={a.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#26332E]">{a.serviceName}</p>
                  <p className="text-[#68756F]">{a.professionalName} · {a.unitName}</p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <p>{formatDateBR(a.startAtUtc)} {formatTimeBR(a.startAtUtc)}</p>
                  <p className="text-[#68756F]">{a.status}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
