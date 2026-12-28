# Arquitetura de Notificações, Lembretes e WhatsApp Business — ConectaClin

## 1. Canais Suportados
O motor unificado (`apps/api/src/lib/notifications.ts`) despacha eventos operacionais pelos canais configurados pela clínica (`clinic_notification_channels`), respeitando individualmente o consentimento LGPD do destinatário (`notification_preferences`):
- **IN_APP**: gravado diretamente na tabela `notifications` (exibido no painel Web e nos apps Android/iOS).
- **PUSH**: enviado via Expo Push API (`https://exp.host/--/api/v2/push/send`) para tokens registrados de aparelhos ativos (`mobile_devices.expo_push_token`, opcionalmente autenticado com `EXPO_PUSH_ACCESS_TOKEN`).
- **EMAIL**: envio transacional via SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`).
- **WHATSAPP**: adaptador oficial para a **Meta WhatsApp Business Cloud API** (`https://graph.facebook.com/{version}/{phoneNumberId}/messages`), sem uso de automações não oficiais ou APIs piratas.

## 2. Eventos Cobertos
- Confirmação imediata e criação de agendamento (`APPOINTMENT_SCHEDULED` / `APPOINTMENT_CONFIRMED`).
- Reagendamento e cancelamento (`APPOINTMENT_RESCHEDULED` / `APPOINTMENT_CANCELLED`).
- Lembretes antecipados em lote (`POST /api/v1/notifications/dispatch-reminders`) com deduplicação por `appointment_id + event_type` em `notification_dispatches`.
- Resultado de revisão de autocadastro (`REGISTRATION_APPROVED` / `REGISTRATION_REJECTED`).
- Alertas operacionais e de segurança (`OPERATIONAL_ALERT`, ex.: dispositivo perdido/roubado).

## 3. Regra Rígida de Sigilo Clínico em Mensagens
Antes de gravar ou transmitir qualquer notificação (Push, E-mail, WhatsApp ou In-App), o sanitizador `containsSensitiveClinicalContent` inspeciona título e corpo contra marcadores clínicos sensíveis (`anamnese`, `prontuário`, `cid-10`, `diagnóstico`, `queixa principal`, `exame físico`, `evolução clínica`, `psicofarmacologia`, `ideação`, etc.).
- Caso detectado conteúdo clínico potencialmente sigiloso, o disparo é **bloqueado** com status `BLOCKED_SENSITIVE_CONTENT` e auditado.
- Apenas metadados operacionais seguros (data, horário, unidade, profissional e orientações gerais) trafegam em notificações.

## 4. Webhooks Oficiais Meta WhatsApp
- **Verificação (`GET /api/v1/webhooks/whatsapp`)**: valida `hub.mode=subscribe` e `hub.verify_token` contra `WHATSAPP_VERIFY_TOKEN`.
- **Recepção de Status (`POST /api/v1/webhooks/whatsapp`)**: valida assinatura HMAC SHA-256 (`X-Hub-Signature-256`) usando `WHATSAPP_APP_SECRET` (`crypto.timingSafeEqual`) e registra o status de entrega em `notification_dispatches`.

## 5. Transparência sobre Credenciais Externas
Sem variáveis `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` válidas no servidor, o adaptador registra honestamente o status `SKIPPED_NOT_CONFIGURED` em `notification_dispatches` e exibe no painel da clínica `MISSING_ENV_CREDENTIALS`, sem simular envio real.
