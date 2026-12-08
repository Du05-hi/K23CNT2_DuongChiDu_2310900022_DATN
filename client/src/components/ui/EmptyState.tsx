import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
}

const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, description, action, compact = false }) => (
  <div className={`flex flex-col items-center text-center ${compact ? 'py-6' : 'rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 px-5 py-10 dark:border-slate-700 dark:bg-slate-900/50'}`}>
    <span className="role-accent-bg-soft role-accent-text flex h-11 w-11 items-center justify-center rounded-2xl">
      <Icon aria-hidden="true" className="h-5 w-5" />
    </span>
    <p className="mt-3 font-semibold text-slate-800 dark:text-slate-100">{title}</p>
    {description && <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export default EmptyState;
