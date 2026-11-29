import React from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';

interface FormFieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({ id, label, hint, error, children }) => (
  <div>
    <label
      htmlFor={id}
      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
    >
      {label}
    </label>
    {children}
    {error ? (
      <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
    ) : hint ? (
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>
    ) : null}
  </div>
);

interface StatusBannerProps {
  variant: 'loading' | 'success' | 'error' | 'info';
  title: string;
  message: string;
}

export const StatusBanner: React.FC<StatusBannerProps> = ({ variant, title, message }) => {
  const styles =
    variant === 'error'
      ? 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
      : variant === 'success'
      ? 'border-teal-200 dark:border-teal-900/60 bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
      : variant === 'loading'
      ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200';

  const Icon =
    variant === 'error'
      ? AlertCircle
      : variant === 'success'
      ? CheckCircle2
      : variant === 'loading'
      ? Loader2
      : Info;

  return (
    <div role="status" className={`rounded-xl border px-4 py-3 text-xs ${styles}`}>
      <div className="flex items-start gap-2.5">
        <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${variant === 'loading' ? 'animate-spin' : ''}`} />
        <div>
          <div className="font-semibold">{title}</div>
          <p className="mt-0.5 opacity-90">{message}</p>
        </div>
      </div>
    </div>
  );
};
