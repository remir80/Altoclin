import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import {
  BRAZILIAN_UFS,
  COUNCIL_META,
  inferCouncilTypeFromSpecialty,
  SPECIALTY_COUNCIL_MAP,
  type CouncilType,
} from '@conectaclin/shared';
import { FormField, inputClassName, selectClassName } from '@conectaclin/ui';
import { api } from '../api/client.ts';

export interface SpecialtyOption {
  id: string;
  name: string;
  councilType?: string | null;
  active?: boolean | number;
}

export interface CouncilCheckResult {
  checkedKey: string;
  validated: boolean;
  status: 'VALIDATED' | 'UNVERIFIED' | 'INVALID_FORMAT';
  councilType: CouncilType;
  message: string;
  detail?: string;
  pendingMessage?: string | null;
}

interface CouncilRegistrationFieldsProps {
  mode: 'manager' | 'self-register';
  title?: string;
  tenantId?: string;
  clinicName?: string;
  specialties: SpecialtyOption[];
  specialty: string;
  councilType: string;
  councilNumber: string;
  councilUf: string;
  acknowledged?: boolean;
  notes?: string;
  fieldErrors?: Record<string, string[]>;
  inputCls?: string;
  selectCls?: string;
  allowAddSpecialty?: boolean;
  onAddSpecialty?: () => void;
  onChange: (patch: {
    specialty?: string;
    councilType?: string;
    councilNumber?: string;
    councilUf?: string;
    acknowledged?: boolean;
    notes?: string;
  }) => void;
  onValidationChange?: (result: CouncilCheckResult | null) => void;
  onClearFieldError?: (field: string) => void;
}

export function CouncilRegistrationFields({
  mode,
  title = 'Validação de Registro Profissional',
  tenantId,
  clinicName,
  specialties,
  specialty,
  councilType,
  councilNumber,
  councilUf,
  acknowledged = false,
  notes = '',
  fieldErrors = {},
  inputCls = inputClassName,
  selectCls = selectClassName,
  allowAddSpecialty = false,
  onAddSpecialty,
  onChange,
  onValidationChange,
  onClearFieldError,
}: CouncilRegistrationFieldsProps) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CouncilCheckResult | null>(null);
  const requestSeq = useRef(0);

  const effectiveSpecialties: SpecialtyOption[] =
    specialties.length > 0
      ? specialties
      : SPECIALTY_COUNCIL_MAP.map((s) => ({
          id: `default-${s.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          name: s.name,
          councilType: s.councilType,
          active: true,
        }));

  const resolvedCouncil: CouncilType = specialty.trim()
    ? inferCouncilTypeFromSpecialty(specialty, effectiveSpecialties)
    : ((councilType in COUNCIL_META ? councilType : 'OUTRO') as CouncilType);

  const meta = COUNCIL_META[resolvedCouncil] || COUNCIL_META.OUTRO;
  const trimmedNum = councilNumber.trim();
  const normalizedUf = councilUf.trim().toUpperCase();
  const currentKey = `${specialty.trim().toLowerCase()}|${resolvedCouncil}|${trimmedNum}|${normalizedUf}|${tenantId || ''}`;
  const canValidate = specialty.trim().length >= 2 && trimmedNum.length >= 3 && normalizedUf.length === 2;

  const runValidation = async () => {
    if (!canValidate) {
      setResult(null);
      onValidationChange?.(null);
      return;
    }
    const seq = ++requestSeq.current;
    setChecking(true);
    try {
      const endpoint =
        mode === 'self-register'
          ? '/api/v1/auth/public/validate-council'
          : '/api/v1/professionals/validate-council';
      const data = await api.post<{
        validated: boolean;
        status: 'VALIDATED' | 'UNVERIFIED' | 'INVALID_FORMAT';
        councilType: CouncilType;
        message: string;
        detail?: string;
        pendingMessage?: string | null;
      }>(endpoint, {
        tenantId: tenantId || undefined,
        specialty: specialty.trim(),
        councilType: resolvedCouncil,
        councilNumber: trimmedNum,
        councilUf: normalizedUf,
      });
      if (seq !== requestSeq.current) return;
      const next: CouncilCheckResult = {
        checkedKey: currentKey,
        validated: Boolean(data.validated),
        status: data.status,
        councilType: data.councilType || resolvedCouncil,
        message: data.message || 'O sistema não conseguiu validar o registro',
        detail: data.detail,
        pendingMessage: data.pendingMessage ?? null,
      };
      setResult(next);
      onValidationChange?.(next);
      if (next.validated && acknowledged) {
        onChange({ acknowledged: false });
      }
    } catch {
      if (seq !== requestSeq.current) return;
      const fallback: CouncilCheckResult = {
        checkedKey: currentKey,
        validated: false,
        status: 'UNVERIFIED',
        councilType: resolvedCouncil,
        message: 'O sistema não conseguiu validar o registro',
        pendingMessage:
          mode === 'self-register'
            ? `Seu registro não pode ser validado pelo sistema e aparecerá como pendente para a gestão da ${clinicName || 'clínica'}. Verifique se está regular e fale com a gestão.`
            : null,
      };
      setResult(fallback);
      onValidationChange?.(fallback);
    } finally {
      if (seq === requestSeq.current) setChecking(false);
    }
  };

  useEffect(() => {
    if (!canValidate) {
      setResult(null);
      onValidationChange?.(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runValidation();
    }, 550);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  const activeResult = result && result.checkedKey === currentKey ? result : null;
  const selfPendingText =
    activeResult?.pendingMessage ||
    `Seu registro não pode ser validado pelo sistema e aparecerá como pendente para a gestão da ${clinicName || 'clínica'}. Verifique se está regular e fale com a gestão.`;

  return (
    <div className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3">
      <p className="text-xs font-semibold text-[#134E52] flex items-center gap-1.5">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{title}</span>
      </p>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-medium text-[#26332E]">
            Especialidade<span className="text-[#C45151] ml-0.5">*</span>
          </label>
          {allowAddSpecialty && onAddSpecialty && (
            <button
              type="button"
              onClick={onAddSpecialty}
              className="text-[11px] font-semibold text-[#134E52] hover:text-[#388D72] transition-colors cursor-pointer"
            >
              + Nova especialização
            </button>
          )}
        </div>
        <select
          required
          value={specialty}
          onChange={(e) => {
            const selectedName = e.target.value;
            if (selectedName === '__new__' && onAddSpecialty) {
              onAddSpecialty();
              return;
            }
            const inferred = inferCouncilTypeFromSpecialty(selectedName, effectiveSpecialties);
            onChange({
              specialty: selectedName,
              councilType: inferred,
              acknowledged: false,
            });
            onClearFieldError?.('specialty');
          }}
          className={selectCls}
        >
          <option value="">Selecione a especialidade...</option>
          {effectiveSpecialties
            .filter((s) => (s.active === undefined ? true : Boolean(s.active)) || s.name === specialty)
            .map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          {specialty &&
            !effectiveSpecialties.some((s) => s.name.toLowerCase() === specialty.toLowerCase()) && (
              <option value={specialty}>{specialty}</option>
            )}
          {allowAddSpecialty && onAddSpecialty && (
            <option value="__new__">+ Cadastrar nova especialização...</option>
          )}
        </select>
        {fieldErrors.specialty?.[0] && (
          <p className="text-xs text-[#C45151]">{fieldErrors.specialty[0]}</p>
        )}
      </div>

      {specialty.trim().length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <FormField
              label={meta.fieldLabel}
              required
              error={fieldErrors.councilNumber?.[0]}
            >
              <input
                type="text"
                required
                value={councilNumber}
                onChange={(e) => {
                  onChange({ councilNumber: e.target.value, acknowledged: false });
                  onClearFieldError?.('councilNumber');
                }}
                onBlur={() => {
                  if (canValidate) void runValidation();
                }}
                className={`${inputCls} font-mono`}
                placeholder={meta.placeholder}
              />
            </FormField>
          </div>
          <FormField label="UF" required error={fieldErrors.councilUf?.[0]}>
            <select
              required
              value={normalizedUf || 'SP'}
              onChange={(e) => {
                onChange({ councilUf: e.target.value, acknowledged: false });
                onClearFieldError?.('councilUf');
              }}
              className={`${selectCls} font-mono`}
            >
              {BRAZILIAN_UFS.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      )}

      {checking && (
        <div className="flex items-center gap-2 text-xs text-[#5B6962]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Validando registro no conselho {meta.shortLabel}/{normalizedUf || 'SP'}...</span>
        </div>
      )}

      {!checking && activeResult && activeResult.validated && (
        <div className="p-3 rounded-xl bg-[#F3F9F6] border border-[#CBE4D8] text-xs text-[#1B664E] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#388D72]" />
          <span>{activeResult.message}</span>
        </div>
      )}

      {!checking && activeResult && !activeResult.validated && mode === 'manager' && (
        <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] space-y-2.5">
          <div className="flex items-start gap-2 text-xs text-[#7D5718]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C58A32]" />
            <div>
              <p className="font-semibold">O sistema não conseguiu validar o registro</p>
              {activeResult.detail && (
                <p className="text-[11px] text-[#8E6A2A] mt-0.5">{activeResult.detail}</p>
              )}
            </div>
          </div>
          <label className="flex items-start gap-2.5 text-xs text-[#7D5718] cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => onChange({ acknowledged: e.target.checked })}
              className="mt-0.5 rounded border-[#D8C29B]"
            />
            <span>
              <strong>Ciente, registrar mesmo assim e verificar com o profissional</strong>
            </span>
          </label>
          {acknowledged && (
            <input
              type="text"
              value={notes}
              onChange={(e) => onChange({ notes: e.target.value })}
              placeholder="Observação opcional..."
              className={inputCls}
            />
          )}
        </div>
      )}

      {!checking && activeResult && !activeResult.validated && mode === 'self-register' && (
        <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] flex items-start gap-2 text-xs text-[#7D5718]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C58A32]" />
          <span>{selfPendingText}</span>
        </div>
      )}
    </div>
  );
}
