import React, { useEffect, useState } from 'react';
import { Building2, Plus, ShieldAlert, Users } from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateBR, SubscriptionStatus } from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator, TableSkeleton } from '@conectaclin/ui';
import { ImageUploadField } from '../components/ImageUploadField.tsx';

interface ClinicRow {
  id: string;
  fantasyName: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  timezone: string;
  subscriptionStatus: string;
  createdAt: string;
  usersCount: number;
  professionalsCount: number;
  unitsCount: number;
}

export function PlatformAdminView({ onToast }: { onToast: (msg: string, type?: 'success' | 'error') => void }) {
  const [clinics, setClinics] = useState<ClinicRow[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [form, setForm] = useState({
    fantasyName: '',
    corporateName: '',
    cnpj: '',
    address: '',
    phone: '',
    email: '',
    slogan: '',
    logoUrl: null as string | null,
    timezone: 'America/Sao_Paulo',
    subscriptionStatus: SubscriptionStatus.TRIAL,
    managerName: '',
    managerEmail: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [cRes, dRes] = await Promise.all([
        api.get<{ clinics: ClinicRow[] }>('/api/v1/platform/clinics'),
        api.get<{ metrics: Record<string, number> }>('/api/v1/dashboard'),
      ]);
      setClinics(cRes.clinics);
      setMetrics(dRes.metrics);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar clínicas.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/platform/clinics', form);
      onToast('Clínica criada com isolamento dedicado.');
      setCreateOpen(false);
      setForm({
        fantasyName: '',
        corporateName: '',
        cnpj: '',
        address: '',
        phone: '',
        email: '',
        slogan: '',
        logoUrl: null,
        timezone: 'America/Sao_Paulo',
        subscriptionStatus: SubscriptionStatus.TRIAL,
        managerName: '',
        managerEmail: '',
      });
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar clínica.', 'error');
    }
  };

  const handleSubscriptionChange = async (clinicId: string, subscriptionStatus: string) => {
    try {
      await api.patch(`/api/v1/platform/clinics/${clinicId}/subscription`, { subscriptionStatus });
      onToast('Status da assinatura atualizado.');
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar assinatura.', 'error');
    }
  };

  const filtered = clinics.filter(
    (c) =>
      c.fantasyName.toLowerCase().includes(search.toLowerCase()) ||
      c.cnpj.includes(search) ||
      c.email.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Privacy boundary banner */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div className="text-xs text-[#26332E]">
          <p className="font-semibold">Governança SaaS com Isolamento de Prontuários</p>
          <p className="text-[#68756F]">
            O administrador da plataforma gerencia clínicas e assinaturas, mas não possui acesso a dados de pacientes ou registros clínicos.
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Clínicas cadastradas', value: metrics.totalClinics ?? 0, icon: Building2 },
          { label: 'Assinaturas ativas', value: metrics.activeClinics ?? 0, icon: Building2 },
          { label: 'Em período trial', value: metrics.trialClinics ?? 0, icon: Building2 },
          { label: 'Usuários na plataforma', value: metrics.totalUsers ?? 0, icon: Users },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-2xl border border-[#E3EAE6] p-5">
            <p className="text-xs text-[#68756F]">{kpi.label}</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Clinics Table */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-[#E3EAE6]">
          <div>
            <h2 className="text-base font-semibold text-[#26332E]">Clínicas Multiempresa (Tenants)</h2>
            <p className="text-xs text-[#68756F]">Cada clínica opera com isolamento lógico garantido no backend.</p>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por nome ou CNPJ..."
              className="px-3.5 py-2 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl focus:outline-none focus:border-[#388D72]"
            />
            <Button onClick={() => setCreateOpen(true)} size="sm">
              <Plus className="w-4 h-4" />
              <span>Nova clínica</span>
            </Button>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Building2 className="w-5 h-5" />}
              title="Nenhuma clínica encontrada"
              description="Cadastre uma nova clínica para iniciar um ambiente isolado."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                  <th className="py-3 px-5">Clínica</th>
                  <th className="py-3 px-4">CNPJ</th>
                  <th className="py-3 px-4">Estrutura</th>
                  <th className="py-3 px-4">Cadastro</th>
                  <th className="py-3 px-4">Assinatura SaaS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-sm">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAF9] transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#26332E]">{c.fantasyName}</p>
                      <p className="text-xs text-[#68756F]">
                        {c.corporateName} · {c.email}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#26332E] tabular-nums">{c.cnpj}</td>
                    <td className="py-3.5 px-4 text-xs text-[#68756F] tabular-nums">
                      {c.unitsCount} unidades · {c.professionalsCount} prof. · {c.usersCount} usuários
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#68756F] tabular-nums">
                      {formatDateBR(c.createdAt)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <StatusIndicator
                          tone={
                            c.subscriptionStatus === 'ACTIVE'
                              ? 'success'
                              : c.subscriptionStatus === 'TRIAL'
                              ? 'warning'
                              : 'error'
                          }
                          label={c.subscriptionStatus}
                        />
                        <select
                          aria-label={`Alterar assinatura de ${c.fantasyName}`}
                          value={c.subscriptionStatus}
                          onChange={(e) => handleSubscriptionChange(c.id, e.target.value)}
                          className="text-xs border border-[#DCE5E0] rounded-lg px-2 py-1 bg-white"
                        >
                          {Object.values(SubscriptionStatus).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Clinic Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Nova Clínica"
        subtitle="Cria um novo tenant com unidade matriz e gestor inicial."
        maxWidth="lg"
      >
        <form onSubmit={handleCreateClinic} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Nome fantasia" required>
              <input
                type="text"
                required
                value={form.fantasyName}
                onChange={(e) => setForm({ ...form, fantasyName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Razão social" required>
              <input
                type="text"
                required
                value={form.corporateName}
                onChange={(e) => setForm({ ...form, corporateName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="CNPJ" required>
              <input
                type="text"
                required
                value={form.cnpj}
                onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                className={`${inputClassName} font-mono`}
                placeholder="00.000.000/0001-00"
              />
            </FormField>
            <FormField label="Telefone" required>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="E-mail institucional" required>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <FormField label="Endereço completo" required>
            <input
              type="text"
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputClassName}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <ImageUploadField
              label="Logo da Clínica"
              value={form.logoUrl}
              onChange={(next) => setForm({ ...form, logoUrl: next })}
              hint="Opcional · PNG, JPG ou WEBP"
            />
            <FormField label="Slogan da Clínica" hint="Exibido quando sem logo">
              <input
                type="text"
                value={form.slogan}
                onChange={(e) => setForm({ ...form, slogan: e.target.value })}
                className={inputClassName}
                placeholder="Ex: Cuidando da sua saúde integral"
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EEF3F0]">
            <FormField label="Nome do Gestor Inicial" hint="Opcional · senha inicial Conecta@2026">
              <input
                type="text"
                value={form.managerName}
                onChange={(e) => setForm({ ...form, managerName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="E-mail do Gestor Inicial">
              <input
                type="email"
                value={form.managerEmail}
                onChange={(e) => setForm({ ...form, managerEmail: e.target.value })}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Criar clínica</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
