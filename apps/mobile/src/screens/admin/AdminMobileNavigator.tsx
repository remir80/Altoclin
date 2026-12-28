import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import {
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  UserRole,
  type AuthUserDTO,
  type ClinicNotificationChannelConfigDTO,
  type RegisteredDeviceDTO,
  type SelfRegistrationItem,
} from '../../../../../packages/shared/src/index.ts';
import { ConectaClinMobileClient } from '../../api/client.ts';
import {
  checkBiometricAvailability,
  getBiometricLockPreference,
  setBiometricLockPreference,
} from '../../security/secureSession.ts';
import { MOBILE_COLORS } from '../../theme/tokens.ts';
import {
  ActionButton,
  BannerAlert,
  BottomSheetModal,
  BottomTabBar,
  Card,
  FieldInput,
  ScreenHeader,
  StatTile,
  StatusBadge,
} from '../../components/MobileUI.tsx';

type AdminTab = 'OPS' | 'APPROVALS' | 'EXTRA' | 'SECURITY';

export function AdminMobileNavigator({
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
  const [tab, setTab] = useState<AdminTab>('OPS');
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; title: string; message: string } | null>(null);

  const [metrics, setMetrics] = useState<Record<string, any>>({});
  const [appointments, setAppointments] = useState<Array<Record<string, any>>>([]);
  const [registrations, setRegistrations] = useState<SelfRegistrationItem[]>([]);
  const [extraRequests, setExtraRequests] = useState<Array<Record<string, any>>>([]);
  const [channels, setChannels] = useState<ClinicNotificationChannelConfigDTO | null>(null);
  const [devices, setDevices] = useState<RegisteredDeviceDTO[]>([]);
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; createdAt: string }>>([]);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  const [reviewingReg, setReviewingReg] = useState<SelfRegistrationItem | null>(null);
  const [councilEvidence, setCouncilEvidence] = useState('');
  const [councilChecked, setCouncilChecked] = useState(false);
  const [otpModal, setOtpModal] = useState<{ code: string; expiresAt?: string } | null>(null);

  const isManager = user.activeRole === UserRole.CLINIC_MANAGER;

  const loadAll = async () => {
    try {
      const [dashRes, apptRes, regRes, extraRes, chRes, devRes, notifRes, bioAvail, bioPref] = await Promise.all([
        client.getDashboardMetrics(),
        client.listAppointments(),
        client.listRegistrations('PENDING_APPROVAL'),
        client.listExtraordinaryRequests(),
        client.getNotificationChannels(),
        client.listDevices(isManager ? 'clinic' : 'self'),
        client.listNotifications(),
        checkBiometricAvailability(),
        getBiometricLockPreference(),
      ]);
      setMetrics(dashRes.metrics);
      setAppointments(apptRes.appointments);
      setRegistrations(regRes.registrations);
      setExtraRequests(extraRes.requests);
      setChannels(chRes.channels);
      setDevices(devRes.devices);
      setNotifications(notifRes.notifications);
      setBiometricSupported(bioAvail.supported && bioAvail.enrolled);
      setBiometricEnabled(bioPref);
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Operação administrativa', message: onApiError(err) });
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

  const handleQuickAppointmentStatus = async (appt: Record<string, any>, nextStatus: string) => {
    try {
      await client.updateAppointmentStatus(String(appt.id), {
        status: nextStatus,
        expectedUpdatedAt: appt.updatedAt ? String(appt.updatedAt) : undefined,
      });
      setFeedback({ tone: 'success', title: 'Agenda atualizada', message: `Status alterado para ${nextStatus}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Erro na agenda', message: onApiError(err) });
    }
  };

  const handleDispatchReminders = async () => {
    try {
      const res = await client.dispatchReminders(24);
      setFeedback({
        tone: 'success',
        title: 'Lembretes processados',
        message: `${res.dispatchedCount} envio(s) disparado(s) (${res.skippedDuplicateCount} duplicados ignorados).`,
      });
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Lembretes', message: onApiError(err) });
    }
  };

  const handleReviewRegistration = async (decision: 'APPROVE' | 'REJECT') => {
    if (!reviewingReg) return;
    try {
      await client.reviewRegistration(reviewingReg.id, {
        decision,
        councilCheckedManually: reviewingReg.userType === 'PROFESSIONAL' ? councilChecked : undefined,
        verificationEvidence: reviewingReg.userType === 'PROFESSIONAL' ? councilEvidence.trim() || undefined : undefined,
      });
      setReviewingReg(null);
      setCouncilEvidence('');
      setCouncilChecked(false);
      setFeedback({
        tone: 'success',
        title: decision === 'APPROVE' ? 'Cadastro aprovado' : 'Cadastro recusado',
        message: 'Decisão auditada e notificada com segurança.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Aprovação', message: onApiError(err) });
    }
  };

  const handleReviewExtra = async (reqItem: Record<string, any>, decision: 'APPROVE' | 'DENY') => {
    try {
      const res = await client.reviewExtraordinaryRequest(String(reqItem.id), {
        decision,
        approvedMinutes: Number(reqItem.requestedMinutes) || 45,
      });
      if (decision === 'APPROVE' && res.oneTimeToken) {
        setOtpModal({ code: res.oneTimeToken, expiresAt: res.tokenExpiresAt });
      }
      setFeedback({
        tone: 'success',
        title: decision === 'APPROVE' ? 'Acesso extraordinário aprovado' : 'Solicitação negada',
        message: res.message,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: 'error', title: 'Revisão extraordinária', message: onApiError(err) });
    }
  };

  const pendingExtra = extraRequests.filter((r) => r.status === 'PENDING');

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={user.name}
        subtitle={isManager ? 'Gestão Operacional Mobile' : 'Recepção Operacional Mobile'}
        isOnline={isOnline}
        unreadCount={unreadNotificationsCount}
        onSyncPress={handleRefresh}
        onNotificationsPress={() => setTab('SECURITY')}
        onLogoutPress={onLogout}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={MOBILE_COLORS.primary} />}
      >
        <BannerAlert
          tone="info"
          title="Escopo seguro no celular"
          message="Este painel mobile reúne apenas operações rápidas e seguras (check-in, aprovações, lembretes e bloqueio de aparelhos). Financeiro completo, auditoria e prontuários permanecem protegidos na Web."
        />

        {feedback ? <BannerAlert tone={feedback.tone} title={feedback.title} message={feedback.message} /> : null}

        {tab === 'OPS' ? (
          <>
            <View style={styles.statsRow}>
              <StatTile label="Cadastros pendentes" value={registrations.length} tone="coral" />
              <StatTile label="Acessos extraord." value={pendingExtra.length} tone="teal" />
            </View>

            <Card>
              <Text style={styles.cardTitle}>Disparo de Lembretes (Próximas 24h)</Text>
              <Text style={styles.metaText}>
                WhatsApp: {channels?.whatsappProviderStatus || 'N/A'} · Push: {channels?.pushProviderStatus || 'N/A'} · E-mail: {channels?.emailProviderStatus || 'N/A'}
              </Text>
              <ActionButton label="Disparar lembretes seguros (24h)" icon="paper-plane-outline" onPress={handleDispatchReminders} />
            </Card>

            <Card>
              <Text style={styles.cardTitle}>Fila de Check-in e Agenda ({appointments.length})</Text>
              {appointments.slice(0, 12).map((a) => (
                <View key={String(a.id)} style={styles.itemBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.mainTitle}>{a.patientName}</Text>
                    <StatusBadge label={String(a.status)} tone={a.status === 'CHECKED_IN' || a.status === 'CONFIRMED' ? 'success' : 'warning'} />
                  </View>
                  <Text style={styles.metaText}>
                    {a.professionalName} · {formatDateBR(String(a.startAtUtc))} {formatTimeBR(String(a.startAtUtc))}
                  </Text>
                  <View style={styles.rowBtns}>
                    {a.status === 'SCHEDULED' ? (
                      <ActionButton label="Confirmar" compact variant="secondary" onPress={() => handleQuickAppointmentStatus(a, 'CONFIRMED')} />
                    ) : null}
                    {a.status === 'CONFIRMED' || a.status === 'SCHEDULED' ? (
                      <ActionButton label="Check-in" compact onPress={() => handleQuickAppointmentStatus(a, 'CHECKED_IN')} />
                    ) : null}
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {tab === 'APPROVALS' ? (
          registrations.length === 0 ? (
            <Card>
              <Text style={styles.cardTitle}>Aprovações Pendentes</Text>
              <Text style={styles.metaText}>Nenhum autocadastro aguardando revisão no momento.</Text>
            </Card>
          ) : (
            registrations.map((reg) => (
              <Card key={reg.id}>
                <View style={styles.rowBetween}>
                  <Text style={styles.mainTitle}>{reg.fullName}</Text>
                  <StatusBadge label={reg.userType === 'PROFESSIONAL' ? 'Profissional' : 'Paciente'} tone="warning" />
                </View>
                <Text style={styles.metaText}>{reg.email} · {reg.phone}</Text>
                {reg.userType === 'PROFESSIONAL' ? (
                  <Text style={styles.metaText}>
                    {reg.specialty} · {reg.councilType}/{reg.councilUf} {reg.councilNumber}
                  </Text>
                ) : null}
                <ActionButton
                  label="Revisar cadastro"
                  compact
                  disabled={reg.userType === 'PROFESSIONAL' && !isManager}
                  onPress={() => {
                    setReviewingReg(reg);
                    setCouncilChecked(false);
                    setCouncilEvidence('');
                  }}
                />
              </Card>
            ))
          )
        ) : null}

        {tab === 'EXTRA' ? (
          extraRequests.length === 0 ? (
            <Card>
              <Text style={styles.cardTitle}>Acesso Extraordinário</Text>
              <Text style={styles.metaText}>Nenhuma solicitação registrada.</Text>
            </Card>
          ) : (
            extraRequests.map((r) => (
              <Card key={String(r.id)}>
                <View style={styles.rowBetween}>
                  <Text style={styles.mainTitle}>{r.professionalName || r.purpose}</Text>
                  <StatusBadge label={String(r.status)} tone={r.status === 'ACTIVE' ? 'success' : r.status === 'PENDING' ? 'warning' : 'neutral'} />
                </View>
                <Text style={styles.metaText}>{r.purpose} · {r.requestedMinutes} min</Text>
                <Text style={styles.metaText}>{r.justification}</Text>
                {r.status === 'PENDING' ? (
                  <View style={styles.rowBtns}>
                    <ActionButton label="Aprovar e gerar OTP" compact onPress={() => handleReviewExtra(r, 'APPROVE')} />
                    <ActionButton label="Negar" variant="danger" compact onPress={() => handleReviewExtra(r, 'DENY')} />
                  </View>
                ) : null}
              </Card>
            ))
          )
        ) : null}

        {tab === 'SECURITY' ? (
          <>
            <Card>
              <Text style={styles.cardTitle}>Dispositivos Registrados ({devices.length})</Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Bloqueio biométrico neste aparelho {biometricSupported ? '' : '(indisponível)'}</Text>
                <Switch
                  value={biometricEnabled}
                  disabled={!biometricSupported}
                  onValueChange={async (v: boolean) => {
                    await setBiometricLockPreference(v);
                    setBiometricEnabled(v);
                  }}
                />
              </View>
              {devices.map((dev) => (
                <View key={dev.id} style={styles.itemBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.mainTitle}>
                      {dev.deviceName} ({dev.platform})
                    </Text>
                    <StatusBadge label={dev.trustStatus} tone={dev.trustStatus === 'ACTIVE' ? 'success' : 'error'} />
                  </View>
                  <Text style={styles.metaText}>
                    ID: {dev.deviceIdentifierMasked} · Último uso: {formatDateTimeBR(dev.lastSeenAt)}
                  </Text>
                  {dev.trustStatus === 'ACTIVE' ? (
                    <View style={styles.rowBtns}>
                      <ActionButton label="Revogar" variant="secondary" compact onPress={() => client.revokeDevice(dev.id).then(loadAll)} />
                      <ActionButton
                        label="Reportar perda/roubo"
                        variant="danger"
                        compact
                        onPress={() => client.reportLostDevice(dev.id, 'Bloqueado via gestão operacional mobile').then(loadAll)}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
            <Card>
              <Text style={styles.cardTitle}>Alertas Recentes</Text>
              {notifications.slice(0, 5).map((n) => (
                <View key={n.id} style={styles.itemBox}>
                  <Text style={styles.mainTitle}>{n.title}</Text>
                  <Text style={styles.metaText}>{n.message}</Text>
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
          { key: 'OPS', label: 'Operação', icon: 'pulse-outline' },
          { key: 'APPROVALS', label: 'Aprovações', icon: 'person-add-outline', badge: registrations.length },
          { key: 'EXTRA', label: 'Extraord.', icon: 'key-outline', badge: pendingExtra.length },
          { key: 'SECURITY', label: 'Segurança', icon: 'shield-outline' },
        ]}
      />

      <BottomSheetModal
        visible={Boolean(reviewingReg)}
        title="Revisar Autocadastro"
        subtitle={reviewingReg ? reviewingReg.fullName : ''}
        onClose={() => setReviewingReg(null)}
      >
        {reviewingReg?.userType === 'PROFESSIONAL' ? (
          <>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Confirmo conferência manual do conselho profissional ({reviewingReg.councilType}/{reviewingReg.councilUf} {reviewingReg.councilNumber})</Text>
              <Switch value={councilChecked} onValueChange={setCouncilChecked} />
            </View>
            <FieldInput
              label="Evidência / protocolo da conferência"
              value={councilEvidence}
              onChangeText={setCouncilEvidence}
              placeholder="Consulta ao portal do conselho em..."
            />
          </>
        ) : null}
        <View style={styles.rowBtns}>
          <ActionButton label="Aprovar" onPress={() => handleReviewRegistration('APPROVE')} />
          <ActionButton label="Recusar" variant="danger" onPress={() => handleReviewRegistration('REJECT')} />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={Boolean(otpModal)}
        title="Código Único de Ativação (OTP)"
        onClose={() => setOtpModal(null)}
      >
        {otpModal ? (
          <BannerAlert
            tone="success"
            title={`Código: ${otpModal.code}`}
            message="Repasse este código exclusivamente ao profissional solicitante. Exibição única para segurança."
          />
        ) : null}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: MOBILE_COLORS.background },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 28 },
  statsRow: { flexDirection: 'row', gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: MOBILE_COLORS.textPrimary },
  mainTitle: { fontSize: 14, fontWeight: '700', color: MOBILE_COLORS.textPrimary },
  metaText: { fontSize: 12, color: MOBILE_COLORS.textSecondary, lineHeight: 18 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  itemBox: { gap: 6, padding: 12, borderRadius: 12, backgroundColor: '#F7FAF9', borderWidth: 1, borderColor: MOBILE_COLORS.border },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 6 },
  switchLabel: { flex: 1, fontSize: 12, color: MOBILE_COLORS.textPrimary },
});
