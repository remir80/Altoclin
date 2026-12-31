import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Plus, ShieldCheck, X } from 'lucide-react';
import {
  BRAZILIAN_UFS,
  COUNCIL_META,
  formatCouncilNumber,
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
  portalUrl?: string;
  pendingMessage?: string | null;
}

interface CouncilRegistrationFieldsProps {
  mode: 'manager' | 'self-register';
  title?: string;
  tenantId?: string;
  clinicName?: string;
  specialties: SpecialtyOption[];
  specialty: string;
  specializations?: string;
  councilType: string;
  councilNumber: string;
  councilUf: string;
  verifiedByManager?: boolean;
  verifiedAtDate?: string;
  acknowledged?: boolean;
  notes?: string;
  fieldErrors?: Record<string, string[]>;
  inputCls?: string;
  selectCls?: string;
  allowAddSpecialty?: boolean;
  onAddSpecialty?: () => void;
  onChange: (patch: {
    specialty?: string;
    specializations?: string;
    councilType?: string;
    councilNumber?: string;
    councilUf?: string;
    verifiedByManager?: boolean;
    verifiedAtDate?: string;
    acknowledged?: boolean;
    notes?: string;
  }) => void;
  onValidationChange?: (result: CouncilCheckResult | null) => void;
  onClearFieldError?: (field: string) => void;
}

function parseSpecializationsList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\s*[;\n]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function CouncilRegistrationFields({
  mode,
  title = 'Validação de Registro Profissional',
  tenantId,
  clinicName,
  specialties,
  specialty,
  specializations = '',
  councilType,
  councilNumber,
  councilUf,
  verifiedByManager = false,
  verifiedAtDate = '',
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
  const [specItems, setSpecItems] = useState<string[]>(() => parseSpecializationsList(specializations));
  const [specInput, setSpecInput] = useState('');
  const lastEmittedRef = useRef<string>(specializations);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (specializations !== lastEmittedRef.current) {
      lastEmittedRef.current = specializations;
      setSpecItems(parseSpecializationsList(specializations));
      setSpecInput('');
    }
  }, [specializations]);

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

  // Só dispara a busca de validação quando Área, Número E Estado (UF) estiverem preenchidos
  const hasArea = specialty.trim().length >= 2;
  const hasNumber = trimmedNum.length >= 3;
  const hasUf = (BRAZILIAN_UFS as readonly string[]).includes(normalizedUf);
  const canValidate = hasArea && hasNumber && hasUf;

  const specList = specItems;

  const emitSpecializations = (committed: string[], draft: string) => {
    const combined = Array.from(
      new Set([...committed, draft.trim()].map((i) => i.trim()).filter(Boolean))
    ).join('; ');
    lastEmittedRef.current = combined;
    onChange({ specializations: combined });
  };

  const handleAddSpecialization = () => {
    const trimmed = specInput.trim();
    if (!trimmed) return;
    const next = Array.from(new Set([...specItems, trimmed]));
    setSpecItems(next);
    setSpecInput('');
    emitSpecializations(next, '');
  };

  const handleRemoveSpecialization = (idx: number) => {
    const next = specItems.filter((_, i) => i !== idx);
    setSpecItems(next);
    emitSpecializations(next, specInput);
  };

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
        portalUrl?: string;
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
        portalUrl: data.portalUrl,
        pendingMessage: data.pendingMessage ?? null,
      };
      setResult(next);
      onValidationChange?.(next);
      if (next.validated && (acknowledged || verifiedByManager)) {
        onChange({ acknowledged: false, verifiedByManager: false, verifiedAtDate: '' });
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
      requestSeq.current += 1;
      setChecking(false);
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

  const activeResult = canValidate && result && result.checkedKey === currentKey ? result : null;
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
            Área<span className="text-[#C45151] ml-0.5">*</span>
          </label>
          {allowAddSpecialty && onAddSpecialty && (
            <button
              type="button"
              onClick={onAddSpecialty}
              className="text-[11px] font-semibold text-[#134E52] hover:text-[#388D72] transition-colors cursor-pointer"
            >
              + Nova área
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
            setResult(null);
            onChange({
              specialty: selectedName,
              councilType: inferred,
              verifiedByManager: false,
              verifiedAtDate: '',
              acknowledged: false,
            });
            onClearFieldError?.('specialty');
          }}
          className={selectCls}
        >
          <option value="">Selecione a área...</option>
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
            <option value="__new__">+ Cadastrar nova área...</option>
          )}
        </select>
        {fieldErrors.specialty?.[0] && (
          <p className="text-xs text-[#C45151]">{fieldErrors.specialty[0]}</p>
        )}
      </div>

      {specialty.trim().length > 0 && (
        <>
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
                    const formatted = formatCouncilNumber(resolvedCouncil, e.target.value);
                    setResult(null);
                    onChange({
                      councilNumber: formatted,
                      verifiedByManager: false,
                      verifiedAtDate: '',
                      acknowledged: false,
                    });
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
                value={hasUf ? normalizedUf : ''}
                onChange={(e) => {
                  setResult(null);
                  onChange({
                    councilUf: e.target.value,
                    verifiedByManager: false,
                    verifiedAtDate: '',
                    acknowledged: false,
                  });
                  onClearFieldError?.('councilUf');
                }}
                className={`${selectCls} font-mono`}
              >
                <option value="">UF...</option>
                {BRAZILIAN_UFS.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          {!canValidate && (hasNumber || hasUf) && (
            <p className="text-[11px] text-[#68756F]">
              Preencha o número do {meta.shortLabel} e selecione o estado (UF) para validar o registro.
            </p>
          )}

          {checking && (
            <div className="flex items-center gap-2 text-xs text-[#5B6962]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Validando registro no conselho {meta.shortLabel}/{normalizedUf}...</span>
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
                <div className="space-y-1">
                  <p className="font-semibold">O sistema não conseguiu validar o registro</p>
                  {activeResult.detail && (
                    <p className="text-[11px] text-[#8E6A2A]">{activeResult.detail}</p>
                  )}
                  {activeResult.portalUrl && /^https:\/\//i.test(activeResult.portalUrl) && (
                    <a
                      href={activeResult.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#134E52] hover:underline"
                    >
                      <span>Consultar no portal oficial do {meta.shortLabel}/{normalizedUf}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[#EFF8F3] border border-[#B7DEC9] space-y-2">
                <label className="flex items-start gap-2.5 text-xs text-[#175C43] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifiedByManager}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      const today = new Date().toISOString().slice(0, 10);
                      onChange({
                        verifiedByManager: nextChecked,
                        verifiedAtDate: nextChecked ? (verifiedAtDate || today) : '',
                        ...(nextChecked ? { acknowledged: false } : {}),
                      });
                      onClearFieldError?.('councilVerifiedAtDate');
                    }}
                    className="mt-0.5 rounded border-[#8CC5A6] accent-[#1E7A56]"
                  />
                  <span>
                    <strong>Registro Regular verificado pelo gestor no portal do Conselho</strong>
                  </span>
                </label>
                {verifiedByManager && (
                  <div className="pl-6">
                    <FormField
                      label="Data da checagem"
                      required
                      error={fieldErrors.councilVerifiedAtDate?.[0]}
                    >
                      <input
                        type="date"
                        required
                        value={verifiedAtDate}
                        onChange={(e) => {
                          onChange({ verifiedAtDate: e.target.value });
                          onClearFieldError?.('councilVerifiedAtDate');
                        }}
                        className={inputCls}
                      />
                    </FormField>
                  </div>
                )}
              </div>

              <div className="p-2.5 rounded-lg bg-[#FDF2F2] border border-[#EFC6C6] space-y-2">
                <label className="flex items-start gap-2.5 text-xs text-[#9E2F2F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      onChange({
                        acknowledged: nextChecked,
                        ...(nextChecked ? { verifiedByManager: false, verifiedAtDate: '' } : {}),
                      });
                    }}
                    className="mt-0.5 rounded border-[#DDA3A3] accent-[#C43C3C]"
                  />
                  <span>
                    <strong>
                      Registro Irregular, ou não aparece no portal do conselho. Ciente, registrar mesmo assim e verificar com o profissional
                    </strong>
                  </span>
                </label>
                {acknowledged && (
                  <div className="pl-6">
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => onChange({ notes: e.target.value })}
                      placeholder="Observação opcional..."
                      className={inputCls}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {!checking && activeResult && !activeResult.validated && mode === 'self-register' && (
            <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#EFE2C6] flex items-start gap-2 text-xs text-[#7D5718]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C58A32]" />
              <span>{selfPendingText}</span>
            </div>
          )}
        </>
      )}

      {/* Especializações (lista livre para o profissional / gestor preencher) */}
      <div className="space-y-1.5 pt-1 border-t border-[#E3EAE6]">
        <label className="block text-xs font-medium text-[#26332E]">
          Especializações:
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={specInput}
            onChange={(e) => {
              const val = e.target.value;
              setSpecInput(val);
              emitSpecializations(specItems, val);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSpecialization();
              }
            }}
            className={inputCls}
            placeholder="Pós-graduação em..."
          />
          <button
            type="button"
            onClick={handleAddSpecialization}
            disabled={!specInput.trim()}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-white border border-[#DCE5E0] text-[#134E52] hover:bg-[#E8F3EE] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar</span>
          </button>
        </div>
        {specList.length > 0 && (
          <ul className="space-y-1 pt-1">
            {specList.map((item, idx) => (
              <li
                key={`${item}-${idx}`}
                className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#E3EAE6] text-xs text-[#26332E]"
              >
                <span className="truncate">{item}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveSpecialization(idx)}
                  aria-label={`Remover ${item}`}
                  className="text-[#8E9B95] hover:text-[#C45151] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
