import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface StatTileProps {
  label: string;
  value: string | number;
  icon?: LucideIcon;
  hint?: string;
  onClick?: () => void;
  className?: string;
  dense?: boolean;
}

const StatTile: React.FC<StatTileProps> = ({
  label,
  value,
  icon: Icon,
  hint,
  onClick,
  className = '',
  dense = false,
}) => {
  const content = (
    <>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="truncate text-sm font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0 role-accent-text" />}
      </div>
      <p className={`mt-2 font-semibold tabular-nums text-slate-900 dark:text-white ${dense ? 'font-mono text-2xl' : 'text-3xl'}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </>
  );
  const classNames = `min-w-0 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm dark:border-slate-800 dark:bg-slate-900 ${onClick ? 'transition hover:-translate-y-0.5 hover:shadow-md' : ''} ${className}`;

  return onClick ? (
    <button type="button" onClick={onClick} className={classNames}>
      {content}
    </button>
  ) : (
    <article className={classNames}>{content}</article>
  );
};

export default StatTile;
