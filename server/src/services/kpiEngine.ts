import { isPersonalProject } from '../utils/personalProject';

export type KpiRank = 'S' | 'A' | 'B' | 'C' | 'D';

export interface KpiTaskInput {
  id?: string;
  status: string;
  priority?: string | null;
  dueDate?: Date | string | null;
  completedAt?: Date | string | null;
  updatedAt: Date | string;
  kpiBonusScore?: number | null;
  project?: { name?: string | null } | null;
}

export interface KpiCalculationInput {
  tasks: KpiTaskInput[];
  existingDetails?: unknown;
  penaltyScore?: number;
}

export interface KpiCalculationResult {
  hasTasks: boolean;
  statusNote: string;
  totalTasksCount: number;
  completedTasksCount: number;
  onTimeTasksCount: number;
  completionRate: number;
  onTimeRate: number;
  taskCompletionScore: number;
  onTimeScore: number;
  bonusScore: number;
  penaltyScore: number;
  totalScore: number;
  rank: KpiRank;
  rankLabel: string;
}

/**
 * Chuẩn hóa đối tượng details JSON của KpiLog.
 */
export function parseKpiDetails(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, any>) };
  }
  return {};
}

/**
 * Xác định hạng KPI chữ đơn (S, A, B, C, D) theo ngưỡng chuẩn.
 */
export function determineKpiRank(totalScore: number): KpiRank {
  if (totalScore >= 90) return 'S';
  if (totalScore >= 80) return 'A';
  if (totalScore >= 65) return 'B';
  if (totalScore >= 50) return 'C';
  return 'D';
}

/**
 * Xác định hạng KPI kèm mô tả tiếng Việt (tương thích ngược).
 */
export function determineRank(totalScore: number): string {
  if (totalScore >= 90) return 'S (Xuất sắc)';
  if (totalScore >= 80) return 'A (Tốt)';
  if (totalScore >= 65) return 'B (Khá)';
  if (totalScore >= 50) return 'C (Trung bình)';
  return 'D (Cần cải thiện)';
}

/**
 * Tính điểm KPI đa tiêu chí thuần:
 * - 40% tỷ lệ hoàn thành task
 * - 40% tỷ lệ đúng hạn deadline
 * - 20% điểm đánh giá/thưởng Manager (tối đa 20đ), có trừ penalty nếu có
 */
export function calculateKpiForUser(input: KpiCalculationInput): KpiCalculationResult {
  const userTasks = (input.tasks ?? []).filter((task) => !isPersonalProject(task.project));
  const totalTasksCount = userTasks.length;
  const completedTasks = userTasks.filter((t) => t.status === 'DONE');
  const completedTasksCount = completedTasks.length;

  const onTimeTasks = completedTasks.filter((t) => {
    if (!t.dueDate) return true;
    const compDate = t.completedAt ? new Date(t.completedAt) : new Date(t.updatedAt);
    return compDate <= new Date(t.dueDate);
  });
  const onTimeTasksCount = onTimeTasks.length;

  const hasTasks = totalTasksCount > 0;

  const completionRate = hasTasks
    ? Math.round((completedTasksCount / totalTasksCount) * 100 * 10) / 10
    : 0;
  const taskCompletionScore = hasTasks
    ? Math.round(((completedTasksCount / totalTasksCount) * 40) * 10) / 10
    : 0;

  const onTimeRate = completedTasksCount > 0
    ? Math.round((onTimeTasksCount / completedTasksCount) * 100 * 10) / 10
    : 0;
  const onTimeScore = completedTasksCount > 0
    ? Math.round(((onTimeTasksCount / completedTasksCount) * 40) * 10) / 10
    : 0;

  const existingDetails = parseKpiDetails(input.existingDetails);
  let bonusScore = 0;

  if (!hasTasks) {
    bonusScore = 0;
  } else if (typeof existingDetails.bonusScore === 'number') {
    bonusScore = Math.max(0, Math.min(20, existingDetails.bonusScore));
  } else if (typeof existingDetails.bonus === 'number') {
    bonusScore = Math.max(0, Math.min(20, existingDetails.bonus));
  } else {
    let autoBonus = 0;
    for (const t of onTimeTasks) {
      if (t.priority === 'URGENT') autoBonus += 4;
      else if (t.priority === 'HIGH') autoBonus += 3;
      else autoBonus += 2;
    }
    for (const t of completedTasks) {
      if (t.kpiBonusScore) autoBonus += Number(t.kpiBonusScore);
    }
    bonusScore = Math.min(20, Math.max(0, autoBonus || (completedTasksCount > 0 ? 10 : 0)));
  }

  const penaltyScore = Math.max(0, Number(input.penaltyScore) || 0);
  const rawTotal = taskCompletionScore + onTimeScore + bonusScore - penaltyScore;
  const totalScore = hasTasks
    ? Math.min(100, Math.max(0, Math.round(rawTotal * 10) / 10))
    : 0;
  const rank = hasTasks ? determineKpiRank(totalScore) : 'D';

  return {
    hasTasks,
    statusNote: hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
    totalTasksCount,
    completedTasksCount,
    onTimeTasksCount,
    completionRate,
    onTimeRate,
    taskCompletionScore,
    onTimeScore,
    bonusScore,
    penaltyScore,
    totalScore,
    rank,
    rankLabel: determineRank(totalScore),
  };
}
