import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  ListChecks,
  Play,
  Plus,
  Printer,
  UserCheck,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  AppointmentStatus,
  formatCurrencyBRL,
  formatDateBR,
  formatTimeBR,
  UserRole,
} from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

interface AppointmentItem {
  id: string;
  unitId: string;
  unitName: string;
  roomId: string | null;
  roomName: string | null;
  professionalId: string;
  professionalName: string;
  specialty: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  priceCents: number;
  startAtUtc: string;
  endAtUtc: string;
  status: string;
  isWalkIn: boolean;
  checkInAt: string | null;
  queueOrder: number | null;
  notesAdmin: string | null;
}

interface SchedulingProps {
  mode: 'queue' | 'calendar';
  activeRole: UserRole;
  onStartClinicalEncounter?: (appointmentId: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' | 'teal' }> = {
  SCHEDULED: { label: 'Agendada', tone: 'teal' },
  CONFIRMED: { label: 'Confirmada', tone: 'success' },
  CHECKED_IN: { label: 'Check-in / Na fila', tone: 'warning' },
  IN_PROGRESS: { label: 'Em atendimento', tone: 'teal' },
  COMPLETED: { label: 'Realizada', tone: 'success' },
  CANCELLED: { label: 'Cancelada', tone: 'neutral' },
  NO_SHOW: { label: 'Falta', tone: 'error' },
};

export function SchedulingAndReceptionView({ mode, activeRole, onStartClinicalEncounter, onToast }: SchedulingProps) {
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [waitingList, setWaitingList] = useState<Array<Record<string, any>>>([]);
  const [blocks, setBlocks] = useState<Array<Record<string, any>>>([]);
  const [professionals, setProfessionals] = useState<Array<{ id: string; fullName: string; specialty: string }>>([]);
  const [patients, setPatients] = useState<Array<{ id: string; fullName: string; phone: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [rooms, setRooms] = useState<Array<{ id: string; unitId: string; name: string }>>([]);
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; priceCents: number }>>([]);

  const [viewType, setViewType] = useState<'day' | 'week' | 'month' | 'waiting' | 'blocks'>('week');
  const [filterProf, setFilterProf] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));

  // New Appointment Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [apptForm, setApptForm] = useState({
    unitId: '',
    roomId: '',
    professionalId: '',
    patientId: '',
    serviceId: '',
    date: new Date().toISOString().slice(0, 10),
    time: '10:00',
    isWalkIn: false,
    recurrenceCount: 1,
    notesAdmin: '',
  });

  // Waiting list modal
  const [waitOpen, setWaitOpen] = useState(false);
  const [waitForm, setWaitForm] = useState({
    unitId: '',
    professionalId: '',
    patientId: '',
    serviceId: '',
    preferredWindow: 'Manhã (08h às 12h)',
    priority: 'NORMAL',
  });

  // Block modal
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockForm, setBlockForm] = useState({
    professionalId: '',
    blockType: 'BLOCK',
    date: new Date().toISOString().slice(0, 10),
    startTime: '12:00',
    endTime: '13:00',
    reason: 'Intervalo / Bloqueio administrativo',
  });

  // Receipt modal
  const [receiptData, setReceiptData] = useState<Record<string, any> | null>(null);

  const canManageAll = [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(activeRole as never);

  const loadData = async () => {
    try {
      const [apptsRes, profRes, ovRes, blkRes] = await Promise.all([
        api.get<{ appointments: AppointmentItem[] }>('/api/v1/appointments'),
        api.get<{ professionals: typeof professionals }>('/api/v1/professionals'),
        api.get<{ units: typeof units; rooms: typeof rooms; services: typeof services }>('/api/v1/clinic/overview'),
        api.get<{ blocks: typeof blocks }>('/api/v1/blocks'),
      ]);
      setAppointments(apptsRes.appointments);
      setProfessionals(profRes.professionals);
      setUnits(ovRes.units);
      setRooms(ovRes.rooms);
      setServices(ovRes.services);
      setBlocks(blkRes.blocks);

      if (ovRes.units[0] && !apptForm.unitId) {
        setApptForm((f) => ({
          ...f,
          unitId: ovRes.units[0].id,
          roomId: ovRes.rooms[0]?.id || '',
          professionalId: profRes.professionals[0]?.id || '',
          serviceId: ovRes.services[0]?.id || '',
        }));
        setWaitForm((f) => ({
          ...f,
          unitId: ovRes.units[0].id,
          professionalId: profRes.professionals[0]?.id || '',
          serviceId: ovRes.services[0]?.id || '',
        }));
        setBlockForm((f) => ({
          ...f,
          professionalId: profRes.professionals[0]?.id || '',
        }));
      }

      if (canManageAll) {
        const [patRes, waitRes] = await Promise.all([
          api.get<{ patients: typeof patients }>('/api/v1/patients'),
          api.get<{ waitingList: typeof waitingList }>('/api/v1/waiting-list'),
        ]);
        setPatients(patRes.patients);
        setWaitingList(waitRes.waitingList);
        if (patRes.patients[0] && !apptForm.patientId) {
          setApptForm((f) => ({ ...f, patientId: patRes.patients[0].id }));
          setWaitForm((f) => ({ ...f, patientId: patRes.patients[0].id }));
        }
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar agenda.', 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await api.patch(`/api/v1/appointments/${id}`, { status });
      onToast(`Status atualizado para ${STATUS_LABELS[status]?.label || status}.`);
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao atualizar status.', 'error');
    }
  };

  const handleOpenReceipt = async (id: string) => {
    try {
      const res = await api.get<{ receipt: Record<string, any> }>(`/api/v1/appointments/${id}/receipt`);
      setReceiptData(res.receipt);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao gerar comprovante.', 'error');
    }
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const startIso = new Date(`${apptForm.date}T${apptForm.time}:00-03:00`).toISOString();
      const res = await api.post<{ message: string }>('/api/v1/appointments', {
        unitId: apptForm.unitId,
        roomId: apptForm.roomId || null,
        professionalId: apptForm.professionalId,
        patientId: apptForm.patientId,
        serviceId: apptForm.serviceId,
        startAtUtc: startIso,
        isWalkIn: apptForm.isWalkIn,
        recurrenceCount: Number(apptForm.recurrenceCount),
        notesAdmin: apptForm.notesAdmin || null,
      });
      onToast(res.message);
      setCreateOpen(false);
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar agendamento.', 'error');
    }
  };

  const todayYmd = new Date().toISOString().slice(0, 10);

  const filteredAppointments = appointments.filter((a) => {
    if (filterProf && a.professionalId !== filterProf) return false;
    if (filterUnit && a.unitId !== filterUnit) return false;
    const apptYmd = a.startAtUtc.slice(0, 10);
    if (mode === 'queue') {
      return apptYmd === todayYmd || a.status === AppointmentStatus.CHECKED_IN;
    }
    if (viewType === 'day') return apptYmd === selectedDate;
    if (viewType === 'week') {
      const base = new Date(`${selectedDate}T00:00:00Z`).getTime();
      const t = new Date(`${apptYmd}T00:00:00Z`).getTime();
      return Math.abs(t - base) <= 6 * 24 * 3600_000;
    }
    return apptYmd.slice(0, 7) === selectedDate.slice(0, 7);
  });

  const checkedInQueue = appointments
    .filter((a) => a.status === AppointmentStatus.CHECKED_IN)
    .sort((a, b) => (a.queueOrder ?? 999) - (b.queueOrder ?? 999));

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'calendar' && (
            <div className="flex items-center gap-1 p-1 bg-white border border-[#E3EAE6] rounded-xl">
              {[
                { id: 'day', label: 'Dia' },
                { id: 'week', label: 'Semana' },
                { id: 'month', label: 'Mês' },
                ...(canManageAll ? [{ id: 'waiting', label: 'Lista de espera' }] : []),
                { id: 'blocks', label: 'Bloqueios' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setViewType(t.id as typeof viewType)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    viewType === t.id ? 'bg-[#134E52] text-white' : 'text-[#68756F] hover:text-[#26332E]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {mode === 'calendar' && !['waiting', 'blocks'].includes(viewType) && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-[#E3EAE6] rounded-xl"
            />
          )}

          {canManageAll && (
            <>
              <select
                value={filterProf}
                onChange={(e) => setFilterProf(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-[#E3EAE6] rounded-xl"
              >
                <option value="">Todos os profissionais</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>{p.fullName}</option>
                ))}
              </select>
              <select
                value={filterUnit}
                onChange={(e) => setFilterUnit(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-[#E3EAE6] rounded-xl"
              >
                <option value="">Todas as unidades</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {viewType === 'waiting' && canManageAll ? (
            <Button size="sm" onClick={() => setWaitOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Adicionar à fila de espera</span>
            </Button>
          ) : viewType === 'blocks' ? (
            <Button size="sm" onClick={() => setBlockOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Novo bloqueio / férias</span>
            </Button>
          ) : canManageAll ? (
            <Button size="sm" variant="coral" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Agendar consulta</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Reception Queue Highlight */}
      {mode === 'queue' && (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#134E52] flex items-center gap-2">
              <ListChecks className="w-4 h-4" />
              <span>Fila de Atendimento em Espera (Ordem de Check-in)</span>
            </h2>
            <span className="text-xs font-mono text-[#68756F] tabular-nums">
              {checkedInQueue.length} aguardando
            </span>
          </div>
          {checkedInQueue.length === 0 ? (
            <p className="text-xs text-[#68756F]">Nenhum paciente aguardando chamada após check-in.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {checkedInQueue.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[#388D72]">Senha #{item.queueOrder ?? 1}</p>
                    <p className="text-sm font-semibold text-[#26332E] truncate">{item.patientName}</p>
                    <p className="text-xs text-[#68756F] truncate">
                      {item.professionalName} · {item.roomName || item.unitName}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => handleStatusChange(item.id, AppointmentStatus.IN_PROGRESS)}
                  >
                    Chamar
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Waiting List View */}
      {viewType === 'waiting' && mode === 'calendar' ? (
        waitingList.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-5 h-5" />}
            title="Lista de espera vazia"
            description="Pacientes que aguardam encaixe ou horário específico aparecerão aqui."
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] divide-y divide-[#EEF3F0]">
            {waitingList.map((w) => (
              <div key={w.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#26332E]">
                    {w.patientName} · <span className="text-xs font-normal text-[#68756F]">{w.patientPhone}</span>
                  </p>
                  <p className="text-xs text-[#68756F]">
                    {w.serviceName} · {w.professionalName || 'Qualquer profissional'} · Janela: {w.preferredWindow} · Prioridade: {w.priority}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusIndicator tone={w.status === 'WAITING' ? 'warning' : 'success'} label={w.status} />
                  {w.status === 'WAITING' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setApptForm((f) => ({
                          ...f,
                          patientId: w.patientId,
                          serviceId: w.serviceId,
                          unitId: w.unitId,
                          professionalId: w.professionalId || f.professionalId,
                        }));
                        setCreateOpen(true);
                      }}
                    >
                      Converter em agenda
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : viewType === 'blocks' && mode === 'calendar' ? (
        blocks.length === 0 ? (
          <EmptyState
            icon={<Calendar className="w-5 h-5" />}
            title="Nenhum bloqueio cadastrado"
            description="Cadastre intervalos, férias ou feriados para impedir conflitos de agendamento."
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] divide-y divide-[#EEF3F0]">
            {blocks.map((b) => (
              <div key={b.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#26332E]">{b.professionalName}</p>
                  <p className="text-xs text-[#68756F]">
                    {b.blockType} · {formatDateBR(b.startAtUtc)} {formatTimeBR(b.startAtUtc)} até {formatTimeBR(b.endAtUtc)} · {b.reason}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredAppointments.length === 0 ? (
        <EmptyState
          icon={<Calendar className="w-5 h-5" />}
          title="Nenhum agendamento no período"
          description="Ajuste o filtro de data ou crie um novo agendamento para iniciar."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EEF3F0] text-[11px] font-semibold text-[#68756F]">
                  <th className="py-3 px-5">Data e Horário</th>
                  <th className="py-3 px-4">Paciente</th>
                  <th className="py-3 px-4">Profissional / Sala</th>
                  <th className="py-3 px-4">Serviço</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0] text-sm">
                {filteredAppointments.map((a) => {
                  const st = STATUS_LABELS[a.status] || { label: a.status, tone: 'neutral' as const };
                  return (
                    <tr key={a.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-5 font-mono text-xs text-[#26332E] tabular-nums whitespace-nowrap">
                        <p className="font-semibold">{formatDateBR(a.startAtUtc)}</p>
                        <p className="text-[#68756F]">
                          {formatTimeBR(a.startAtUtc)} – {formatTimeBR(a.endAtUtc)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#26332E]">{a.patientName}</p>
                        <p className="text-xs text-[#68756F]">{a.patientPhone}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-xs font-medium text-[#26332E]">{a.professionalName}</p>
                        <p className="text-xs text-[#68756F]">
                          {a.unitName} · {a.roomName || 'Sem sala definida'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#26332E]">
                        <p>{a.serviceName}</p>
                        <p className="text-[#68756F] font-mono tabular-nums">{formatCurrencyBRL(a.priceCents)}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator tone={st.tone} label={st.label} />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {a.status === AppointmentStatus.SCHEDULED && canManageAll && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleStatusChange(a.id, AppointmentStatus.CONFIRMED)}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Confirmar</span>
                            </Button>
                          )}
                          {[AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED].includes(a.status as never) &&
                            canManageAll && (
                              <Button
                                size="sm"
                                onClick={() => handleStatusChange(a.id, AppointmentStatus.CHECKED_IN)}
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Check-in</span>
                              </Button>
                            )}
                          {activeRole === UserRole.PROFESSIONAL &&
                            onStartClinicalEncounter &&
                            ![AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW].includes(a.status as never) && (
                              <Button
                                size="sm"
                                onClick={() => onStartClinicalEncounter(a.id)}
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>
                                  {a.status === AppointmentStatus.COMPLETED
                                    ? 'Ver prontuário'
                                    : a.status === AppointmentStatus.IN_PROGRESS
                                    ? 'Continuar atendimento'
                                    : 'Iniciar atendimento'}
                                </span>
                              </Button>
                            )}
                          {canManageAll &&
                            [AppointmentStatus.CHECKED_IN, AppointmentStatus.IN_PROGRESS].includes(a.status as never) && (
                              <Button
                                size="sm"
                                onClick={() => handleStatusChange(a.id, AppointmentStatus.COMPLETED)}
                              >
                                Concluir
                              </Button>
                            )}
                          {canManageAll && (
                            <button
                              type="button"
                              onClick={() => handleOpenReceipt(a.id)}
                              title="Emitir comprovante administrativo"
                              className="p-1.5 rounded-lg border border-[#DCE5E0] text-[#26332E] hover:bg-[#F3F6F5] cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {![AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW].includes(
                            a.status as never
                          ) && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(a.id, AppointmentStatus.CANCELLED)}
                              className="px-2 py-1 text-xs text-[#C45151] hover:underline cursor-pointer"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Appointment Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo Agendamento"
        subtitle="Validação transacional anti-conflito de profissional, sala e bloqueios."
        maxWidth="lg"
      >
        <form onSubmit={handleCreateAppointment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Paciente" required>
              <select
                required
                value={apptForm.patientId}
                onChange={(e) => setApptForm({ ...apptForm, patientId: e.target.value })}
                className={inputClassName}
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.fullName}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Profissional" required>
              <select
                required
                value={apptForm.professionalId}
                onChange={(e) => setApptForm({ ...apptForm, professionalId: e.target.value })}
                className={inputClassName}
              >
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>{p.fullName} · {p.specialty}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Unidade" required>
              <select
                required
                value={apptForm.unitId}
                onChange={(e) => setApptForm({ ...apptForm, unitId: e.target.value })}
                className={inputClassName}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Sala / Recurso">
              <select
                value={apptForm.roomId}
                onChange={(e) => setApptForm({ ...apptForm, roomId: e.target.value })}
                className={inputClassName}
              >
                <option value="">Sem sala fixa</option>
                {rooms
                  .filter((r) => r.unitId === apptForm.unitId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
              </select>
            </FormField>
            <FormField label="Serviço" required>
              <select
                required
                value={apptForm.serviceId}
                onChange={(e) => setApptForm({ ...apptForm, serviceId: e.target.value })}
                className={inputClassName}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.durationMinutes}m · {formatCurrencyBRL(s.priceCents)})
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Data" required>
              <input
                type="date"
                required
                value={apptForm.date}
                onChange={(e) => setApptForm({ ...apptForm, date: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Horário inicial" required>
              <input
                type="time"
                required
                value={apptForm.time}
                onChange={(e) => setApptForm({ ...apptForm, time: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Recorrência (sessões semanais)">
              <input
                type="number"
                min={1}
                max={12}
                value={apptForm.recurrenceCount}
                onChange={(e) => setApptForm({ ...apptForm, recurrenceCount: Number(e.target.value) })}
                className={`${inputClassName} font-mono`}
              />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
            <input
              type="checkbox"
              checked={apptForm.isWalkIn}
              onChange={(e) => setApptForm({ ...apptForm, isWalkIn: e.target.checked })}
            />
            <span>Encaixe autorizado (permite sobreposição quando aprovado pela recepção/gestão)</span>
          </label>
          <FormField label="Observações administrativas">
            <input
              type="text"
              value={apptForm.notesAdmin}
              onChange={(e) => setApptForm({ ...apptForm, notesAdmin: e.target.value })}
              className={inputClassName}
              placeholder="Apenas orientações administrativas de recepção..."
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button type="submit">Confirmar agendamento</Button>
          </div>
        </form>
      </Modal>

      {/* Waiting List Modal */}
      <Modal open={waitOpen} onClose={() => setWaitOpen(false)} title="Adicionar à Lista de Espera" maxWidth="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/api/v1/waiting-list', waitForm);
              onToast('Paciente incluído na lista de espera.');
              setWaitOpen(false);
              loadData();
            } catch (err: unknown) {
              onToast(err instanceof Error ? err.message : 'Erro ao salvar lista de espera.', 'error');
            }
          }}
          className="space-y-3"
        >
          <FormField label="Paciente" required>
            <select value={waitForm.patientId} onChange={(e) => setWaitForm({ ...waitForm, patientId: e.target.value })} className={inputClassName}>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
            </select>
          </FormField>
          <FormField label="Janela preferencial" required>
            <input required value={waitForm.preferredWindow} onChange={(e) => setWaitForm({ ...waitForm, preferredWindow: e.target.value })} className={inputClassName} />
          </FormField>
          <FormField label="Prioridade">
            <select value={waitForm.priority} onChange={(e) => setWaitForm({ ...waitForm, priority: e.target.value })} className={inputClassName}>
              <option value="NORMAL">Normal</option>
              <option value="ALTA">Alta</option>
            </select>
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setWaitOpen(false)}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </div>
        </form>
      </Modal>

      {/* Block Modal */}
      <Modal open={blockOpen} onClose={() => setBlockOpen(false)} title="Novo Bloqueio de Agenda" maxWidth="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/api/v1/blocks', {
                professionalId: blockForm.professionalId,
                blockType: blockForm.blockType,
                startAtUtc: new Date(`${blockForm.date}T${blockForm.startTime}:00-03:00`).toISOString(),
                endAtUtc: new Date(`${blockForm.date}T${blockForm.endTime}:00-03:00`).toISOString(),
                reason: blockForm.reason,
              });
              onToast('Bloqueio registrado na agenda.');
              setBlockOpen(false);
              loadData();
            } catch (err: unknown) {
              onToast(err instanceof Error ? err.message : 'Erro ao criar bloqueio.', 'error');
            }
          }}
          className="space-y-3"
        >
          <FormField label="Profissional" required>
            <select value={blockForm.professionalId} onChange={(e) => setBlockForm({ ...blockForm, professionalId: e.target.value })} className={inputClassName}>
              {professionals.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-3 gap-2">
            <FormField label="Data" required>
              <input type="date" value={blockForm.date} onChange={(e) => setBlockForm({ ...blockForm, date: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="Início" required>
              <input type="time" value={blockForm.startTime} onChange={(e) => setBlockForm({ ...blockForm, startTime: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="Fim" required>
              <input type="time" value={blockForm.endTime} onChange={(e) => setBlockForm({ ...blockForm, endTime: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <FormField label="Motivo" required>
            <input required value={blockForm.reason} onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })} className={inputClassName} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setBlockOpen(false)}>Cancelar</Button>
            <Button type="submit">Criar bloqueio</Button>
          </div>
        </form>
      </Modal>

      {/* Administrative Receipt Modal */}
      <Modal
        open={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        title="Comprovante Administrativo de Atendimento"
        subtitle={receiptData ? `Documento ${receiptData.receiptNumber}` : undefined}
        maxWidth="sm"
      >
        {receiptData && (
          <div className="space-y-4 text-xs text-[#26332E]">
            <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-2">
              <p className="font-semibold text-sm text-[#134E52]">{receiptData.clinicName}</p>
              <p className="text-[#68756F]">CNPJ: {receiptData.clinicCnpj} · {receiptData.unitName}</p>
              <hr className="border-[#E3EAE6]" />
              <p><span className="text-[#68756F]">Paciente:</span> <strong>{receiptData.patientName}</strong></p>
              <p><span className="text-[#68756F]">Profissional:</span> {receiptData.professionalName} ({receiptData.councilType}/{receiptData.councilUf} {receiptData.councilNumber})</p>
              <p><span className="text-[#68756F]">Serviço:</span> {receiptData.serviceName}</p>
              <p><span className="text-[#68756F]">Data/Hora:</span> {formatDateBR(receiptData.startAtUtc)} · {formatTimeBR(receiptData.startAtUtc)}</p>
              <p><span className="text-[#68756F]">Situação:</span> {STATUS_LABELS[receiptData.status]?.label || receiptData.status}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir</span>
              </Button>
              <Button onClick={() => setReceiptData(null)}>Fechar</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
