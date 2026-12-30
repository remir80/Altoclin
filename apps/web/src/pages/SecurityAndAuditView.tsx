import React, { useEffect, useState } from 'react';
import { KeyRound, Laptop, RefreshCw, Search, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import { api } from '../api/client.ts';
import {
  formatDateTimeBR,
  hasPermission,
  ROLE_LABELS,
  UserRole,
  type AuthUserDTO,
  type RegisteredDeviceDTO,
} from '@conectaclin/shared';
import { Button, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

export function SecurityAndAuditView({
  user,
  mode,
  onUserRefresh,
  onToast,
}: {
  user: AuthUserDTO;
  mode: 'security' | 'audit';
  onUserRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [sessions, setSessions] = useState<Array<Record<string, any>>>([]);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disableMfaOpen, setDisableMfaOpen] = useState(false);
  const [disableMfaPassword, setDisableMfaPassword] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Audit state
  const [logs, setLogs] = useState<Array<Record<string, any>>>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [allowedCount, setAllowedCount] = useState(0);
  const [deniedCount, setDeniedCount] = useState(0);
  const [page, setPage] = useState(1);
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [clinicFilter, setClinicFilter] = useState('');
  const [clinics, setClinics] = useState<Array<{ id: string; fantasyName: string }>>([]);

  // Mobile devices state
  const [devices, setDevices] = useState<RegisteredDeviceDTO[]>([]);
  const [lostDeviceTarget, setLostDeviceTarget] = useState<RegisteredDeviceDTO | null>(null);
  const [lostDeviceReason, setLostDeviceReason] = useState('Perda ou roubo reportado pelo painel web.');

  const canReadAudit = hasPermission(user.activeRole, 'audit:read');
  const isPlatformAdmin = user.activeRole === UserRole.PLATFORM_ADMIN;

  const loadData = async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      if (mode === 'audit' && canReadAudit) {
        const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
        if (outcomeFilter) qs.set('outcome', outcomeFilter);
        if (actionFilter.trim()) qs.set('action', actionFilter.trim());
        if (isPlatformAdmin && clinicFilter) qs.set('clinicId', clinicFilter);

        const [aRes, cRes] = await Promise.allSettled([
          api.get<{
            logs: typeof logs;
            total: number;
            allowedCount?: number;
            deniedCount?: number;
          }>(`/api/v1/audit-logs?${qs.toString()}`),
          isPlatformAdmin
            ? api.get<{ clinics: Array<{ id: string; fantasyName: string }> }>('/api/v1/platform/clinics')
            : Promise.resolve({ clinics: [] }),
        ]);

        if (aRes.status === 'fulfilled') {
          setLogs(aRes.value.logs);
          setTotalLogs(aRes.value.total);
          setAllowedCount(Number(aRes.value.allowedCount ?? 0));
          setDeniedCount(Number(aRes.value.deniedCount ?? 0));
        } else {
          onToast(
            aRes.reason instanceof Error ? aRes.reason.message : 'Erro ao carregar trilha de auditoria.',
            'error'
          );
        }

        if (cRes.status === 'fulfilled' && isPlatformAdmin) {
          setClinics(cRes.value.clinics);
        }
        return;
      }

      const deviceScope = user.activeRole === 'CLINIC_MANAGER' ? '?scope=clinic' : '';
      const [sRes, dRes] = await Promise.allSettled([
        api.get<{ sessions: typeof sessions }>('/api/v1/auth/sessions'),
        api.get<{ devices: RegisteredDeviceDTO[] }>(`/api/v1/mobile/devices${deviceScope}`),
      ]);

      if (sRes.status === 'fulfilled') {
        setSessions(sRes.value.sessions);
      } else {
        onToast(sRes.reason instanceof Error ? sRes.reason.message : 'Erro ao carregar sessões.', 'error');
      }

      if (dRes.status === 'fulfilled') {
        setDevices(dRes.value.devices);
      } else {
        onToast(dRes.reason instanceof Error ? dRes.reason.message : 'Erro ao carregar dispositivos.', 'error');
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode, page, outcomeFilter, clinicFilter]);

  const handleStartMfa = async () => {
    try {
      const res = await api.post<{ secret: string; qrCodeDataUrl: string }>('/api/v1/auth/mfa/setup');
      setMfaSetup(res);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao iniciar MFA.', 'error');
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/auth/mfa/verify-enable', { code: totpCode });
      onToast('MFA ativado com sucesso!');
      setMfaSetup(null);
      setTotpCode('');
      onUserRefresh();
      loadData(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Código inválido.', 'error');
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/auth/mfa/disable', { password: disableMfaPassword });
      onToast('MFA desativado com sucesso.');
      setDisableMfaOpen(false);
      setDisableMfaPassword('');
      onUserRefresh();
      loadData(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao desativar MFA.', 'error');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await api.post(`/api/v1/auth/sessions/${sessionId}/revoke`);
      onToast('Sessão revogada.');
      loadData(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao revogar sessão.', 'error');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    try {
      await api.post(`/api/v1/mobile/devices/${deviceId}/revoke`);
      onToast('Dispositivo móvel revogado com sucesso.');
      loadData(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao revogar dispositivo.', 'error');
    }
  };

  const handleConfirmLostDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostDeviceTarget) return;
    try {
      await api.post(`/api/v1/mobile/devices/${lostDeviceTarget.id}/report-lost`, {
        reason: lostDeviceReason,
      });
      onToast('Dispositivo marcado como perdido/roubado, sessão revogada e limpeza remota acionada.');
      setLostDeviceTarget(null);
      loadData(true);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao bloquear dispositivo.', 'error');
    }
  };

  const activeSessionsCount = sessions.filter((s) => !s.revokedAt).length;
  const activeDevicesCount = devices.filter((d) => d.trustStatus === 'ACTIVE').length;

  if (mode === 'audit' && canReadAudit) {
    return (
      <div className="space-y-4">
        {/* Audit KPI Counters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setOutcomeFilter('');
            }}
            className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 cursor-pointer"
          >
            <p className="text-xs font-medium text-[#68756F]">Total de eventos</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">{totalLogs}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setOutcomeFilter('ALLOWED');
            }}
            className="text-left bg-white hover:border-[#388D72]/50 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 cursor-pointer"
          >
            <p className="text-xs font-medium text-[#68756F]">Permitidos</p>
            <p className="font-display text-2xl font-bold text-[#388D72] mt-1 tabular-nums">{allowedCount}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setOutcomeFilter('DENIED');
            }}
            className="text-left bg-white hover:border-[#B84141]/40 rounded-2xl border border-[#E3EAE6] px-4 py-3.5 cursor-pointer"
          >
            <p className="text-xs font-medium text-[#68756F]">Bloqueados / Negados</p>
            <p className="font-display text-2xl font-bold text-[#B84141] mt-1 tabular-nums">{deniedCount}</p>
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF3F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#26332E]">Trilha de Auditoria e Segurança</h2>
              <p className="text-xs text-[#68756F]">
                Registros protegidos sem armazenamento de senhas, tokens ou texto clínico sensível.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  loadData(true);
                }}
                className="relative"
              >
                <Search className="w-3.5 h-3.5 text-[#68756F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  placeholder="Filtrar por ação..."
                  className="h-9 pl-8 pr-3 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E] w-44"
                />
              </form>
              {isPlatformAdmin && (
                <select
                  value={clinicFilter}
                  onChange={(e) => {
                    setPage(1);
                    setClinicFilter(e.target.value);
                  }}
                  className="h-9 px-3 pr-8 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E]"
                >
                  <option value="">Todas as clínicas</option>
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fantasyName}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={outcomeFilter}
                onChange={(e) => {
                  setPage(1);
                  setOutcomeFilter(e.target.value);
                }}
                className="h-9 px-3 pr-8 text-xs bg-[#F8FAF9] border border-[#DCE5E0] rounded-xl text-[#26332E]"
              >
                <option value="">Todos os desfechos</option>
                <option value="ALLOWED">Permitidos</option>
                <option value="DENIED">Bloqueados / Negados</option>
              </select>
              <Button size="sm" variant="secondary" onClick={() => loadData(true)} disabled={refreshing}>
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold uppercase tracking-wide text-[#68756F] bg-[#FAFBFB]">
                  <th className="py-3 px-5">Data/Hora</th>
                  {isPlatformAdmin && <th className="py-3 px-4">Clínica</th>}
                  <th className="py-3 px-4">Ator / Papel</th>
                  <th className="py-3 px-4">Ação</th>
                  <th className="py-3 px-4">Recurso</th>
                  <th className="py-3 px-4">Desfecho</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-xs">
                {logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isPlatformAdmin ? 6 : 5}
                      className="py-8 px-5 text-center text-[#68756F]"
                    >
                      Nenhum evento de auditoria encontrado para os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-5 font-mono tabular-nums text-[#68756F] whitespace-nowrap">
                        {formatDateTimeBR(l.createdAt)}
                      </td>
                      {isPlatformAdmin && (
                        <td className="py-3 px-4 text-[#26332E]">
                          {l.clinicName || 'Global'}
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <span className="font-semibold text-[#26332E]">{l.actorName || 'Sistema / Anônimo'}</span>
                        {l.actorRole && (
                          <span className="text-[#68756F]">
                            {' '}
                            · {ROLE_LABELS[l.actorRole as UserRole] || l.actorRole}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#134E52]">{l.action}</td>
                      <td className="py-3 px-4 text-[#68756F]">
                        {l.resourceType} {l.resourceId ? `(${String(l.resourceId).slice(0, 12)})` : ''}
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator
                          tone={l.outcome === 'ALLOWED' ? 'success' : 'error'}
                          label={l.outcome === 'ALLOWED' ? 'Permitido' : 'Bloqueado'}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-5 py-3 border-t border-[#EEF3F0] text-xs text-[#68756F]">
            <span className="font-mono tabular-nums">Total: {totalLogs} eventos</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Anterior
              </Button>
              <span className="font-mono tabular-nums">
                Página {page} de {Math.max(1, Math.ceil(totalLogs / 15))}
              </span>
              <Button size="sm" variant="secondary" disabled={page * 15 >= totalLogs} onClick={() => setPage((p) => p + 1)}>
                Próxima
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Security KPI Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white rounded-2xl border border-[#E3EAE6] px-4 py-3.5 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#68756F]">Autenticação MFA</p>
            <p className="font-display text-xl font-bold text-[#134E52] mt-1">
              {user.mfaEnabled ? 'Ativa' : 'Desativada'}
            </p>
          </div>
          <ShieldCheck className={`w-5 h-5 ${user.mfaEnabled ? 'text-[#388D72]' : 'text-[#C58A32]'}`} />
        </div>
        <div className="bg-white rounded-2xl border border-[#E3EAE6] px-4 py-3.5 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#68756F]">Sessões ativas</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">
              {activeSessionsCount}
            </p>
          </div>
          <Laptop className="w-5 h-5 text-[#134E52]" />
        </div>
        <div className="bg-white rounded-2xl border border-[#E3EAE6] px-4 py-3.5 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#68756F]">Dispositivos ativos</p>
            <p className="font-display text-2xl font-bold text-[#134E52] mt-1 tabular-nums">
              {activeDevicesCount}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => loadData(true)} disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* MFA Configuration */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#388D72]" />
              <h2 className="text-base font-semibold text-[#26332E]">Autenticação Multifator (MFA TOTP)</h2>
            </div>
            <StatusIndicator
              tone={user.mfaEnabled ? 'success' : 'warning'}
              label={user.mfaEnabled ? 'Ativo' : 'Desativado'}
            />
          </div>
          <p className="text-xs text-[#68756F] leading-relaxed">
            Recomendado para gestores, financeiro, recepção e profissionais com acesso extraordinário. Compatível com Google Authenticator e Authy.
          </p>

          {!user.mfaEnabled && !mfaSetup && (
            <Button size="sm" onClick={handleStartMfa}>
              <KeyRound className="w-4 h-4" />
              <span>Configurar MFA agora</span>
            </Button>
          )}

          {user.mfaEnabled && (
            <Button size="sm" variant="secondary" onClick={() => setDisableMfaOpen(true)}>
              <ShieldOff className="w-4 h-4" />
              <span>Desativar MFA</span>
            </Button>
          )}

          {mfaSetup && (
            <form onSubmit={handleVerifyMfa} className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-4">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <img src={mfaSetup.qrCodeDataUrl} alt="QR Code MFA" className="w-32 h-32 rounded-xl border border-[#E3EAE6] bg-white p-1" />
                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold text-[#26332E]">Escaneie o QR Code ou digite a chave secreta:</p>
                  <p className="font-mono text-[#134E52] bg-white px-2.5 py-1.5 rounded-lg border border-[#E3EAE6] break-all">
                    {mfaSetup.secret}
                  </p>
                </div>
              </div>
              <FormField label="Código de confirmação (6 dígitos)" required>
                <input
                  required
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className={`${inputClassName} font-mono tracking-widest`}
                  placeholder="000000"
                />
              </FormField>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setMfaSetup(null)}>Cancelar</Button>
                <Button type="submit">Verificar e ativar</Button>
              </div>
            </form>
          )}
        </div>

        {/* Active Sessions */}
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Laptop className="w-5 h-5 text-[#134E52]" />
              <h2 className="text-base font-semibold text-[#26332E]">Sessões Recentes e Revogação</h2>
            </div>
            <span className="text-xs font-mono text-[#68756F]">{sessions.length} sessão(ões)</span>
          </div>
          <div className="divide-y divide-[#EEF3F0]">
            {sessions.length === 0 ? (
              <p className="text-xs text-[#68756F] py-2">Nenhuma sessão recente registrada.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#26332E] truncate">
                      {ROLE_LABELS[s.activeRole as UserRole] || s.activeRole} {s.isCurrent ? '(Sessão atual)' : ''}
                    </p>
                    <p className="text-[#68756F] font-mono tabular-nums truncate">
                      Criada: {formatDateTimeBR(s.createdAt)} · Expira: {formatDateTimeBR(s.expiresAt)}
                    </p>
                  </div>
                  {s.revokedAt ? (
                    <StatusIndicator tone="neutral" label="Revogada" />
                  ) : !s.isCurrent ? (
                    <Button size="sm" variant="secondary" onClick={() => handleRevokeSession(s.id)}>
                      Revogar
                    </Button>
                  ) : (
                    <StatusIndicator tone="success" label="Ativa" />
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Mobile Devices & Loss Protection */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#134E52]" />
              <div>
                <h2 className="text-base font-semibold text-[#26332E]">
                  Dispositivos Móveis e Proteção contra Perda/Roubo
                </h2>
                <p className="text-xs text-[#68756F]">
                  Aparelhos Android/iOS vinculados. Nenhum dado clínico é armazenado em texto claro offline; o bloqueio remoto encerra a sessão imediatamente.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-[#68756F]">{devices.length} aparelho(s)</span>
          </div>

          {devices.length === 0 ? (
            <p className="text-xs text-[#68756F] py-2">
              Nenhum aplicativo móvel conectado até o momento.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF3F0]">
              {devices.map((dev) => (
                <div key={dev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-[#26332E] truncate">
                      {dev.deviceName} · {dev.platform} ({dev.appVersion})
                    </p>
                    <p className="text-[#68756F] font-mono tabular-nums truncate">
                      ID: {dev.deviceIdentifierMasked} · Biometria: {dev.biometricLockEnabled ? 'Ativa' : 'Opcional'} · Último acesso:{' '}
                      {formatDateTimeBR(dev.lastSeenAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusIndicator
                      tone={dev.trustStatus === 'ACTIVE' ? 'success' : 'error'}
                      label={
                        dev.trustStatus === 'ACTIVE'
                          ? 'Ativo'
                          : dev.trustStatus === 'LOST_OR_STOLEN'
                            ? 'Perdido/Roubado (Limpeza acionada)'
                            : 'Revogado'
                      }
                    />
                    {dev.trustStatus === 'ACTIVE' && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => handleRevokeDevice(dev.id)}>
                          Revogar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[#C45151]"
                          onClick={() => {
                            setLostDeviceTarget(dev);
                            setLostDeviceReason('Perda ou roubo reportado pelo painel web.');
                          }}
                        >
                          Reportar perda/roubo
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={disableMfaOpen}
        onClose={() => setDisableMfaOpen(false)}
        title="Desativar autenticação multifator (MFA)"
        subtitle="Informe sua senha atual para confirmar a desativação."
        maxWidth="sm"
      >
        <form onSubmit={handleDisableMfa} className="space-y-4">
          <FormField label="Senha atual" required>
            <input
              type="password"
              required
              value={disableMfaPassword}
              onChange={(e) => setDisableMfaPassword(e.target.value)}
              className={inputClassName}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDisableMfaOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger">
              Confirmar desativação
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(lostDeviceTarget)}
        onClose={() => setLostDeviceTarget(null)}
        title="Bloquear Dispositivo Perdido ou Roubado"
        subtitle={lostDeviceTarget?.deviceName}
        maxWidth="sm"
      >
        <form onSubmit={handleConfirmLostDevice} className="space-y-4 text-xs">
          <p className="text-[#68756F] leading-relaxed">
            O aparelho terá sua sessão encerrada imediatamente no servidor e receberá ordem de limpeza das credenciais locais na próxima comunicação.
          </p>
          <FormField label="Motivo do bloqueio" required>
            <input
              type="text"
              required
              value={lostDeviceReason}
              onChange={(e) => setLostDeviceReason(e.target.value)}
              className={inputClassName}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setLostDeviceTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="coral">
              Confirmar bloqueio imediato
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
