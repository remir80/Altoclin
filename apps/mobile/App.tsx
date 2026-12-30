import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ROLE_LABELS, UserRole, type AuthUserDTO } from '../../packages/shared/src/index.ts';
import { ConectaClinMobileClient } from './src/api/client.ts';
import {
  authenticateWithBiometrics,
  checkBiometricAvailability,
  getBiometricLockPreference,
  getCustomApiUrl,
  getOrCreateDeviceIdentifier,
  getSecureToken,
  saveRegisteredDeviceId,
  saveSecureToken,
  wipeLocalSessionOnRemoteRevocation,
} from './src/security/secureSession.ts';
import {
  applySyncSnapshotState,
  INITIAL_SYNC_STATE,
  isRemoteWipeError,
  type SyncRuntimeState,
} from './src/security/syncEngine.ts';
import { MOBILE_COLORS } from './src/theme/tokens.ts';
import { ActionButton, BannerAlert, Card } from './src/components/MobileUI.tsx';
import { LoginRegisterScreen } from './src/screens/auth/LoginRegisterScreen.tsx';
import { PatientMobileNavigator } from './src/screens/patient/PatientMobileNavigator.tsx';
import { ProfessionalMobileNavigator } from './src/screens/professional/ProfessionalMobileNavigator.tsx';
import { AdminMobileNavigator } from './src/screens/admin/AdminMobileNavigator.tsx';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

async function tryGetExpoPushToken(): Promise<string | null> {
  try {
    if (!Device.isDevice) return null;
    const perm = await Notifications.getPermissionsAsync();
    let status = perm.status;
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const tokenRes = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    return tokenRes.data || null;
  } catch {
    return null;
  }
}

export default function App() {
  const defaultUrl =
    Constants.expoConfig?.extra?.apiBaseUrl ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    'http://localhost:3000';

  const clientRef = useRef(new ConectaClinMobileClient({ baseUrl: defaultUrl }));
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUserDTO | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricLocked, setBiometricLocked] = useState(false);
  const [remoteWipeNotice, setRemoteWipeNotice] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncRuntimeState>(INITIAL_SYNC_STATE);

  const appStateRef = useRef('active');

  const registerCurrentDevice = async () => {
    try {
      const deviceIdentifier = await getOrCreateDeviceIdentifier();
      const expoPushToken = await tryGetExpoPushToken();
      const biometricLockEnabled = await getBiometricLockPreference();
      const reg = await clientRef.current.registerDevice({
        platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
        deviceName: Device.modelName || `${Platform.OS.toUpperCase()} Mobile`,
        deviceIdentifier,
        appVersion: Constants.expoConfig?.version || '1.0.0',
        osVersion: Device.osVersion || null,
        expoPushToken,
        biometricLockEnabled,
      });
      await saveRegisteredDeviceId(reg.deviceId);
    } catch {
      // Registro de metadados do dispositivo não bloqueia sessão autenticada em modo web/emulador
    }
  };

  const performSync = async (): Promise<void> => {
    try {
      setSyncState((prev) => ({ ...prev, syncing: true }));
      const res = await clientRef.current.syncState(syncState.serverCursor ?? undefined);
      setSyncState((prev) => applySyncSnapshotState(prev, res.sync));
      if (res.sync.remoteWipeRequired) {
        await handleRemoteWipe('Este dispositivo foi bloqueado remotamente por segurança.');
      }
    } catch (err) {
      if (isRemoteWipeError(err)) {
        await handleRemoteWipe('Sessão encerrada e credenciais locais removidas por revogação ou perda/roubo do aparelho.');
        return;
      }
      setSyncState((prev) => ({
        ...prev,
        isOnline: false,
        syncing: false,
        lastError: err instanceof Error ? err.message : 'Sem conexão com o servidor.',
      }));
    }
  };

  const handleRemoteWipe = async (reason: string) => {
    await wipeLocalSessionOnRemoteRevocation();
    clientRef.current.setToken(null);
    setUser(null);
    setBiometricLocked(false);
    setRemoteWipeNotice(reason);
    setSyncState(INITIAL_SYNC_STATE);
  };

  const handleApiError = (err: unknown): string => {
    if (isRemoteWipeError(err)) {
      void handleRemoteWipe('Acesso deste dispositivo foi revogado remotamente. Faça login novamente.');
      return 'Dispositivo revogado remotamente. Sessão local encerrada.';
    }
    return err instanceof Error ? err.message : 'Erro na operação com o servidor.';
  };

  const handleLoginSuccess = async (accessToken: string, loggedUser: AuthUserDTO) => {
    setRemoteWipeNotice(null);
    clientRef.current.setToken(accessToken);
    await saveSecureToken(accessToken);
    setUser(loggedUser);
    await registerCurrentDevice();
    await performSync();
  };

  const handleLogout = async () => {
    try {
      await clientRef.current.logout();
    } catch {
      // Continua limpeza local mesmo se token já expirou
    }
    await wipeLocalSessionOnRemoteRevocation();
    clientRef.current.setToken(null);
    setUser(null);
    setSyncState(INITIAL_SYNC_STATE);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedUrl, bioAvail, storedToken, bioPref] = await Promise.all([
          getCustomApiUrl(),
          checkBiometricAvailability(),
          getSecureToken(),
          getBiometricLockPreference(),
        ]);
        if (!mounted) return;
        if (savedUrl) clientRef.current.setBaseUrl(savedUrl);
        setBiometricAvailable(bioAvail.supported && bioAvail.enrolled);

        if (storedToken) {
          if (bioPref && bioAvail.supported && bioAvail.enrolled) {
            setBiometricLocked(true);
            const ok = await authenticateWithBiometrics('Desbloquear GestorClin');
            if (!ok) {
              setBooting(false);
              return;
            }
            setBiometricLocked(false);
          }
          clientRef.current.setToken(storedToken);
          const meRes = await clientRef.current.me();
          if (!mounted) return;
          setUser(meRes.user);
          await registerCurrentDevice();
          await performSync();
        }
      } catch (err) {
        if (isRemoteWipeError(err)) {
          await handleRemoteWipe('Dispositivo bloqueado remotamente durante a última sessão.');
        } else {
          await wipeLocalSessionOnRemoteRevocation();
          clientRef.current.setToken(null);
        }
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Re-autenticação biométrica ao retornar de background e polling leve de sincronização
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active' && user) {
        const bioPref = await getBiometricLockPreference();
        if (bioPref) {
          setBiometricLocked(true);
          const ok = await authenticateWithBiometrics('Confirme sua identidade para continuar');
          if (ok) setBiometricLocked(false);
        }
        void performSync();
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      void performSync();
    }, 30_000);
    return () => clearInterval(interval);
  }, [user]);

  const roleNavigator = useMemo(() => {
    if (!user) return null;
    if (user.activeRole === UserRole.PATIENT) {
      return (
        <PatientMobileNavigator
          user={user}
          client={clientRef.current}
          isOnline={syncState.isOnline}
          unreadNotificationsCount={syncState.unreadNotificationsCount}
          onSyncTrigger={performSync}
          onLogout={handleLogout}
          onApiError={handleApiError}
        />
      );
    }
    if (user.activeRole === UserRole.PROFESSIONAL) {
      return (
        <ProfessionalMobileNavigator
          user={user}
          client={clientRef.current}
          isOnline={syncState.isOnline}
          unreadNotificationsCount={syncState.unreadNotificationsCount}
          onSyncTrigger={performSync}
          onLogout={handleLogout}
          onApiError={handleApiError}
        />
      );
    }
    if (user.activeRole === UserRole.CLINIC_MANAGER || user.activeRole === UserRole.RECEPTION) {
      return (
        <AdminMobileNavigator
          user={user}
          client={clientRef.current}
          isOnline={syncState.isOnline}
          unreadNotificationsCount={syncState.unreadNotificationsCount}
          onSyncTrigger={performSync}
          onLogout={handleLogout}
          onApiError={handleApiError}
        />
      );
    }

    return (
      <View style={styles.webOnlyWrap}>
        <Card>
          <Text style={styles.webOnlyTitle}>Perfil exclusivo para Painel Web</Text>
          <Text style={styles.webOnlyText}>
            O papel "{ROLE_LABELS[user.activeRole]}" ({user.name}) concentra operações financeiras completas ou governança da plataforma que permanecem exclusivas no painel desktop web por segurança.
          </Text>
          <ActionButton label="Sair deste usuário" variant="secondary" onPress={handleLogout} />
        </Card>
      </View>
    );
  }, [user, syncState]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" />
        {booting ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={MOBILE_COLORS.primary} />
            <Text style={styles.bootText}>Conectando ao GestorClin...</Text>
          </View>
        ) : biometricLocked ? (
          <View style={styles.center}>
            <Card>
              <Text style={styles.webOnlyTitle}>Aplicativo Bloqueado por Segurança</Text>
              <Text style={styles.webOnlyText}>
                Confirme sua biometria ou código do aparelho para acessar sua sessão GestorClin.
              </Text>
              <ActionButton
                label="Desbloquear com biometria"
                icon="finger-print-outline"
                onPress={async () => {
                  const ok = await authenticateWithBiometrics('Desbloquear GestorClin');
                  if (ok) {
                    setBiometricLocked(false);
                    const storedToken = await getSecureToken();
                    if (storedToken && !user) {
                      clientRef.current.setToken(storedToken);
                      const meRes = await clientRef.current.me();
                      setUser(meRes.user);
                      await performSync();
                    }
                  }
                }}
              />
              <ActionButton label="Encerrar sessão local" variant="ghost" onPress={handleLogout} />
            </Card>
          </View>
        ) : !user ? (
          <View style={styles.loginWrap}>
            {remoteWipeNotice ? (
              <View style={styles.wipeBannerWrap}>
                <BannerAlert tone="error" title="Sessão bloqueada remotamente" message={remoteWipeNotice} />
              </View>
            ) : null}
            <LoginRegisterScreen
              client={clientRef.current}
              biometricAvailable={biometricAvailable}
              onLoginSuccess={handleLoginSuccess}
              onApiUrlChanged={(url) => clientRef.current.setBaseUrl(url)}
            />
          </View>
        ) : (
          roleNavigator
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: MOBILE_COLORS.background,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  bootText: {
    fontSize: 13,
    color: MOBILE_COLORS.textSecondary,
    fontWeight: '600',
  },
  loginWrap: {
    flex: 1,
  },
  wipeBannerWrap: {
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  webOnlyWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  webOnlyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  webOnlyText: {
    fontSize: 13,
    color: MOBILE_COLORS.textSecondary,
    lineHeight: 20,
  },
});
