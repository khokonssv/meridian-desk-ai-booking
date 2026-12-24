import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { AlertCircle, Info } from 'lucide-react';

interface FieldWrapperProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  children,
}: FieldWrapperProps) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="block text-xs font-medium text-[#103B3E]"
      >
        {label}
        {required ? <span className="text-[#164E52] ml-0.5">*</span> : null}
      </label>
      {hint ? <p className="text-xs text-[#596B70] leading-relaxed">{hint}</p> : null}
      {children}
      {error ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-red-700 pt-0.5" role="alert">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

const inputBaseClass =
  'w-full px-3.5 py-2.5 text-sm text-[#103B3E] placeholder:text-[#596B70]/65 bg-white border border-[#E4E9E5] rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]';

export function DentalInput({
  className = '',
  invalid,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return (
    <input
      {...props}
      className={`${inputBaseClass} ${invalid ? 'border-red-400 focus:border-red-500 focus:ring-red-200' : ''} ${className}`}
    />
  );
}

export function DentalSelect({
  className = '',
  invalid,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select
      {...props}
      className={`${inputBaseClass} ${invalid ? 'border-red-400 focus:border-red-500 focus:ring-red-200' : ''} ${className}`}
    >
      {children}
    </select>
  );
}

export function DentalTextarea({
  className = '',
  invalid,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      {...props}
      className={`${inputBaseClass} resize-y ${invalid ? 'border-red-400 focus:border-red-500 focus:ring-red-200' : ''} ${className}`}
    />
  );
}

export function DentalCheckbox({
  id,
  checked,
  onChange,
  label,
  error,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="flex items-start gap-2.5 text-xs text-[#596B70] leading-relaxed cursor-pointer"
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-[#E4E9E5] text-[#164E52] focus:ring-[#164E52]"
        />
        <span>{label}</span>
      </label>
      {error ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-red-700" role="alert">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export function PrototypeFormNotice({
  title = 'Frontend Prototype — Backend Integration Required',
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <div className="p-4 rounded-xl bg-[#DCEAE3]/50 border border-[#164E52]/15 flex items-start gap-3">
      <Info className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
      <div className="space-y-1 text-xs leading-relaxed">
        <p className="font-semibold text-[#103B3E]">{title}</p>
        <p className="text-[#596B70]">{message}</p>
      </div>
    </div>
  );
}
