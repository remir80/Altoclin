import type { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'GestorClin',
  slug: 'conectaclin',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  scheme: 'conectaclin',
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#F6F8F7',
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'br.com.conectaclin.app',
    buildNumber: '1',
    infoPlist: {
      NSFaceIDUsageDescription:
        'O GestorClin utiliza Face ID / Touch ID para proteger seu acesso ao prontuário e dados clínicos no dispositivo.',
      NSMicrophoneUsageDescription:
        'O GestorClin utiliza o microfone apenas quando o profissional inicia explicitamente a Anamnese por Voz com consentimento registrado do paciente.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'br.com.conectaclin.app',
    versionCode: 1,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#134E52',
    },
    permissions: [
      'USE_BIOMETRIC',
      'USE_FINGERPRINT',
      'RECORD_AUDIO',
      'POST_NOTIFICATIONS',
    ],
  },
  plugins: [
    'expo-secure-store',
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Permita o uso de Face ID para desbloqueio rápido e seguro da sua sessão GestorClin.',
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#134E52',
      },
    ],
    [
      'expo-av',
      {
        microphonePermission:
          'Permita o acesso ao microfone apenas para Anamnese por Voz assistida durante o atendimento autorizado.',
      },
    ],
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000',
    eas: {
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || 'CONFIGURE_EAS_PROJECT_ID',
    },
  },
});
