# ConectaClin Mobile (Expo / React Native — Android e iOS)

Aplicativo móvel oficial do **ConectaClin**, construído com **Expo (SDK 52) / React Native + TypeScript**, conectado exatamente à **mesma API REST (`/api/v1/*`) e ao mesmo banco de dados PostgreSQL** utilizados pela versão web.

## Perfis e Escopo Mobile
- **Paciente**: login, autocadastro, consulta de status de aprovação, perfil, agendamentos, reagendamento/cancelamento conforme política da clínica, profissionais da clínica, visualização e verificação criptográfica de documentos liberados, notificações e preferências de privacidade LGPD.
- **Profissional**: login seguro (com MFA TOTP e biometria opcional), agenda, iniciar/continuar atendimento, prontuários autorizados (inclusive modelos por especialidade e adendos), anamnese por voz com IA (estritamente online, com consentimento explícito e revisão obrigatória), emissão/assinatura de documentos, solicitação/ativação/revogação de acesso extraordinário e segurança do dispositivo.
- **Gestor / Recepção (Administração Operacional Segura)**: KPIs operacionais, fila diária de check-in/confirmação, disparo de lembretes (24h), revisão de autocadastros, aprovação de acesso extraordinário (com exibição única de OTP) e revogação/bloqueio remoto de aparelhos. Financeiro completo, plano de contas, auditoria completa e edição de modelos institucionais permanecem exclusivos na Web.

## Política Estrita de Segurança e Sincronização
- **Tokens**: armazenados exclusivamente em armazenamento criptografado do aparelho (`expo-secure-store` — Keychain no iOS / Keystore no Android), com suporte a bloqueio biométrico (`expo-local-authentication`) ao abrir ou retornar do background.
- **Zero Cache Clínico Offline**: nenhum prontuário, evolução ou áudio clínico é persistido em texto claro no dispositivo; edições clínicas e captação por voz são bloqueadas quando offline.
- **Perda ou Roubo**: o bloqueio remoto (`POST /api/v1/mobile/devices/:deviceId/report-lost`) revoga a sessão imediatamente e instrui a remoção imediata das credenciais locais (`401 DEVICE_REVOKED` + `remoteWipeRequired: true`).
- **Conflitos Multiplataforma**: alterações concorrentes em agendamentos enviam `expectedUpdatedAt` e são protegidas no servidor com resposta `409 SYNC_CONFLICT`.

## Execução Local e Build EAS
1. Configure a URL do servidor backend (ex.: `http://SEU_IP_LOCAL:3000` em rede local ou `https://sua-api.conectaclin.com.br` em produção).
2. Instale dependências em `apps/mobile` (`npm install`) e inicie com `npm start` (Expo Go / Development Build).
3. Para gerar binários de loja Android (`.aab`) e iOS (`.ipa`), configure `EXPO_PUBLIC_API_BASE_URL` e `EAS_PROJECT_ID` e utilize os perfis em `eas.json`:
   - `npm run build:android:preview` (APK interno Android)
   - `npm run build:production` (AAB Play Store & IPA App Store)
