import React from 'react';

interface ProgressRingProps {
  value: number;
  label: string;
  caption?: string;
  size?: number;
}

const ProgressRing: React.FC<ProgressRingProps> = ({ value, label, caption, size = 144 }) => {
  const progress = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - progress / 100);

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg className="h-full w-full -rotate-90" viewBox="0 0 120 120" role="img" aria-label={`${label}: ${progress}%`}>
          <circle cx="60" cy="60" r={radius} fill="none" stroke="currentColor" strokeWidth="9" className="text-slate-200 dark:text-slate-700" />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="var(--role-accent)"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-white">{label}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">{progress}%</span>
        </div>
      </div>
      {caption && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{caption}</p>}
    </div>
  );
};

export default ProgressRing;
