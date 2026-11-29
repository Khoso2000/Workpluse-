import React from 'react';
import { BarChart3 } from 'lucide-react';

export interface BarSeriesPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  valueFormatted?: string;
  detail?: string;
}

export interface ChartStripMetric {
  label: string;
  value: string;
  tone?: 'blue' | 'teal' | 'violet' | 'amber';
}

interface ChartCardProps {
  title: string;
  subtitle: string;
  data: BarSeriesPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  unitLabel?: string;
  emptyMessage?: string;
  variant?: 'bars' | 'horizontal';
  metricsStrip?: ChartStripMetric[];
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  data,
  primaryLabel,
  secondaryLabel,
  unitLabel = '',
  emptyMessage = 'Awaiting live tenant records.',
  variant = 'bars',
  metricsStrip,
}) => {
  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0)));
  const allZero = data.length === 0 || data.every((d) => d.value === 0 && (d.secondaryValue ?? 0) === 0);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" aria-hidden="true" />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-teal-500" aria-hidden="true" />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      {allZero ? (
        <div className="py-8 text-center">
          <BarChart3 className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
          <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            Zero-Baseline Chart Ready
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{emptyMessage}</p>
          <div className="mt-5 grid grid-cols-5 gap-2 max-w-md mx-auto">
            {(data.length > 0
              ? data.slice(0, 5)
              : [
                  { label: 'Mon', value: 0 },
                  { label: 'Tue', value: 0 },
                  { label: 'Wed', value: 0 },
                  { label: 'Thu', value: 0 },
                  { label: 'Fri', value: 0 },
                ]
            ).map((d) => (
              <div key={d.label} className="text-center">
                <div className="h-12 rounded-md border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-end justify-center pb-1">
                  <span className="text-[10px] font-mono text-slate-400 tabular-nums">0{unitLabel}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">{d.label}</div>
              </div>
            ))}
          </div>
        </div>
      ) : variant === 'horizontal' ? (
        <div className="mt-4 space-y-4">
          {data.map((point) => {
            const pct = Math.max(4, Math.round((point.value / maxVal) * 100));
            return (
              <div key={point.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {point.label}
                    </span>
                    {point.detail && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        · {point.detail}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {point.valueFormatted ?? `${point.value.toLocaleString()}${unitLabel}`}
                  </span>
                </div>
                <div className="h-6 w-full rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                  <div
                    className="h-full rounded-lg bg-gradient-to-r from-[#0F3D82] via-[#1755B0] to-[#2563EB] flex items-center justify-end pr-2.5 text-[11px] font-mono font-medium text-white tabular-nums transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  >
                    {pct >= 18 ? `${pct}%` : ''}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-5">
          <div className="grid grid-cols-6 gap-3 items-end h-44">
            {data.map((point) => {
              const primaryPct = Math.max(4, Math.round((point.value / maxVal) * 100));
              const secondaryPct =
                point.secondaryValue !== undefined
                  ? Math.max(4, Math.round((point.secondaryValue / maxVal) * 100))
                  : null;
              return (
                <div key={point.label} className="flex flex-col items-center h-full justify-end">
                  <div className="flex items-end gap-1 h-36 w-full justify-center">
                    <div
                      className="w-4 rounded-t bg-blue-600 transition-all"
                      style={{ height: `${primaryPct}%` }}
                      title={`${primaryLabel}: ${point.value}${unitLabel}`}
                    />
                    {secondaryPct !== null && (
                      <div
                        className="w-4 rounded-t bg-teal-500 transition-all"
                        style={{ height: `${secondaryPct}%` }}
                        title={`${secondaryLabel}: ${point.secondaryValue}${unitLabel}`}
                      />
                    )}
                  </div>
                  <span className="mt-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate max-w-full">
                    {point.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {metricsStrip && metricsStrip.length > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {metricsStrip.map((m) => {
            const boxBg =
              m.tone === 'teal'
                ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-100 dark:border-teal-900/60'
                : m.tone === 'violet'
                ? 'bg-violet-50/70 dark:bg-violet-950/40 border-violet-100 dark:border-violet-900/60'
                : m.tone === 'amber'
                ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-100 dark:border-amber-900/60'
                : 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-100 dark:border-blue-900/60';
            return (
              <div key={m.label} className={`rounded-lg border px-3 py-2.5 ${boxBg}`}>
                <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums truncate">
                  {m.value}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  {m.label}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
