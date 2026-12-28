import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import {
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  type AuthUserDTO,
  type PrivacySettingsDTO,
  type RegisteredDeviceDTO,
} from '../../../../../packages/shared/src/index.ts';
import { ConectaClinMobileClient } from '../../api/client.ts';
import {
  checkBiometricAvailability,
  getBiometricLockPreference,
  setBiometricLockPreference,
} from '../../security/secureSession.ts';
import { isSyncConflictError } from '../../security/syncEngine.ts';
import { MOBILE_COLORS } from '../../theme/tokens.ts';
import {
  ActionButton,
  BannerAlert,
  BottomSheetModal,
  BottomTabBar,
  Card,
  ChipSelector,
  FieldInput,
  ScreenHeader,
  StatTile,
  StatusBadge,
} from '../../components/MobileUI.tsx';

type PatientTab = 'HOME' | 'APPOINTMENTS' | 'PROFESSIONALS' | 'DOCUMENTS' | 'PROFILE';

export function PatientMobileNavigator({
  user,
  client,
  isOnline,
  unreadNotificationsCount,
  onSyncTrigger,
  onLogout,
  onApiError,
}: {
  user: AuthUserDTO;
  client: ConectaClinMobileClient;
  isOnline: boolean;
  unreadNotificationsCount: number;
  onSyncTrigger: () => Promise<void>;
  onLogout: () => Promise<void>;
  onApiError: (err: unknown) => string;
}) {
  const [tab, setTab] = useState<PatientTab>('HOME');
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; title: string; message: string } | null>(null);

  // Core data
  const [appointments, setAppointments] = useState<Array<Record<string, any>>>([]);
  const [professionals, setProfessionals] = useState<Array<Record<string, any>>>([]);
  const [documents, setDocuments] = useState<Array<Record<string, any>>>([]);
  const [notifications, setNotifications] = useState<Array<{ id: string; type: string; title: string; message: string; readAt: string | null; createdAt: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; priceCents: number }>>([]);
  const [clinicRules, setClinicRules] = useState<{ cancellationPolicyHours: number; allowPatientSelfSchedule: boolean }>({
    cancellationPolicyHours: 24,
    allowPatientSelfSchedule: true,
  });

  // Profile & LGPD privacy
  const [profileForm, setProfileForm] = useState({
    name: user.name,
    phone: user.phone || '',
    socialName: '',
    address: '',
    emergencyContact: '',
    legalGuardian: '',
    insuranceInfo: '',
  });
  const [privacy, setPrivacy] = useState<PrivacySettingsDTO>({
    communicationConsent: true,
    allowInApp: true,
    allowPush: true,
    allowEmail: true,
    allowWhatsapp: true,
    allowAppointmentReminders: true,
    allowOperationalAlerts: true,
    biometricQuickLockRecommended: false,
    updatedAt: null,
  });
  const [devices, setDevices] = useState<RegisteredDeviceDTO[]>([]);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  // Filters & Bottom Sheets
  const [apptFilter, setApptFilter] = useState<'UPCOMING' | 'HISTORY'>('UPCOMING');
  const [bookSheetOpen, setBookSheetOpen] = useState(false);
  const [bookForm, setBookForm] = useState({
    unitId: '',
    professionalId: '',
    serviceId: '',
    date: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10),
    time: '10:00',
  });

  const [rescheduleTarget, setRescheduleTarget] = useState<Record<string, any> | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('10:00');

  const [docViewer, setDocViewer] = useState<{ title: string; content: string } | null>(null);
  const [docVerification, setDocVerification] = useState<{
    title: string;
    valid: boolean;
    verificationCode: string | null;
    expectedDocumentHash: string | null;
    signatures: Array<{ signerName: string; signatureLevel: string; signedAt: string; signerCouncil: string | null }>;
  } | null>(null);

  const [lostTarget, setLostTarget] = useState<RegisteredDeviceDTO | null>(null);
  const [lostReason, setLostReason] = useState('Perda ou roubo reportado pelo titular via aplicativo.');

  const loadAll = async () => {
    try {
      const [aRes, pRes, dRes, nRes, ovRes, profRes, privRes, devRes, bioAvail, bioPref] = await Promise.all([
        client.listAppointments(),
        client.listProfessionals(),
        client.listReleasedDocuments(),
        client.listNotifications(),
        client.getClinicOverview(),
        client.getProfile(),
        client.getPrivacySettings(),
        client.listDevices('self'),
        checkBiometricAvailability(),
        getBiometricLockPreference(),
      ]);

      setAppointments(aRes.appointments);
      setProfessionals(pRes.professionals);
      setDocuments(dRes.documents);
      setNotifications(nRes.notifications);
      setUnits(ovRes.units);
      setServices(ovRes.services);
      setClinicRules(ovRes.clinic.settings);
      setPrivacy(privRes.privacy);
      setDevices(devRes.devices);
      setBiometricSupported(bioAvail.supported && bioAvail.enrolled);
      setBiometricEnabled(bioPref);

      const pat = (profRes.patient || {}) as Record<string, string | null>;
      setProfileForm({
        name: String(profRes.profile.name || user.name),
        phone: String(profRes.profile.phone || ''),
        socialName: String(pat.socialName || ''),
        address: String(pat.address || ''),
        emergencyContact: String(pat.emergencyContact || ''),
        legalGuardian: String(pat.legalGuardian || ''),
        insuranceInfo: String(pat.insuranceInfo || ''),
      });

      if (ovRes.units[0] && !bookForm.unitId) {
        setBookForm((prev) => ({
          ...prev,
          unitId: ovRes.units[0].id,
          professionalId: pRes.professionals[0]?.id || '',
          serviceId: ovRes.services[0]?.id || '',
        }));
      }
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Sincronização', message: onApiError(err) });
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await onSyncTrigger();
    await loadAll();
    setRefreshing(false);
  };

  const handleBookAppointment = async () => {
    if (!user.patientId) return;
    setFeedback(null);
    try {
      const startAtUtc = new Date(`${bookForm.date}T${bookForm.time}:00-03:00`).toISOString();
      await client.createAppointment({
        unitId: bookForm.unitId,
        professionalId: bookForm.professionalId,
        patientId: user.patientId,
        serviceId: bookForm.serviceId,
        startAtUtc,
      });
      setBookSheetOpen(false);
      setFeedback({
        tone: 'success',
        title: 'Consulta agendada',
        message: 'Agendamento salvo no banco central e disponível imediatamente na Web e no celular.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Não foi possível agendar', message: onApiError(err) });
    }
  };

  const handleReschedule = async () => {
    if (!rescheduleTarget) return;
    setFeedback(null);
    try {
      const start = new Date(`${rescheduleDate}T${rescheduleTime}:00-03:00`);
      const end = new Date(start.getTime() + (Number(rescheduleTarget.durationMinutes) || 50) * 60_000);
      await client.updateAppointmentStatus(String(rescheduleTarget.id), {
        status: 'SCHEDULED',
        startAtUtc: start.toISOString(),
        endAtUtc: end.toISOString(),
        expectedUpdatedAt: rescheduleTarget.updatedAt ? String(rescheduleTarget.updatedAt) : undefined,
      });
      setRescheduleTarget(null);
      setFeedback({ tone: 'success', title: 'Reagendado', message: 'Novo horário salvo com sucesso.' });
      await loadAll();
    } catch (err) {
      if (isSyncConflictError(err)) {
        setRescheduleTarget(null);
        await loadAll();
      }
      setFeedback({
        tone: isSyncConflictError(err) ? 'warning' : 'error',
        title: isSyncConflictError(err) ? 'Conflito de sincronização detectado' : 'Erro ao reagendar',
        message: onApiError(err),
      });
    }
  };

  const handleCancel = async (appt: Record<string, any>) => {
    setFeedback(null);
    try {
      await client.updateAppointmentStatus(String(appt.id), {
        status: 'CANCELLED',
        reason: 'Cancelamento solicitado pelo paciente via aplicativo móvel.',
        expectedUpdatedAt: appt.updatedAt ? String(appt.updatedAt) : undefined,
      });
      setFeedback({ tone: 'success', title: 'Cancelada', message: 'Consulta cancelada conforme política da clínica.' });
      await loadAll();
    } catch (err) {
      if (isSyncConflictError(err)) await loadAll();
      setFeedback({ tone: 'error', title: 'Cancelamento bloqueado', message: onApiError(err) });
    }
  };

  const handleOpenDocument = async (doc: Record<string, any>) => {
    try {
      const res = await client.getReleasedDocumentContent(String(doc.id));
      setDocViewer(res);
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Documento', message: onApiError(err) });
    }
  };

  const handleVerifyDocument = async (doc: Record<string, any>) => {
    if (!doc.issuedDocumentId) return;
    try {
      const res = await client.verifyIssuedDocument(String(doc.issuedDocumentId));
      setDocVerification({ title: String(doc.title), ...res.verification });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Verificação', message: onApiError(err) });
    }
  };

  const handleSaveProfile = async () => {
    try {
      await client.updateProfile({
        name: profileForm.name.trim(),
        phone: profileForm.phone.trim() || null,
        socialName: profileForm.socialName.trim() || null,
        address: profileForm.address.trim() || null,
        emergencyContact: profileForm.emergencyContact.trim() || null,
        legalGuardian: profileForm.legalGuardian.trim() || null,
        insuranceInfo: profileForm.insuranceInfo.trim() || null,
      });
      setFeedback({ tone: 'success', title: 'Perfil salvo', message: 'Seus dados cadastrais foram atualizados.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Perfil', message: onApiError(err) });
    }
  };

  const handleSavePrivacy = async (nextPrivacy: PrivacySettingsDTO) => {
    setPrivacy(nextPrivacy);
    try {
      await client.updatePrivacySettings({
        communicationConsent: nextPrivacy.communicationConsent,
        allowInApp: nextPrivacy.allowInApp,
        allowPush: nextPrivacy.allowPush,
        allowEmail: nextPrivacy.allowEmail,
        allowWhatsapp: nextPrivacy.allowWhatsapp,
        allowAppointmentReminders: nextPrivacy.allowAppointmentReminders,
        allowOperationalAlerts: nextPrivacy.allowOperationalAlerts,
      });
      setFeedback({ tone: 'success', title: 'Privacidade LGPD', message: 'Preferências de comunicação atualizadas.' });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Privacidade', message: onApiError(err) });
    }
  };

  const handleToggleBiometric = async (enabled: boolean) => {
    await setBiometricLockPreference(enabled);
    setBiometricEnabled(enabled);
  };

  const handleRevokeDevice = async (deviceId: string) => {
    try {
      await client.revokeDevice(deviceId);
      setFeedback({ tone: 'info', title: 'Dispositivo revogado', message: 'Acesso do aparelho encerrado no servidor.' });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Dispositivos', message: onApiError(err) });
    }
  };

  const handleConfirmLostDevice = async () => {
    if (!lostTarget) return;
    try {
      await client.reportLostDevice(lostTarget.id, lostReason);
      setLostTarget(null);
      setFeedback({
        tone: 'warning',
        title: 'Bloqueio de emergência acionado',
        message: 'Sessão encerrada imediatamente e limpeza remota marcada para o dispositivo.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Bloqueio remoto', message: onApiError(err) });
    }
  };

  const upcomingAppts = appointments.filter((a) => ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'].includes(String(a.status)));
  const historyAppts = appointments.filter((a) => !['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'].includes(String(a.status)));
  const nextAppt = upcomingAppts[0];

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={user.name}
        subtitle={user.clinicName || 'Portal do Paciente'}
        isOnline={isOnline}
        unreadCount={unreadNotificationsCount}
        onSyncPress={handleRefresh}
        onNotificationsPress={() => setTab('PROFILE')}
        onLogoutPress={onLogout}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={MOBILE_COLORS.primary} />}
      >
        {feedback ? (
          <BannerAlert tone={feedback.tone} title={feedback.title} message={feedback.message} />
        ) : null}

        {tab === 'HOME' ? (
          <>
            <View style={styles.statsRow}>
              <StatTile label="Próximas consultas" value={upcomingAppts.length} tone="teal" />
              <StatTile label="Documentos liberados" value={documents.length} tone="sage" />
            </View>

            <Card>
              <Text style={styles.cardTitle}>Próxima Consulta</Text>
              {nextAppt ? (
                <View style={styles.apptBlock}>
                  <Text style={styles.apptMain}>
                    {nextAppt.serviceName} · {nextAppt.professionalName}
                  </Text>
                  <Text style={styles.apptMeta}>
                    {formatDateBR(String(nextAppt.startAtUtc))} às {formatTimeBR(String(nextAppt.startAtUtc))} · {nextAppt.unitName}
                  </Text>
                  <StatusBadge label={String(nextAppt.status)} tone="success" />
                  <View style={styles.rowBtns}>
                    <ActionButton
                      label="Reagendar"
                      variant="secondary"
                      compact
                      onPress={() => {
                        setRescheduleTarget(nextAppt);
                        setRescheduleDate(String(nextAppt.startAtUtc).slice(0, 10));
                      }}
                    />
                    <ActionButton
                      label="Cancelar"
                      variant="ghost"
                      compact
                      onPress={() => handleCancel(nextAppt)}
                    />
                  </View>
                </View>
              ) : (
                <Text style={styles.mutedText}>Você não possui consultas futuras agendadas no momento.</Text>
              )}
              {clinicRules.allowPatientSelfSchedule ? (
                <ActionButton
                  label="Agendar nova consulta"
                  variant="coral"
                  icon="calendar-outline"
                  onPress={() => setBookSheetOpen(true)}
                />
              ) : null}
            </Card>

            <BannerAlert
              tone="info"
              title="Regra de cancelamento e sigilo"
              message={`Cancelamentos pelo app respeitam antecedência mínima de ${clinicRules.cancellationPolicyHours}h. Lembretes operacionais nunca expõem informações clínicas.`}
            />
          </>
        ) : null}

        {tab === 'APPOINTMENTS' ? (
          <>
            <View style={styles.topActionRow}>
              <ChipSelector
                value={apptFilter}
                onChange={setApptFilter}
                options={[
                  { value: 'UPCOMING', label: `Próximas (${upcomingAppts.length})` },
                  { value: 'HISTORY', label: `Histórico (${historyAppts.length})` },
                ]}
              />
              {clinicRules.allowPatientSelfSchedule ? (
                <ActionButton
                  label="Agendar"
                  variant="coral"
                  compact
                  icon="add-circle-outline"
                  onPress={() => setBookSheetOpen(true)}
                />
              ) : null}
            </View>

            {(apptFilter === 'UPCOMING' ? upcomingAppts : historyAppts).length === 0 ? (
              <Card>
                <Text style={styles.mutedText}>Nenhum agendamento nesta categoria.</Text>
              </Card>
            ) : (
              (apptFilter === 'UPCOMING' ? upcomingAppts : historyAppts).map((a) => (
                <Card key={String(a.id)}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.apptMain}>{a.serviceName}</Text>
                    <StatusBadge
                      label={String(a.status)}
                      tone={
                        a.status === 'COMPLETED' || a.status === 'CONFIRMED'
                          ? 'success'
                          : a.status === 'CANCELLED'
                            ? 'error'
                            : 'warning'
                      }
                    />
                  </View>
                  <Text style={styles.apptMeta}>
                    {a.professionalName} ({a.specialty})
                  </Text>
                  <Text style={styles.apptMeta}>
                    {formatDateBR(String(a.startAtUtc))} · {formatTimeBR(String(a.startAtUtc))} – {formatTimeBR(String(a.endAtUtc))} · {a.unitName}
                  </Text>
                  {['SCHEDULED', 'CONFIRMED'].includes(String(a.status)) ? (
                    <View style={styles.rowBtns}>
                      <ActionButton
                        label="Reagendar"
                        variant="secondary"
                        compact
                        onPress={() => {
                          setRescheduleTarget(a);
                          setRescheduleDate(String(a.startAtUtc).slice(0, 10));
                        }}
                      />
                      <ActionButton label="Cancelar" variant="ghost" compact onPress={() => handleCancel(a)} />
                    </View>
                  ) : null}
                </Card>
              ))
            )}
          </>
        ) : null}

        {tab === 'PROFESSIONALS' ? (
          professionals.map((p) => (
            <Card key={String(p.id)}>
              <View style={styles.cardHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.apptMain}>{p.fullName}</Text>
                  <Text style={styles.apptMeta}>
                    {p.specialty} · {p.councilType}/{p.councilUf} {p.councilNumber}
                  </Text>
                </View>
                <StatusBadge
                  label={p.verificationStatus === 'VERIFIED' ? 'Verificado' : 'Em análise'}
                  tone={p.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                />
              </View>
              {clinicRules.allowPatientSelfSchedule ? (
                <ActionButton
                  label="Agendar com este profissional"
                  variant="secondary"
                  compact
                  onPress={() => {
                    setBookForm((prev) => ({ ...prev, professionalId: String(p.id) }));
                    setBookSheetOpen(true);
                  }}
                />
              ) : null}
            </Card>
          ))
        ) : null}

        {tab === 'DOCUMENTS' ? (
          documents.length === 0 ? (
            <Card>
              <Text style={styles.cardTitle}>Documentos Disponibilizados</Text>
              <Text style={styles.mutedText}>
                Somente declarações, atestados e orientações formalmente liberados pelo profissional aparecem aqui.
              </Text>
            </Card>
          ) : (
            documents.map((d) => (
              <Card key={String(d.id)}>
                <View style={styles.cardHeaderRow}>
                  <Text style={[styles.apptMain, { flex: 1 }]}>{d.title}</Text>
                  {Number(d.signatureCount || 0) > 0 ? <StatusBadge label="Assinado" tone="success" /> : null}
                </View>
                <Text style={styles.apptMeta}>
                  {d.category} · Liberado em {formatDateBR(String(d.releasedAt || d.createdAt))}
                  {d.verificationCode ? ` · Cód. ${d.verificationCode}` : ''}
                </Text>
                <View style={styles.rowBtns}>
                  <ActionButton label="Visualizar" variant="secondary" compact onPress={() => handleOpenDocument(d)} />
                  {d.issuedDocumentId ? (
                    <ActionButton label="Verificar assinatura" compact onPress={() => handleVerifyDocument(d)} />
                  ) : null}
                </View>
              </Card>
            ))
          )
        ) : null}

        {tab === 'PROFILE' ? (
          <>
            {/* Notificações */}
            <Card>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>Notificações ({notifications.length})</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await client.markAllNotificationsRead();
                    await loadAll();
                  }}
                >
                  <Text style={styles.linkText}>Marcar lidas</Text>
                </TouchableOpacity>
              </View>
              {notifications.slice(0, 5).map((n) => (
                <View key={n.id} style={styles.notifRow}>
                  <Text style={styles.notifTitle}>{n.title}</Text>
                  <Text style={styles.notifBody}>{n.message}</Text>
                  <Text style={styles.notifDate}>{formatDateTimeBR(n.createdAt)}</Text>
                </View>
              ))}
              {notifications.length === 0 ? <Text style={styles.mutedText}>Nenhuma notificação recente.</Text> : null}
            </Card>

            {/* Privacidade LGPD */}
            <Card>
              <Text style={styles.cardTitle}>Privacidade e Canais de Comunicação (LGPD)</Text>
              <Text style={styles.mutedText}>
                Controle por canal em conformidade com a LGPD. Mensagens externas nunca contêm dados do prontuário clínico.
              </Text>
              {(
                [
                  ['communicationConsent', 'Consentimento geral de comunicações'],
                  ['allowAppointmentReminders', 'Lembretes de consultas'],
                  ['allowPush', 'Notificações Push no celular'],
                  ['allowWhatsapp', 'WhatsApp oficial da clínica'],
                  ['allowEmail', 'E-mail operacional'],
                  ['allowInApp', 'Alertas dentro do aplicativo'],
                ] as Array<[keyof PrivacySettingsDTO, string]>
              ).map(([key, label]) => (
                <View key={key} style={styles.switchRow}>
                  <Text style={styles.switchLabel}>{label}</Text>
                  <Switch
                    value={Boolean(privacy[key])}
                    onValueChange={(val: boolean) => handleSavePrivacy({ ...privacy, [key]: val })}
                    trackColor={{ false: '#D0DBD6', true: MOBILE_COLORS.secondary }}
                    thumbColor={MOBILE_COLORS.white}
                  />
                </View>
              ))}
            </Card>

            {/* Perfil */}
            <Card>
              <Text style={styles.cardTitle}>Meu Cadastro</Text>
              <FieldInput label="Nome completo" value={profileForm.name} onChangeText={(v) => setProfileForm({ ...profileForm, name: v })} />
              <FieldInput label="Nome social" value={profileForm.socialName} onChangeText={(v) => setProfileForm({ ...profileForm, socialName: v })} />
              <FieldInput label="Telefone / WhatsApp" value={profileForm.phone} onChangeText={(v) => setProfileForm({ ...profileForm, phone: v })} keyboardType="phone-pad" />
              <FieldInput label="Endereço" value={profileForm.address} onChangeText={(v) => setProfileForm({ ...profileForm, address: v })} />
              <FieldInput label="Contato de emergência" value={profileForm.emergencyContact} onChangeText={(v) => setProfileForm({ ...profileForm, emergencyContact: v })} />
              <ActionButton label="Salvar perfil" onPress={handleSaveProfile} icon="checkmark-circle-outline" />
            </Card>

            {/* Segurança & Dispositivos */}
            <Card>
              <Text style={styles.cardTitle}>Segurança do Dispositivo</Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Bloqueio biométrico ao reabrir app {biometricSupported ? '' : '(indisponível no hardware)'}
                </Text>
                <Switch
                  value={biometricEnabled}
                  disabled={!biometricSupported}
                  onValueChange={handleToggleBiometric}
                  trackColor={{ false: '#D0DBD6', true: MOBILE_COLORS.secondary }}
                  thumbColor={MOBILE_COLORS.white}
                />
              </View>
              {devices.map((dev) => (
                <View key={dev.id} style={styles.deviceBox}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.notifTitle}>
                      {dev.deviceName} ({dev.platform})
                    </Text>
                    <StatusBadge
                      label={dev.trustStatus === 'ACTIVE' ? (dev.isCurrentSession ? 'Este aparelho' : 'Ativo') : 'Bloqueado'}
                      tone={dev.trustStatus === 'ACTIVE' ? 'success' : 'error'}
                    />
                  </View>
                  <Text style={styles.notifDate}>
                    ID: {dev.deviceIdentifierMasked} · Último acesso: {formatDateTimeBR(dev.lastSeenAt)}
                  </Text>
                  {dev.trustStatus === 'ACTIVE' ? (
                    <View style={styles.rowBtns}>
                      <ActionButton label="Revogar" variant="secondary" compact onPress={() => handleRevokeDevice(dev.id)} />
                      <ActionButton label="Reportar perda/roubo" variant="danger" compact onPress={() => setLostTarget(dev)} />
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>

      <BottomTabBar
        activeKey={tab}
        onSelect={setTab}
        items={[
          { key: 'HOME', label: 'Início', icon: 'home-outline' },
          { key: 'APPOINTMENTS', label: 'Agenda', icon: 'calendar-outline' },
          { key: 'PROFESSIONALS', label: 'Equipe', icon: 'people-outline' },
          { key: 'DOCUMENTS', label: 'Docs', icon: 'document-text-outline' },
          { key: 'PROFILE', label: 'Perfil', icon: 'person-circle-outline', badge: unreadNotificationsCount },
        ]}
      />

      {/* Agendar */}
      <BottomSheetModal visible={bookSheetOpen} title="Agendar Consulta" onClose={() => setBookSheetOpen(false)}>
        <Text style={styles.sheetLabel}>Unidade</Text>
        <ChipSelector
          value={bookForm.unitId}
          onChange={(v) => setBookForm({ ...bookForm, unitId: v })}
          options={units.map((u) => ({ value: u.id, label: u.name }))}
        />
        <Text style={styles.sheetLabel}>Profissional</Text>
        <ChipSelector
          value={bookForm.professionalId}
          onChange={(v) => setBookForm({ ...bookForm, professionalId: v })}
          options={professionals.map((p) => ({ value: String(p.id), label: `${p.fullName} (${p.specialty})` }))}
        />
        <Text style={styles.sheetLabel}>Serviço</Text>
        <ChipSelector
          value={bookForm.serviceId}
          onChange={(v) => setBookForm({ ...bookForm, serviceId: v })}
          options={services.map((s) => ({
            value: s.id,
            label: `${s.name} · ${formatCurrencyBRL(s.priceCents)}`,
          }))}
        />
        <FieldInput label="Data (AAAA-MM-DD)" value={bookForm.date} onChangeText={(v) => setBookForm({ ...bookForm, date: v })} />
        <FieldInput label="Horário (HH:mm)" value={bookForm.time} onChangeText={(v) => setBookForm({ ...bookForm, time: v })} />
        <ActionButton label="Confirmar agendamento" variant="coral" onPress={handleBookAppointment} />
      </BottomSheetModal>

      {/* Reagendar */}
      <BottomSheetModal
        visible={Boolean(rescheduleTarget)}
        title="Reagendar Consulta"
        subtitle={rescheduleTarget ? `${rescheduleTarget.serviceName} · ${rescheduleTarget.professionalName}` : ''}
        onClose={() => setRescheduleTarget(null)}
      >
        <FieldInput label="Nova data (AAAA-MM-DD)" value={rescheduleDate} onChangeText={setRescheduleDate} />
        <FieldInput label="Novo horário (HH:mm)" value={rescheduleTime} onChangeText={setRescheduleTime} />
        <ActionButton label="Confirmar novo horário" onPress={handleReschedule} />
      </BottomSheetModal>

      {/* Visualizar Documento */}
      <BottomSheetModal
        visible={Boolean(docViewer)}
        title={docViewer?.title || 'Documento'}
        onClose={() => setDocViewer(null)}
      >
        <Text style={styles.docBody}>{docViewer?.content}</Text>
      </BottomSheetModal>

      {/* Verificar Assinatura */}
      <BottomSheetModal
        visible={Boolean(docVerification)}
        title="Autenticidade do Documento"
        subtitle={docVerification?.title}
        onClose={() => setDocVerification(null)}
      >
        {docVerification ? (
          <>
            <BannerAlert
              tone={docVerification.valid ? 'success' : 'error'}
              title={docVerification.valid ? 'Documento íntegro e autêntico' : 'Divergência detectada'}
              message={`Código: ${docVerification.verificationCode || 'N/A'}\nSHA-256: ${docVerification.expectedDocumentHash || 'N/A'}`}
            />
            {docVerification.signatures.map((s, idx) => (
              <Card key={idx}>
                <Text style={styles.notifTitle}>
                  {s.signerName} {s.signerCouncil ? `· ${s.signerCouncil}` : ''}
                </Text>
                <Text style={styles.notifDate}>
                  Nível: {s.signatureLevel} · {formatDateTimeBR(s.signedAt)}
                </Text>
              </Card>
            ))}
          </>
        ) : null}
      </BottomSheetModal>

      {/* Reportar Perda/Roubo */}
      <BottomSheetModal
        visible={Boolean(lostTarget)}
        title="Reportar Perda ou Roubo"
        subtitle={lostTarget ? lostTarget.deviceName : ''}
        onClose={() => setLostTarget(null)}
      >
        <BannerAlert
          tone="warning"
          title="Limpeza e bloqueio imediato"
          message="Ao confirmar, a sessão deste aparelho será revogada na hora e quaisquer credenciais armazenadas no app serão apagadas na próxima tentativa de uso."
        />
        <FieldInput label="Motivo do bloqueio" value={lostReason} onChangeText={setLostReason} multiline />
        <ActionButton label="Confirmar bloqueio de segurança" variant="danger" onPress={handleConfirmLostDevice} />
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: MOBILE_COLORS.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  apptBlock: {
    gap: 8,
  },
  apptMain: {
    fontSize: 14,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  apptMeta: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
  },
  mutedText: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    lineHeight: 18,
  },
  rowBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  notifRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#EEF3F0',
    gap: 2,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  notifBody: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
  },
  notifDate: {
    fontSize: 11,
    color: '#7B8A84',
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: MOBILE_COLORS.primary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#EEF3F0',
  },
  switchLabel: {
    flex: 1,
    fontSize: 13,
    color: MOBILE_COLORS.textPrimary,
  },
  deviceBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F7FAF9',
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    gap: 6,
  },
  sheetLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  docBody: {
    fontSize: 14,
    lineHeight: 22,
    color: MOBILE_COLORS.textPrimary,
  },
});
