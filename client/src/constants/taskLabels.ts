import type { DependencyType, TaskCategory, TaskPriority, TaskStatus } from '@/services/taskService';
import type { ProjectStatus } from '@/types';

export const TASK_STATUS_OPTIONS: Array<{
  value: TaskStatus;
  label: string;
  shortLabel: string;
  columnBorder: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    value: 'TODO',
    label: 'Cần làm',
    shortLabel: 'Cần làm',
    columnBorder: 'border-slate-300 dark:border-slate-700',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
  {
    value: 'IN_PROGRESS',
    label: 'Đang thực hiện',
    shortLabel: 'Đang thực hiện',
    columnBorder: 'border-indigo-400 dark:border-indigo-600',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800',
    dotClass: 'bg-indigo-500',
  },
  {
    value: 'REVIEW',
    label: 'Chờ duyệt',
    shortLabel: 'Chờ duyệt',
    columnBorder: 'border-amber-400 dark:border-amber-600',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800',
    dotClass: 'bg-amber-500',
  },
  {
    value: 'DONE',
    label: 'Hoàn thành',
    shortLabel: 'Hoàn thành',
    columnBorder: 'border-emerald-400 dark:border-emerald-600',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800',
    dotClass: 'bg-emerald-500',
  },
];

export const TASK_STATUS_MAP: Record<TaskStatus, (typeof TASK_STATUS_OPTIONS)[number]> = {
  TODO: TASK_STATUS_OPTIONS[0],
  IN_PROGRESS: TASK_STATUS_OPTIONS[1],
  REVIEW: TASK_STATUS_OPTIONS[2],
  DONE: TASK_STATUS_OPTIONS[3],
};

export const TASK_PRIORITY_MAP: Record<
  TaskPriority,
  { label: string; badgeClass: string }
> = {
  URGENT: {
    label: 'Khẩn cấp',
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800',
  },
  HIGH: {
    label: 'Cao',
    badgeClass: 'bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800',
  },
  MEDIUM: {
    label: 'Trung bình',
    badgeClass: 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800',
  },
  LOW: {
    label: 'Thấp',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

export const TASK_CATEGORY_MAP: Record<TaskCategory, { label: string; shortLabel: string; badgeClass: string }> = {
  CORE_PROJECT: {
    label: 'Dự án cốt lõi (hệ số 1:3)',
    shortLabel: 'Dự án cốt lõi',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
  },
  RD: {
    label: 'Nghiên cứu & Phát triển (trần 500h)',
    shortLabel: 'R&D',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  OPERATIONS: {
    label: 'Vận hành (chuẩn 660h)',
    shortLabel: 'Vận hành',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  },
};

export const DEPENDENCY_TYPE_LABELS: Record<DependencyType, string> = {
  BLOCKED_BY: 'Cần hoàn thành trước',
  BLOCKS: 'Đang chặn công việc khác',
  RELATES_TO: 'Liên quan',
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, { label: string; badgeClass: string }> = {
  PLANNING: {
    label: 'Đang lập kế hoạch',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  IN_PROGRESS: {
    label: 'Đang triển khai',
    badgeClass: 'bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  },
  COMPLETED: {
    label: 'Đã hoàn thành',
    badgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
  ARCHIVED: {
    label: 'Đã lưu trữ',
    badgeClass: 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
};
