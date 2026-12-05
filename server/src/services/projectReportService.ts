import { createHash } from 'crypto';
import { computeTaskRisk, RiskFactor, RiskLevel } from './riskScoreService';
import {
  computeBurndown,
  computeEvm,
  DEFAULT_EVM_HOURLY_RATE,
  EvmResult,
} from './evmService';

export type ReportPeriod = 'week' | 'month';

export interface ProjectReportTaskInput {
  id: string;
  title: string;
  status: string;
  priority?: string;
  startDate?: Date | string | null;
  dueDate?: Date | string | null;
  completedAt?: Date | string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
  assigneeId?: string | null;
  assigneeName?: string | null;
  reviewerId?: string | null;
  isParent?: boolean;
  checklistTotal?: number;
  checklistCompleted?: number;
  extendDeadlineCount?: number;
  unfinishedPredecessorsCount?: number;
  isCriticalPath?: boolean;
}

export interface ProjectReportWorkLogInput {
  taskId: string;
  userId: string;
  hours: number;
  loggedDate?: Date | string | null;
}

export interface ProjectReportMemberInput {
  userId: string;
  name: string;
  email?: string | null;
  role?: string;
  globalOpenTasksCount?: number;
  globalRemainingHours?: number;
}

export interface ProjectReportApprovalInput {
  id: string;
  title: string;
  type: string;
  priority?: string;
  requesterName?: string | null;
  taskTitle?: string | null;
  createdAt?: Date | string | null;
}

export interface BuildProjectReportInput {
  project: {
    id: string;
    name: string;
    description?: string | null;
    status?: string;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
  };
  tasks: ProjectReportTaskInput[];
  workLogs: ProjectReportWorkLogInput[];
  members: ProjectReportMemberInput[];
  pendingApprovals: ProjectReportApprovalInput[];
  period: ReportPeriod;
  referenceDate?: Date | string;
  hourlyRate?: number;
}

export interface ProjectReportRiskItem {
  taskId: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assigneeName: string;
  score: number;
  level: RiskLevel;
  factors: RiskFactor[];
}

export interface ProjectReportMemberWorkload {
  userId: string;
  name: string;
  role: string;
  hoursLoggedInPeriod: number;
  openTasksCount: number;
  remainingHours: number;
  isOverloaded: boolean;
  overloadReason: string | null;
}

export interface ProjectReportDeadlineItem {
  taskId: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string;
  assigneeName: string;
  daysLeft: number;
}

export interface ProjectReportData {
  project: {
    id: string;
    name: string;
    status: string;
    startDate: string | null;
    endDate: string | null;
  };
  period: ReportPeriod;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  referenceDate: string;
  progress: {
    totalTasks: number;
    completedInPeriod: number;
    completedTotal: number;
    inProgress: number;
    todo: number;
    overdue: number;
    completionRate: number;
  };
  topRisks: ProjectReportRiskItem[];
  evm: {
    hasEnoughData: boolean;
    insufficientData: boolean;
    BAC: number;
    PV: number;
    EV: number;
    AC: number;
    SPI: number | null;
    CPI: number | null;
    EAC: number | null;
    VAC: number | null;
    statusSummary: EvmResult['statusSummary'];
    dataQualityWarnings: string[];
    interpretations: string[];
  };
  burndown: {
    hasEnoughData: boolean;
    insufficientData: boolean;
    totalEstimatedHours: number;
    currentRemainingHours: number;
    burnRate7Days: number;
    predictedEndDate: string | null;
    actualCompletedDate: string | null;
    statusText: string;
  };
  memberWorkloads: ProjectReportMemberWorkload[];
  pendingApprovals: {
    count: number;
    items: Array<{
      id: string;
      title: string;
      type: string;
      priority: string;
      requesterName: string;
      taskTitle: string | null;
      createdAt: string | null;
    }>;
  };
  upcomingDeadlines: {
    count: number;
    items: ProjectReportDeadlineItem[];
  };
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidDate(val?: Date | string | null): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function formatDateVi(iso?: string | null): string {
  if (!iso) return 'Chưa xác định';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa xác định';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function translateApprovalType(type: string): string {
  switch (type) {
    case 'EXTEND_DEADLINE':
      return 'Gia hạn hạn chót';
    case 'LEAVE':
      return 'Nghỉ phép';
    case 'OT':
      return 'Làm thêm giờ (OT)';
    case 'RESOURCE':
      return 'Cấp tài nguyên';
    default:
      return type;
  }
}

/**
 * Hàm thuần tổng hợp toàn bộ dữ liệu báo cáo dự án theo kỳ (Tuần / Tháng).
 * Không truy vấn DB, không gọi AI bên trong.
 */
export function buildProjectReportData(input: BuildProjectReportInput): ProjectReportData {
  const refDate = toValidDate(input.referenceDate) ?? new Date();
  const refEndOfDay = new Date(
    Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate(), 23, 59, 59, 999)
  );
  const refStartOfDay = new Date(
    Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate(), 0, 0, 0, 0)
  );

  const periodDays = input.period === 'week' ? 7 : 30;
  const periodStart = new Date(refStartOfDay.getTime() - (periodDays - 1) * MS_PER_DAY);
  const periodLabel = input.period === 'week' ? '7 ngày gần nhất (Tuần)' : '30 ngày gần nhất (Tháng)';

  // Ưu tiên tính trên leaf tasks để tránh đếm trùng task cha WBS
  const hasLeafTasks = input.tasks.some((t) => !t.isParent);
  const effectiveTasks = hasLeafTasks ? input.tasks.filter((t) => !t.isParent) : input.tasks;

  const totalTasks = effectiveTasks.length;
  let completedTotal = 0;
  let completedInPeriod = 0;
  let inProgress = 0;
  let todo = 0;
  let overdue = 0;

  for (const t of effectiveTasks) {
    if (t.status === 'DONE') {
      completedTotal += 1;
      const doneAt = toValidDate(t.completedAt) ?? toValidDate(t.updatedAt);
      if (doneAt && doneAt >= periodStart && doneAt <= refEndOfDay) {
        completedInPeriod += 1;
      }
    } else {
      if (t.status === 'IN_PROGRESS' || t.status === 'REVIEW') {
        inProgress += 1;
      } else {
        todo += 1;
      }
      const due = toValidDate(t.dueDate);
      if (due && due.getTime() < refDate.getTime()) {
        overdue += 1;
      }
    }
  }

  const completionRate = totalTasks > 0 ? Math.round((completedTotal / totalTasks) * 1000) / 10 : 0;

  // Map tải mở trong dự án theo assignee
  const memberNameMap = new Map<string, string>();
  const globalLoadMap = new Map<string, { openCount: number; remainingHours: number }>();
  for (const m of input.members) {
    memberNameMap.set(m.userId, m.name);
    if (typeof m.globalOpenTasksCount === 'number' || typeof m.globalRemainingHours === 'number') {
      globalLoadMap.set(m.userId, {
        openCount: m.globalOpenTasksCount ?? 0,
        remainingHours: m.globalRemainingHours ?? 0,
      });
    }
  }

  const projectOpenLoadMap = new Map<string, { openCount: number; remainingHours: number }>();
  for (const t of effectiveTasks) {
    if (t.status === 'DONE' || !t.assigneeId) continue;
    if (t.assigneeName && !memberNameMap.has(t.assigneeId)) {
      memberNameMap.set(t.assigneeId, t.assigneeName);
    }
    const cur = projectOpenLoadMap.get(t.assigneeId) || { openCount: 0, remainingHours: 0 };
    cur.openCount += 1;
    cur.remainingHours += Math.max(0, (t.estimatedHours ?? 0) - (t.actualHours ?? 0));
    projectOpenLoadMap.set(t.assigneeId, cur);
  }

  // Top 5 task rủi ro cao (chỉ xét task chưa DONE)
  const riskItems: ProjectReportRiskItem[] = effectiveTasks
    .filter((t) => t.status !== 'DONE')
    .map((t) => {
      const load =
        (t.assigneeId ? globalLoadMap.get(t.assigneeId) : undefined) ??
        (t.assigneeId ? projectOpenLoadMap.get(t.assigneeId) : undefined);

      const risk = computeTaskRisk({
        id: t.id,
        title: t.title,
        status: t.status,
        startDate: t.startDate,
        createdAt: t.createdAt,
        dueDate: t.dueDate,
        estimatedHours: t.estimatedHours,
        actualHours: t.actualHours,
        assigneeId: t.assigneeId,
        reviewerId: t.reviewerId,
        checklistTotal: t.checklistTotal,
        checklistCompleted: t.checklistCompleted,
        assigneeOpenTasksCount: load?.openCount ?? 0,
        assigneeRemainingHours: load?.remainingHours ?? 0,
        extendDeadlineCount: t.extendDeadlineCount ?? 0,
        unfinishedPredecessorsCount: t.unfinishedPredecessorsCount ?? 0,
        isCriticalPath: t.isCriticalPath ?? false,
        now: refDate,
      });

      const due = toValidDate(t.dueDate);
      return {
        taskId: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority || 'MEDIUM',
        dueDate: due ? due.toISOString() : null,
        assigneeName:
          t.assigneeName || (t.assigneeId ? memberNameMap.get(t.assigneeId) : null) || 'Chưa phân công',
        score: risk.score,
        level: risk.level,
        factors: risk.factors,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  // EVM & Burndown
  const evmTasks = input.tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    startDate: t.startDate,
    dueDate: t.dueDate,
    createdAt: t.createdAt,
    estimatedHours: t.estimatedHours,
    actualHours: t.actualHours,
    isParent: t.isParent,
    completedAt: t.completedAt,
    updatedAt: t.updatedAt,
  }));
  const evmWorkLogs = input.workLogs.map((w) => ({
    hours: w.hours,
    loggedAt: w.loggedDate,
  }));
  const hourlyRate =
    typeof input.hourlyRate === 'number' && Number.isFinite(input.hourlyRate) && input.hourlyRate > 0
      ? input.hourlyRate
      : DEFAULT_EVM_HOURLY_RATE;

  const evmResult = computeEvm(
    evmTasks,
    evmWorkLogs,
    input.project.startDate,
    input.project.endDate,
    refDate,
    hourlyRate
  );
  const burndownResult = computeBurndown(
    evmTasks,
    input.project.startDate,
    input.project.endDate,
    refDate
  );

  let burndownStatusText = 'Chưa đủ dữ liệu';
  if (burndownResult.hasEnoughData) {
    if (burndownResult.actualCompletedDate || (totalTasks > 0 && burndownResult.currentRemainingHours === 0)) {
      burndownStatusText = 'Đã đốt hết giờ công ước tính';
    } else if (burndownResult.predictedEndDate && input.project.endDate) {
      const predMs = new Date(burndownResult.predictedEndDate).getTime();
      const planEnd = toValidDate(input.project.endDate);
      if (planEnd && predMs > planEnd.getTime() + MS_PER_DAY) {
        burndownStatusText = 'Tốc độ đốt chậm, có nguy cơ trễ hạn';
      } else {
        burndownStatusText = 'Tốc độ đốt ổn định, bám sát kế hoạch';
      }
    } else if (burndownResult.burnRate7Days <= 0) {
      burndownStatusText = 'Chưa ghi nhận tốc độ đốt giờ công trong 7 ngày gần đây';
    } else {
      burndownStatusText = 'Đang theo dõi tiến độ đốt giờ công';
    }
  }

  // Tải từng thành viên
  const hoursInPeriodByUser = new Map<string, number>();
  for (const w of input.workLogs) {
    const logged = toValidDate(w.loggedDate);
    if (logged && logged >= periodStart && logged <= refEndOfDay) {
      hoursInPeriodByUser.set(
        w.userId,
        (hoursInPeriodByUser.get(w.userId) ?? 0) + Math.max(0, w.hours || 0)
      );
    }
  }

  const periodHoursThreshold = input.period === 'week' ? 45 : 180;
  const memberWorkloads: ProjectReportMemberWorkload[] = input.members.map((m) => {
    const hoursLoggedInPeriod = round2(hoursInPeriodByUser.get(m.userId) ?? 0);
    const openLoad = projectOpenLoadMap.get(m.userId) || { openCount: 0, remainingHours: 0 };
    const remainingHours = round2(openLoad.remainingHours);

    const reasons: string[] = [];
    if (openLoad.openCount >= 5) {
      reasons.push(`${openLoad.openCount} việc mở`);
    }
    if (remainingHours > 40) {
      reasons.push(`${remainingHours}h ước lượng còn lại`);
    }
    if (hoursLoggedInPeriod > periodHoursThreshold) {
      reasons.push(`${hoursLoggedInPeriod}h đã log trong kỳ`);
    }

    return {
      userId: m.userId,
      name: m.name,
      role: m.role || 'MEMBER',
      hoursLoggedInPeriod,
      openTasksCount: openLoad.openCount,
      remainingHours,
      isOverloaded: reasons.length > 0,
      overloadReason: reasons.length > 0 ? reasons.join(', ') : null,
    };
  });

  memberWorkloads.sort((a, b) => {
    if (a.isOverloaded !== b.isOverloaded) return a.isOverloaded ? -1 : 1;
    return b.openTasksCount - a.openTasksCount || b.hoursLoggedInPeriod - a.hoursLoggedInPeriod;
  });

  // Đơn chờ duyệt
  const approvalItems = input.pendingApprovals.map((a) => {
    const created = toValidDate(a.createdAt);
    return {
      id: a.id,
      title: a.title,
      type: a.type,
      priority: a.priority || 'MEDIUM',
      requesterName: a.requesterName || 'Nhân sự',
      taskTitle: a.taskTitle || null,
      createdAt: created ? created.toISOString() : null,
    };
  });

  // Hạn chót trong 7 ngày tới
  const next7DaysEnd = new Date(refEndOfDay.getTime() + 7 * MS_PER_DAY);
  const upcomingItems: ProjectReportDeadlineItem[] = effectiveTasks
    .filter((t) => {
      if (t.status === 'DONE') return false;
      const due = toValidDate(t.dueDate);
      return Boolean(due && due.getTime() >= refStartOfDay.getTime() && due.getTime() <= next7DaysEnd.getTime());
    })
    .map((t) => {
      const due = toValidDate(t.dueDate)!;
      const daysLeft = Math.max(0, Math.ceil((due.getTime() - refDate.getTime()) / MS_PER_DAY));
      return {
        taskId: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority || 'MEDIUM',
        dueDate: due.toISOString(),
        assigneeName:
          t.assigneeName || (t.assigneeId ? memberNameMap.get(t.assigneeId) : null) || 'Chưa phân công',
        daysLeft,
      };
    })
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

  const projStart = toValidDate(input.project.startDate);
  const projEnd = toValidDate(input.project.endDate);

  return {
    project: {
      id: input.project.id,
      name: input.project.name,
      status: input.project.status || 'IN_PROGRESS',
      startDate: projStart ? projStart.toISOString() : null,
      endDate: projEnd ? projEnd.toISOString() : null,
    },
    period: input.period,
    periodLabel,
    periodStart: periodStart.toISOString(),
    periodEnd: refEndOfDay.toISOString(),
    referenceDate: refDate.toISOString(),
    progress: {
      totalTasks,
      completedInPeriod,
      completedTotal,
      inProgress,
      todo,
      overdue,
      completionRate,
    },
    topRisks: riskItems,
    evm: {
      hasEnoughData: evmResult.hasEnoughData,
      insufficientData: evmResult.insufficientData,
      BAC: evmResult.BAC,
      PV: evmResult.PV,
      EV: evmResult.EV,
      AC: evmResult.AC,
      SPI: evmResult.SPI,
      CPI: evmResult.CPI,
      EAC: evmResult.EAC,
      VAC: evmResult.VAC,
      statusSummary: evmResult.statusSummary,
      dataQualityWarnings: evmResult.dataQualityWarnings,
      interpretations: evmResult.interpretations,
    },
    burndown: {
      hasEnoughData: burndownResult.hasEnoughData,
      insufficientData: burndownResult.insufficientData,
      totalEstimatedHours: burndownResult.totalEstimatedHours,
      currentRemainingHours: burndownResult.currentRemainingHours,
      burnRate7Days: burndownResult.burnRate7Days,
      predictedEndDate: burndownResult.predictedEndDate,
      actualCompletedDate: burndownResult.actualCompletedDate,
      statusText: burndownStatusText,
    },
    memberWorkloads,
    pendingApprovals: {
      count: approvalItems.length,
      items: approvalItems,
    },
    upcomingDeadlines: {
      count: upcomingItems.length,
      items: upcomingItems,
    },
  };
}

/**
 * Hàm thuần sinh báo cáo tiếng Việt bằng quy tắc nội bộ (không cần AI).
 * Đảm bảo chỉ dùng số liệu có trong ProjectReportData.
 */
export function buildFallbackNarrative(data: ProjectReportData): string {
  const { progress, evm, burndown, topRisks, memberWorkloads, pendingApprovals, upcomingDeadlines } = data;
  const overloadedMembers = memberWorkloads.filter((m) => m.isOverloaded);
  const highRisks = topRisks.filter((r) => r.level === 'HIGH' || r.level === 'CRITICAL');

  // 1. Tóm tắt điều hành
  let healthLabel = 'Ổn định';
  if (progress.totalTasks === 0) {
    healthLabel = 'Chưa có công việc nào được khởi tạo';
  } else if (progress.overdue > 0 || (evm.SPI !== null && evm.SPI < 0.85) || highRisks.length > 0) {
    healthLabel = 'Cần lưu ý điều chỉnh tiến độ và rủi ro';
  }

  const execLines: string[] = [
    `- **Dự án:** ${data.project.name} (Kỳ báo cáo: ${data.periodLabel}, từ ${formatDateVi(data.periodStart)} đến ${formatDateVi(data.periodEnd)}).`,
    `- **Đánh giá chung:** ${healthLabel}. Tỷ lệ hoàn thành hiện đạt **${progress.completionRate}%** (${progress.completedTotal}/${progress.totalTasks} công việc).`,
  ];
  if (evm.SPI !== null || evm.CPI !== null) {
    execLines.push(
      `- **Chỉ số EVM:** SPI = ${evm.SPI ?? 'N/A'}, CPI = ${evm.CPI ?? 'N/A'}, trạng thái **${evm.statusSummary}**.`
    );
  } else {
    execLines.push(`- **Chỉ số EVM:** Chưa đủ dữ liệu giờ công/ngân sách để tính SPI/CPI.`);
  }

  // 2. Tiến độ
  const progressLines: string[] = [
    `- Tổng số công việc: **${progress.totalTasks}** (Hoàn thành toàn dự án: **${progress.completedTotal}**, Hoàn thành trong kỳ: **${progress.completedInPeriod}**, Đang thực hiện/Review: **${progress.inProgress}**, Chờ làm: **${progress.todo}**).`,
    `- Công việc quá hạn: **${progress.overdue}** task.`,
    `- **Burndown:** ${burndown.statusText}. Giờ ước lượng còn lại: **${burndown.currentRemainingHours}h** / **${burndown.totalEstimatedHours}h** (tốc độ đốt 7 ngày: **${burndown.burnRate7Days}h/ngày**).`,
  ];
  if (burndown.predictedEndDate) {
    progressLines.push(`- Dự báo hoàn thành theo tốc độ hiện tại: **${formatDateVi(burndown.predictedEndDate)}**.`);
  }
  if (evm.dataQualityWarnings.length > 0) {
    progressLines.push(`- *Cảnh báo dữ liệu:* ${evm.dataQualityWarnings[0]}`);
  }

  // 3. Rủi ro
  const riskLines: string[] = [];
  if (topRisks.length === 0) {
    riskLines.push('- Không ghi nhận công việc mở nào có rủi ro trễ hạn trong thời điểm hiện tại.');
  } else {
    for (const r of topRisks) {
      const topReason = r.factors[0]?.detail || 'Đang theo dõi tiến độ.';
      riskLines.push(
        `- **${r.title}** (${r.level} - ${r.score} điểm) — Phụ trách: ${r.assigneeName}, hạn: ${formatDateVi(r.dueDate)}. *Nguyên nhân chính:* ${topReason}`
      );
    }
  }

  // 4. Nhân sự và tải công việc
  const staffLines: string[] = [];
  if (memberWorkloads.length === 0) {
    staffLines.push('- Dự án chưa có thành viên được phân công.');
  } else {
    const totalLogged = round2(memberWorkloads.reduce((sum, m) => sum + m.hoursLoggedInPeriod, 0));
    staffLines.push(
      `- Tổng nhân sự tham gia: **${memberWorkloads.length}** người, tổng giờ ghi nhận trong kỳ: **${totalLogged}h**, số nhân sự có dấu hiệu quá tải: **${overloadedMembers.length}**.`
    );
    for (const m of overloadedMembers.slice(0, 5)) {
      staffLines.push(`- ⚠️ **${m.name}** đang quá tải (${m.overloadReason}).`);
    }
    if (overloadedMembers.length === 0) {
      staffLines.push('- Phân bổ tải công việc hiện tại đang ở mức cân bằng, chưa có thành viên vượt ngưỡng.');
    }
  }

  // 5. Việc cần xử lý kỳ tới
  const nextLines: string[] = [];
  if (pendingApprovals.count > 0) {
    nextLines.push(`- Xử lý **${pendingApprovals.count}** đơn phê duyệt đang chờ (${pendingApprovals.items.slice(0, 3).map((a) => `${a.title} [${translateApprovalType(a.type)}]`).join('; ')}).`);
  } else {
    nextLines.push('- Không có đơn phê duyệt tồn đọng.');
  }
  if (upcomingDeadlines.count > 0) {
    nextLines.push(
      `- Theo dõi sát **${upcomingDeadlines.count}** công việc đến hạn trong 7 ngày tới: ${upcomingDeadlines.items
        .slice(0, 3)
        .map((d) => `${d.title} (${formatDateVi(d.dueDate)}, ${d.assigneeName})`)
        .join('; ')}.`
    );
  } else {
    nextLines.push('- Không có công việc nào đến hạn trong 7 ngày tới.');
  }
  if (progress.overdue > 0) {
    nextLines.push(`- Rà soát và xử lý dứt điểm **${progress.overdue}** công việc đang quá hạn để kéo lại tiến độ.`);
  }

  return [
    '## Tóm tắt điều hành',
    ...execLines,
    '',
    '## Tiến độ',
    ...progressLines,
    '',
    '## Rủi ro',
    ...riskLines,
    '',
    '## Nhân sự và tải công việc',
    ...staffLines,
    '',
    '## Việc cần xử lý kỳ tới',
    ...nextLines,
  ].join('\n');
}

/**
 * Tạo hash ổn định theo dữ liệu báo cáo (chuẩn hóa ngày về YYYY-MM-DD để tái sử dụng cache).
 */
export function computeReportDataHash(data: ProjectReportData): string {
  const normalized = {
    ...data,
    referenceDate: data.referenceDate.slice(0, 10),
    periodEnd: data.periodEnd.slice(0, 10),
  };
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

/**
 * Tạo prompt tiếng Việt chặt chẽ cho Gemini, yêu cầu CHỈ dùng số liệu cung cấp, không bịa số.
 */
export function buildProjectReportAiPrompt(data: ProjectReportData): string {
  const compactFacts = {
    projectName: data.project.name,
    periodLabel: data.periodLabel,
    periodRange: `${formatDateVi(data.periodStart)} - ${formatDateVi(data.periodEnd)}`,
    progress: data.progress,
    evm: {
      hasEnoughData: data.evm.hasEnoughData,
      SPI: data.evm.SPI,
      CPI: data.evm.CPI,
      BAC: data.evm.BAC,
      PV: data.evm.PV,
      EV: data.evm.EV,
      AC: data.evm.AC,
      EAC: data.evm.EAC,
      statusSummary: data.evm.statusSummary,
      dataQualityWarnings: data.evm.dataQualityWarnings,
    },
    burndown: data.burndown,
    topRisks: data.topRisks.map((r) => ({
      title: r.title,
      level: r.level,
      score: r.score,
      assigneeName: r.assigneeName,
      dueDate: formatDateVi(r.dueDate),
      mainReason: r.factors[0]?.detail || null,
    })),
    memberWorkloads: data.memberWorkloads.map((m) => ({
      name: m.name,
      hoursLoggedInPeriod: m.hoursLoggedInPeriod,
      openTasksCount: m.openTasksCount,
      remainingHours: m.remainingHours,
      isOverloaded: m.isOverloaded,
      overloadReason: m.overloadReason,
    })),
    pendingApprovalsCount: data.pendingApprovals.count,
    pendingApprovalsSample: data.pendingApprovals.items.slice(0, 5).map((a) => ({
      title: a.title,
      type: translateApprovalType(a.type),
      requesterName: a.requesterName,
    })),
    upcomingDeadlinesCount: data.upcomingDeadlines.count,
    upcomingDeadlinesSample: data.upcomingDeadlines.items.slice(0, 5).map((d) => ({
      title: d.title,
      dueDate: formatDateVi(d.dueDate),
      assigneeName: d.assigneeName,
      daysLeft: d.daysLeft,
    })),
  };

  return [
    'Bạn là chuyên gia Quản lý Dự án (PMO) của TaskFlow AI. Hãy viết báo cáo điều hành dự án bằng tiếng Việt dưới dạng Markdown ngắn gọn, súc tích.',
    'QUY TẮC BẮT BUỘC:',
    '1. CHỈ sử dụng các con số, tên công việc, tên nhân sự có trong JSON dữ liệu dưới đây. TUYỆT ĐỐI KHÔNG bịa thêm số liệu, không suy đoán phần trăm hoặc ngày tháng ngoài dữ liệu.',
    '2. Nếu một chỉ số là null hoặc thiếu dữ liệu, hãy nói rõ là "chưa đủ dữ liệu".',
    '3. Bắt buộc có đúng 5 tiêu đề Markdown sau: `## Tóm tắt điều hành`, `## Tiến độ`, `## Rủi ro`, `## Nhân sự và tải công việc`, `## Việc cần xử lý kỳ tới`.',
    '4. Không dùng bảng phức tạp, ưu tiên gạch đầu dòng ngắn gọn, dễ đọc.',
    '',
    'DỮ LIỆU DỰ ÁN (JSON):',
    JSON.stringify(compactFacts),
  ].join('\n');
}
