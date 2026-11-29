import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  subtext: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: 'blue' | 'teal' | 'amber' | 'slate' | 'violet';
  progressPct?: number;
  loading?: boolean;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtext,
  icon: Icon,
  accent = 'blue',
  progressPct,
  loading = false,
}) => {
  const iconBoxStyle =
    accent === 'teal'
      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400'
      : accent === 'amber'
      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
      : accent === 'violet'
      ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
      : accent === 'slate'
      ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
      : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400';

  const barStyle =
    accent === 'teal'
      ? 'bg-teal-600 dark:bg-teal-500'
      : accent === 'amber'
      ? 'bg-amber-500'
      : accent === 'violet'
      ? 'bg-violet-600 dark:bg-violet-500'
      : accent === 'slate'
      ? 'bg-slate-500'
      : 'bg-blue-600 dark:bg-blue-500';

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 animate-pulse">
        <div className="h-8 w-8 rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="mt-3 h-7 w-24 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="mt-2 h-3 w-36 rounded bg-slate-100 dark:bg-slate-800/70" />
      </div>
    );
  }

  const clampedPct =
    typeof progressPct === 'number' ? Math.max(0, Math.min(100, Math.round(progressPct))) : null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${iconBoxStyle}`}>
            <Icon className="h-4 w-4 shrink-0" />
          </div>
          {clampedPct !== null && (
            <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {clampedPct}%
            </span>
          )}
        </div>
        <div className="mt-3 text-2xl font-semibold text-slate-900 dark:text-white tabular-nums tracking-tight">
          {value}
        </div>
        <div className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
          {label}
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">{subtext}</p>
      </div>

      {clampedPct !== null && (
        <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full ${barStyle} transition-all duration-300`}
              style={{ width: `${clampedPct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
