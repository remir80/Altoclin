import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Eye, EyeOff, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { api } from '../api/client.ts';
import {
  CouncilType,
  formatCouncilNumber,
  ROLE_LABELS,
  updateProfileSchema,
  type AuthUserDTO,
  type PrivacySettingsDTO,
  type UserRole,
} from '@conectaclin/shared';
import { Button, FormField, inputClassName } from '@conectaclin/ui';
import { ImageUploadField } from '../components/ImageUploadField.tsx';

interface ProfileResponse {
  profile: {
    id: string;
    tenantId: string | null;
    clinicName: string | null;
    name: string;
    email: string;
    phone: string;
    avatarUrl: string | null;
    roles: UserRole[];
    activeRole: UserRole;
  };
  professional: {
    id: string;
    specialty: string;
    councilType: string;
    councilNumber: string;
    councilUf: string;
    verificationStatus: string;
  } | null;
  patient: {
    id: string;
    socialName: string | null;
    birthDate: string;
    cpfMasked: string | null;
    address: string | null;
    emergencyContact: string | null;
    legalGuardian: string | null;
    contactPreference: 'WHATSAPP' | 'SMS' | 'EMAIL' | 'TELEFONE';
    communicationConsent: boolean;
    insuranceInfo: string | null;
  } | null;
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome completo',
  email: 'E-mail',
  phone: 'Telefone / WhatsApp',
  newPassword: 'Nova senha',
  specialty: 'Especialidade',
  councilType: 'Conselho profissional',
  councilNumber: 'Número de registro',
  councilUf: 'UF',
  birthDate: 'Data de nascimento',
  cpf: 'CPF',
};

export function EditProfileView({
  user,
  onUserRefresh,
  onToast,
}: {
  user: AuthUserDTO;
  onUserRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const [hasProfessional, setHasProfessional] = useState(false);
  const [hasPatient, setHasPatient] = useState(false);
  const [clinicName, setClinicName] = useState<string | null>(user.clinicName || null);
  const [cpfMaskedHint, setCpfMaskedHint] = useState<string | null>(null);

  const [form, setForm] = useState({
    avatarUrl: user.avatarUrl || (null as string | null),
    name: user.name,
    phone: user.phone || '',
    email: user.email,
    newPassword: '',
    // Professional
    specialty: '',
    councilType: CouncilType.CRP as string,
    councilNumber: '',
    councilUf: 'SP',
    // Patient
    socialName: '',
    birthDate: '',
    cpf: '',
    address: '',
    emergencyContact: '',
    legalGuardian: '',
    contactPreference: 'WHATSAPP' as 'WHATSAPP' | 'SMS' | 'EMAIL' | 'TELEFONE',
    communicationConsent: true,
    insuranceInfo: '',
  });

  const [privacy, setPrivacy] = useState<PrivacySettingsDTO>({
    communicationConsent: true,
    allowInApp: true,
    allowPush: true,
    allowEmail: true,
    allowWhatsapp: true,
    allowAppointmentReminders: true,
    allowOperationalAlerts: true,
    biometricQuickLockRecommended: false,
    updatedAt: null,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [res, privRes] = await Promise.all([
          api.get<ProfileResponse>('/api/v1/auth/profile'),
          api.get<{ privacy: PrivacySettingsDTO }>('/api/v1/privacy/settings'),
        ]);
        if (!active) return;
        setPrivacy(privRes.privacy);
        setClinicName(res.profile.clinicName);
        setHasProfessional(Boolean(res.professional));
        setHasPatient(Boolean(res.patient));
        setCpfMaskedHint(res.patient?.cpfMasked || null);
        setForm({
          avatarUrl: res.profile.avatarUrl,
          name: res.profile.name,
          phone: res.profile.phone || '',
          email: res.profile.email,
          newPassword: '',
          specialty: res.professional?.specialty || '',
          councilType: res.professional?.councilType || CouncilType.CRP,
          councilNumber: res.professional?.councilNumber || '',
          councilUf: res.professional?.councilUf || 'SP',
          socialName: res.patient?.socialName || '',
          birthDate: res.patient?.birthDate || '',
          cpf: '',
          address: res.patient?.address || '',
          emergencyContact: res.patient?.emergencyContact || '',
          legalGuardian: res.patient?.legalGuardian || '',
          contactPreference: res.patient?.contactPreference || 'WHATSAPP',
          communicationConsent: res.patient?.communicationConsent ?? true,
          insuranceInfo: res.patient?.insuranceInfo || '',
        });
      } catch (err: unknown) {
        onToast(err instanceof Error ? err.message : 'Erro ao carregar dados do perfil.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user.id]);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const payload: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      phone: form.phone || null,
      avatarUrl: form.avatarUrl,
      newPassword: form.newPassword.trim() ? form.newPassword : null,
    };

    if (hasProfessional) {
      payload.specialty = form.specialty;
      payload.councilType = form.councilType;
      payload.councilNumber = form.councilNumber;
      payload.councilUf = form.councilUf;
    }

    if (hasPatient) {
      payload.socialName = form.socialName || null;
      payload.birthDate = form.birthDate || null;
      if (form.cpf.trim()) payload.cpf = form.cpf;
      payload.address = form.address || null;
      payload.emergencyContact = form.emergencyContact || null;
      payload.legalGuardian = form.legalGuardian || null;
      payload.contactPreference = form.contactPreference;
      payload.communicationConsent = form.communicationConsent;
      payload.insuranceInfo = form.insuranceInfo || null;
    }

    const parsed = updateProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setFieldErrors(parsed.error.flatten().fieldErrors as Record<string, string[]>);
      setError('Verifique os campos destacados antes de salvar.');
      return;
    }

    setSaving(true);
    try {
      await Promise.all([
        api.patch('/api/v1/auth/profile', payload),
        api.patch('/api/v1/privacy/settings', {
          communicationConsent: hasPatient ? form.communicationConsent : privacy.communicationConsent,
          allowInApp: privacy.allowInApp,
          allowPush: privacy.allowPush,
          allowEmail: privacy.allowEmail,
          allowWhatsapp: privacy.allowWhatsapp,
          allowAppointmentReminders: privacy.allowAppointmentReminders,
          allowOperationalAlerts: privacy.allowOperationalAlerts,
        }),
      ]);
      onToast('Perfil e preferências de privacidade atualizados.');
      setForm((f) => ({ ...f, newPassword: '', cpf: '' }));
      onUserRefresh();
    } catch (err: unknown) {
      const apiErr = err as Error & { details?: Record<string, string[]> };
      if (apiErr.details && typeof apiErr.details === 'object') {
        setFieldErrors(apiErr.details);
      }
      const msg = err instanceof Error ? err.message : 'Erro ao salvar perfil.';
      setError(msg);
      onToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E3EAE6] p-8 text-xs text-[#68756F]">
        Carregando formulário de perfil...
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-[#E3EAE6] p-6 sm:p-8 space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EEF3F0] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
            <User className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#26332E]">Editar Perfil</h2>
            <p className="text-xs text-[#68756F]">
              {clinicName ? `${clinicName} · ` : ''}
              {user.roles.map((r) => ROLE_LABELS[r]).join(' · ')}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F3D1D1] text-xs text-[#B84141] space-y-1">
          <p className="font-semibold">{error}</p>
          {Object.keys(fieldErrors).length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5">
              {Object.entries(fieldErrors).flatMap(([field, msgs]) =>
                (msgs || []).map((msg, idx) => (
                  <li key={`${field}-${idx}`}>
                    <strong>{FIELD_LABELS[field] || field}:</strong> {msg}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}

      <ImageUploadField
        label="Foto de perfil"
        value={form.avatarUrl}
        onChange={(next) => setForm({ ...form, avatarUrl: next })}
        previewShape="avatar"
        hint="PNG, JPG ou WEBP"
        maxDimension={360}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField label="Clínica de vínculo">
          <input
            type="text"
            readOnly
            disabled
            value={clinicName || 'Plataforma GestorClin'}
            className={`${inputClassName} bg-[#F3F6F5] text-[#68756F] cursor-not-allowed`}
          />
        </FormField>
        <FormField label="Papel ativo">
          <input
            type="text"
            readOnly
            disabled
            value={ROLE_LABELS[user.activeRole]}
            className={`${inputClassName} bg-[#F3F6F5] text-[#68756F] cursor-not-allowed`}
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField label="Nome completo" required error={fieldErrors.name?.[0]}>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => {
              setForm({ ...form, name: e.target.value });
              clearFieldError('name');
            }}
            className={inputClassName}
          />
        </FormField>
        <FormField label="Telefone / WhatsApp" error={fieldErrors.phone?.[0]}>
          <input
            type="tel"
            value={form.phone}
            onChange={(e) => {
              setForm({ ...form, phone: e.target.value });
              clearFieldError('phone');
            }}
            className={inputClassName}
            placeholder="(11) 99999-0000"
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField label="E-mail" required error={fieldErrors.email?.[0]}>
          <input
            type="email"
            required
            value={form.email}
            onChange={(e) => {
              setForm({ ...form, email: e.target.value });
              clearFieldError('email');
            }}
            className={inputClassName}
          />
        </FormField>
        <FormField
          label="Nova senha (opcional)"
          hint="Preencha apenas se desejar alterar · mín. 8 chars, 1 maiúscula e 1 número"
          error={fieldErrors.newPassword?.[0]}
        >
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.newPassword}
              onChange={(e) => {
                setForm({ ...form, newPassword: e.target.value });
                clearFieldError('newPassword');
              }}
              className={`${inputClassName} pr-10`}
              placeholder="Deixe em branco para manter a atual"
            />
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute inset-y-0 right-0 px-3 flex items-center text-[#5E6B66] hover:text-[#134E52] cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </FormField>
      </div>

      {hasProfessional && (
        <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
          <p className="text-xs font-semibold text-[#134E52] flex items-center gap-1.5">
            <Stethoscope className="w-4 h-4" />
            <span>Identificação Profissional</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Especialidade" required error={fieldErrors.specialty?.[0]}>
              <input
                type="text"
                required
                value={form.specialty}
                onChange={(e) => {
                  setForm({ ...form, specialty: e.target.value });
                  clearFieldError('specialty');
                }}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Conselho profissional" required error={fieldErrors.councilType?.[0]}>
              <select
                value={form.councilType}
                onChange={(e) => {
                  setForm({ ...form, councilType: e.target.value });
                  clearFieldError('councilType');
                }}
                className={inputClassName}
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
              <FormField label="Número de registro" required error={fieldErrors.councilNumber?.[0]}>
                <input
                  type="text"
                  required
                  value={form.councilNumber}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      councilNumber: formatCouncilNumber(form.councilType, e.target.value),
                    });
                    clearFieldError('councilNumber');
                  }}
                  className={`${inputClassName} font-mono`}
                />
              </FormField>
            </div>
            <FormField label="UF" required error={fieldErrors.councilUf?.[0]}>
              <input
                type="text"
                required
                maxLength={2}
                value={form.councilUf}
                onChange={(e) => {
                  setForm({ ...form, councilUf: e.target.value.toUpperCase() });
                  clearFieldError('councilUf');
                }}
                className={`${inputClassName} uppercase font-mono`}
              />
            </FormField>
          </div>
        </div>
      )}

      {hasPatient && (
        <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
          <p className="text-xs font-semibold text-[#134E52] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>Dados Cadastrais do Paciente</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Nome social">
              <input
                type="text"
                value={form.socialName}
                onChange={(e) => setForm({ ...form, socialName: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Data de nascimento" required error={fieldErrors.birthDate?.[0]}>
              <input
                type="date"
                required
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="CPF" hint={cpfMaskedHint ? `Atual: ${cpfMaskedHint}` : 'Opcional'}>
              <input
                type="text"
                value={form.cpf}
                onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                className={`${inputClassName} font-mono`}
                placeholder={cpfMaskedHint || '000.000.000-00'}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Endereço">
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Convênio / Plano">
              <input
                type="text"
                value={form.insuranceInfo}
                onChange={(e) => setForm({ ...form, insuranceInfo: e.target.value })}
                className={inputClassName}
                placeholder="Particular ou nome do convênio"
              />
            </FormField>
            <FormField label="Contato de emergência">
              <input
                type="text"
                value={form.emergencyContact}
                onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Responsável legal">
              <input
                type="text"
                value={form.legalGuardian}
                onChange={(e) => setForm({ ...form, legalGuardian: e.target.value })}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Preferência de contato">
              <select
                value={form.contactPreference}
                onChange={(e) =>
                  setForm({
                    ...form,
                    contactPreference: e.target.value as 'WHATSAPP' | 'SMS' | 'EMAIL' | 'TELEFONE',
                  })
                }
                className={inputClassName}
              >
                <option value="WHATSAPP">WhatsApp</option>
                <option value="SMS">SMS</option>
                <option value="EMAIL">E-mail</option>
                <option value="TELEFONE">Telefone</option>
              </select>
            </FormField>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.communicationConsent}
                  onChange={(e) => setForm({ ...form, communicationConsent: e.target.checked })}
                />
                <span>Autorizo lembretes e comunicações de agendamento</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Preferências de Privacidade e Notificações (LGPD — Web & Mobile) */}
      <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
        <p className="text-xs font-semibold text-[#134E52] flex items-center gap-1.5">
          <Bell className="w-4 h-4" />
          <span>Privacidade e Canais de Notificação (Web, Android e iOS)</span>
        </p>
        <p className="text-[11px] text-[#68756F]">
          Sincronizado entre a versão Web e o aplicativo móvel. Nenhuma notificação externa inclui conteúdo do prontuário clínico.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {(
            [
              ['allowAppointmentReminders', 'Lembretes de consultas agendadas'],
              ['allowOperationalAlerts', 'Alertas operacionais e aprovações'],
              ['allowPush', 'Notificações Push no celular'],
              ['allowWhatsapp', 'WhatsApp oficial da clínica'],
              ['allowEmail', 'E-mail operacional'],
              ['allowInApp', 'Alertas internos no portal/app'],
            ] as Array<[keyof PrivacySettingsDTO, string]>
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-[#26332E] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(privacy[key])}
                onChange={(e) => setPrivacy({ ...privacy, [key]: e.target.checked })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <Button type="submit" loading={saving}>
          <CheckCircle2 className="w-4 h-4" />
          <span>Salvar perfil</span>
        </Button>
      </div>
    </form>
  );
}
