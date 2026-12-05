export interface SuggestionBreakdownItem {
  key: 'workload' | 'on_time_history' | 'category_experience' | 'availability';
  label: string;
  points: number;
  detail: string;
}

export interface AssigneeSuggestion {
  userId: string;
  name: string;
  score: number;
  breakdown: SuggestionBreakdownItem[];
  reasons: string[];
  warnings: string[];
}

export interface AssigneeTaskInput {
  projectId?: string;
  category?: string | null;
  priority?: string | null;
  dueDate?: Date | string | null;
  estimatedHours?: number | null;
}

export interface CandidateKpiLog {
  period?: string;
  tasksCompleted: number;
  tasksOnTime: number;
}

export interface CandidateLeave {
  startDate?: Date | string | null;
  endDate?: Date | string | null;
}

export interface AssigneeCandidateInput {
  userId: string;
  name: string;
  isActive?: boolean;
  projectRole?: string | null;
  openTasksCount?: number;
  remainingHoursNext7Days?: number;
  kpiLogs?: CandidateKpiLog[];
  doneSameCategoryCount?: number;
  doneSameCategoryInProjectCount?: number;
  approvedLeaves?: CandidateLeave[];
}

export interface SuggestAssigneesOptions {
  topN?: number;
  weeklyCapacityHours?: number;
  now?: Date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_TOP_N = 3;
const DEFAULT_WEEKLY_CAPACITY = 40;

const CATEGORY_LABELS: Record<string, string> = {
  CORE_PROJECT: 'Dự án trọng tâm',
  RD: 'Nghiên cứu & Phát triển (R&D)',
  OPERATIONS: 'Vận hành',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toValidDate(val?: Date | string | null): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function isEligibleCandidate(candidate: AssigneeCandidateInput): boolean {
  if (candidate.isActive === false) return false;
  const role = candidate.projectRole ?? 'MEMBER';
  return role === 'MEMBER' || role === 'PROJECT_MANAGER';
}

function evaluateAvailability(
  leaves: CandidateLeave[],
  windowStart: Date,
  windowEnd: Date
): { excluded: boolean; points: number; detail: string; reason?: string; warning?: string } {
  let maxOverlapMs = 0;

  for (const leave of leaves) {
    const rawStart = toValidDate(leave.startDate);
    const rawEnd = toValidDate(leave.endDate) ?? rawStart;
    if (!rawStart || !rawEnd) continue;

    const lStart = startOfDay(rawStart);
    const lEnd = endOfDay(rawEnd);
    if (lEnd.getTime() < lStart.getTime()) continue;

    // Không giao nhau với khoảng [hôm nay, dueDate]
    if (lStart.getTime() > windowEnd.getTime() || lEnd.getTime() < windowStart.getTime()) {
      continue;
    }

    // Trùng toàn bộ khoảng [hôm nay, dueDate] => loại hẳn
    if (lStart.getTime() <= windowStart.getTime() && lEnd.getTime() >= windowEnd.getTime()) {
      return {
        excluded: true,
        points: 0,
        detail: 'Nghỉ phép đã duyệt trùng toàn bộ thời gian thực hiện.',
      };
    }

    const overlapStart = Math.max(windowStart.getTime(), lStart.getTime());
    const overlapEnd = Math.min(windowEnd.getTime(), lEnd.getTime());
    if (overlapEnd >= overlapStart) {
      maxOverlapMs = Math.max(maxOverlapMs, overlapEnd - overlapStart + 1);
    }
  }

  if (maxOverlapMs > 0) {
    const totalWindowMs = Math.max(MS_PER_DAY, windowEnd.getTime() - windowStart.getTime() + 1);
    const overlapRatio = clamp(maxOverlapMs / totalWindowMs, 0, 1);
    const deduct = clamp(Math.round(overlapRatio * 15), 5, 14);
    const points = Math.max(0, 15 - deduct);
    return {
      excluded: false,
      points,
      detail: `Trùng một phần lịch nghỉ phép đã duyệt (trừ ${deduct}/15 điểm).`,
      warning: 'Có đơn nghỉ phép đã duyệt trùng một phần thời gian thực hiện.',
    };
  }

  return {
    excluded: false,
    points: 15,
    detail: 'Không có lịch nghỉ phép trùng trong giai đoạn thực hiện.',
    reason: 'Sẵn sàng toàn thời gian trong giai đoạn thực hiện.',
  };
}

/**
 * Hàm thuần gợi ý Top N người phụ trách phù hợp nhất cho một công việc.
 * Không gọi DB hay side-effect; thiếu dữ liệu không gây lỗi.
 */
export function suggestAssignees(
  task: AssigneeTaskInput,
  candidates: AssigneeCandidateInput[],
  options: SuggestAssigneesOptions = {}
): AssigneeSuggestion[] {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const topN = Math.max(1, options.topN ?? DEFAULT_TOP_N);
  const weeklyCapacity =
    typeof options.weeklyCapacityHours === 'number' && options.weeklyCapacityHours > 0
      ? options.weeklyCapacityHours
      : DEFAULT_WEEKLY_CAPACITY;
  const now = options.now ?? new Date();
  const windowStart = startOfDay(now);
  const parsedDueDate = toValidDate(task?.dueDate);
  const windowEnd =
    parsedDueDate && parsedDueDate.getTime() >= windowStart.getTime()
      ? endOfDay(parsedDueDate)
      : endOfDay(windowStart);

  const categoryKey = task?.category || 'CORE_PROJECT';
  const categoryLabel = CATEGORY_LABELS[categoryKey] || categoryKey;

  const scored: Array<AssigneeSuggestion & { _workloadPts: number }> = [];

  for (const candidate of candidates) {
    if (!candidate || !candidate.userId || !isEligibleCandidate(candidate)) {
      continue;
    }

    const leaves = Array.isArray(candidate.approvedLeaves) ? candidate.approvedLeaves : [];
    const availability = evaluateAvailability(leaves, windowStart, windowEnd);
    if (availability.excluded) {
      continue;
    }

    const reasons: string[] = [];
    const warnings: string[] = [];

    // 1. Tải hiện tại (tối đa 35 điểm)
    const openTasks = Math.max(0, candidate.openTasksCount ?? 0);
    const remHours = Math.max(0, candidate.remainingHoursNext7Days ?? 0);
    const hoursRatio = Math.min(1, remHours / weeklyCapacity);
    const countRatio = Math.min(1, openTasks / 8);
    const hoursPoints = Math.round(25 * (1 - hoursRatio));
    const countPoints = Math.round(10 * (1 - countRatio));
    const workloadPoints = clamp(hoursPoints + countPoints, 0, 35);

    if (remHours > weeklyCapacity) {
      warnings.push(
        `Đang vượt công suất tuần (${remHours.toFixed(1)}/${weeklyCapacity}h).`
      );
    } else if (workloadPoints >= 25) {
      reasons.push(
        `Tải hiện tại nhẹ (${openTasks} task mở, ${remHours.toFixed(1)}/${weeklyCapacity}h).`
      );
    }

    // 2. Đúng hạn lịch sử (tối đa 30 điểm)
    const rawLogs = Array.isArray(candidate.kpiLogs) ? candidate.kpiLogs : [];
    const sortedLogs = [...rawLogs]
      .sort((a, b) => (b.period ?? '').localeCompare(a.period ?? ''))
      .slice(0, 3);
    const totalCompleted = sortedLogs.reduce((sum, l) => sum + Math.max(0, l.tasksCompleted || 0), 0);
    const totalOnTime = sortedLogs.reduce((sum, l) => sum + Math.max(0, l.tasksOnTime || 0), 0);

    let onTimePoints = 15;
    let onTimeDetail = 'Chưa có dữ liệu KPI 3 kỳ gần nhất, áp dụng điểm trung tính 15/30.';
    if (totalCompleted > 0) {
      const rate = clamp(totalOnTime / totalCompleted, 0, 1);
      onTimePoints = Math.round(rate * 30);
      const pct = Math.round(rate * 100);
      onTimeDetail = `Đúng hạn ${totalOnTime}/${totalCompleted} task (${pct}%) trong ${sortedLogs.length} kỳ gần nhất.`;
      if (rate >= 0.85) {
        reasons.push(`Tỷ lệ đúng hạn cao (${pct}%).`);
      } else if (rate < 0.6) {
        warnings.push(`Tỷ lệ đúng hạn lịch sử thấp (${pct}%).`);
      }
    } else {
      warnings.push('Ứng viên chưa có lịch sử KPI 3 kỳ gần nhất.');
    }

    // 3. Kinh nghiệm cùng loại việc (tối đa 20 điểm)
    const sameCat = Math.max(0, candidate.doneSameCategoryCount ?? 0);
    const sameCatInProj = Math.max(0, candidate.doneSameCategoryInProjectCount ?? 0);
    const baseExp = Math.min(14, sameCat * 3);
    const projBonus = Math.min(6, sameCatInProj * 2);
    const expPoints = Math.min(20, baseExp + projBonus);
    const expDetail =
      sameCat > 0
        ? `Đã hoàn thành ${sameCat} task ${categoryLabel}${
            sameCatInProj > 0 ? ` (${sameCatInProj} trong dự án này)` : ''
          }.`
        : `Chưa có task hoàn thành thuộc loại ${categoryLabel}.`;

    if (expPoints >= 9) {
      reasons.push(`Có kinh nghiệm ${categoryLabel} (${sameCat} task hoàn thành).`);
    }

    // 4. Khả dụng (tối đa 15 điểm)
    if (availability.reason) reasons.push(availability.reason);
    if (availability.warning) warnings.push(availability.warning);

    const totalScore = clamp(
      workloadPoints + onTimePoints + expPoints + availability.points,
      0,
      100
    );

    const breakdown: SuggestionBreakdownItem[] = [
      {
        key: 'workload',
        label: 'Tải hiện tại',
        points: workloadPoints,
        detail: `${openTasks} task đang mở, ${remHours.toFixed(1)}/${weeklyCapacity}h trong 7 ngày tới.`,
      },
      {
        key: 'on_time_history',
        label: 'Đúng hạn lịch sử',
        points: onTimePoints,
        detail: onTimeDetail,
      },
      {
        key: 'category_experience',
        label: 'Kinh nghiệm cùng loại việc',
        points: expPoints,
        detail: expDetail,
      },
      {
        key: 'availability',
        label: 'Khả dụng (nghỉ phép)',
        points: availability.points,
        detail: availability.detail,
      },
    ];

    scored.push({
      userId: candidate.userId,
      name: candidate.name || 'Không rõ tên',
      score: totalScore,
      breakdown,
      reasons,
      warnings,
      _workloadPts: workloadPoints,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b._workloadPts !== a._workloadPts) return b._workloadPts - a._workloadPts;
    return a.name.localeCompare(b.name, 'vi');
  });

  return scored.slice(0, topN).map(({ _workloadPts, ...rest }) => rest);
}
