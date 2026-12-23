import React, { useEffect, useState } from 'react';
import { CheckSquare, Loader2, Sparkles, Square, X } from 'lucide-react';
import type { SubTaskSuggestion } from '@/services/aiService';
import { TASK_PRIORITY_MAP } from '@/constants/taskLabels';
import type { TaskPriority } from '@/services/taskService';

interface AiBreakdownPreviewModalProps {
  isOpen: boolean;
  taskTitle: string;
  suggestions: SubTaskSuggestion[];
  isLoading: boolean;
  isApplying: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onApply: (selected: SubTaskSuggestion[]) => Promise<void>;
}

export const AiBreakdownPreviewModal: React.FC<AiBreakdownPreviewModalProps> = ({
  isOpen,
  taskTitle,
  suggestions,
  isLoading,
  isApplying,
  errorMessage,
  onClose,
  onApply,
}) => {
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

  useEffect(() => {
    if (isOpen && suggestions.length > 0) {
      setSelectedIndices(suggestions.map((_, idx) => idx));
    } else if (!isOpen) {
      setSelectedIndices([]);
    }
  }, [isOpen, suggestions]);

  if (!isOpen) return null;

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const selectedItems = suggestions.filter((_, idx) => selectedIndices.includes(idx));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước gợi ý công việc con từ AI"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Gợi ý việc con bằng AI
              </h3>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                Cho công việc: {taskTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            aria-label="Đóng xem trước AI"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">AI đang phân tích và đề xuất các bước thực hiện...</p>
            </div>
          ) : errorMessage ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
              {errorMessage}
            </div>
          ) : suggestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
              AI chưa tạo được gợi ý phù hợp cho công việc này. Bạn có thể tự thêm công việc con thủ công.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Chọn các công việc con bạn muốn tạo ({selectedItems.length}/{suggestions.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIndices(
                      selectedIndices.length === suggestions.length
                        ? []
                        : suggestions.map((_, i) => i)
                    )
                  }
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {selectedIndices.length === suggestions.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                </button>
              </div>
              <div className="space-y-2">
                {suggestions.map((item, idx) => {
                  const checked = selectedIndices.includes(idx);
                  const priorityKey = (item.priority || 'MEDIUM') as TaskPriority;
                  const priorityInfo = TASK_PRIORITY_MAP[priorityKey] || TASK_PRIORITY_MAP.MEDIUM;
                  return (
                    <button
                      key={`${item.title}-${idx}`}
                      type="button"
                      onClick={() => toggleIndex(idx)}
                      className={`w-full flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                        checked
                          ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-800 dark:bg-indigo-950/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400">
                        {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-400" />}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                            {item.title}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${priorityInfo.badgeClass}`}>
                              {priorityInfo.label}
                            </span>
                            {item.estimatedHours ? (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                ~{item.estimatedHours} giờ
                              </span>
                            ) : null}
                          </div>
                        </div>
                        {item.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">{item.description}</p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/80">
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={isLoading || isApplying || selectedItems.length === 0}
            onClick={() => void onApply(selectedItems)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isApplying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Áp dụng ({selectedItems.length})
          </button>
        </div>
      </div>
    </div>
  );
};
