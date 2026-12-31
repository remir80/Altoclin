import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  FinancialEntryStatus,
  FinancialEntryType,
  formatCurrencyBRL,
  formatDateBR,
  TOP_BRAZILIAN_INSURANCES,
  UserRole,
} from '@conectaclin/shared';
import { Button, ConfirmDialog, EmptyState, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

interface FinancialEntry {
  id: string;
  unitName: string | null;
  type: 'RECEIVABLE' | 'PAYABLE';
  status: string;
  description: string;
  grossAmountCents: number;
  discountCents: number;
  netAmountCents: number;
  dueDate: string;
  paidAt: string | null;
  paymentMethod: string | null;
  installmentsCount: number;
  installmentIndex: number;
  professionalName: string | null;
  patientName: string | null;
  receiptCode: string | null;
  refundReason: string | null;
}

interface RepasseItem {
  id: string;
  professionalName: string;
  specialty: string;
  entryDescription: string;
  grossCents: number;
  commissionBps: number;
  repasseCents: number;
  status: string;
  paidAt: string | null;
}

interface InsuranceItem {
  id: string;
  name: string;
  code: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export function FinancialView({
  activeRole,
  section = 'overview',
  onToast,
}: {
  activeRole: UserRole;
  section?: 'overview' | 'services' | 'insurances';
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<'entries' | 'repasses' | 'categories'>('entries');
  const [entries, setEntries] = useState<FinancialEntry[]>([]);
  const [summary, setSummary] = useState({
    paidReceivablesCents: 0,
    openReceivablesCents: 0,
    overdueReceivablesCents: 0,
    paidPayablesCents: 0,
    openPayablesCents: 0,
    netCashflowCents: 0,
  });
  const [repasses, setRepasses] = useState<RepasseItem[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; type: string }>>([]);
  const [costCenters, setCostCenters] = useState<Array<{ id: string; name: string }>>([]);
  const [integrations, setIntegrations] = useState<Record<string, { configured: boolean; message: string }>>({});

  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create Entry Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [entryForm, setEntryForm] = useState({
    type: FinancialEntryType.RECEIVABLE as 'RECEIVABLE' | 'PAYABLE',
    description: '',
    amountReais: '220.00',
    discountReais: '0.00',
    dueDate: new Date().toISOString().slice(0, 10),
    installmentsCount: 1,
    categoryId: '',
    costCenterId: '',
  });

  // Confirm Payment Modal
  const [payTarget, setPayTarget] = useState<FinancialEntry | null>(null);
  const [payForm, setPayForm] = useState({
    paymentMethod: 'PIX',
    discountReais: '0.00',
    installmentsCount: 1,
  });

  // Refund Confirm Modal
  const [refundTarget, setRefundTarget] = useState<FinancialEntry | null>(null);
  const [refundReason, setRefundReason] = useState('');

  // Services & values (Serviços e Valores sub-menu)
  const [specialties, setSpecialties] = useState<Array<{ id: string; name: string }>>([]);
  const [services, setServices] = useState<
    Array<{ id: string; specialtyName: string; name: string; durationMinutes: number; priceCents: number }>
  >([]);
  const [newServiceOpen, setNewServiceOpen] = useState(false);
  const [serviceForm, setServiceForm] = useState({
    specialtyName: 'Psicologia',
    name: '',
    durationMinutes: 50,
    priceReais: '220.00',
  });

  // Insurances (Convênios sub-menu)
  const [insurances, setInsurances] = useState<InsuranceItem[]>([]);
  const [insuranceLoading, setInsuranceLoading] = useState(false);
  const [insuranceModalOpen, setInsuranceModalOpen] = useState(false);
  const [editingInsurance, setEditingInsurance] = useState<InsuranceItem | null>(null);
  const [insuranceForm, setInsuranceForm] = useState({
    name: '',
    code: '',
    notes: '',
    active: true,
  });
  const [deleteInsuranceTarget, setDeleteInsuranceTarget] = useState<InsuranceItem | null>(null);

  const canWrite = activeRole === UserRole.FINANCIAL;
  const canManageServices = activeRole === UserRole.CLINIC_MANAGER;
  const canManageInsurances =
    activeRole === UserRole.CLINIC_MANAGER || activeRole === UserRole.RECEPTION;

  const loadInsurances = async () => {
    setInsuranceLoading(true);
    try {
      const res = await api.get<{ insurances: InsuranceItem[] }>('/api/v1/financial/insurances');
      setInsurances(res.insurances || []);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar convênios.', 'error');
    } finally {
      setInsuranceLoading(false);
    }
  };

  const loadServices = async () => {
    try {
      const ovRes = await api.get<{
        specialties: typeof specialties;
        services: typeof services;
      }>('/api/v1/clinic/overview');
      setSpecialties(ovRes.specialties || []);
      setServices(ovRes.services || []);
      if (ovRes.specialties?.[0]?.name) {
        setServiceForm((prev) =>
          ovRes.specialties.some((sp) => sp.name === prev.specialtyName)
            ? prev
            : { ...prev, specialtyName: ovRes.specialties[0].name }
        );
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar serviços e valores.', 'error');
    }
  };

  const loadAll = async () => {
    try {
      if (section === 'insurances') {
        await loadInsurances();
        return;
      }
      if (section === 'services') {
        await loadServices();
        return;
      }
      const qs = new URLSearchParams();
      if (typeFilter) qs.set('type', typeFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [eRes, rRes, mRes] = await Promise.all([
        api.get<{ entries: FinancialEntry[]; summary: typeof summary }>(`/api/v1/financial/entries?${qs.toString()}`),
        api.get<{ repasses: RepasseItem[] }>('/api/v1/financial/repasses'),
        api.get<{
          categories: typeof categories;
          costCenters: typeof costCenters;
          integrations: typeof integrations;
        }>('/api/v1/financial/metadata'),
      ]);
      setEntries(eRes.entries);
      setSummary(eRes.summary);
      setRepasses(rRes.repasses);
      setCategories(mRes.categories);
      setCostCenters(mRes.costCenters);
      setIntegrations(mRes.integrations);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar módulo financeiro.', 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [typeFilter, statusFilter, section]);

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const grossAmountCents = Math.round(Number(entryForm.amountReais.replace(',', '.')) * 100);
      const discountCents = Math.round(Number(entryForm.discountReais.replace(',', '.')) * 100);
      await api.post('/api/v1/financial/entries', {
        type: entryForm.type,
        description: entryForm.description,
        grossAmountCents,
        discountCents,
        dueDate: entryForm.dueDate,
        installmentsCount: Number(entryForm.installmentsCount),
        categoryId: entryForm.categoryId || null,
        costCenterId: entryForm.costCenterId || null,
      });
      onToast('Lançamento financeiro registrado.');
      setCreateOpen(false);
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao registrar lançamento.', 'error');
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      const discountCents = Math.round(Number(payForm.discountReais.replace(',', '.')) * 100);
      const res = await api.post<{ receiptCode: string }>(
        `/api/v1/financial/entries/${payTarget.id}/confirm-payment`,
        {
          paymentMethod: payForm.paymentMethod,
          discountCents,
          installmentsCount: Number(payForm.installmentsCount),
        }
      );
      onToast(`Pagamento confirmado! Recibo: ${res.receiptCode}`);
      setPayTarget(null);
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.', 'error');
    }
  };

  const handleRefund = async () => {
    if (!refundTarget) return;
    try {
      await api.post(`/api/v1/financial/entries/${refundTarget.id}/refund`, { reason: refundReason });
      onToast('Estorno registrado com trilha de auditoria.');
      setRefundTarget(null);
      setRefundReason('');
      loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao estornar lançamento.', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await api.get<string>('/api/v1/financial/export/csv');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'relatorio-financeiro-conectaclin.csv';
      a.click();
      URL.revokeObjectURL(url);
      onToast('Relatório CSV exportado (somente dados financeiros, sem prontuários).');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao exportar CSV.', 'error');
    }
  };

  if (section === 'insurances') {
    const openCreateInsurance = () => {
      setEditingInsurance(null);
      setInsuranceForm({ name: '', code: '', notes: '', active: true });
      setInsuranceModalOpen(true);
    };

    const openEditInsurance = (ins: InsuranceItem) => {
      setEditingInsurance(ins);
      setInsuranceForm({
        name: ins.name,
        code: ins.code || '',
        notes: ins.notes || '',
        active: ins.active,
      });
      setInsuranceModalOpen(true);
    };

    const handleSaveInsurance = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        const payload = {
          name: insuranceForm.name.trim(),
          code: insuranceForm.code.trim() || null,
          notes: insuranceForm.notes.trim() || null,
          active: insuranceForm.active,
        };
        if (editingInsurance) {
          await api.patch(`/api/v1/financial/insurances/${editingInsurance.id}`, payload);
          onToast('Convênio atualizado com sucesso.');
        } else {
          await api.post('/api/v1/financial/insurances', payload);
          onToast('Convênio cadastrado com sucesso.');
        }
        setInsuranceModalOpen(false);
        setEditingInsurance(null);
        await loadInsurances();
      } catch (err: unknown) {
        onToast(err instanceof Error ? err.message : 'Erro ao salvar convênio.', 'error');
      }
    };

    const handleDeleteInsurance = async () => {
      if (!deleteInsuranceTarget) return;
      try {
        await api.delete(`/api/v1/financial/insurances/${deleteInsuranceTarget.id}`);
        onToast('Convênio excluído com sucesso.');
        setDeleteInsuranceTarget(null);
        await loadInsurances();
      } catch (err: unknown) {
        onToast(err instanceof Error ? err.message : 'Erro ao excluir convênio.', 'error');
      }
    };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EEF3F0]">
            <div>
              <h2 className="text-base font-semibold text-[#26332E]">Convênios Aceitos</h2>
              <p className="text-xs text-[#68756F]">
                Os convênios ativos ficam disponíveis automaticamente no cadastro e no autocadastro de pacientes.
              </p>
            </div>
            {canManageInsurances && (
              <Button size="sm" onClick={openCreateInsurance}>
                <Plus className="w-4 h-4" />
                <span>Novo convênio</span>
              </Button>
            )}
          </div>

          {canManageInsurances && (() => {
            const existingNames = new Set(insurances.map((i) => i.name.trim().toLowerCase()));
            const missingTop = TOP_BRAZILIAN_INSURANCES.filter(
              (p) => !existingNames.has(p.name.trim().toLowerCase())
            );
            if (missingTop.length === 0) return null;
            return (
              <div className="px-6 py-3.5 bg-[#F8FAF9] border-b border-[#EEF3F0] flex flex-col sm:flex-row sm:items-center gap-2.5">
                <span className="text-[11px] font-semibold text-[#5B6962] shrink-0">
                  Adicionar dos 5 planos mais conhecidos:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {missingTop.length > 1 && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          for (const plan of missingTop) {
                            await api.post('/api/v1/financial/insurances', {
                              name: plan.name,
                              code: plan.code,
                              notes: plan.notes,
                              active: true,
                            });
                          }
                          onToast('Os 5 principais planos de saúde foram adicionados.');
                          await loadInsurances();
                        } catch (err: unknown) {
                          onToast(err instanceof Error ? err.message : 'Erro ao adicionar convênios.', 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#134E52] text-white hover:bg-[#0E3C3F] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Adicionar todos ({missingTop.length})</span>
                    </button>
                  )}
                  {missingTop.map((plan) => (
                    <button
                      key={plan.name}
                      type="button"
                      onClick={async () => {
                        try {
                          await api.post('/api/v1/financial/insurances', {
                            name: plan.name,
                            code: plan.code,
                            notes: plan.notes,
                            active: true,
                          });
                          onToast(`${plan.name} adicionado aos convênios.`);
                          await loadInsurances();
                        } catch (err: unknown) {
                          onToast(err instanceof Error ? err.message : 'Erro ao adicionar convênio.', 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white border border-[#DCE5E0] text-[#134E52] hover:bg-[#E8F3EE] hover:border-[#388D72]/50 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{plan.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {insuranceLoading ? (
            <div className="p-6 text-xs text-[#68756F]">Carregando convênios...</div>
          ) : insurances.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Wallet className="w-5 h-5" />}
                title="Nenhum convênio cadastrado"
                description="Adicione os convênios aceitos pela clínica para que apareçam nas opções de cadastro de pacientes (além de Particular)."
                action={
                  canManageInsurances ? (
                    <Button size="sm" onClick={openCreateInsurance}>
                      <Plus className="w-4 h-4" />
                      <span>Cadastrar primeiro convênio</span>
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] bg-[#F8FAF9] text-[11px] font-semibold text-[#68756F]">
                    <th className="py-3 px-6">Convênio</th>
                    <th className="py-3 px-4">Código / Registro ANS</th>
                    <th className="py-3 px-4">Observações</th>
                    <th className="py-3 px-4">Status</th>
                    {canManageInsurances && <th className="py-3 px-6 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {insurances.map((ins) => (
                    <tr key={ins.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-6 font-medium text-[#26332E]">{ins.name}</td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#5B6962]">
                        {ins.code || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#68756F] max-w-xs truncate">
                        {ins.notes || '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone={ins.active ? 'success' : 'neutral'}
                          label={ins.active ? 'Ativo' : 'Inativo'}
                        />
                      </td>
                      {canManageInsurances && (
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button size="sm" variant="secondary" onClick={() => openEditInsurance(ins)}>
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => setDeleteInsuranceTarget(ins)}>
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir</span>
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Create / Edit Insurance Modal */}
        <Modal
          open={insuranceModalOpen}
          onClose={() => {
            setInsuranceModalOpen(false);
            setEditingInsurance(null);
          }}
          title={editingInsurance ? 'Editar Convênio' : 'Novo Convênio'}
          subtitle="Somente convênios ativos aparecem no cadastro de pacientes."
          maxWidth="sm"
        >
          <form onSubmit={handleSaveInsurance} className="space-y-4">
            <FormField label="Nome do convênio" required>
              <input
                required
                minLength={2}
                maxLength={120}
                value={insuranceForm.name}
                onChange={(e) => setInsuranceForm({ ...insuranceForm, name: e.target.value })}
                placeholder="Ex.: Unimed, Bradesco Saúde, SulAmérica..."
                className={inputClassName}
              />
            </FormField>
            <FormField label="Código / Registro ANS (opcional)">
              <input
                maxLength={40}
                value={insuranceForm.code}
                onChange={(e) => setInsuranceForm({ ...insuranceForm, code: e.target.value })}
                placeholder="Ex.: 000000"
                className={`${inputClassName} font-mono`}
              />
            </FormField>
            <FormField label="Observações (opcional)">
              <textarea
                rows={2}
                maxLength={300}
                value={insuranceForm.notes}
                onChange={(e) => setInsuranceForm({ ...insuranceForm, notes: e.target.value })}
                placeholder="Ex.: Planos aceitos ou regras de atendimento..."
                className={inputClassName}
              />
            </FormField>
            <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
              <input
                type="checkbox"
                checked={insuranceForm.active}
                onChange={(e) => setInsuranceForm({ ...insuranceForm, active: e.target.checked })}
              />
              <span>Convênio ativo (visível no cadastro de pacientes)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setInsuranceModalOpen(false);
                  setEditingInsurance(null);
                }}
              >
                Cancelar
              </Button>
              <Button type="submit">{editingInsurance ? 'Salvar alterações' : 'Cadastrar convênio'}</Button>
            </div>
          </form>
        </Modal>

        {/* Delete Insurance Confirm */}
        <ConfirmDialog
          open={Boolean(deleteInsuranceTarget)}
          onClose={() => setDeleteInsuranceTarget(null)}
          onConfirm={handleDeleteInsurance}
          title="Excluir Convênio"
          description={`Deseja excluir "${deleteInsuranceTarget?.name}" da lista de convênios aceitos pela clínica? Pacientes já cadastrados manterão o registro histórico informado.`}
          confirmLabel="Excluir convênio"
        />
      </div>
    );
  }

  if (section === 'services') {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#26332E]">Serviços e Valores</h2>
            {canManageServices && (
              <Button size="sm" variant="secondary" onClick={() => setNewServiceOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                <span>Serviço</span>
              </Button>
            )}
          </div>
          {services.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="Nenhum serviço cadastrado"
              description="Cadastre serviços e valores para utilização em agendamentos e faturamento."
            />
          ) : (
            <div className="divide-y divide-[#EEF3F0]">
              {services.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-[#26332E]">{s.name}</p>
                    <p className="text-xs text-[#68756F]">
                      {s.specialtyName} · {s.durationMinutes} min
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-[#134E52] tabular-nums">
                    {formatCurrencyBRL(s.priceCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add Service Modal */}
        <Modal open={newServiceOpen} onClose={() => setNewServiceOpen(false)} title="Novo Serviço" maxWidth="sm">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const priceCents = Math.round(Number(serviceForm.priceReais.replace(',', '.')) * 100);
                await api.post('/api/v1/clinic/services', {
                  specialtyName: serviceForm.specialtyName,
                  name: serviceForm.name,
                  durationMinutes: Number(serviceForm.durationMinutes),
                  priceCents,
                });
                onToast('Serviço cadastrado.');
                setNewServiceOpen(false);
                setServiceForm((prev) => ({ ...prev, name: '', durationMinutes: 50, priceReais: '220.00' }));
                loadServices();
              } catch (err: unknown) {
                onToast(err instanceof Error ? err.message : 'Erro ao criar serviço.', 'error');
              }
            }}
            className="space-y-3"
          >
            <FormField label="Especialidade" required>
              <select
                value={serviceForm.specialtyName}
                onChange={(e) => setServiceForm({ ...serviceForm, specialtyName: e.target.value })}
                className={inputClassName}
              >
                {specialties.map((sp) => (
                  <option key={sp.id} value={sp.name}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Nome do serviço" required>
              <input
                required
                value={serviceForm.name}
                onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Duração (min)" required>
                <input
                  type="number"
                  required
                  value={serviceForm.durationMinutes}
                  onChange={(e) => setServiceForm({ ...serviceForm, durationMinutes: Number(e.target.value) })}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Valor (R$)" required>
                <input
                  type="text"
                  required
                  value={serviceForm.priceReais}
                  onChange={(e) => setServiceForm({ ...serviceForm, priceReais: e.target.value })}
                  className={inputClassName}
                />
              </FormField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setNewServiceOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Salvar serviço</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cashflow KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Receitas pagas', value: summary.paidReceivablesCents, color: 'text-[#2D7A5E]' },
          { label: 'Contas a receber', value: summary.openReceivablesCents, color: 'text-[#134E52]' },
          { label: 'Inadimplência', value: summary.overdueReceivablesCents, color: 'text-[#B84141]' },
          { label: 'Contas a pagar', value: summary.openPayablesCents, color: 'text-[#A8721E]' },
          { label: 'Fluxo de caixa líquido', value: summary.netCashflowCents, color: 'text-[#134E52]' },
        ].map((k) => (
          <div key={k.label} className="bg-white rounded-2xl border border-[#E3EAE6] p-4">
            <p className="text-xs text-[#68756F]">{k.label}</p>
            <p className={`font-display text-xl font-bold mt-1 font-mono tabular-nums ${k.color}`}>
              {formatCurrencyBRL(k.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Tabs + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E3EAE6] rounded-xl w-fit">
          {[
            { id: 'entries', label: 'Receitas e Despesas' },
            { id: 'repasses', label: 'Repasses Profissionais' },
            { id: 'categories', label: 'Categorias e Integrações' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                tab === t.id ? 'bg-[#134E52] text-white' : 'text-[#68756F] hover:text-[#26332E]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {activeRole === UserRole.FINANCIAL && (
            <>
              <Button size="sm" variant="secondary" onClick={handleExportCsv}>
                <Download className="w-4 h-4" />
                <span>Exportar CSV</span>
              </Button>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4" />
                <span>Novo lançamento</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {tab === 'entries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-[#E3EAE6] rounded-xl"
            >
              <option value="">Todos os tipos</option>
              <option value="RECEIVABLE">Contas a Receber</option>
              <option value="PAYABLE">Contas a Pagar</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-[#E3EAE6] rounded-xl"
            >
              <option value="">Todos os status</option>
              <option value="PLANNED">Previsto</option>
              <option value="ELIGIBLE">Em aberto / Elegível</option>
              <option value="PAID">Pago</option>
              <option value="REFUNDED">Estornado</option>
              <option value="CANCELLED">Cancelado</option>
            </select>
          </div>

          {entries.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="Nenhum lançamento financeiro"
              description="Consultas agendadas e lançamentos manuais aparecerão aqui."
            />
          ) : (
            <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                      <th className="py-3 px-5">Vencimento</th>
                      <th className="py-3 px-4">Descrição</th>
                      <th className="py-3 px-4">Tipo</th>
                      <th className="py-3 px-4 text-right">Valor Líquido</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0] text-sm">
                    {entries.map((e) => (
                      <tr key={e.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-[#26332E]">
                          {formatDateBR(e.dueDate)}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#26332E]">{e.description}</p>
                          <p className="text-xs text-[#68756F]">
                            {[e.professionalName, e.unitName, e.paymentMethod, e.receiptCode].filter(Boolean).join(' · ') || 'Aguardando liquidação'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#68756F]">
                          {e.type === 'RECEIVABLE' ? 'Receita' : 'Despesa'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-sm font-semibold tabular-nums text-[#134E52]">
                          {formatCurrencyBRL(e.netAmountCents)}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusIndicator
                            tone={
                              e.status === 'PAID'
                                ? 'success'
                                : e.status === 'REFUNDED' || e.status === 'CANCELLED'
                                ? 'error'
                                : e.status === 'PLANNED'
                                ? 'teal'
                                : 'warning'
                            }
                            label={e.status}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {canWrite && ['PLANNED', 'ELIGIBLE'].includes(e.status) && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setPayTarget(e);
                                setPayForm({ paymentMethod: 'PIX', discountReais: '0.00', installmentsCount: 1 });
                              }}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Confirmar</span>
                            </Button>
                          )}
                          {canWrite && e.status === FinancialEntryStatus.PAID && (
                            <Button size="sm" variant="secondary" onClick={() => setRefundTarget(e)}>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Estornar</span>
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'repasses' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          {repasses.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Wallet className="w-5 h-5" />}
                title="Nenhum repasse calculado"
                description="Repasses são gerados automaticamente quando recebimentos de consultas são confirmados."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                    <th className="py-3 px-5">Profissional</th>
                    <th className="py-3 px-4">Referência</th>
                    <th className="py-3 px-4 text-right">Base</th>
                    <th className="py-3 px-4 text-right">Comissão</th>
                    <th className="py-3 px-4 text-right">Repasse</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0] text-sm">
                  {repasses.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-[#26332E]">{r.professionalName}</p>
                        <p className="text-xs text-[#68756F]">{r.specialty}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#68756F]">{r.entryDescription}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">{formatCurrencyBRL(r.grossCents)}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">{(r.commissionBps / 100).toFixed(0)}%</td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#134E52] tabular-nums">{formatCurrencyBRL(r.repasseCents)}</td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator tone={r.status === 'PAID' ? 'success' : 'warning'} label={r.status === 'PAID' ? 'Liquidado' : 'Pendente'} />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {canWrite && r.status === 'PENDING' && (
                          <Button
                            size="sm"
                            onClick={async () => {
                              try {
                                await api.post(`/api/v1/financial/repasses/${r.id}/pay`);
                                onToast('Repasse liquidado.');
                                loadAll();
                              } catch (err: unknown) {
                                onToast(err instanceof Error ? err.message : 'Erro ao liquidar repasse.', 'error');
                              }
                            }}
                          >
                            Pagar repasse
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#26332E]">Categorias e Centros de Custo</h3>
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#134E52]">Categorias Financeiras</p>
              {categories.map((c) => (
                <div key={c.id} className="flex justify-between py-1.5 border-b border-[#EEF3F0]">
                  <span>{c.name}</span>
                  <span className="text-[#68756F]">{c.type === 'RECEIVABLE' ? 'Receita' : 'Despesa'}</span>
                </div>
              ))}
              <p className="font-semibold text-[#134E52] pt-3">Centros de Custo</p>
              {costCenters.map((cc) => (
                <div key={cc.id} className="py-1.5 border-b border-[#EEF3F0]">{cc.name}</div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#26332E]">Integrações Externas (Preparadas)</h3>
            {Object.entries(integrations).map(([key, info]) => (
              <div key={key} className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#26332E]">
                    {key === 'paymentGateway' ? 'Gateway de Pagamento & Conciliação' : 'Emissão Fiscal (NFS-e)'}
                  </span>
                  <StatusIndicator tone="neutral" label="Não configurada" />
                </div>
                <p className="text-xs text-[#68756F] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{info.message}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Entry Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Novo Lançamento Financeiro" maxWidth="md">
        <form onSubmit={handleCreateEntry} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Tipo" required>
              <select
                value={entryForm.type}
                onChange={(e) => setEntryForm({ ...entryForm, type: e.target.value as 'RECEIVABLE' | 'PAYABLE' })}
                className={inputClassName}
              >
                <option value="RECEIVABLE">Conta a Receber (Receita)</option>
                <option value="PAYABLE">Conta a Pagar (Despesa)</option>
              </select>
            </FormField>
            <FormField label="Vencimento" required>
              <input type="date" required value={entryForm.dueDate} onChange={(e) => setEntryForm({ ...entryForm, dueDate: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <FormField label="Descrição" required>
            <input required value={entryForm.description} onChange={(e) => setEntryForm({ ...entryForm, description: e.target.value })} className={inputClassName} />
          </FormField>
          <div className="grid grid-cols-3 gap-3">
            <FormField label="Valor Bruto (R$)" required>
              <input required value={entryForm.amountReais} onChange={(e) => setEntryForm({ ...entryForm, amountReais: e.target.value })} className={`${inputClassName} font-mono`} />
            </FormField>
            <FormField label="Desconto (R$)">
              <input value={entryForm.discountReais} onChange={(e) => setEntryForm({ ...entryForm, discountReais: e.target.value })} className={`${inputClassName} font-mono`} />
            </FormField>
            <FormField label="Parcelas">
              <input type="number" min={1} max={24} value={entryForm.installmentsCount} onChange={(e) => setEntryForm({ ...entryForm, installmentsCount: Number(e.target.value) })} className={`${inputClassName} font-mono`} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button type="submit">Registrar lançamento</Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title="Confirmar Pagamento / Recebimento"
        subtitle={payTarget?.description}
        maxWidth="sm"
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <FormField label="Forma de pagamento" required>
            <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })} className={inputClassName}>
              <option value="PIX">PIX</option>
              <option value="CARTAO_CREDITO">Cartão de Crédito</option>
              <option value="CARTAO_DEBITO">Cartão de Débito</option>
              <option value="DINHEIRO">Dinheiro</option>
              <option value="TRANSFERENCIA">Transferência</option>
              <option value="CONVENIO">Convênio</option>
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Desconto aplicado (R$)">
              <input value={payForm.discountReais} onChange={(e) => setPayForm({ ...payForm, discountReais: e.target.value })} className={`${inputClassName} font-mono`} />
            </FormField>
            <FormField label="Parcelas">
              <input type="number" min={1} max={24} value={payForm.installmentsCount} onChange={(e) => setPayForm({ ...payForm, installmentsCount: Number(e.target.value) })} className={`${inputClassName} font-mono`} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayTarget(null)}>Cancelar</Button>
            <Button type="submit">Confirmar liquidação</Button>
          </div>
        </form>
      </Modal>

      {/* Refund Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        onConfirm={handleRefund}
        title="Confirmar Estorno"
        description={`Deseja estornar "${refundTarget?.description}" (${formatCurrencyBRL(refundTarget?.netAmountCents ?? 0)})? Repasses pendentes vinculados serão cancelados.`}
        confirmLabel="Confirmar estorno"
      >
        <FormField label="Motivo do estorno" required>
          <input
            required
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            className={inputClassName}
            placeholder="Descreva o motivo para auditoria..."
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
