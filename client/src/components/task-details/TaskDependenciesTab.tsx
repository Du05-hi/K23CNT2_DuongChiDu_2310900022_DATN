import React, { useState } from 'react';
import { AlertTriangle, ExternalLink, Link2, Lock, Plus, Trash2 } from 'lucide-react';
import type { DependencyType, Task, TaskDependency } from '@/services/taskService';
import { TASK_STATUS_MAP } from '@/constants/taskLabels';

interface TaskDependenciesTabProps {
  task: Task;
  dependencies: TaskDependency[];
  dependedBy: TaskDependency[];
  projectTasks: Task[];
  canAssignTask: boolean;
  onAddDependency: (dependsOnTaskId: string, type: DependencyType) => Promise<boolean>;
  onDeleteDependency: (dependencyId: string) => Promise<void>;
  onOpenTask: (taskId: string) => void;
}

export const TaskDependenciesTab: React.FC<TaskDependenciesTabProps> = ({
  task,
  dependencies,
  dependedBy,
  projectTasks,
  canAssignTask,
  onAddDependency,
  onDeleteDependency,
  onOpenTask,
}) => {
  const [selectedDepTaskId, setSelectedDepTaskId] = useState('');
  const [selectedDepType, setSelectedDepType] = useState<DependencyType>('BLOCKED_BY');
  const [isAddingDep, setIsAddingDep] = useState(false);

  // Công việc tiền đề cần hoàn thành trước công việc này (theo đúng logic backend checkUnfinishedBlockingDependencies)
  const prerequisiteItems = [
    ...dependencies
      .filter((d) => d.type === 'BLOCKED_BY' && d.dependsOnTask)
      .map((d) => ({ id: d.id, target: d.dependsOnTask! })),
    ...dependedBy
      .filter((d) => d.type === 'BLOCKS' && d.task)
      .map((d) => ({ id: d.id, target: d.task! })),
  ];

  // Các công việc đang chờ công việc hiện tại hoàn thành
  const dependentItems = [
    ...dependedBy
      .filter((d) => d.type === 'BLOCKED_BY' && d.task)
      .map((d) => ({ id: d.id, target: d.task! })),
    ...dependencies
      .filter((d) => d.type === 'BLOCKS' && d.dependsOnTask)
      .map((d) => ({ id: d.id, target: d.dependsOnTask! })),
  ];

  // Các công việc liên quan
  const relatedItems = [
    ...dependencies
      .filter((d) => d.type === 'RELATES_TO' && d.dependsOnTask)
      .map((d) => ({ id: d.id, target: d.dependsOnTask! })),
    ...dependedBy
      .filter((d) => d.type === 'RELATES_TO' && d.task)
      .map((d) => ({ id: d.id, target: d.task! })),
  ];

  const unfinishedBlockers = prerequisiteItems.filter((item) => item.target.status !== 'DONE');
  const totalLinks = prerequisiteItems.length + dependentItems.length + relatedItems.length;

  const handleAdd = async () => {
    if (!selectedDepTaskId || isAddingDep) return;
    setIsAddingDep(true);
    const ok = await onAddDependency(selectedDepTaskId, selectedDepType);
    if (ok) {
      setSelectedDepTaskId('');
    }
    setIsAddingDep(false);
  };

  return (
    <div className="space-y-4">
      {unfinishedBlockers.length > 0 && task.status !== 'DONE' && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="space-y-1">
            <p className="font-semibold">
              Công việc này đang bị chặn bởi {unfinishedBlockers.length} công việc tiền đề chưa hoàn thành
            </p>
            <p className="text-rose-700/90 dark:text-rose-300/90">
              Hệ thống không cho phép chuyển sang &ldquo;Đang thực hiện&rdquo; hoặc &ldquo;Hoàn thành&rdquo; cho đến khi{' '}
              <strong>{unfinishedBlockers.map((b) => b.target.title).join(', ')}</strong> chuyển sang trạng thái Hoàn thành.
            </p>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Liên kết phụ thuộc công việc
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Theo dõi thứ tự thực hiện và các công việc đang chặn nhau ({totalLinks} liên kết)
              </p>
            </div>
          </div>
        </div>

        {totalLinks === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-700 space-y-1.5">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Chưa có liên kết phụ thuộc nào
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {canAssignTask
                ? 'Bạn có thể chọn một công việc ở bên dưới để thiết lập thứ tự phụ thuộc.'
                : 'Công việc này hiện không bị chặn và không chặn công việc khác.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Cần hoàn thành trước */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Công việc cần hoàn thành trước ({prerequisiteItems.length})
              </h4>
              {prerequisiteItems.length === 0 ? (
                <p className="text-xs text-slate-400">Không có công việc tiền đề nào.</p>
              ) : (
                <div className="space-y-2">
                  {prerequisiteItems.map(({ id, target }) => {
                    const st = TASK_STATUS_MAP[target.status] || TASK_STATUS_MAP.TODO;
                    const isDone = target.status === 'DONE';
                    return (
                      <div
                        key={id}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                          isDone
                            ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-950/20'
                            : 'border-rose-200/80 bg-rose-50/50 dark:border-rose-900/40 dark:bg-rose-950/20'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onOpenTask(target.id)}
                            className="inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400 text-left"
                          >
                            <span className="truncate">{target.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                          </button>
                          {target.assignee?.name && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Phụ trách: {target.assignee.name}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}>
                            {st.label}
                          </span>
                          {canAssignTask && (
                            <button
                              type="button"
                              onClick={() => void onDeleteDependency(id)}
                              aria-label={`Gỡ liên kết ${target.title}`}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/50"
                              title="Gỡ liên kết"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Đang phụ thuộc vào việc này */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Công việc đang chờ việc này hoàn thành ({dependentItems.length})
              </h4>
              {dependentItems.length === 0 ? (
                <p className="text-xs text-slate-400">Không có công việc nào đang bị chặn bởi việc này.</p>
              ) : (
                <div className="space-y-2">
                  {dependentItems.map(({ id, target }) => {
                    const st = TASK_STATUS_MAP[target.status] || TASK_STATUS_MAP.TODO;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 text-xs dark:border-amber-900/40 dark:bg-amber-950/20"
                      >
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onOpenTask(target.id)}
                            className="inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400 text-left"
                          >
                            <span className="truncate">{target.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}>
                            {st.label}
                          </span>
                          {canAssignTask && (
                            <button
                              type="button"
                              onClick={() => void onDeleteDependency(id)}
                              aria-label={`Gỡ liên kết ${target.title}`}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/50"
                              title="Gỡ liên kết"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Liên quan */}
            {relatedItems.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Công việc liên quan ({relatedItems.length})
                </h4>
                <div className="space-y-2">
                  {relatedItems.map(({ id, target }) => {
                    const st = TASK_STATUS_MAP[target.status] || TASK_STATUS_MAP.TODO;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTask(target.id)}
                          className="inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400 min-w-0"
                        >
                          <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{target.title}</span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}>
                            {st.label}
                          </span>
                          {canAssignTask && (
                            <button
                              type="button"
                              onClick={() => void onDeleteDependency(id)}
                              aria-label={`Gỡ liên kết ${target.title}`}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Form thêm liên kết phụ thuộc */}
        {canAssignTask && task.status !== 'DONE' && (
          <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Thêm liên kết phụ thuộc mới
            </h4>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <select
                  aria-label="Chọn công việc liên kết"
                  value={selectedDepTaskId}
                  onChange={(e) => setSelectedDepTaskId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">Chọn công việc trong dự án...</option>
                  {projectTasks.map((t) => {
                    const st = TASK_STATUS_MAP[t.status] || TASK_STATUS_MAP.TODO;
                    return (
                      <option key={t.id} value={t.id}>
                        {t.title} ({st.label})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="sm:col-span-4">
                <select
                  aria-label="Loại phụ thuộc"
                  value={selectedDepType}
                  onChange={(e) => setSelectedDepType(e.target.value as DependencyType)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="BLOCKED_BY">Cần việc kia xong trước</option>
                  <option value="BLOCKS">Việc này chặn việc kia</option>
                  <option value="RELATES_TO">Liên quan</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={() => void handleAdd()}
                  disabled={isAddingDep || !selectedDepTaskId}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isAddingDep ? 'Đang thêm...' : 'Thêm'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
