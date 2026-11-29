import React from 'react';

interface WorkPulseLogoProps {
  compact?: boolean;
  tone?: 'light' | 'dark';
}

export const WorkPulseLogo: React.FC<WorkPulseLogoProps> = ({
  compact = false,
  tone = 'light',
}) => {
  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-8 w-8 shrink-0"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill="#13294B" />
        <path
          d="M6 18H10.25L12.75 10.5L16.5 22L19.75 13.5L22 18H26"
          stroke="#14B8A6"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="26" cy="18" r="1.75" fill="#3B82F6" />
      </svg>
      {!compact && (
        <span
          className={`font-display text-base font-bold tracking-tight whitespace-nowrap ${
            tone === 'light' ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          WorkPulse
        </span>
      )}
    </div>
  );
};
