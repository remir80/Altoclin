import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  FolderOpen,
  HeartHandshake,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  type AuthUserDTO,
} from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator } from '@conectaclin/ui';

interface PatientPortalProps {
  user: AuthUserDTO;
  section: 'home' | 'appointments' | 'professionals' | 'documents';
  onNavigate: (tab: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function PatientPortalView({ user, section, onNavigate, onToast }: PatientPortalProps) {
  const [appointments, setAppointments] = useState<Array<Record<string, any>>>([]);
  const [professionals, setProfessionals] = useState<Array<Record<string, any>>>([]);
  const [documents, setDocuments] = useState<Array<Record<string, any>>>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; priceCents: number }>>([]);

  // Modals
  const [detailAppt, setDetailAppt] = useState<Record<string, any> | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Record<string, any> | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('10:00');

  const [bookOpen, setBookOpen] = useState(false);
  const [bookForm, setBookForm] = useState({
    unitId: '',
    professionalId: '',
    serviceId: '',
    date: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
    time: '10:00',
  });

  const [docContentModal, setDocContentModal] = useState<{ title: string; content: string } | null>(null);
  const [docVerifyModal, setDocVerifyModal] = useState<{
    title: string;
    valid: boolean;
    tamperDetected: boolean;
    verificationCode: string | null;
    expectedDocumentHash: string | null;
    signatures: Array<{ signerName: string; level: string; signedAt: string; councilLabel: string | null }>;
  } | null>(null);
  const [calMonth, setCalMonth] = useState(() => new Date());

  const loadData = async () => {
    try {
      const [aRes, pRes, dRes, ovRes] = await Promise.all([
        api.get<{ appointments: typeof appointments }>('/api/v1/appointments'),
        api.get<{ professionals: typeof professionals }>('/api/v1/professionals'),
        api.get<{ documents: typeof documents }>('/api/v1/documents'),
        api.get<{ units: typeof units; services: typeof services }>('/api/v1/clinic/overview'),
      ]);
      setAppointments(aRes.appointments);
      setProfessionals(pRes.professionals);
      setDocuments(dRes.documents);
      setUnits(ovRes.units);
      setServices(ovRes.services);
      if (ovRes.units[0] && !bookForm.unitId) {
        setBookForm((f) => ({
          ...f,
          unitId: ovRes.units[0].id,
          professionalId: pRes.professionals[0]?.id || '',
          serviceId: ovRes.services[0]?.id || '',
        }));
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar portal.', 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, [section]);

  const nextAppt = appointments.find(
    (a) =>
      ['SCHEDULED', 'CONFIRMED'].includes(a.status) &&
      new Date(a.startAtUtc).getTime() >= Date.now() - 3600_000
  );

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user.patientId) return;
    try {
      const startAtUtc = new Date(`${bookForm.date}T${bookForm.time}:00-03:00`).toISOString();
      await api.post('/api/v1/appointments', {
        unitId: bookForm.unitId,
        professionalId: bookForm.professionalId,
        patientId: user.patientId,
        serviceId: bookForm.serviceId,
        startAtUtc,
      });
      onToast('Consulta solicitada e agendada com sucesso.');
      setBookOpen(false);
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao agendar consulta.', 'error');
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    try {
      const start = new Date(`${rescheduleDate}T${rescheduleTime}:00-03:00`);
      const end = new Date(start.getTime() + (rescheduleTarget.durationMinutes || 50) * 60_000);
      await api.patch(`/api/v1/appointments/${rescheduleTarget.id}`, {
        status: 'SCHEDULED',
        startAtUtc: start.toISOString(),
        endAtUtc: end.toISOString(),
        expectedUpdatedAt: rescheduleTarget.updatedAt || undefined,
      });
      onToast('Consulta reagendada.');
      setRescheduleTarget(null);
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao reagendar.', 'error');
      loadData();
    }
  };

  const handleCancelAppt = async (id: string) => {
    const target = appointments.find((a) => a.id === id);
    try {
      await api.patch(`/api/v1/appointments/${id}`, {
        status: 'CANCELLED',
        reason: 'Cancelado pelo paciente no portal.',
        expectedUpdatedAt: target?.updatedAt || undefined,
      });
      onToast('Consulta cancelada conforme regras da clínica.');
      loadData();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Não foi possível cancelar.', 'error');
      loadData();
    }
  };

  const openDocument = async (docId: string) => {
    try {
      const res = await api.get<{ title: string; content: string }>(`/api/v1/documents/${docId}/content`);
      setDocContentModal(res);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Documento indisponível.', 'error');
    }
  };

  const downloadIssuedPdf = async (issuedDocumentId: string, title: string) => {
    try {
      const blob = await api.fetchBlob(`/api/v1/document-library/issued/${issuedDocumentId}/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/[^\w.-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao baixar PDF.', 'error');
    }
  };

  const verifyIssuedDoc = async (issuedDocumentId: string, title: string) => {
    try {
      const res = await api.post<{
        verification: {
          valid: boolean;
          tamperDetected: boolean;
          verificationCode: string | null;
          expectedDocumentHash: string | null;
          signatures: Array<{
            signerName: string;
            signatureLevel: string;
            signedAt: string;
            signerCouncil: string | null;
          }>;
        };
      }>(`/api/v1/document-library/issued/${issuedDocumentId}/verify`);
      setDocVerifyModal({
        title,
        valid: res.verification.valid,
        tamperDetected: res.verification.tamperDetected,
        verificationCode: res.verification.verificationCode,
        expectedDocumentHash: res.verification.expectedDocumentHash,
        signatures: res.verification.signatures.map((s) => ({
          signerName: s.signerName,
          level: s.signatureLevel,
          signedAt: s.signedAt,
          councilLabel: s.signerCouncil,
        })),
      });
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao verificar documento.', 'error');
    }
  };

  if (section === 'appointments') {
    return (
      <div className="space-y-5">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#68756F]">Acompanhe suas próximas consultas e seu histórico.</p>
          <Button size="sm" variant="coral" onClick={() => setBookOpen(true)}>
            <CalendarPlus className="w-4 h-4" />
            <span>Agendar consulta</span>
          </Button>
        </div>
        {appointments.length === 0 ? (
          <EmptyState
            icon={<Calendar className="w-5 h-5" />}
            title="Nenhuma consulta agendada"
            description="Solicite seu próximo horário com os profissionais da clínica."
            action={<Button onClick={() => setBookOpen(true)}>Agendar consulta</Button>}
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] divide-y divide-[#EEF3F0]">
            {appointments.map((a) => (
              <div key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#26332E]">
                    {a.serviceName} · {a.professionalName}
                  </p>
                  <p className="text-xs text-[#68756F] font-mono tabular-nums">
                    {formatDateBR(a.startAtUtc)} · {formatTimeBR(a.startAtUtc)} – {formatTimeBR(a.endAtUtc)} · {a.unitName} · {a.status}
                  </p>
                </div>
                {['SCHEDULED', 'CONFIRMED'].includes(a.status) && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setRescheduleTarget(a);
                        setRescheduleDate(a.startAtUtc.slice(0, 10));
                      }}
                    >
                      Reagendar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleCancelAppt(a.id)} className="text-[#C45151]">
                      Cancelar
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'professionals') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {professionals.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl border border-[#E3EAE6] p-5 flex items-center gap-4">
            {p.avatarUrl ? (
              <img src={p.avatarUrl} alt={p.fullName} referrerPolicy="no-referrer" className="w-14 h-14 rounded-full object-cover shrink-0" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-[#E8F3EE] text-[#134E52] font-semibold flex items-center justify-center shrink-0">
                {p.fullName.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#26332E] truncate">{p.fullName}</p>
              <p className="text-xs text-[#68756F]">
                {p.specialty} · {p.councilType} {p.councilNumber}
              </p>
              <button
                type="button"
                onClick={() => {
                  setBookForm((f) => ({ ...f, professionalId: p.id }));
                  setBookOpen(true);
                }}
                className="text-xs font-medium text-[#388D72] hover:underline mt-1.5 cursor-pointer"
              >
                Agendar com este profissional
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (section === 'documents') {
    return (
      <>
        {documents.length === 0 ? (
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="Nenhum documento disponibilizado"
            description="Apenas documentos formalmente liberados pelo profissional ou pela clínica ficam visíveis aqui."
          />
        ) : (
          <div className="bg-white rounded-2xl border border-[#E3EAE6] divide-y divide-[#EEF3F0]">
            {documents.map((d) => (
              <div key={d.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-[#26332E]">{d.title}</p>
                    {d.issuedDocumentId && Number(d.signatureCount || 0) > 0 && (
                      <StatusIndicator tone="success" label="Assinado" />
                    )}
                  </div>
                  <p className="text-xs text-[#68756F]">
                    {d.category} · Liberado em {d.releasedAt ? formatDateBR(d.releasedAt) : formatDateBR(d.createdAt)}
                    {d.verificationCode ? ` · Código ${d.verificationCode}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {d.issuedDocumentId ? (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => verifyIssuedDoc(d.issuedDocumentId, d.title)}>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Verificar assinatura</span>
                      </Button>
                      <Button size="sm" onClick={() => downloadIssuedPdf(d.issuedDocumentId, d.title)}>
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar PDF</span>
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => openDocument(d.id)}>
                      Visualizar
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <Modal open={Boolean(docContentModal)} onClose={() => setDocContentModal(null)} title={docContentModal?.title || 'Documento'} maxWidth="md">
          <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-sm text-[#26332E] whitespace-pre-wrap leading-relaxed">
            {docContentModal?.content}
          </div>
        </Modal>

        <Modal
          open={Boolean(docVerifyModal)}
          onClose={() => setDocVerifyModal(null)}
          title="Verificação de Autenticidade e Assinatura"
          subtitle={docVerifyModal?.title}
          maxWidth="md"
        >
          {docVerifyModal && (
            <div className="space-y-4 text-xs text-[#26332E]">
              <div
                className={`p-3.5 rounded-xl border ${
                  docVerifyModal.valid
                    ? 'bg-[#E8F3EE] border-[#BFE0D0] text-[#134E52]'
                    : 'bg-[#FDF2F2] border-[#F0C8C8] text-[#B84141]'
                }`}
              >
                <p className="font-bold">
                  {docVerifyModal.valid
                    ? 'Documento íntegro e sem alterações após a assinatura.'
                    : 'Atenção: divergência detectada na verificação de integridade.'}
                </p>
                {docVerifyModal.verificationCode && (
                  <p className="font-mono mt-1">Código: {docVerifyModal.verificationCode}</p>
                )}
                {docVerifyModal.expectedDocumentHash && (
                  <p className="font-mono break-all mt-1 text-[11px]">SHA-256: {docVerifyModal.expectedDocumentHash}</p>
                )}
              </div>
              {docVerifyModal.signatures.length > 0 && (
                <div className="space-y-2">
                  <p className="font-semibold text-[#134E52]">Assinaturas registradas</p>
                  {docVerifyModal.signatures.map((sig, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6]">
                      <p className="font-semibold">
                        {sig.signerName} {sig.councilLabel ? `· ${sig.councilLabel}` : ''}
                      </p>
                      <p className="text-[#68756F]">
                        Nível: {sig.level} · Em {formatDateTimeBR(sig.signedAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-end">
                <Button onClick={() => setDocVerifyModal(null)}>Fechar</Button>
              </div>
            </div>
          )}
        </Modal>
      </>
    );
  }

  // HOME — Layout fiel à referência visual ConectaClin
  const year = calMonth.getFullYear();
  const month = calMonth.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const apptDays = new Set(
    appointments
      .filter((a) => {
        const d = new Date(a.startAtUtc);
        return d.getFullYear() === year && d.getMonth() === month && a.status !== 'CANCELLED';
      })
      .map((a) => new Date(a.startAtUtc).getDate())
  );

  return (
    <div className="space-y-5">
      {/* Row 1: Próxima consulta + Acessos rápidos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Próxima consulta */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E3EAE6] p-6 flex flex-col justify-between">
          <div className="flex items-center gap-2 text-[#134E52] mb-4">
            <Calendar className="w-4 h-4" />
            <h2 className="text-base font-semibold text-[#26332E]">Próxima consulta</h2>
          </div>

          {nextAppt ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                {nextAppt.professionalAvatar ? (
                  <img
                    src={nextAppt.professionalAvatar}
                    alt={nextAppt.professionalName}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border border-[#E3EAE6] shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-[#E8F3EE] text-[#134E52] font-semibold flex items-center justify-center shrink-0">
                    {nextAppt.professionalName.slice(0, 2)}
                  </div>
                )}
                <div className="space-y-1">
                  <p className="font-display text-base font-bold text-[#26332E]">{nextAppt.professionalName}</p>
                  <p className="text-xs text-[#68756F]">
                    {nextAppt.specialty} · {nextAppt.councilType} {nextAppt.councilNumber}
                  </p>
                  <div className="pt-1 space-y-0.5 text-xs text-[#26332E] font-mono tabular-nums">
                    <p className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#388D72]" />
                      <span>{formatDateBR(nextAppt.startAtUtc)}</span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#388D72]" />
                      <span>
                        {formatTimeBR(nextAppt.startAtUtc)} – {formatTimeBR(nextAppt.endAtUtc)}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 min-w-[165px]">
                <Button variant="coral" size="sm" onClick={() => setDetailAppt(nextAppt)}>
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Ver detalhes</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setRescheduleTarget(nextAppt);
                    setRescheduleDate(nextAppt.startAtUtc.slice(0, 10));
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reagendar</span>
                </Button>
                <button
                  type="button"
                  onClick={() => handleCancelAppt(nextAppt.id)}
                  className="text-xs font-medium text-[#C45151] hover:underline py-1 cursor-pointer"
                >
                  Cancelar consulta
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-4 py-2">
              <p className="text-sm text-[#68756F]">Nenhuma consulta futura agendada no momento.</p>
              <Button variant="coral" size="sm" onClick={() => setBookOpen(true)}>
                Agendar consulta
              </Button>
            </div>
          )}
        </div>

        {/* Acessos rápidos */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E3EAE6] p-6">
          <h2 className="text-base font-semibold text-[#26332E] mb-4">Acessos rápidos</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-3">
            {[
              { label: 'Agendar consulta', icon: CalendarPlus, bg: 'bg-[#E8F3EE]', iconColor: 'text-[#134E52]', action: () => setBookOpen(true) },
              { label: 'Meus documentos', icon: FolderOpen, bg: 'bg-[#EEF5F2]', iconColor: 'text-[#388D72]', action: () => onNavigate('documents') },
              { label: 'Minhas consultas', icon: Calendar, bg: 'bg-[#FDEEEB]', iconColor: 'text-[#E47056]', action: () => onNavigate('appointments') },
              { label: 'Profissionais', icon: Users, bg: 'bg-[#E9F2F3]', iconColor: 'text-[#134E52]', action: () => onNavigate('professionals') },
            ].map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.label}
                  type="button"
                  onClick={tile.action}
                  className={`${tile.bg} rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2 hover:brightness-95 transition-all cursor-pointer`}
                >
                  <Icon className={`w-5 h-5 ${tile.iconColor}`} />
                  <span className="text-xs font-medium text-[#26332E] leading-tight">{tile.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Minha agenda + Meus profissionais + Meus documentos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Mini Calendar */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#26332E]">Minha agenda</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Mês anterior"
                onClick={() => setCalMonth(new Date(year, month - 1, 1))}
                className="p-1 rounded-lg hover:bg-[#F3F6F5] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-[#26332E] capitalize min-w-[110px] text-center">
                {new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(calMonth)}
              </span>
              <button
                type="button"
                aria-label="Próximo mês"
                onClick={() => setCalMonth(new Date(year, month + 1, 1))}
                className="p-1 rounded-lg hover:bg-[#F3F6F5] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[#68756F] font-medium">
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, idx) => (
              <div key={idx} className="py-1">{d}</div>
            ))}
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const hasAppt = apptDays.has(day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => onNavigate('appointments')}
                  className={`py-1.5 rounded-full text-xs font-mono tabular-nums cursor-pointer ${
                    hasAppt
                      ? 'bg-[#134E52] text-white font-semibold'
                      : 'text-[#26332E] hover:bg-[#F3F6F5]'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>

        {/* Meus profissionais */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E3EAE6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#26332E]">Meus profissionais</h2>
            <button
              type="button"
              onClick={() => onNavigate('professionals')}
              className="text-xs font-medium text-[#134E52] hover:underline cursor-pointer"
            >
              Ver todos
            </button>
          </div>
          <div className="divide-y divide-[#EEF3F0]">
            {professionals.slice(0, 3).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onNavigate('professionals')}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAF9] rounded-xl px-1 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {p.avatarUrl ? (
                    <img src={p.avatarUrl} alt={p.fullName} referrerPolicy="no-referrer" className="w-10 h-10 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#E8F3EE] text-[#134E52] text-xs font-semibold flex items-center justify-center shrink-0">
                      {p.fullName.slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#26332E] truncate">{p.fullName}</p>
                    <p className="text-xs text-[#68756F] truncate">{p.specialty}</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#68756F] shrink-0" />
              </button>
            ))}
          </div>
        </div>

        {/* Right column cards: Informações administrativas + Meus documentos */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="flex-1 bg-white rounded-2xl border border-[#E3EAE6] p-6 flex items-center justify-between gap-4 text-left hover:border-[#C5D6CE] transition-colors cursor-pointer"
          >
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#26332E]">Histórico de consultas</h3>
              <p className="text-xs text-[#68756F] leading-relaxed">
                Consulte datas, comparecimentos e orientações administrativas.
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-[#134E52] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="flex-1 bg-white rounded-2xl border border-[#E3EAE6] p-6 flex items-center justify-between gap-4 text-left hover:border-[#C5D6CE] transition-colors cursor-pointer"
          >
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#26332E]">Meus documentos</h3>
              <p className="text-xs text-[#68756F] leading-relaxed">
                {documents.length} documento(s) liberado(s) pela sua equipe de cuidado.
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-[#134E52] shrink-0" />
          </button>
        </div>
      </div>

      {/* Row 3: Botanical Wellness Banner */}
      <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden flex flex-col sm:flex-row items-center justify-between">
        <div className="p-6 flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-[#FDEEEB] text-[#E47056] flex items-center justify-center shrink-0">
            <HeartHandshake className="w-5 h-5" />
          </div>
          <div>
            <p className="font-display text-sm sm:text-base font-semibold text-[#26332E]">
              Cuidar da sua saúde é um compromisso contínuo.
            </p>
            <p className="text-xs text-[#68756F]">
              Mantenha seus acompanhamentos em dia e conte com a equipe multiprofissional da clínica.
            </p>
          </div>
        </div>
        <img
          src="/src/assets/images/banner_botanical_health_1794509159920.jpg"
          alt="Folhas botânicas de bem-estar"
          referrerPolicy="no-referrer"
          className="w-full sm:w-56 h-24 object-cover"
        />
      </div>

      {/* Book Appointment Modal */}
      <Modal open={bookOpen} onClose={() => setBookOpen(false)} title="Solicitar / Agendar Consulta" maxWidth="md">
        <form onSubmit={handleBook} className="space-y-4">
          <FormField label="Unidade" required>
            <select value={bookForm.unitId} onChange={(e) => setBookForm({ ...bookForm, unitId: e.target.value })} className={inputClassName}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </FormField>
          <FormField label="Profissional" required>
            <select value={bookForm.professionalId} onChange={(e) => setBookForm({ ...bookForm, professionalId: e.target.value })} className={inputClassName}>
              {professionals.map((p) => <option key={p.id} value={p.id}>{p.fullName} · {p.specialty}</option>)}
            </select>
          </FormField>
          <FormField label="Serviço" required>
            <select value={bookForm.serviceId} onChange={(e) => setBookForm({ ...bookForm, serviceId: e.target.value })} className={inputClassName}>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes}m · {formatCurrencyBRL(s.priceCents)})</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Data" required>
              <input type="date" required value={bookForm.date} onChange={(e) => setBookForm({ ...bookForm, date: e.target.value })} className={inputClassName} />
            </FormField>
            <FormField label="Horário" required>
              <input type="time" required value={bookForm.time} onChange={(e) => setBookForm({ ...bookForm, time: e.target.value })} className={inputClassName} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBookOpen(false)}>Cancelar</Button>
            <Button type="submit" variant="coral">Confirmar agendamento</Button>
          </div>
        </form>
      </Modal>

      {/* Details Modal */}
      <Modal open={Boolean(detailAppt)} onClose={() => setDetailAppt(null)} title="Detalhes da Consulta" maxWidth="sm">
        {detailAppt && (
          <div className="space-y-3 text-xs text-[#26332E]">
            <p><strong>Profissional:</strong> {detailAppt.professionalName} ({detailAppt.specialty})</p>
            <p><strong>Serviço:</strong> {detailAppt.serviceName}</p>
            <p><strong>Unidade:</strong> {detailAppt.unitName} · {detailAppt.roomName || 'Recepção informará a sala'}</p>
            <p><strong>Data e horário:</strong> {formatDateBR(detailAppt.startAtUtc)} · {formatTimeBR(detailAppt.startAtUtc)} – {formatTimeBR(detailAppt.endAtUtc)}</p>
            <p><strong>Orientação:</strong> {detailAppt.notesAdmin || 'Chegar com 10 minutos de antecedência.'}</p>
            <div className="flex justify-end pt-2">
              <Button onClick={() => setDetailAppt(null)}>Fechar</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reschedule Modal */}
      <Modal open={Boolean(rescheduleTarget)} onClose={() => setRescheduleTarget(null)} title="Reagendar Consulta" maxWidth="sm">
        <form onSubmit={handleReschedule} className="space-y-4">
          <FormField label="Nova data" required>
            <input type="date" required value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className={inputClassName} />
          </FormField>
          <FormField label="Novo horário" required>
            <input type="time" required value={rescheduleTime} onChange={(e) => setRescheduleTime(e.target.value)} className={inputClassName} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRescheduleTarget(null)}>Cancelar</Button>
            <Button type="submit">Salvar novo horário</Button>
          </div>
        </form>
      </Modal>

      {/* Document Viewer Modal */}
      <Modal open={Boolean(docContentModal)} onClose={() => setDocContentModal(null)} title={docContentModal?.title || 'Documento'} maxWidth="md">
        <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] text-sm text-[#26332E] whitespace-pre-wrap leading-relaxed">
          {docContentModal?.content}
        </div>
      </Modal>
    </div>
  );
}
