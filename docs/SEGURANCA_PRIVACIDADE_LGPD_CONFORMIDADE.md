# Segurança Mobile, Privacidade LGPD e Conformidade — ConectaClin

## 1. Segurança do Aplicativo Móvel (`apps/mobile/src/security/`)
- **Armazenamento Seguro de Credenciais (`expo-secure-store`)**: o token Bearer da sessão é gravado utilizando `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, respaldado por Keychain (iOS) e Android Keystore. Nunca é gravado em `AsyncStorage` ou arquivos em texto claro.
- **Bloqueio Biométrico (`expo-local-authentication`)**: suporte a Face ID / Touch ID / impressão digital ao reabrir o app ou retornar do segundo plano, recomendado especialmente para profissionais.
- **Proibição de Cache Clínico Offline**: prontuários, evoluções, prescrições e arquivos de voz nunca são salvos localmente em disco. Toda consulta ou gravação depende de sessão autenticada online com o servidor.
- **Proteção contra Perda ou Roubo**:
  - Pelo próprio painel Web (`Segurança > Dispositivos Móveis`) ou por outro dispositivo, o usuário ou gestor da clínica pode acionar `POST /api/v1/mobile/devices/:id/report-lost`.
  - A sessão ligada ao aparelho é imediatamente revogada na tabela `sessions`, e `mobile_devices.remote_wipe_pending` passa a `1`.
  - Qualquer requisição subsequente daquele aparelho recebe `401 DEVICE_REVOKED` com `remoteWipeRequired: true`, fazendo o app limpar automaticamente tokens e identificadores locais via `wipeLocalSessionOnRemoteRevocation()`.

## 2. Conformidade LGPD, CFM, CFP e Demais Conselhos
- **Finalidade e Consentimento Granular (`GET/PATCH /api/v1/privacy/settings`)**: pacientes e usuários controlam consentimento geral e canais individuais (In-App, Push, WhatsApp, E-mail, Lembretes), com sincronização imediata entre Web e Mobile e auditoria completa (`PRIVACY_SETTINGS_UPDATED`).
- **Base Legal Distinta (Anamnese por Voz vs. Prontuário)**: gravações de voz exigem consentimento explícito prévio (paciente ou responsável legal), retenção limitada configurável pela clínica e revisão humana obrigatória via checklist de 5 etapas antes de inserir no prontuário.
- **Sigilo Multiprofissional e Horário de Trabalho**: o app móvel do profissional obedece exatamente ao mesmo middleware do servidor (`enforceClinicalWorkHours` / `extraordinary_access_requests`), impedindo acesso fora do expediente sem justificativa aprovada e OTP.
- **Separação de Perfis e Retenção**: gestores e financeiro não acessam prontuários; backups são isolados por `tenant_id` e verificados por hash SHA-256 (`apps/api/src/lib/backup.ts`).

## 3. Estimativa Honesta de Custos Recorrentes em Produção
1. **Infraestrutura de Aplicação & Banco PostgreSQL**:
   - Desenvolvimento/Piloto inicial: tier gratuito ou planos iniciais (Cloud Run / VPS + PostgreSQL gerenciado, ex.: R$ 80–250/mês conforme volume e backups automáticos PITR).
2. **Contas de Publicação em Lojas**:
   - **Google Play Console**: taxa única de US$ 25 (conta organizacional exige validação D-U-N-S gratuita).
   - **Apple Developer Program**: anuidade de US$ 99/ano (indispensável para App Store e Push APNs em produção).
3. **Expo EAS (Application Services)**:
   - Plano gratuito permite builds iniciais em fila limitada; plano Starter (~US$ 19/mês) recomendado para filas prioritárias de CI/CD de Android + iOS.
4. **WhatsApp Business Cloud API (Meta)**:
   - Cobrança oficial da Meta por conversa entregue (categoria Utilidade no Brasil para lembretes/confirmações tem custo unitário baixo por janela de 24h após limites gratuitos de serviço).
5. **E-mail Transacional (SMTP) & IA (Gemini)**:
   - SMTP (Resend/SES/Postmark): faixa gratuita inicial ou ~US$ 10–20/mês.
   - Gemini API para transcrição e organização de anamnese: variável por minuto de áudio processado.
