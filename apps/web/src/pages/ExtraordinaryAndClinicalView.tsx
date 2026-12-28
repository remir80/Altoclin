import React, { useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Unlock,
} from 'lucide-react';
import { api } from '../api/client.ts';
import { formatDateTimeBR, UserRole } from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

interface ExtraordinaryReq {
  id: string;
  requesterName: string;
  specialty: string;
  councilType: string;
  councilNumber: string;
  purpose: string;
  justification: string;
  requestedMinutes: number;
  status: string;
  reviewerName: string | null;
  reviewReason: string | null;
  tokenExpiresAt: string | null;
  sessionExpiresAt: string | null;
  createdAt: string;
}

interface ScheduleStatus {
  allowed: boolean;
  reason: 'IN_SCHEDULE' | 'EXTRAORDINARY_ACTIVE' | 'OUTSIDE_WORK_HOURS' | 'NOT_VERIFIED';
  workWindowToday?: { startTime: string; endTime: string } | null;
  extraordinarySession?: { id: string; sessionExpiresAt: string; purpose: string } | null;
}

export function ExtraordinaryAndClinicalView({
  mode,
  activeRole,
  onToast,
}: {
  mode: 'extraordinary' | 'clinical';
  activeRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [requests, setRequests] = useState<ExtraordinaryReq[]>([]);
  const [scheduleStatus, setScheduleStatus] = useState<ScheduleStatus | null>(null);
  const [clinicalData, setClinicalData] = useState<{
    accessMode: string;
    modules: Array<{ key: string; title: string; stage: string; implemented: boolean }>;
  } | null>(null);
  const [clinicalBlockedReason, setClinicalBlockedReason] = useState<string | null>(null);

  // Request modal (Professional)
  const [reqOpen, setReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState({
    purpose: 'Registro pós-atendimento ou intercorrência clínica',
    justification: '',
    requestedMinutes: 30,
  });

  // Activate modal (Professional)
  const [activateTarget, setActivateTarget] = useState<ExtraordinaryReq | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [totpInput, setTotpInput] = useState('');

  // Approve modal & one-time token display (Manager / Reception)
  const [generatedTokenModal, setGeneratedTokenModal] = useState<{ token: string; expiresAt: string } | null>(null);

  const isProf = activeRole === UserRole.PROFESSIONAL;
  const isReviewer = [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(activeRole as never);

  const loadData = async () => {
    try {
      const extRes = await api.get<{ requests: ExtraordinaryReq[]; scheduleStatus: ScheduleStatus | null }>(
        '/api/v1/extraordinary-access'
      );
      setRequests(extRes.requests);
      setScheduleStatus(extRes.scheduleStatus);

      if (mode === 'clinical' && isProf) {
        try {
          const clinRes = await api.get<typeof clinicalData>('/api/v1/clinical/modules');
          setClinicalData(clinRes);
          setClinicalBlockedReason(null);
        } catch (err: unknown) {
          setClinicalData(null);
          setClinicalBlockedReason(err instanceof Error ? err.message : 'Acesso clínico bloqueado.');
        }
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar acesso extraordinário.', 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/extraordinary-access/request', {
        ...reqForm,
        requestedMinutes: Number(reqForm.requestedMinutes),
      });
      onToast('Solicitação de acesso extraordinário enviada para avaliação.');
      setReqOpen(false);
      setReqForm({ purpose: 'Registro pós-atendimento ou intercorrência clínica', justification: '', requestedMinutes: 30 });
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao solicitar acesso.', 'error');
    }
  };

  const handleReview = async (id: string, decision: 'APPROVE' | 'DENY') => {
    try {
      const res = await api.post<{ oneTimeToken?: string; tokenExpiresAt?: string; message: string }>(
        `/api/v1/extraordinary-access/${id}/review`,
        {
          decision,
          reviewReason: decision === 'DENY' ? 'Recusado pela administração da clínica.' : 'Aprovado dentro da política.',
        }
      );
      onToast(res.message);
      if (res.oneTimeToken && res.tokenExpiresAt) {
        setGeneratedTokenModal({ token: res.oneTimeToken, expiresAt: res.tokenExpiresAt });
      }
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao avaliar solicitação.', 'error');
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activateTarget) return;
    try {
      const res = await api.post<{ message: string }>(
        `/api/v1/extraordinary-access/${activateTarget.id}/activate`,
        {
          token: tokenInput.trim(),
          ...(totpInput ? { totpCode: totpInput.trim() } : {}),
        }
      );
      onToast(res.message);
      setActivateTarget(null);
      setTokenInput('');
      setTotpInput('');
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao ativar token.', 'error');
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.post(`/api/v1/extraordinary-access/${id}/revoke`);
      onToast('Solicitação/sessão revogada ou cancelada.');
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao revogar.', 'error');
    }
  };

  if (mode === 'clinical') {
    return (
      <div className="space-y-6">
        {clinicalBlockedReason ? (
          <div className="bg-white rounded-2xl border border-[#F0D9AC] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FFF6E6] text-[#C58A32] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#26332E]">
                  Operações Clínicas Protegidas Fora do Expediente
                </h2>
                <p className="text-sm text-[#68756F]">{clinicalBlockedReason}</p>
                {scheduleStatus?.workWindowToday && (
                  <p className="text-xs text-[#68756F]">
                    Sua janela configurada hoje: {scheduleStatus.workWindowToday.startTime} às{' '}
                    {scheduleStatus.workWindowToday.endTime}.
                  </p>
                )}
              </div>
            </div>
            <div>
              <Button onClick={() => setReqOpen(true)}>
                <KeyRound className="w-4 h-4" />
                <span>Solicitar acesso extraordinário por token</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-[#D8EAE1] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center">
                  <Unlock className="w-4 h-4" />
                </div>
                <div className="text-xs">
                  <p className="font-semibold text-[#134E52]">
                    Acesso clínico autorizado ({clinicalData?.accessMode === 'EXTRAORDINARY_ACTIVE' ? 'Sessão Extraordinária Temporária' : 'Dentro do Horário de Trabalho'})
                  </p>
                  <p className="text-[#68756F]">
                    Módulos estruturados para recebimento da Parte 2 — nenhum dado clínico fictício é simulado.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {clinicalData?.modules.map((m) => (
                <div key={m.key} className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <Stethoscope className="w-5 h-5 text-[#388D72]" />
                    <span className="text-[11px] font-medium text-[#68756F]">Etapa 2 (Estruturado)</span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#26332E]">{m.title}</h3>
                  <p className="text-xs text-[#68756F]">
                    Rota, isolamento por tenant e gate de horário prontos para ativação na Parte 2.
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Schedule Status Banner for Professionals */}
      {isProf && scheduleStatus && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                scheduleStatus.allowed ? 'bg-[#E8F3EE] text-[#2D7A5E]' : 'bg-[#FFF6E6] text-[#C58A32]'
              }`}
            >
              {scheduleStatus.allowed ? <ShieldCheck className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-sm font-semibold text-[#26332E]">
                {scheduleStatus.reason === 'IN_SCHEDULE'
                  ? 'Dentro do horário de trabalho configurado'
                  : scheduleStatus.reason === 'EXTRAORDINARY_ACTIVE'
                  ? 'Sessão Extraordinária Temporária ATIVA'
                  : 'Fora do horário de trabalho'}
              </p>
              <p className="text-xs text-[#68756F] mt-0.5">
                {scheduleStatus.extraordinarySession
                  ? `Expira em ${formatDateTimeBR(scheduleStatus.extraordinarySession.sessionExpiresAt)} · ${scheduleStatus.extraordinarySession.purpose}`
                  : scheduleStatus.workWindowToday
                  ? `Expediente hoje: ${scheduleStatus.workWindowToday.startTime} às ${scheduleStatus.workWindowToday.endTime}`
                  : 'Sem expediente cadastrado para o dia atual.'}
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => setReqOpen(true)}>
            <KeyRound className="w-4 h-4" />
            <span>Solicitar acesso extraordinário</span>
          </Button>
        </div>
      )}

      {/* Requests Table */}
      {requests.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="w-5 h-5" />}
          title="Nenhuma solicitação de acesso extraordinário"
          description="Solicitações fora do expediente exigem justificativa, aprovação administrativa e token criptográfico de uso único."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                  <th className="py-3 px-5">Profissional</th>
                  <th className="py-3 px-4">Finalidade e Justificativa</th>
                  <th className="py-3 px-4">Duração</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-sm">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#26332E]">{r.requesterName}</p>
                      <p className="text-xs text-[#68756F]">
                        {r.specialty} · {r.councilType} {r.councilNumber}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 max-w-md">
                      <p className="text-xs font-semibold text-[#26332E]">{r.purpose}</p>
                      <p className="text-xs text-[#68756F] line-clamp-2">{r.justification}</p>
                      {r.sessionExpiresAt && r.status === 'ACTIVE' && (
                        <p className="text-[11px] font-mono text-[#2D7A5E] mt-0.5">
                          Válida até {formatDateTimeBR(r.sessionExpiresAt)}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">{r.requestedMinutes} min</td>
                    <td className="py-3.5 px-4">
                      <StatusIndicator
                        tone={
                          r.status === 'ACTIVE' || r.status === 'APPROVED'
                            ? 'success'
                            : r.status === 'PENDING'
                            ? 'warning'
                            : 'error'
                        }
                        label={r.status}
                      />
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {isReviewer && r.status === 'PENDING' && (
                          <>
                            <Button size="sm" variant="secondary" onClick={() => handleReview(r.id, 'DENY')}>
                              Recusar
                            </Button>
                            <Button size="sm" onClick={() => handleReview(r.id, 'APPROVE')}>
                              Aprovar e gerar token
                            </Button>
                          </>
                        )}
                        {isProf && r.status === 'APPROVED' && (
                          <Button size="sm" onClick={() => setActivateTarget(r)}>
                            Ativar com token
                          </Button>
                        )}
                        {['PENDING', 'APPROVED', 'ACTIVE'].includes(r.status) &&
                          (activeRole === UserRole.CLINIC_MANAGER || isProf) && (
                            <Button size="sm" variant="danger" onClick={() => handleRevoke(r.id)}>
                              {r.status === 'PENDING' && isProf ? 'Cancelar' : 'Revogar'}
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Request Modal */}
      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title="Solicitar Acesso Extraordinário"
        subtitle="Autoriza exclusivamente a operação fora do horário de trabalho; não libera pacientes não vinculados."
        maxWidth="md"
      >
        <form onSubmit={handleRequestSubmit} className="space-y-4">
          <FormField label="Finalidade" required>
            <input required value={reqForm.purpose} onChange={(e) => setReqForm({ ...reqForm, purpose: e.target.value })} className={inputClassName} />
          </FormField>
          <FormField label="Justificativa detalhada" required>
            <textarea
              required
              rows={3}
              minLength={10}
              value={reqForm.justification}
              onChange={(e) => setReqForm({ ...reqForm, justification: e.target.value })}
              className={inputClassName}
              placeholder="Explique o motivo clínico ou administrativo da necessidade fora do expediente..."
            />
          </FormField>
          <FormField label="Duração solicitada (minutos)" required>
            <input
              type="number"
              min={15}
              max={240}
              value={reqForm.requestedMinutes}
              onChange={(e) => setReqForm({ ...reqForm, requestedMinutes: Number(e.target.value) })}
              className={`${inputClassName} font-mono`}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReqOpen(false)}>Cancelar</Button>
            <Button type="submit">Enviar solicitação</Button>
          </div>
        </form>
      </Modal>

      {/* Activate Token Modal */}
      <Modal
        open={Boolean(activateTarget)}
        onClose={() => setActivateTarget(null)}
        title="Ativar Acesso Extraordinário"
        subtitle="Informe o token criptográfico de uso único fornecido pelo aprovador."
        maxWidth="sm"
      >
        <form onSubmit={handleActivate} className="space-y-4">
          <FormField label="Token de uso único" required>
            <input
              required
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
              className={`${inputClassName} font-mono tracking-widest uppercase`}
              placeholder="EX: A7K9M2P4"
            />
          </FormField>
          <FormField label="Código MFA TOTP (se MFA estiver ativo)">
            <input
              maxLength={6}
              value={totpInput}
              onChange={(e) => setTotpInput(e.target.value)}
              className={`${inputClassName} font-mono`}
              placeholder="000000"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setActivateTarget(null)}>Cancelar</Button>
            <Button type="submit">Ativar sessão temporária</Button>
          </div>
        </form>
      </Modal>

      {/* One-Time Token Reveal Modal */}
      <Modal
        open={Boolean(generatedTokenModal)}
        onClose={() => setGeneratedTokenModal(null)}
        title="Token de Uso Único Gerado"
        subtitle="O token não é armazenado em texto puro no banco e não poderá ser exibido novamente."
        maxWidth="sm"
      >
        {generatedTokenModal && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#E8F3EE] border border-[#CFE3DA] text-center space-y-2">
              <p className="text-xs text-[#134E52]">Repasse este token ao profissional solicitante:</p>
              <p className="font-mono text-2xl font-bold tracking-[0.2em] text-[#134E52]">
                {generatedTokenModal.token}
              </p>
              <p className="text-[11px] text-[#68756F]">
                Válido para ativação até {formatDateTimeBR(generatedTokenModal.expiresAt)}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(generatedTokenModal.token);
                  onToast('Token copiado.');
                }}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar</span>
              </Button>
              <Button onClick={() => setGeneratedTokenModal(null)}>Entendido</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
