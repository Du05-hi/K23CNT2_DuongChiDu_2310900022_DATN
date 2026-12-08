import React from 'react';
import { AlertTriangle, ArrowUpRight, CheckSquare2 } from 'lucide-react';

interface ProjectCardProps {
  name: string;
  progress: number;
  taskCount: number | null;
  warningCount: number;
  onOpen: () => void;
}

const ProjectCard: React.FC<ProjectCardProps> = ({ name, progress, taskCount, warningCount, onOpen }) => {
  const safeProgress = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;

  return (
    <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-semibold text-slate-900 dark:text-white">{name}</h3>
        <button
          type="button"
          onClick={onOpen}
          className="role-accent-bg-soft role-accent-text shrink-0 rounded-xl p-2 transition hover:brightness-95"
          aria-label={`Mở Kanban dự án ${name}`}
          title="Mở Kanban"
        >
          <ArrowUpRight className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <CheckSquare2 className="h-3.5 w-3.5" />
          {taskCount === null ? 'Chưa có số liệu việc' : `${taskCount} công việc`}
        </span>
        <span className="tabular-nums">{safeProgress}%</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="role-progress h-full rounded-full transition-[width]" style={{ width: `${safeProgress}%` }} />
      </div>
      <p className={`mt-3 inline-flex items-center gap-1.5 text-xs font-medium ${warningCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}>
        <AlertTriangle className="h-3.5 w-3.5" />
        {warningCount > 0 ? `${warningCount} việc cần lưu ý` : 'Chưa ghi nhận cảnh báo'}
      </p>
    </article>
  );
};

export default ProjectCard;
