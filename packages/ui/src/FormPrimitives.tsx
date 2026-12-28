import React from 'react';
import { CheckCircle2, Clock, AlertCircle, Ban, ShieldAlert } from 'lucide-react';

export type StatusTone = 'success' | 'warning' | 'error' | 'neutral' | 'teal';

interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
}

export function StatusIndicator({ tone, label }: StatusIndicatorProps) {
  const styles: Record<StatusTone, { color: string; Icon: React.ComponentType<{ className?: string }> }> = {
    success: { color: 'text-[#2D7A5E]', Icon: CheckCircle2 },
    warning: { color: 'text-[#A8721E]', Icon: Clock },
    error: { color: 'text-[#B84141]', Icon: AlertCircle },
    neutral: { color: 'text-[#68756F]', Icon: Ban },
    teal: { color: 'text-[#134E52]', Icon: ShieldAlert },
  };
  const { color, Icon } = styles[tone];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

interface FormFieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}

export function FormField({ label, error, hint, required, children }: FormFieldProps) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-[#26332E]">
        {label}
        {required && <span className="text-[#C45151] ml-0.5">*</span>}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-[#C45151]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#68756F]">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClassName =
  'w-full px-3.5 py-2 text-sm bg-white text-[#26332E] border border-[#D8E2DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#388D72]/30 focus:border-[#388D72] placeholder:text-[#96A39D] transition-colors';

export const selectClassName = `${inputClassName} appearance-none pr-10 cursor-pointer hover:border-[#B6C7BF] disabled:bg-[#F3F6F4] disabled:text-[#8A9892] disabled:cursor-not-allowed cc-select`;
