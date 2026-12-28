# Arquitetura Mobile Multiplataforma e Sincronização — ConectaClin (Parte 5)

## 1. Escolha Tecnológica e Justificativa
O aplicativo móvel oficial do **ConectaClin** (`apps/mobile`) foi desenvolvido em **Expo (SDK 52) / React Native com TypeScript**, compartilhando o mesmo ecossistema do restante do monorepo:
- **Base Única (Android e iOS)**: um único código em React Native gera binários nativos `.aab` (Google Play) e `.ipa` (Apple App Store) via EAS Build (`apps/mobile/eas.json`).
- **Reutilização Real de Regras e Contratos**: tipos DTO, constantes de marca (`BRAND_CONFIG`), validadores e enumerações de `@conectaclin/shared` são importados diretamente pelo cliente mobile (`apps/mobile/src/api/client.ts`), garantindo alinhamento entre Web, Android e iOS.
- **Banco de Dados e Backend Únicos**: o aplicativo móvel conecta-se à mesma API REST `/api/v1/*` e ao **mesmo banco PostgreSQL central**. Não foram criados bancos de dados locais espelhados ou independentes para mobile.
- **UX Ergonomicamente Móvel**: navegação por barra inferior (`BottomTabBar`), alvos de toque de no mínimo `48px`, `BottomSheetModal` para agendamentos/revisões, captura nativa de microfone com `expo-av` e puxar-para-atualizar (`RefreshControl`).

## 2. Separação Clara de Escopo por Perfil
- **Paciente (`PatientMobileNavigator`)**: login, autocadastro, acompanhamento de status de aprovação, agenda (marcação, reagendamento e cancelamento respeitando janela configurada pela clínica), equipe de profissionais, visualização e verificação SHA-256 de documentos liberados, notificações e privacidade LGPD por canal.
- **Profissional (`ProfessionalMobileNavigator`)**: agenda, início de atendimento, prontuários autorizados (inclusive compartilhamentos multiprofissionais e formulários por especialidade), anamnese por voz com IA (exclusivamente online, com consentimento e revisão obrigatória), emissão/assinatura/liberação de documentos, solicitação e ativação OTP de acesso extraordinário, biometria e dispositivos.
- **Gestor / Recepção (`AdminMobileNavigator`)**: painel reduzido **exclusivamente operacional e seguro** (KPIs diários, check-in rápido, disparo de lembretes 24h, revisão de autocadastros, aprovação OTP de acesso extraordinário e revogação/bloqueio remoto de aparelhos). Financeiro completo, plano de contas, trilha de auditoria integral e criação de modelos institucionais permanecem exclusivos da interface Web desktop.

## 3. Política de Sincronização e Conflitos Multiplataforma
1. **Endpoint Consolidado (`GET /api/v1/sync/state`)**: retorna horário UTC do servidor, cursor de sincronização, status de confiança do dispositivo (`deviceStatus`), sinalizador `remoteWipeRequired`, contador de notificações não lidas e deltas recentes de agendamentos permitidos.
2. **Controle de Concorrência Otimista (`409 SYNC_CONFLICT`)**: agendamentos e registros carregam `updatedAt`. Ao alterar no Web ou Mobile enviando `expectedUpdatedAt`, se outro dispositivo alterou o mesmo agendamento primeiro, o servidor rejeita a sobrescrita com `HTTP 409 (SYNC_CONFLICT)` e devolve os dados atuais para recarga automática.
3. **Proibição de Operação Clínica Offline**:
   - `GET /api/v1/sync/state?includeOfflineClinicalCache=true` retorna `403 OFFLINE_CLINICAL_CACHE_FORBIDDEN`.
   - `POST /api/v1/sync/offline-clinical-queue` retorna `403 OFFLINE_CLINICAL_SYNC_BLOCKED`.
   - No app mobile (`syncEngine.ts`), `assertOnlineClinicalOperationAllowed` bloqueia qualquer edição de prontuário ou gravação de voz enquanto o dispositivo estiver sem conexão autenticada.
