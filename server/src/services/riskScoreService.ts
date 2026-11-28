export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface RiskFactor {
  key: string;
  label: string;
  points: number;
  detail: string;
}

export interface TaskRiskInput {
  id: string;
  title: string;
  status: string;
  startDate?: Date | string | null;
  createdAt?: Date | string | null;
  dueDate?: Date | string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
  assigneeId?: string | null;
  reviewerId?: string | null;
  checklistTotal?: number;
  checklistCompleted?: number;
  assigneeOpenTasksCount?: number;
  assigneeRemainingHours?: number;
  extendDeadlineCount?: number;
  unfinishedPredecessorsCount?: number;
  isCriticalPath?: boolean;
  now?: Date;
}

export interface TaskRiskResult {
  taskId: string;
  score: number;
  level: RiskLevel;
  factors: RiskFactor[];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidDate(val?: Date | string | null): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getRiskLevel(score: number): RiskLevel {
  if (score >= 75) return 'CRITICAL';
  if (score >= 55) return 'HIGH';
  if (score >= 30) return 'MEDIUM';
  return 'LOW';
}

/**
 * Hàm thuần tính điểm rủi ro trễ hạn (0-100) cho một công việc.
 * Không gọi DB hoặc AI bên trong. Thiếu dữ liệu sẽ bỏ qua yếu tố tương ứng.
 */
export function computeTaskRisk(input: TaskRiskInput): TaskRiskResult {
  if (input.status === 'DONE') {
    return {
      taskId: input.id,
      score: 0,
      level: 'LOW',
      factors: [],
    };
  }

  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const dueDate = toValidDate(input.dueDate);
  const startDate = toValidDate(input.startDate) ?? toValidDate(input.createdAt);
  const factors: RiskFactor[] = [];

  // 1. Chênh lệch tiến độ (tối đa 35 điểm)
  if (dueDate && startDate && dueDate.getTime() > startDate.getTime()) {
    const totalWindow = dueDate.getTime() - startDate.getTime();
    const timeRatio = clamp((nowMs - startDate.getTime()) / totalWindow, 0, 1.5);

    let workRatio: number | null = null;
    let progressSource = '';
    if (typeof input.estimatedHours === 'number' && input.estimatedHours > 0) {
      workRatio = clamp((input.actualHours ?? 0) / input.estimatedHours, 0, 1);
      progressSource = `${Math.round(workRatio * 100)}% giờ công`;
    } else if (typeof input.checklistTotal === 'number' && input.checklistTotal > 0) {
      workRatio = clamp((input.checklistCompleted ?? 0) / input.checklistTotal, 0, 1);
      progressSource = `${input.checklistCompleted ?? 0}/${input.checklistTotal} checklist`;
    }

    if (workRatio !== null) {
      const gap = timeRatio - workRatio;
      if (gap > 0.1) {
        const pts = Math.min(35, Math.round(gap * 40));
        if (pts > 0) {
          factors.push({
            key: 'progress_gap',
            label: 'Chênh lệch tiến độ',
            points: pts,
            detail: `Đã trôi ${Math.round(Math.min(timeRatio, 1) * 100)}% thời gian nhưng mới xong ${progressSource}.`,
          });
        }
      }
    }
  }

  // 2. Số ngày còn lại so với giờ còn cần làm (tối đa 25 điểm)
  if (dueDate && typeof input.estimatedHours === 'number' && input.estimatedHours > 0) {
    const remainingHours = Math.max(0, input.estimatedHours - (input.actualHours ?? 0));
    const daysLeft = (dueDate.getTime() - nowMs) / MS_PER_DAY;

    if (daysLeft <= 0 && remainingHours > 0) {
      factors.push({
        key: 'remaining_capacity',
        label: 'Quá hạn nhưng còn giờ làm',
        points: 25,
        detail: `Đã quá hạn với ${remainingHours.toFixed(1)} giờ ước lượng còn lại.`,
      });
    } else if (daysLeft > 0 && remainingHours > 0) {
      const capacityHours = Math.max(0.5, daysLeft * 6);
      if (remainingHours > capacityHours) {
        const overloadRatio = remainingHours / capacityHours;
        const pts = Math.min(25, Math.max(5, Math.round((overloadRatio - 1) * 16 + 6)));
        factors.push({
          key: 'remaining_capacity',
          label: 'Áp lực giờ còn lại',
          points: pts,
          detail: `Còn ${remainingHours.toFixed(1)}h cần làm trong ${Math.ceil(daysLeft)} ngày còn lại.`,
        });
      }
    }
  }

  // 3. Tải hiện tại của người phụ trách (tối đa 15 điểm)
  if (input.assigneeId) {
    const openCount = input.assigneeOpenTasksCount ?? 0;
    const openHours = input.assigneeRemainingHours ?? 0;
    const countPts = openCount > 2 ? Math.min(8, (openCount - 2) * 2) : 0;
    const hoursPts = openHours > 24 ? Math.min(7, Math.round((openHours - 24) / 8)) : 0;
    const pts = Math.min(15, countPts + hoursPts);
    if (pts > 0) {
      factors.push({
        key: 'assignee_load',
        label: 'Quá tải người phụ trách',
        points: pts,
        detail: `Người phụ trách đang giữ ${openCount} task mở (~${Math.round(openHours)}h còn lại).`,
      });
    }
  }

  // 4. Số lần xin lùi hạn EXTEND_DEADLINE (tối đa 10 điểm)
  const extendCount = input.extendDeadlineCount ?? 0;
  if (extendCount > 0) {
    const pts = Math.min(10, extendCount * 5);
    factors.push({
      key: 'extend_deadline',
      label: 'Lịch sử xin gia hạn',
      points: pts,
      detail: `Đã có ${extendCount} lần yêu cầu gia hạn deadline.`,
    });
  }

  // 5. Bị chặn bởi task tiền đề chưa xong hoặc nằm trên đường găng (tối đa 10 điểm)
  const unfinishedPreds = input.unfinishedPredecessorsCount ?? 0;
  const isCritical = Boolean(input.isCriticalPath);
  if (unfinishedPreds > 0 || isCritical) {
    const blockPts = unfinishedPreds > 0 ? 6 : 0;
    const critPts = isCritical ? 4 : 0;
    const pts = Math.min(10, blockPts + critPts);
    const parts: string[] = [];
    if (unfinishedPreds > 0) parts.push(`bị chặn bởi ${unfinishedPreds} task tiền đề chưa xong`);
    if (isCritical) parts.push('nằm trên đường găng CPM');
    factors.push({
      key: 'dependency_critical',
      label: 'Phụ thuộc & Đường găng',
      points: pts,
      detail: `Công việc ${parts.join(' và ')}.`,
    });
  }

  // 6. Chưa có người phụ trách hoặc reviewer (tối đa 5 điểm)
  const missingAssignee = !input.assigneeId;
  const missingReviewer = !input.reviewerId;
  if (missingAssignee || missingReviewer) {
    const pts = (missingAssignee ? 3 : 0) + (missingReviewer ? 2 : 0);
    const missingParts: string[] = [];
    if (missingAssignee) missingParts.push('người phụ trách');
    if (missingReviewer) missingParts.push('người duyệt (reviewer)');
    factors.push({
      key: 'missing_owner',
      label: 'Thiếu nhân sự phụ trách',
      points: pts,
      detail: `Chưa phân công ${missingParts.join(' và ')}.`,
    });
  }

  let score = clamp(factors.reduce((sum, f) => sum + f.points, 0), 0, 100);

  // Quá hạn và chưa DONE: tối thiểu 90 điểm
  const isOverdue = Boolean(dueDate && dueDate.getTime() < nowMs);
  if (isOverdue) {
    const overdueDays = Math.max(1, Math.ceil((nowMs - dueDate!.getTime()) / MS_PER_DAY));
    if (score < 90) {
      factors.unshift({
        key: 'overdue',
        label: 'Đã quá hạn hoàn thành',
        points: 90 - score,
        detail: `Công việc đã quá hạn ${overdueDays} ngày nhưng chưa hoàn thành.`,
      });
      score = 90;
    } else {
      factors.unshift({
        key: 'overdue',
        label: 'Đã quá hạn hoàn thành',
        points: 0,
        detail: `Công việc đã quá hạn ${overdueDays} ngày.`,
      });
    }
  }

  return {
    taskId: input.id,
    score,
    level: getRiskLevel(score),
    factors,
  };
}
