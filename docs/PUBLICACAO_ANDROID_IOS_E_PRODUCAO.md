# Guia de Produção, Backup e Publicação Android / iOS — ConectaClin

## 1. Requisitos de Backend em Produção
1. **Banco de Dados PostgreSQL Único**:
   - Definir `DATABASE_URL` e `DATABASE_SSL=true` com backups automáticos contínuos (PITR) habilitados no provedor gerenciado.
   - As migrações versionadas `001` até `008_part5_mobile_notifications_sync` são executadas idempotentemente na inicialização com script de rollback registrado.
2. **Segredos e Variáveis de Ambiente (`.env`)**:
   - `APP_SESSION_SECRET`, `APP_ENCRYPTION_KEY`, `DOCUMENT_SIGNATURE_HMAC_SECRET` fortes e rotacionáveis.
   - `CORS_ALLOWED_ORIGINS` restringindo origens Web autorizadas.
   - `GEMINI_API_KEY` (opcional — necessária apenas para transcrição inteligente / assistência documental).
   - `SMTP_*` para e-mail transacional.
   - `EXPO_PUSH_ACCESS_TOKEN` para autenticar envios no serviço Expo Push.
   - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` para WhatsApp Cloud API e validação HMAC de webhooks.

## 2. Backup Verificável e Teste de Restauração
- Painel Web (`Configurações > Regras Gerais da Clínica`) e endpoint `GET /api/v1/clinic/backup/export` exportam um snapshot estruturado com hash de integridade SHA-256 (`POST /api/v1/clinic/backup/verify`).
- O módulo `apps/api/src/lib/backup.ts` inclui `restoreClinicBackupSnapshot`, validado em suíte automatizada (`tests/part5-mobile-production.test.ts`), garantindo integridade transacional e detecção de adulterações.

## 3. Build Android (`.aab`) e iOS (`.ipa`) com Expo EAS
1. Instalar EAS CLI: `npm install -g eas-cli` e autenticar com `eas login`.
2. Configurar `EAS_PROJECT_ID` e `EXPO_PUBLIC_API_BASE_URL=https://sua-api.seudominio.com.br`.
3. Os ícones e splash já estão gerados em PNG RGBA padrão em `apps/mobile/assets/` (`icon.png` 1024x1024, `adaptive-icon.png` 1024x1024, `splash-icon.png` 512x512, `notification-icon.png` 96x96).
4. Gerar build de homologação ou loja em `apps/mobile/`:
   - `npx eas build --platform android --profile production` -> gera `.aab` para Google Play Console.
   - `npx eas build --platform ios --profile production` -> gera `.ipa` para App Store Connect / TestFlight.

## 4. Declarações Obrigatórias nas Lojas (Google Play e Apple App Store)
- **Categoria**: Saúde / Medical (com aviso explícito de que o app gerencia atendimentos da clínica e não substitui atendimento de emergência/SAMU 192).
- **Segurança dos Dados / Privacidade**: declarar coleta de nome, e-mail, telefone, microfone (somente mediante consentimento ativo para anamnese) e token de notificação push, sem venda de dados ou rastreamento publicitário (`NSUserTrackingUsageDescription` não utilizado).
- **Conta de Revisão (App Review)**: fornecer usuário paciente e usuário profissional de demonstração para os revisores da Apple e Google validarem os fluxos protegidos.

## 5. Pendências Externas antes de Publicação Real (Transparência)
Os itens abaixo dependem exclusivamente de credenciais/contas externas da clínica ou empresa operadora e **não podem ser gerados automaticamente no repositório**:
- Conta **Apple Developer** (US$ 99/ano) e certificados/provisioning profiles iOS.
- Conta **Google Play Console** (US$ 25) e assinatura Play App Signing.
- `EAS_PROJECT_ID` vinculado à conta Expo da organização.
- Credenciais reais da **Meta WhatsApp Business Cloud API** (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, número comercial verificado e modelos aprovados na Meta).
- Credenciais reais de **SMTP** e projeto **PostgreSQL em produção** com domínio HTTPS público.
