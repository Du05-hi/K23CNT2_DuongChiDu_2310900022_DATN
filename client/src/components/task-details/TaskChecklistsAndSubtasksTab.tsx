import React, { FormEvent, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FolderTree,
  ListChecks,
  Plus,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { Task, TaskChecklist, UserSummary } from '@/services/taskService';
import { TASK_STATUS_MAP } from '@/constants/taskLabels';
import { formatDateOnly, formatDateTime } from '@/utils/deadline';

interface TaskChecklistsAndSubtasksTabProps {
  task: Task;
  checklists: TaskChecklist[];
  wbsSubtasks: Task[];
  effectiveUsers: UserSummary[];
  canAssignTask: boolean;
  canEditSubtasks: boolean;
  onToggleChecklist: (checklistId: string) => Promise<void>;
  onAddChecklist: (content: string, isRequired: boolean) => Promise<boolean>;
  onDeleteChecklist: (checklistId: string) => Promise<void>;
  onCreateWbsSubtask: (payload: {
    title: string;
    assigneeId?: string;
    dueDate?: string;
    estimatedHours?: number;
  }) => Promise<boolean>;
  onDeleteWbsSubtask: (subtaskId: string) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onRequestAiBreakdown: () => void;
  isAiLoading: boolean;
}

export const TaskChecklistsAndSubtasksTab: React.FC<TaskChecklistsAndSubtasksTabProps> = ({
  task,
  checklists,
  wbsSubtasks,
  effectiveUsers,
  canAssignTask,
  canEditSubtasks,
  onToggleChecklist,
  onAddChecklist,
  onDeleteChecklist,
  onCreateWbsSubtask,
  onDeleteWbsSubtask,
  onOpenTask,
  onRequestAiBreakdown,
  isAiLoading,
}) => {
  const [showChecklistForm, setShowChecklistForm] = useState(false);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [newChecklistRequired, setNewChecklistRequired] = useState(true);
  const [isAddingChecklist, setIsAddingChecklist] = useState(false);

  const [showWbsForm, setShowWbsForm] = useState(false);
  const [wbsTitle, setWbsTitle] = useState('');
  const [wbsAssigneeId, setWbsAssigneeId] = useState('');
  const [wbsDueDate, setWbsDueDate] = useState('');
  const [wbsEstimatedHours, setWbsEstimatedHours] = useState<number | ''>('');
  const [isCreatingWbs, setIsCreatingWbs] = useState(false);

  const completedChecklists = checklists.filter((c) => c.isCompleted).length;
  const checklistPercent = checklists.length > 0 ? Math.round((completedChecklists / checklists.length) * 100) : 0;

  const doneWbsCount = wbsSubtasks.filter((s) => s.status === 'DONE').length;
  const wbsPercent = wbsSubtasks.length > 0 ? Math.round((doneWbsCount / wbsSubtasks.length) * 100) : 0;

  const isTaskDone = task.status === 'DONE';

  const handleChecklistSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newChecklistText.trim() || isAddingChecklist) return;
    setIsAddingChecklist(true);
    const ok = await onAddChecklist(newChecklistText.trim(), newChecklistRequired);
    if (ok) {
      setNewChecklistText('');
      setShowChecklistForm(false);
    }
    setIsAddingChecklist(false);
  };

  const handleWbsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!wbsTitle.trim() || isCreatingWbs) return;
    setIsCreatingWbs(true);
    const ok = await onCreateWbsSubtask({
      title: wbsTitle.trim(),
      assigneeId: wbsAssigneeId || undefined,
      dueDate: wbsDueDate || undefined,
      estimatedHours: wbsEstimatedHours !== '' ? Number(wbsEstimatedHours) : undefined,
    });
    if (ok) {
      setWbsTitle('');
      setWbsAssigneeId('');
      setWbsDueDate('');
      setWbsEstimatedHours('');
      setShowWbsForm(false);
    }
    setIsCreatingWbs(false);
  };

  return (
    <div className="space-y-5">
      {/* 1. TIÊU CHÍ NGHIỆM THU (CHECKLIST) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <ListChecks className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Tiêu chí nghiệm thu
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Các điều kiện cần đạt trước khi chuyển sang Hoàn thành ({completedChecklists}/{checklists.length})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {completedChecklists}/{checklists.length} ({checklistPercent}%)
            </span>
            {!isTaskDone && canEditSubtasks && (
              <button
                type="button"
                onClick={() => setShowChecklistForm((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                <Plus className="h-3.5 w-3.5" />
                {showChecklistForm ? 'Đóng' : 'Thêm tiêu chí'}
              </button>
            )}
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              checklistPercent === 100 && checklists.length > 0 ? 'bg-emerald-500' : 'bg-indigo-600'
            }`}
            style={{ width: `${checklistPercent}%` }}
          />
        </div>

        {showChecklistForm && !isTaskDone && (
          <form onSubmit={handleChecklistSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20">
            <input
              type="text"
              value={newChecklistText}
              onChange={(e) => setNewChecklistText(e.target.value)}
              placeholder="Nhập nội dung tiêu chí nghiệm thu..."
              autoFocus
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer px-1">
              <input
                type="checkbox"
                checked={newChecklistRequired}
                onChange={(e) => setNewChecklistRequired(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
              <span>Bắt buộc</span>
            </label>
            <button
              type="submit"
              disabled={isAddingChecklist || !newChecklistText.trim()}
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 shrink-0"
            >
              {isAddingChecklist ? 'Đang thêm...' : 'Lưu tiêu chí'}
            </button>
          </form>
        )}

        <div className="space-y-2">
          {checklists.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 transition hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800/70"
            >
              <button
                type="button"
                onClick={() => void onToggleChecklist(item.id)}
                disabled={!canEditSubtasks}
                className="flex flex-1 items-start gap-2.5 text-left disabled:cursor-not-allowed"
              >
                <span className="mt-0.5 shrink-0">
                  {item.isCompleted ? (
                    <CheckSquare className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400" />
                  )}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p
                    className={`text-xs font-medium break-words ${
                      item.isCompleted
                        ? 'text-slate-400 line-through dark:text-slate-500'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {item.content}
                  </p>
                  {item.isCompleted && item.completedBy && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Đã xác nhận bởi {item.completedBy.name}
                      {item.completedAt ? ` · ${formatDateTime(item.completedAt)}` : ''}
                    </p>
                  )}
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {item.isRequired && (
                  <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                    Bắt buộc
                  </span>
                )}
                {canAssignTask && (
                  <button
                    type="button"
                    onClick={() => void onDeleteChecklist(item.id)}
                    aria-label={`Xóa tiêu chí ${item.content}`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    title="Xóa tiêu chí"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {checklists.length === 0 && !showChecklistForm && (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-700 space-y-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chưa có tiêu chí nghiệm thu nào. Hãy thêm các điều kiện để đảm bảo chất lượng trước khi hoàn thành.
              </p>
              {!isTaskDone && canEditSubtasks && (
                <button
                  type="button"
                  onClick={() => setShowChecklistForm(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm tiêu chí đầu tiên
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. DANH SÁCH CÔNG VIỆC CON */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
              <FolderTree className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Công việc con
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chia nhỏ hạng mục để phân công và theo dõi tiến độ ({doneWbsCount}/{wbsSubtasks.length})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {doneWbsCount}/{wbsSubtasks.length} ({wbsPercent}%)
            </span>
            {canEditSubtasks && !isTaskDone && (
              <>
                <button
                  type="button"
                  onClick={onRequestAiBreakdown}
                  disabled={isAiLoading}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Gợi ý bằng AI
                </button>
                <button
                  type="button"
                  onClick={() => setShowWbsForm((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showWbsForm ? 'Đóng' : 'Thêm công việc con'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              wbsPercent === 100 && wbsSubtasks.length > 0 ? 'bg-emerald-500' : 'bg-indigo-600'
            }`}
            style={{ width: `${wbsPercent}%` }}
          />
        </div>

        {showWbsForm && !isTaskDone && (
          <form onSubmit={handleWbsSubmit} className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 dark:border-indigo-900/40 dark:bg-indigo-950/20">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tên công việc con <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={wbsTitle}
                onChange={(e) => setWbsTitle(e.target.value)}
                placeholder="Ví dụ: Thiết kế giao diện màn hình đăng nhập..."
                required
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Người thực hiện
                </label>
                <select
                  value={wbsAssigneeId}
                  onChange={(e) => setWbsAssigneeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">Chưa giao</option>
                  {effectiveUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Hạn hoàn thành
                </label>
                <input
                  type="date"
                  value={wbsDueDate}
                  onChange={(e) => setWbsDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Giờ ước lượng
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="100"
                  value={wbsEstimatedHours}
                  onChange={(e) => setWbsEstimatedHours(e.target.value ? Number(e.target.value) : '')}
                  placeholder="Ví dụ: 4"
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWbsForm(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isCreatingWbs || !wbsTitle.trim()}
                className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {isCreatingWbs ? 'Đang tạo...' : 'Tạo công việc con'}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {wbsSubtasks.map((st) => {
            const stStatus = TASK_STATUS_MAP[st.status] || TASK_STATUS_MAP.TODO;
            return (
              <div
                key={st.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => onOpenTask(st.id)}
                    className="block truncate text-left text-xs font-semibold text-slate-800 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                  >
                    {st.title}
                  </button>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Người làm: {st.assignee?.name || 'Chưa giao'}</span>
                    {st.dueDate && (
                      <span>Hạn: {formatDateOnly(st.dueDate)}</span>
                    )}
                    {st.estimatedHours !== null && st.estimatedHours !== undefined ? (
                      <span>Ước lượng: {st.estimatedHours} giờ</span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stStatus.badgeClass}`}>
                    {stStatus.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenTask(st.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700"
                    title="Mở chi tiết công việc con"
                    aria-label={`Mở ${st.title}`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  {canEditSubtasks && (
                    <button
                      type="button"
                      onClick={() => void onDeleteWbsSubtask(st.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      title="Xóa công việc con"
                      aria-label={`Xóa ${st.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {wbsSubtasks.length === 0 && !showWbsForm && (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-700 space-y-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chưa có công việc con nào. Bạn có thể tự thêm hoặc nhờ AI gợi ý các bước thực hiện.
              </p>
              {canEditSubtasks && !isTaskDone && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWbsForm(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm công việc con
                  </button>
                  <button
                    type="button"
                    onClick={onRequestAiBreakdown}
                    disabled={isAiLoading}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                    Gợi ý việc con bằng AI
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
