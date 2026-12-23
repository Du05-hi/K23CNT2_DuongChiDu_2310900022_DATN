import React from 'react';
import { Clock, History, Loader2, Plus } from 'lucide-react';
import type { TaskActivityItem, WorkLog } from '@/services/taskService';
import { formatDateOnly, formatDateTime } from '@/utils/deadline';

interface TaskActivityAndWorklogTabProps {
  estimatedHours?: number | null;
  actualHours?: number | null;
  workLogs: WorkLog[];
  activities: TaskActivityItem[];
  isLoadingActivities: boolean;
  canLogWork: boolean;
  onOpenLogWork: () => void;
}

export const TaskActivityAndWorklogTab: React.FC<TaskActivityAndWorklogTabProps> = ({
  estimatedHours,
  actualHours,
  workLogs,
  activities,
  isLoadingActivities,
  canLogWork,
  onOpenLogWork,
}) => {
  return (
    <div className="space-y-5">
      {/* NHẬT KÝ GIỜ LÀM */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Nhật ký giờ làm ({workLogs.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Thực tế: <strong>{actualHours ?? 0} giờ</strong> · Ước lượng:{' '}
                <strong>{estimatedHours != null ? `${estimatedHours} giờ` : 'Chưa đặt'}</strong>
              </p>
            </div>
          </div>

          {canLogWork && (
            <button
              type="button"
              onClick={onOpenLogWork}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Ghi giờ làm
            </button>
          )}
        </div>

        {workLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-700 space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chưa có bản ghi giờ làm nào cho công việc này.
            </p>
            {canLogWork && (
              <button
                type="button"
                onClick={onOpenLogWork}
                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Ghi giờ làm đầu tiên
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {workLogs.map((wl) => (
              <div
                key={wl.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 text-xs dark:border-indigo-900/40 dark:bg-indigo-950/20"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    {wl.user?.name || 'Thành viên'} · <span className="text-indigo-600 dark:text-indigo-400">{wl.hours} giờ</span>
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {wl.description || 'Không có ghi chú'}
                  </p>
                </div>
                <time className="shrink-0 text-[11px] text-slate-400">
                  {formatDateOnly(wl.loggedDate)}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* LỊCH SỬ THAY ĐỔI */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <History className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Lịch sử thay đổi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Các thao tác cập nhật trạng thái, người phụ trách và tiến độ công việc
            </p>
          </div>
        </div>

        {isLoadingActivities ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
          </div>
        ) : activities.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-400 dark:border-slate-700">
            Chưa có lịch sử thay đổi nào được ghi nhận.
          </p>
        ) : (
          <div className="space-y-2">
            {activities.map((act) => (
              <div
                key={act.id}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs space-y-1 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {act.user?.name || 'Hệ thống'} · <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">{act.action}</span>
                  </span>
                  <time className="text-[11px] text-slate-400">
                    {formatDateTime(act.createdAt)}
                  </time>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{act.description}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
