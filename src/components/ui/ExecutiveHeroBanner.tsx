import React from 'react';

export interface HeroTileMetric {
  label: string;
  value: string | number;
  subtext: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface ExecutiveHeroBannerProps {
  title: string;
  subtitle: string;
  dateLabel?: string;
  actions?: React.ReactNode;
  tiles: HeroTileMetric[];
}

export const ExecutiveHeroBanner: React.FC<ExecutiveHeroBannerProps> = ({
  title,
  subtitle,
  dateLabel,
  actions,
  tiles,
}) => {
  return (
    <section className="rounded-2xl bg-gradient-to-r from-[#0B2E63] via-[#134A96] to-[#1B66C9] p-5 sm:p-6 text-white shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
              {title}
            </h1>
            {dateLabel && (
              <span className="text-xs font-mono text-blue-100/90 tabular-nums">
                · {dateLabel}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-blue-100/90">{subtitle}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <div
              key={tile.label}
              className="rounded-xl border border-white/15 bg-white/10 px-4 py-3.5"
            >
              <div className="flex items-center gap-2 text-xs text-blue-100">
                <Icon className="h-3.5 w-3.5 shrink-0 text-teal-300" />
                <span className="truncate">{tile.label}</span>
              </div>
              <div className="mt-1.5 text-xl font-semibold text-white tabular-nums truncate">
                {tile.value}
              </div>
              <div className="mt-0.5 text-[11px] text-blue-100/80 truncate">{tile.subtext}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
