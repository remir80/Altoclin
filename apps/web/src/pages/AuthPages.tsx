import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  BRAND_CONFIG,
  CouncilType,
  type AuthUserDTO,
} from '@conectaclin/shared';
import { Button, FormField, inputClassName, Modal } from '@conectaclin/ui';
import loginConnectTablet from '@/src/assets/images/login_connect_tablet_1794524276509.jpg';
import loginConnectLaptop from '@/src/assets/images/login_connect_laptop_1794524276775.jpg';
import loginConnectPhone from '@/src/assets/images/login_connect_phone_1794524277627.jpg';
import loginConnectTelecare from '@/src/assets/images/login_connect_telecare_1794527517561.jpg';
import loginConnectTeamwork from '@/src/assets/images/login_connect_teamwork_1794527518717.jpg';

const LOGIN_PHOTOS = [
  {
    src: loginConnectTablet,
    alt: 'Profissionais de saúde conectados analisando informações de cuidado em tablet na clínica',
    objectPosition: 'object-[50%_22%]',
  },
  {
    src: loginConnectLaptop,
    alt: 'Profissional de saúde e paciente conectados em atendimento acolhedor com computador na clínica',
    objectPosition: 'object-[50%_30%]',
  },
  {
    src: loginConnectPhone,
    alt: 'Paciente conectada pelo celular na recepção acolhedora da clínica',
    objectPosition: 'object-[50%_24%]',
  },
  {
    src: loginConnectTelecare,
    alt: 'Médico conectado em teleconsulta acolhedora pelo computador no consultório da clínica',
    objectPosition: 'object-[50%_26%]',
  },
  {
    src: loginConnectTeamwork,
    alt: 'Equipe da clínica conectada utilizando tablet e celular na recepção acolhedora',
    objectPosition: 'object-[50%_24%]',
  },
] as const;

const LOGIN_PHOTO_STORAGE_KEY = 'conectaclin_login_photo_idx';

function pickNextLoginPhoto() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOGIN_PHOTO_STORAGE_KEY);
      const prev = raw !== null ? Number.parseInt(raw, 10) : -1;
      const next = Number.isFinite(prev) ? (prev + 1) % LOGIN_PHOTOS.length : 0;
      window.localStorage.setItem(LOGIN_PHOTO_STORAGE_KEY, String(next));
      return LOGIN_PHOTOS[next];
    }
  } catch {
    // fallback if storage is unavailable
  }
  return LOGIN_PHOTOS[0];
}

interface PublicClinic {
  id: string;
  fantasyName: string;
  address: string;
  phone: string;
}

interface AuthPagesProps {
  onAuthenticated: (user: AuthUserDTO) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Administrador da Plataforma', email: 'admin@conectaclin.com.br', desc: 'Gestão multiempresa SaaS' },
  { label: 'Gestora da Clínica', email: 'gestora@equilibrio.com.br', desc: 'Clínica Equilíbrio Saúde' },
  { label: 'Secretaria / Recepção', email: 'recepcao@equilibrio.com.br', desc: 'Agenda, Check-in e Pacientes' },
  { label: 'Financeiro', email: 'financeiro@equilibrio.com.br', desc: 'Receitas, Despesas e Repasses' },
  { label: 'Profissional (Dra. Mariana)', email: 'mariana.lima@equilibrio.com.br', desc: 'Psicóloga · CRP 06/123456' },
  { label: 'Paciente (Ana Carolina)', email: 'ana.silva@paciente.com.br', desc: 'Portal do Paciente' },
];

function isValidationEnvironment(): boolean {
  const override = (import.meta.env.VITE_SHOW_DEMO_ACCESS as string | undefined)?.trim().toLowerCase();
  if (override === 'true') return true;
  if (override === 'false') return false;
  if (import.meta.env.DEV) return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host.endsWith('.local') ||
      /(^|\.)(dev|staging|homolog|sandbox|preview|validacao)\./.test(host)
    );
  }
  return false;
}

const loginInputClassName =
  'w-full px-3.5 py-2.5 text-sm bg-white/80 text-[#1A2623] border border-[#D8E0DC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#124F54]/20 focus:border-[#124F54] placeholder:text-[#8E9B95] transition-colors';

export function AuthPages({ onAuthenticated }: AuthPagesProps) {
  const showDemoAccess = isValidationEnvironment();
  const [activePhoto] = useState(pickNextLoginPhoto);

  const [mode, setMode] = useState<'login' | 'register' | 'pending'>('login');
  const [clinics, setClinics] = useState<PublicClinic[]>([]);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Register state
  const [userType, setUserType] = useState<'PATIENT' | 'PROFESSIONAL'>('PATIENT');
  const [tenantId, setTenantId] = useState('');
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [cpf, setCpf] = useState('');
  const [insuranceInfo, setInsuranceInfo] = useState('Particular');
  const [clinicInsurances, setClinicInsurances] = useState<Array<{ id: string; name: string }>>([]);
  const [specialty, setSpecialty] = useState('');
  const [councilType, setCouncilType] = useState<string>(CouncilType.CRP);
  const [councilNumber, setCouncilNumber] = useState('');
  const [councilUf, setCouncilUf] = useState('SP');
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regFieldErrors, setRegFieldErrors] = useState<Record<string, string[]>>({});
  const [pendingInfo, setPendingInfo] = useState<{ clinicName: string; verifyToken?: string } | null>(null);

  // Password reset modal
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const requestedMode = params?.get('mode');
    const requestedClinic = params?.get('clinic');
    if (requestedMode === 'register') setMode('register');
    else if (requestedMode === 'login') setMode('login');

    api
      .get<{ clinics: PublicClinic[] }>('/api/v1/auth/public/clinics')
      .then((res) => {
        setClinics(res.clinics);
        if (requestedClinic && res.clinics.some((c) => c.id === requestedClinic)) {
          setTenantId(requestedClinic);
        } else if (res.clinics.length > 0 && !tenantId) {
          setTenantId(res.clinics[0].id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!tenantId) {
      setClinicInsurances([]);
      return;
    }
    setInsuranceInfo('Particular');
    api
      .get<{ insurances: Array<{ id: string; name: string }> }>(
        `/api/v1/auth/public/clinics/${encodeURIComponent(tenantId)}/insurances`
      )
      .then((res) => setClinicInsurances(res.insurances || []))
      .catch(() => setClinicInsurances([]));
  }, [tenantId]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await api.post<{
        mfaRequired: boolean;
        csrfToken?: string;
        accessToken?: string;
        user?: AuthUserDTO;
        message?: string;
      }>('/api/v1/auth/login', {
        email,
        password,
        ...(mfaRequired && totpCode ? { totpCode } : {}),
      });

      if (res.mfaRequired) {
        setMfaRequired(true);
        return;
      }

      if (res.user && res.csrfToken) {
        api.setTokens(res.csrfToken, res.accessToken);
        onAuthenticated(res.user);
      }
    } catch (err: unknown) {
      const eObj = err as Error & { code?: string };
      if (eObj.code === 'PENDING_APPROVAL') {
        setPendingInfo({ clinicName: 'sua clínica selecionada' });
        setMode('pending');
      } else {
        setLoginError(eObj.message);
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const REGISTER_FIELD_LABELS: Record<string, string> = {
    tenantId: 'Clínica de vínculo',
    fullName: 'Nome completo',
    phone: 'Telefone / WhatsApp',
    email: 'E-mail',
    password: 'Senha',
    birthDate: 'Data de nascimento',
    cpf: 'CPF',
    specialty: 'Especialidade',
    councilType: 'Conselho profissional',
    councilNumber: 'Número de registro',
    councilUf: 'UF',
  };

  const clearFieldError = (field: string) => {
    setRegFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegFieldErrors({});
    setRegLoading(true);
    try {
      const res = await api.post<{
        clinicName: string;
        devEmailVerificationToken?: string;
      }>('/api/v1/auth/register', {
        userType,
        tenantId,
        fullName,
        email: regEmail,
        password: regPassword,
        phone,
        birthDate: userType === 'PATIENT' ? birthDate : undefined,
        cpf: cpf || undefined,
        insuranceInfo: userType === 'PATIENT' ? insuranceInfo || 'Particular' : undefined,
        specialty: userType === 'PROFESSIONAL' ? specialty : undefined,
        councilType: userType === 'PROFESSIONAL' ? councilType : undefined,
        councilNumber: userType === 'PROFESSIONAL' ? councilNumber : undefined,
        councilUf: userType === 'PROFESSIONAL' ? councilUf : undefined,
      });

      if (res.devEmailVerificationToken) {
        await api.post('/api/v1/auth/verify-email', { token: res.devEmailVerificationToken }).catch(() => {});
      }

      setPendingInfo({
        clinicName: res.clinicName,
        verifyToken: res.devEmailVerificationToken,
      });
      setMode('pending');
    } catch (err: unknown) {
      const apiErr = err as Error & { details?: Record<string, string[]> };
      if (apiErr.details && typeof apiErr.details === 'object') {
        setRegFieldErrors(apiErr.details);
      }
      setRegError(err instanceof Error ? err.message : 'Erro ao enviar cadastro.');
    } finally {
      setRegLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    try {
      if (resetStep === 'request') {
        const res = await api.post<{ message: string; devResetToken?: string }>(
          '/api/v1/auth/password-reset/request',
          { email: resetEmail }
        );
        if (res.devResetToken) setResetToken(res.devResetToken);
        setResetMessage(res.message);
        setResetStep('confirm');
      } else {
        const res = await api.post<{ message: string }>('/api/v1/auth/password-reset/confirm', {
          token: resetToken,
          newPassword: resetNewPassword,
        });
        setResetMessage(res.message);
      }
    } catch (err: unknown) {
      setResetMessage(err instanceof Error ? err.message : 'Erro ao recuperar senha.');
    }
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#FAF9F5] text-[#1A2623] font-['DM_Sans',system-ui,sans-serif] relative flex flex-col lg:grid lg:grid-cols-2">
      {/* GestorClin G bridge emblem uniting photo and form on desktop */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden lg:flex items-center justify-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20"
      >
        <img
          src="/assets/aistudio/gestorclin_emblem.png"
          alt="GestorClin"
          className="w-[78px] h-[78px] xl:w-[88px] xl:h-[88px] rounded-full object-contain drop-shadow-[0_12px_28px_rgba(18,79,84,0.3)]"
        />
      </div>

      {/* Form Column (Right on desktop, first at top on mobile with logo visible) */}
      <main className="order-1 lg:order-2 flex items-start justify-center px-5 pt-5 pb-6 sm:px-10 sm:pt-6 lg:pt-6 lg:pb-4 lg:px-12 xl:px-16 lg:h-full lg:overflow-y-auto">
        <div className="w-full max-w-[460px] space-y-3.5">
            {/* Official GestorClin Logo larger and centered above the form */}
            <div className="flex items-center justify-center pb-1">
              <img
                src="/assets/aistudio/gestorclin_logo_color.png"
                alt={BRAND_CONFIG.appName}
                className="h-12 sm:h-[54px] w-auto object-contain"
              />
            </div>

            {mode === 'login' && (
              <div className="space-y-3.5">
                <form onSubmit={handleLogin} className="space-y-2.5">
                  <div className="text-center">
                    <h1 className="text-2xl sm:text-[27px] font-bold tracking-tight text-[#1A2623]">
                      Acesse sua conta
                    </h1>
                  </div>

                  {loginError && (
                    <div className="p-3.5 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141]">
                      {loginError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="login-email" className="block text-[13px] font-semibold text-[#22302B]">
                      E-mail
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={loginInputClassName}
                      placeholder="Seu e-mail"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="login-password" className="block text-[13px] font-semibold text-[#22302B]">
                      Senha
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={`${loginInputClassName} pr-11`}
                        placeholder="Sua senha"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute inset-y-0 right-0 px-3.5 flex items-center text-[#5E6B66] hover:text-[#124F54] transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setResetStep('request');
                          setResetMessage(null);
                          setResetOpen(true);
                        }}
                        className="text-[13px] font-semibold text-[#124F54] hover:underline cursor-pointer"
                      >
                        Esqueci minha senha
                      </button>
                    </div>
                  </div>

                  {mfaRequired && (
                    <FormField
                      label="Código MFA (Autenticador)"
                      required
                      hint="Digite os 6 dígitos gerados no seu aplicativo autenticador."
                    >
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        className={`${loginInputClassName} font-mono tracking-widest`}
                        placeholder="000000"
                      />
                    </FormField>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={loginLoading}
                    className="w-full h-10 !bg-[#124F54] hover:!bg-[#0D3D41] text-sm font-semibold"
                  >
                    <span>Entrar</span>
                  </Button>

                  <p className="text-center text-[13px] text-[#5E6B66]">
                    Ainda não tem conta?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setLoginError(null);
                      }}
                      className="font-semibold text-[#124F54] hover:underline cursor-pointer"
                    >
                      Criar cadastro
                    </button>
                  </p>
                </form>

                {/* Demo quick access shown only in validation environment */}
                {showDemoAccess && (
                  <div className="pt-3.5 border-t border-[#E2E6E1] space-y-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h2 className="text-sm font-bold text-[#1A2623]">Acesso rápido</h2>
                        <span className="text-xs text-[#5E6B66]">· Ambiente de validação</span>
                      </div>
                      <span className="text-[11px] text-[#5E6B66]">
                        Senha: <span className="font-mono font-medium text-[#124F54]">Conecta@2026</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {DEMO_ACCOUNTS.map((acc) => {
                        const isSelected = email === acc.email;
                        return (
                          <button
                            key={acc.email}
                            type="button"
                            onClick={() => {
                              setEmail(acc.email);
                              setPassword('Conecta@2026');
                              setMfaRequired(false);
                              setLoginError(null);
                            }}
                            className={`group text-left px-3 py-2 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-white border-[#124F54] shadow-xs'
                                : 'bg-white/65 hover:bg-white border-[#DCE2DE] hover:border-[#124F54]/45'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#124F54] leading-tight truncate">
                                {acc.label}
                              </p>
                              <p className="text-[11px] text-[#5E6B66] leading-tight truncate mt-0.5">
                                {acc.desc}
                              </p>
                            </div>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[#124F54] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="space-y-1">
                  <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[#1A2623]">
                    Criar cadastro na Clínica
                  </h1>
                  <p className="text-[13px] text-[#5E6B66] leading-relaxed">
                    Todo autocadastro permanece com status <strong>Pendente de aprovação</strong> até conferência pela clínica.
                  </p>
                </div>

                {/* Escolha Sou Paciente / Sou Profissional */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setUserType('PATIENT')}
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      userType === 'PATIENT'
                        ? 'border-[#124F54] bg-[#E8F3EE]/70 shadow-xs'
                        : 'border-[#DCE2DE] bg-white/70 hover:bg-white'
                    }`}
                  >
                    <UserPlus className="w-4 h-4 text-[#124F54] mb-1.5" />
                    <p className="text-xs font-semibold text-[#1A2623]">Sou Paciente</p>
                    <p className="text-[11px] text-[#5E6B66]">Consultas e documentos</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUserType('PROFESSIONAL')}
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      userType === 'PROFESSIONAL'
                        ? 'border-[#124F54] bg-[#E8F3EE]/70 shadow-xs'
                        : 'border-[#DCE2DE] bg-white/70 hover:bg-white'
                    }`}
                  >
                    <Stethoscope className="w-4 h-4 text-[#124F54] mb-1.5" />
                    <p className="text-xs font-semibold text-[#1A2623]">Sou Profissional</p>
                    <p className="text-[11px] text-[#5E6B66]">Aprovação exclusiva do Gestor</p>
                  </button>
                </div>

                {regError && (
                  <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141] space-y-1">
                    <p className="font-semibold">{regError}</p>
                    {Object.keys(regFieldErrors).length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5">
                        {Object.entries(regFieldErrors).flatMap(([field, msgs]) =>
                          (msgs || []).map((msg, idx) => (
                            <li key={`${field}-${idx}`}>
                              <strong>{REGISTER_FIELD_LABELS[field] || field}:</strong> {msg}
                            </li>
                          ))
                        )}
                      </ul>
                    )}
                  </div>
                )}

                <FormField label="Clínica de vínculo" required error={regFieldErrors.tenantId?.[0]}>
                  <select
                    required
                    value={tenantId}
                    onChange={(e) => {
                      setTenantId(e.target.value);
                      clearFieldError('tenantId');
                    }}
                    className={loginInputClassName}
                  >
                    {clinics.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fantasyName}
                      </option>
                    ))}
                  </select>
                </FormField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="Nome completo" required error={regFieldErrors.fullName?.[0]}>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        clearFieldError('fullName');
                      }}
                      className={loginInputClassName}
                      placeholder="Nome completo"
                    />
                  </FormField>
                  <FormField label="Telefone / WhatsApp" required error={regFieldErrors.phone?.[0]}>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        clearFieldError('phone');
                      }}
                      className={loginInputClassName}
                      placeholder="(11) 99999-0000"
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="E-mail" required error={regFieldErrors.email?.[0]}>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => {
                        setRegEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      className={loginInputClassName}
                      placeholder="seu@email.com"
                    />
                  </FormField>
                  <FormField
                    label="Senha"
                    required
                    hint="Mín. 8 caracteres, 1 maiúscula e 1 número"
                    error={regFieldErrors.password?.[0]}
                  >
                    <div className="relative">
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value);
                          clearFieldError('password');
                        }}
                        className={`${loginInputClassName} pr-10`}
                        placeholder="Crie uma senha forte"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((prev) => !prev)}
                        aria-label={showRegPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-[#5E6B66] hover:text-[#124F54] cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </FormField>
                </div>

                {userType === 'PATIENT' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Data de nascimento" required error={regFieldErrors.birthDate?.[0]}>
                        <input
                          type="date"
                          required
                          value={birthDate}
                          onChange={(e) => {
                            setBirthDate(e.target.value);
                            clearFieldError('birthDate');
                          }}
                          className={loginInputClassName}
                        />
                      </FormField>
                      <FormField label="CPF (opcional)" error={regFieldErrors.cpf?.[0]}>
                        <input
                          type="text"
                          value={cpf}
                          onChange={(e) => {
                            setCpf(e.target.value);
                            clearFieldError('cpf');
                          }}
                          className={loginInputClassName}
                          placeholder="000.000.000-00"
                        />
                      </FormField>
                    </div>
                    <FormField label="Convênio / Pagamento" error={regFieldErrors.insuranceInfo?.[0]}>
                      <select
                        value={insuranceInfo}
                        onChange={(e) => {
                          setInsuranceInfo(e.target.value);
                          clearFieldError('insuranceInfo');
                        }}
                        className={loginInputClassName}
                      >
                        <option value="Particular">Particular</option>
                        {clinicInsurances.map((ins) => (
                          <option key={ins.id} value={ins.name}>
                            {ins.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-white/75 border border-[#DCE2DE] space-y-3">
                    <p className="text-xs font-semibold text-[#124F54] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Identificação Profissional (conferida manualmente pelo Gestor)</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Especialidade" required error={regFieldErrors.specialty?.[0]}>
                        <input
                          type="text"
                          required
                          value={specialty}
                          onChange={(e) => {
                            setSpecialty(e.target.value);
                            clearFieldError('specialty');
                          }}
                          className={loginInputClassName}
                          placeholder="Ex: Psicologia, Nutrição..."
                        />
                      </FormField>
                      <FormField label="Conselho profissional" required error={regFieldErrors.councilType?.[0]}>
                        <select
                          value={councilType}
                          onChange={(e) => {
                            setCouncilType(e.target.value);
                            clearFieldError('councilType');
                          }}
                          className={loginInputClassName}
                        >
                          {Object.values(CouncilType).map((ct) => (
                            <option key={ct} value={ct}>
                              {ct}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <FormField label="Número de registro" required error={regFieldErrors.councilNumber?.[0]}>
                          <input
                            type="text"
                            required
                            value={councilNumber}
                            onChange={(e) => {
                              setCouncilNumber(e.target.value);
                              clearFieldError('councilNumber');
                            }}
                            className={`${loginInputClassName} font-mono`}
                            placeholder="Ex: 06/123456"
                          />
                        </FormField>
                      </div>
                      <FormField label="UF" required error={regFieldErrors.councilUf?.[0]}>
                        <input
                          type="text"
                          required
                          maxLength={2}
                          value={councilUf}
                          onChange={(e) => {
                            setCouncilUf(e.target.value.toUpperCase());
                            clearFieldError('councilUf');
                          }}
                          className={`${loginInputClassName} uppercase font-mono`}
                          placeholder="SP"
                        />
                      </FormField>
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={regLoading}
                  className="w-full h-11 !bg-[#124F54] hover:!bg-[#0D3D41] text-sm font-semibold"
                >
                  Enviar solicitação de cadastro
                </Button>

                <p className="text-center text-[13px] text-[#5E6B66] pt-1">
                  Já possui uma conta?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setRegError(null);
                    }}
                    className="font-semibold text-[#124F54] hover:underline cursor-pointer"
                  >
                    Entrar na minha conta
                  </button>
                </p>
              </form>
            )}

            {mode === 'pending' && (
              <div className="text-center py-6 px-6 rounded-2xl bg-white/85 border border-[#DCE2DE] space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#FFF6E6] text-[#C58A32] flex items-center justify-center mx-auto">
                  <Clock className="w-6 h-6" />
                </div>
                <h1 className="text-xl font-bold text-[#1A2623]">
                  Cadastro Pendente de Aprovação
                </h1>
                <p className="text-sm text-[#5E6B66] leading-relaxed">
                  Sua solicitação vinculada à <strong>{pendingInfo?.clinicName}</strong> foi registrada com segurança.
                  Por política da plataforma, contas pendentes não acessam funcionalidades protegidas até a validação administrativa.
                </p>
                <div className="p-3.5 rounded-xl bg-[#F3F9F6] border border-[#D8EAE1] text-xs text-[#1A2623] flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#388D72]" />
                  <span>Você será notificado assim que a equipe aprovar seu acesso.</span>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setMode('login');
                    setLoginError(null);
                  }}
                  className="w-full"
                >
                  Voltar para o login
                </Button>
              </div>
            )}
        </div>
      </main>

      {/* Full-bleed Left Photo Panel (Desktop left side edge-to-edge top-to-bottom, mobile below form) */}
      <aside className="order-2 lg:order-1 relative min-h-[240px] sm:min-h-[300px] lg:min-h-0 lg:h-full bg-[#124F54] overflow-hidden">
        <figure className="relative w-full h-64 sm:h-80 lg:absolute lg:inset-0 lg:h-full">
          <img
            src={activePhoto.src}
            alt={activePhoto.alt}
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover ${activePhoto.objectPosition}`}
          />
          {/* Green gradient effect at bottom of photo */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-[#124F54] via-[#124F54]/55 to-transparent"
          />
          {/* Bottom centered slogan over green gradient without text effects */}
          <figcaption className="absolute inset-x-0 bottom-0 px-6 pb-6 sm:px-8 sm:pb-8 lg:px-12 lg:pb-10 text-center">
            <p className="text-2xl sm:text-3xl xl:text-[34px] font-bold tracking-tight leading-tight text-white">
              Conectando Vidas
            </p>
          </figcaption>
        </figure>
      </aside>

      {/* Password Recovery Modal */}
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Recuperação de senha"
        subtitle="Gere um token temporário para redefinir sua senha de acesso."
        maxWidth="sm"
      >
        <form onSubmit={handlePasswordReset} className="space-y-4">
          {resetMessage && (
            <div className="p-3 rounded-xl bg-[#E8F3EE] text-xs text-[#124F54]">{resetMessage}</div>
          )}
          {resetStep === 'request' ? (
            <FormField label="E-mail cadastrado" required>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                className={inputClassName}
                placeholder="seu@email.com"
              />
            </FormField>
          ) : (
            <>
              <FormField label="Token de recuperação" required>
                <input
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className={`${inputClassName} font-mono`}
                />
              </FormField>
              <FormField label="Nova senha" required>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  className={inputClassName}
                />
              </FormField>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetOpen(false)}>
              Fechar
            </Button>
            <Button type="submit" className="!bg-[#124F54] hover:!bg-[#0D3D41]">
              <KeyRound className="w-4 h-4" />
              <span>{resetStep === 'request' ? 'Solicitar token' : 'Redefinir senha'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
