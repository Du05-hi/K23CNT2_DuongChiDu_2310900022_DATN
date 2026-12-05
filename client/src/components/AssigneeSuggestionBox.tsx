import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import taskService, { AssigneeSuggestion } from '@/services/taskService';

interface AssigneeSuggestionBoxProps {
  projectId?: string;
  category?: string;
  priority?: string;
  dueDate?: string;
  estimatedHours?: number | '';
  selectedAssigneeId?: string;
  onSelectAssignee: (userId: string) => void;
  enabled?: boolean;
}

export const AssigneeSuggestionBox: React.FC<AssigneeSuggestionBoxProps> = ({
  projectId,
  category,
  priority,
  dueDate,
  estimatedHours,
  selectedAssigneeId,
  onSelectAssignee,
  enabled = true,
}) => {
  const [suggestions, setSuggestions] = useState<AssigneeSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!enabled || !projectId) {
      setSuggestions([]);
      setHasError(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setHasError(false);
      try {
        const res = await taskService.getAssigneeSuggestions({
          projectId,
          category,
          priority,
          dueDate,
          estimatedHours,
          topN: 3,
        });
        if (!active) return;
        setSuggestions(Array.isArray(res?.suggestions) ? res.suggestions : []);
      } catch (err) {
        if (!active) return;
        console.warn('Không thể tải gợi ý người phụ trách:', err);
        setHasError(true);
        setSuggestions([]);
      } finally {
        if (active) setIsLoading(false);
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled, projectId, category, priority, dueDate, estimatedHours]);

  if (!enabled || !projectId || hasError) {
    return null;
  }

  if (!isLoading && suggestions.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="assignee-suggestion-box"
      className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/30"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
          <Sparkles className="h-3.5 w-3.5" />
          Gợi ý người phụ trách
        </span>
        {isLoading && (
          <span className="text-[10px] text-indigo-500">Đang tính điểm...</span>
        )}
      </div>

      <div className="space-y-1.5">
        {suggestions.map((s) => {
          const isSelected = selectedAssigneeId === s.userId;
          const breakdownTooltip = s.breakdown
            .map((b) => `• ${b.label}: ${b.points}đ — ${b.detail}`)
            .join('\n');

          return (
            <button
              key={s.userId}
              type="button"
              onClick={() => onSelectAssignee(s.userId)}
              title={breakdownTooltip}
              className={`w-full rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-100/90 ring-1 ring-indigo-500 dark:border-indigo-400 dark:bg-indigo-900/50'
                  : 'border-slate-200/90 bg-white/90 hover:border-indigo-300 hover:bg-white dark:border-slate-700 dark:bg-slate-900/80 dark:hover:border-indigo-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {s.name}
                </span>
                <span className="shrink-0 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {s.score}/100
                </span>
              </div>

              {s.reasons.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {s.reasons.slice(0, 2).map((reason, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-1 text-[10px] text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                      <span className="line-clamp-1">{reason}</span>
                    </div>
                  ))}
                </div>
              )}

              {s.warnings.length > 0 && (
                <div className="mt-1 flex items-start gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                  <span className="line-clamp-1">{s.warnings[0]}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default AssigneeSuggestionBox;
