import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { AuthUserDTO } from '../../../../../packages/shared/src/index.ts';
import { CouncilType } from '../../../../../packages/shared/src/index.ts';
import { ConectaClinMobileClient } from '../../api/client.ts';
import { saveCustomApiUrl } from '../../security/secureSession.ts';
import { MOBILE_COLORS } from '../../theme/tokens.ts';
import {
  ActionButton,
  BannerAlert,
  BottomSheetModal,
  Card,
  ChipSelector,
  FieldInput,
  StatusBadge,
} from '../../components/MobileUI.tsx';

type AuthTab = 'LOGIN' | 'REGISTER' | 'STATUS';

export function LoginRegisterScreen({
  client,
  biometricAvailable,
  onLoginSuccess,
  onApiUrlChanged,
}: {
  client: ConectaClinMobileClient;
  biometricAvailable: boolean;
  onLoginSuccess: (accessToken: string, user: AuthUserDTO) => Promise<void>;
  onApiUrlChanged: (nextUrl: string) => void;
}) {
  const [tab, setTab] = useState<AuthTab>('LOGIN');
  const [clinics, setClinics] = useState<Array<{ id: string; fantasyName: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Login form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaPromptVisible, setMfaPromptVisible] = useState(false);

  // Registration form
  const [regType, setRegType] = useState<'PATIENT' | 'PROFESSIONAL'>('PATIENT');
  const [regTenantId, setRegTenantId] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regBirthDate, setRegBirthDate] = useState('');
  const [regCpf, setRegCpf] = useState('');
  const [regSpecialty, setRegSpecialty] = useState('');
  const [regCouncilType, setRegCouncilType] = useState<string>(CouncilType.CRP);
  const [regCouncilNumber, setRegCouncilNumber] = useState('');
  const [regCouncilUf, setRegCouncilUf] = useState('SP');

  // Registration status lookup
  const [statusEmail, setStatusEmail] = useState('');
  const [statusPassword, setStatusPassword] = useState('');
  const [statusResult, setStatusResult] = useState<{
    accountStatus: string;
    approvalStatus: string;
    userType: string | null;
    fullName: string;
    clinicName: string | null;
    submittedAt: string | null;
    reviewedAt: string | null;
    reviewNotes: string | null;
  } | null>(null);

  // Server URL sheet
  const [serverSheetOpen, setServerSheetOpen] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(client.getBaseUrl());
  const [healthMessage, setHealthMessage] = useState<string | null>(null);

  const loadClinics = async () => {
    try {
      const res = await client.listPublicClinics();
      setClinics(res.clinics);
      if (res.clinics[0] && !regTenantId) {
        setRegTenantId(res.clinics[0].id);
      }
    } catch {
      // Usuário pode ajustar o servidor API se estiver testando em rede local
    }
  };

  useEffect(() => {
    loadClinics();
  }, []);

  const handleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Informe e-mail e senha para entrar.');
      return;
    }
    setLoading(true);
    try {
      const res = await client.login(
        email.trim(),
        password,
        mfaPromptVisible && totpCode.trim() ? totpCode.trim() : undefined
      );
      if (res.mfaRequired) {
        setMfaPromptVisible(true);
        setInfoMsg('Autenticação em duas etapas ativa. Digite o código de 6 dígitos do seu aplicativo autenticador.');
        return;
      }
      if (res.accessToken && res.user) {
        await onLoginSuccess(res.accessToken, res.user);
      } else {
        setErrorMsg('Resposta de login incompleta do servidor.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao autenticar.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!regTenantId) {
      setErrorMsg('Selecione a clínica de vínculo.');
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        userType: regType,
        tenantId: regTenantId,
        name: regName.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        password: regPassword,
      };
      if (regType === 'PATIENT') {
        payload.birthDate = regBirthDate.trim();
        payload.cpf = regCpf.trim();
      } else {
        payload.specialty = regSpecialty.trim();
        payload.councilType = regCouncilType;
        payload.councilNumber = regCouncilNumber.trim();
        payload.councilUf = regCouncilUf.trim().toUpperCase();
      }

      const res = await client.register(payload);
      setInfoMsg(
        `${res.message} Protocolo: ${res.registrationId}. Você pode acompanhar a liberação na aba "Status".`
      );
      setStatusEmail(regEmail.trim());
      setStatusPassword(regPassword);
      setTab('STATUS');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível concluir o cadastro.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setStatusResult(null);
    if (!statusEmail.trim() || !statusPassword) {
      setErrorMsg('Informe e-mail e senha cadastrados para consultar o status.');
      return;
    }
    setLoading(true);
    try {
      const res = await client.checkRegistrationStatus(statusEmail.trim(), statusPassword);
      setStatusResult(res.registrationStatus);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao consultar status de aprovação.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveServerUrl = async () => {
    const clean = serverUrlInput.trim().replace(/\/$/, '');
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      setHealthMessage('URL inválida. Deve começar com https:// ou http://');
      return;
    }
    client.setBaseUrl(clean);
    await saveCustomApiUrl(clean);
    onApiUrlChanged(clean);
    try {
      const h = await client.health();
      setHealthMessage(`Conectado ao servidor (${h.databaseDriver}).`);
      await loadClinics();
    } catch {
      setHealthMessage('URL salva, mas não houve resposta de /api/v1/health.');
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Brand Header */}
      <View style={styles.brandHeader}>
        <View style={styles.brandIcon}>
          <Ionicons name="leaf" size={26} color={MOBILE_COLORS.white} />
        </View>
        <View style={styles.brandCopy}>
          <Text style={styles.brandTitle}>GestorClin</Text>
          <Text style={styles.brandSubtitle}>Clínica Multiprofissional · Web & Mobile Integrados</Text>
        </View>
        <TouchableOpacity
          onPress={() => setServerSheetOpen(true)}
          accessibilityLabel="Configurar servidor API"
          style={styles.serverBtn}
        >
          <Ionicons name="server-outline" size={20} color={MOBILE_COLORS.primary} />
        </TouchableOpacity>
      </View>

      <ChipSelector
        value={tab}
        onChange={(next) => {
          setTab(next);
          setErrorMsg(null);
          setInfoMsg(null);
        }}
        options={[
          { value: 'LOGIN', label: 'Entrar' },
          { value: 'REGISTER', label: 'Autocadastro' },
          { value: 'STATUS', label: 'Status' },
        ]}
      />

      {errorMsg ? <BannerAlert tone="error" title="Atenção" message={errorMsg} /> : null}
      {infoMsg ? <BannerAlert tone="info" title="Informação" message={infoMsg} /> : null}

      {tab === 'LOGIN' ? (
        <Card>
          <Text style={styles.sectionTitle}>Acesso Seguro ao GestorClin</Text>
          <Text style={styles.sectionDesc}>
            Mesmo login, credenciais e banco PostgreSQL da versão web. Tokens armazenados em enclave seguro do aparelho.
          </Text>

          <FieldInput
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            placeholder="nome@clinica.com.br"
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <FieldInput
            label="Senha"
            value={password}
            onChangeText={setPassword}
            placeholder="Sua senha"
            secureTextEntry
            autoCapitalize="none"
          />

          {mfaPromptVisible ? (
            <FieldInput
              label="Código MFA (6 dígitos)"
              value={totpCode}
              onChangeText={setTotpCode}
              placeholder="000000"
              keyboardType="numeric"
            />
          ) : null}

          <ActionButton
            label={mfaPromptVisible ? 'Validar MFA e entrar' : 'Entrar no aplicativo'}
            onPress={handleLogin}
            loading={loading}
            icon="lock-open-outline"
          />

          {biometricAvailable ? (
            <Text style={styles.biometricHint}>
              Biometria disponível no aparelho: poderá ser ativada após o login na aba de segurança.
            </Text>
          ) : null}
        </Card>
      ) : null}

      {tab === 'REGISTER' ? (
        <Card>
          <Text style={styles.sectionTitle}>Solicitação de Autocadastro</Text>
          <Text style={styles.sectionDesc}>
            Novas contas passam por validação e aprovação explícita da clínica antes da liberação.
          </Text>

          <ChipSelector
            value={regType}
            onChange={setRegType}
            options={[
              { value: 'PATIENT', label: 'Sou Paciente' },
              { value: 'PROFESSIONAL', label: 'Sou Profissional' },
            ]}
          />

          <View style={styles.clinicPickerWrap}>
            <Text style={styles.clinicPickerLabel}>Clínica</Text>
            {clinics.length === 0 ? (
              <Text style={styles.clinicEmpty}>
                Nenhuma clínica carregada. Verifique o endereço do servidor no ícone superior direito.
              </Text>
            ) : (
              <View style={styles.clinicList}>
                {clinics.map((c) => {
                  const selected = c.id === regTenantId;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      onPress={() => setRegTenantId(c.id)}
                      style={[
                        styles.clinicOption,
                        selected ? styles.clinicOptionActive : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.clinicOptionText,
                          selected ? styles.clinicOptionTextActive : null,
                        ]}
                      >
                        {c.fantasyName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>

          <FieldInput label="Nome completo" value={regName} onChangeText={setRegName} placeholder="Nome completo" />
          <FieldInput
            label="E-mail"
            value={regEmail}
            onChangeText={setRegEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <FieldInput
            label="Telefone / WhatsApp"
            value={regPhone}
            onChangeText={setRegPhone}
            placeholder="(11) 99999-0000"
            keyboardType="phone-pad"
          />
          <FieldInput
            label="Senha (mín. 8 caracteres, maiúscula e número)"
            value={regPassword}
            onChangeText={setRegPassword}
            secureTextEntry
            autoCapitalize="none"
          />

          {regType === 'PATIENT' ? (
            <>
              <FieldInput
                label="Data de nascimento (AAAA-MM-DD)"
                value={regBirthDate}
                onChangeText={setRegBirthDate}
                placeholder="1992-05-14"
              />
              <FieldInput
                label="CPF"
                value={regCpf}
                onChangeText={setRegCpf}
                placeholder="000.000.000-00"
                keyboardType="numeric"
              />
            </>
          ) : (
            <>
              <FieldInput
                label="Especialidade"
                value={regSpecialty}
                onChangeText={setRegSpecialty}
                placeholder="Psicologia, Medicina, Nutrição..."
              />
              <ChipSelector
                value={regCouncilType}
                onChange={setRegCouncilType}
                options={[
                  { value: CouncilType.CRP, label: 'CRP' },
                  { value: CouncilType.CRM, label: 'CRM' },
                  { value: CouncilType.CRN, label: 'CRN' },
                  { value: CouncilType.CREFITO, label: 'CREFITO' },
                  { value: CouncilType.COREN, label: 'COREN' },
                  { value: CouncilType.CRFa, label: 'CRFa' },
                ]}
              />
              <FieldInput
                label="Número do registro profissional"
                value={regCouncilNumber}
                onChangeText={setRegCouncilNumber}
                placeholder="Ex: 06/123456"
              />
              <FieldInput
                label="UF do conselho"
                value={regCouncilUf}
                onChangeText={setRegCouncilUf}
                placeholder="SP"
                autoCapitalize="characters"
              />
            </>
          )}

          <ActionButton
            label="Enviar cadastro para aprovação"
            onPress={handleRegister}
            variant="coral"
            loading={loading}
            icon="person-add-outline"
          />
        </Card>
      ) : null}

      {tab === 'STATUS' ? (
        <Card>
          <Text style={styles.sectionTitle}>Consultar Status de Aprovação</Text>
          <Text style={styles.sectionDesc}>
            Acompanhe em tempo real se a secretaria ou o gestor já validou e aprovou o seu cadastro.
          </Text>

          <FieldInput
            label="E-mail cadastrado"
            value={statusEmail}
            onChangeText={setStatusEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <FieldInput
            label="Senha cadastrada"
            value={statusPassword}
            onChangeText={setStatusPassword}
            secureTextEntry
            autoCapitalize="none"
          />
          <ActionButton
            label="Verificar status"
            onPress={handleCheckStatus}
            loading={loading}
            icon="search-outline"
          />

          {statusResult ? (
            <View style={styles.statusBox}>
              <View style={styles.statusRow}>
                <Text style={styles.statusName}>{statusResult.fullName}</Text>
                <StatusBadge
                  label={
                    statusResult.approvalStatus === 'APPROVED' || statusResult.accountStatus === 'ACTIVE'
                      ? 'Aprovado'
                      : statusResult.approvalStatus === 'REJECTED'
                        ? 'Recusado'
                        : 'Aguardando aprovação'
                  }
                  tone={
                    statusResult.approvalStatus === 'APPROVED' || statusResult.accountStatus === 'ACTIVE'
                      ? 'success'
                      : statusResult.approvalStatus === 'REJECTED'
                        ? 'error'
                        : 'warning'
                  }
                />
              </View>
              {statusResult.clinicName ? (
                <Text style={styles.statusMeta}>Clínica: {statusResult.clinicName}</Text>
              ) : null}
              {statusResult.reviewNotes ? (
                <Text style={styles.statusMeta}>Observação: {statusResult.reviewNotes}</Text>
              ) : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      <BottomSheetModal
        visible={serverSheetOpen}
        title="Servidor Backend GestorClin"
        subtitle="Para testes em dispositivo físico com Expo Go, informe a URL acessível na rede ou HTTPS da clínica."
        onClose={() => setServerSheetOpen(false)}
      >
        <FieldInput
          label="URL Base da API"
          value={serverUrlInput}
          onChangeText={setServerUrlInput}
          placeholder="http://192.168.0.10:3000"
          keyboardType="url"
          autoCapitalize="none"
        />
        {healthMessage ? <BannerAlert tone="info" title="Teste de conexão" message={healthMessage} /> : null}
        <ActionButton label="Salvar e testar conexão" onPress={handleSaveServerUrl} icon="checkmark-outline" />
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: MOBILE_COLORS.background,
  },
  content: {
    padding: 18,
    gap: 16,
    paddingBottom: 36,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  brandIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: MOBILE_COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCopy: {
    flex: 1,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: MOBILE_COLORS.textPrimary,
  },
  brandSubtitle: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    marginTop: 2,
  },
  serverBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: MOBILE_COLORS.white,
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  sectionDesc: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    lineHeight: 18,
  },
  biometricHint: {
    fontSize: 11,
    color: MOBILE_COLORS.textSecondary,
    textAlign: 'center',
  },
  clinicPickerWrap: {
    gap: 6,
  },
  clinicPickerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  clinicEmpty: {
    fontSize: 12,
    color: MOBILE_COLORS.errorText,
  },
  clinicList: {
    gap: 8,
  },
  clinicOption: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    paddingHorizontal: 12,
    justifyContent: 'center',
    backgroundColor: MOBILE_COLORS.inputBg,
  },
  clinicOptionActive: {
    borderColor: MOBILE_COLORS.primary,
    backgroundColor: MOBILE_COLORS.successBg,
  },
  clinicOptionText: {
    fontSize: 13,
    fontWeight: '600',
    color: MOBILE_COLORS.textPrimary,
  },
  clinicOptionTextActive: {
    color: MOBILE_COLORS.primary,
    fontWeight: '700',
  },
  statusBox: {
    marginTop: 4,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#F6F8F7',
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    gap: 6,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusName: {
    fontSize: 14,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
    flex: 1,
  },
  statusMeta: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
  },
});
