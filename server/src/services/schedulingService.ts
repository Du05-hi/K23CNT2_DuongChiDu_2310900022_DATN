/**
 * Quy ước hướng phụ thuộc công việc (TaskDependency):
 * - Trong DB (`TaskDependency`): `taskId` phụ thuộc vào `dependsOnTaskId`.
 *   Nghĩa là `dependsOnTaskId` là công việc tiền đề (predecessor), `taskId` là công việc kế tiếp (successor):
 *   luồng thực hiện là `dependsOnTaskId -> taskId`.
 * - Ý nghĩa `type`:
 *   + `BLOCKS`: `dependsOnTaskId` chặn `taskId` (hoặc `taskId` phụ thuộc hoàn thành `dependsOnTaskId` theo `getTaskDependencies`/`createTaskDependency`).
 *   + `BLOCKED_BY`: `taskId` bị chặn bởi `dependsOnTaskId` (`dependsOnTaskId` phải xong trước `taskId`).
 *   + `RELATES_TO`: chỉ mang tính liên kết tham khảo, KHÔNG chặn tiến độ -> BỎ QUA khi tính CPM.
 */

export interface SchedulingTaskInput {
  id: string;
  title: string;
  status: string;
  priority?: string;
  startDate?: Date | string | null;
  dueDate?: Date | string | null;
  createdAt?: Date | string | null;
  estimatedHours?: number | null;
  parentId?: string | null;
  isParent?: boolean;
  milestoneId?: string | null;
  assignee?: {
    id: string;
    name: string;
    avatar?: string | null;
  } | null;
}

export interface SchedulingDependencyInput {
  id?: string;
  taskId: string;
  dependsOnTaskId: string;
  type: string;
}

export interface ScheduledTaskResult {
  id: string;
  title: string;
  status: string;
  priority?: string;
  parentId: string | null;
  isParent: boolean;
  milestoneId: string | null;
  assignee: {
    id: string;
    name: string;
    avatar?: string | null;
  } | null;
  durationDays: number;
  startDate: string | null;
  dueDate: string | null;
  ES: number;
  EF: number;
  LS: number;
  LF: number;
  slack: number;
  isCritical: boolean;
  unscheduled: boolean;
  inferred?: boolean;
  inferredReason?: string;
}

export interface SchedulingEdge {
  id?: string;
  fromTaskId: string;
  toTaskId: string;
  type: string;
}

export interface CriticalPathResult {
  tasks: ScheduledTaskResult[];
  projectDurationDays: number;
  criticalPath: Array<{ id: string; title: string; ES: number; EF: number; durationDays: number }>;
  criticalTaskIds: string[];
  dependencies: SchedulingEdge[];
  warnings: string[];
  insufficientData: boolean;
  reasons: string[];
  hasCycle: boolean;
  cycleTaskIds: string[];
  baselineStartDate: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidDate(value?: Date | string | null): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function computeTaskDurationDays(task: SchedulingTaskInput): {
  durationDays: number | null;
  start: Date | null;
  due: Date | null;
  inferred: boolean;
  inferredReason?: string;
} {
  const start = toValidDate(task.startDate);
  const due = toValidDate(task.dueDate);
  const created = toValidDate(task.createdAt);
  const hasEst = typeof task.estimatedHours === 'number' && Number.isFinite(task.estimatedHours) && task.estimatedHours > 0;

  if (start && due) {
    const diffDays = Math.ceil((startOfUtcDay(due).getTime() - startOfUtcDay(start).getTime()) / MS_PER_DAY);
    return { durationDays: Math.max(1, diffDays), start, due, inferred: false };
  }

  if (!start && due) {
    if (created) {
      const inferredStart = startOfUtcDay(created).getTime() <= startOfUtcDay(due).getTime() ? created : due;
      const diffDays = Math.ceil((startOfUtcDay(due).getTime() - startOfUtcDay(inferredStart).getTime()) / MS_PER_DAY);
      return {
        durationDays: Math.max(1, diffDays),
        start: inferredStart,
        due,
        inferred: true,
        inferredReason: 'Ngày bắt đầu suy ra từ ngày tạo công việc',
      };
    }
    if (hasEst) {
      const durationDays = Math.max(1, Math.ceil((task.estimatedHours as number) / 8));
      const inferredStart = new Date(startOfUtcDay(due).getTime() - durationDays * MS_PER_DAY);
      return {
        durationDays,
        start: inferredStart,
        due,
        inferred: true,
        inferredReason: 'Ngày bắt đầu suy ra từ giờ ước lượng và hạn chót',
      };
    }
    return {
      durationDays: 1,
      start: due,
      due,
      inferred: true,
      inferredReason: 'Ngày bắt đầu suy ra bằng hạn chót (mặc định 1 ngày)',
    };
  }

  if (start && !due) {
    const durationDays = hasEst ? Math.max(1, Math.ceil((task.estimatedHours as number) / 8)) : 1;
    return {
      durationDays,
      start,
      due: null,
      inferred: true,
      inferredReason: hasEst
        ? 'Hạn chót suy ra từ ngày bắt đầu và giờ ước lượng'
        : 'Hạn chót suy ra bằng ngày bắt đầu (mặc định 1 ngày)',
    };
  }

  if (hasEst) {
    return { durationDays: Math.max(1, Math.ceil((task.estimatedHours as number) / 8)), start: null, due: null, inferred: false };
  }

  return { durationDays: null, start: null, due: null, inferred: false };
}

/**
 * Hàm thuần tính toán lịch trình Gantt và Đường găng (Critical Path Method - CPM).
 * Không truy vấn DB bên trong.
 */
export function computeCriticalPath(
  tasks: SchedulingTaskInput[],
  dependencies: SchedulingDependencyInput[],
  projectStartDate?: Date | string | null
): CriticalPathResult {
  const warnings: string[] = [];
  const taskMap = new Map<string, SchedulingTaskInput>();
  for (const t of tasks) {
    taskMap.set(t.id, t);
  }

  // Xác định ngày mốc bắt đầu của dự án để quy đổi ES/EF sang ngày thực tế nếu thiếu startDate
  const candidateStarts: number[] = [];
  const projStart = toValidDate(projectStartDate);
  if (projStart) candidateStarts.push(startOfUtcDay(projStart).getTime());
  for (const t of tasks) {
    const sd = toValidDate(t.startDate);
    if (sd) candidateStarts.push(startOfUtcDay(sd).getTime());
  }
  const baselineMs = candidateStarts.length > 0 ? Math.min(...candidateStarts) : startOfUtcDay(new Date()).getTime();
  const baselineStartDate = new Date(baselineMs).toISOString();

  // Phân loại task cha (isParent) và task thường/task con
  const parentTasks = tasks.filter((t) => Boolean(t.isParent));
  const leafTasks = tasks.filter((t) => !t.isParent);

  const scheduledLeafIds = new Set<string>();
  const unscheduledLeafIds = new Set<string>();
  const leafDuration = new Map<string, number>();
  const leafRawDates = new Map<string, { start: Date | null; due: Date | null; inferred: boolean; inferredReason?: string }>();

  let missingStartCount = 0;
  let missingDueCount = 0;
  let missingEstCount = 0;
  let inferredCount = 0;

  for (const t of leafTasks) {
    if (!toValidDate(t.startDate)) missingStartCount += 1;
    if (!toValidDate(t.dueDate)) missingDueCount += 1;
    if (!(typeof t.estimatedHours === 'number' && Number.isFinite(t.estimatedHours) && t.estimatedHours > 0)) {
      missingEstCount += 1;
    }

    const { durationDays, start, due, inferred, inferredReason } = computeTaskDurationDays(t);
    if (durationDays === null) {
      unscheduledLeafIds.add(t.id);
      warnings.push(`Công việc "${t.title}" thiếu cả ngày bắt đầu/hạn chót và giờ ước lượng (unscheduled), không đưa vào tính đường găng.`);
    } else {
      if (inferred) inferredCount += 1;
      scheduledLeafIds.add(t.id);
      leafDuration.set(t.id, durationDays);
      leafRawDates.set(t.id, { start, due, inferred, inferredReason });
    }
  }

  // Lọc các phụ thuộc hợp lệ cho CPM (bỏ RELATES_TO, bỏ task không tồn tại hoặc unscheduled hoặc isParent)
  const validEdges: SchedulingEdge[] = [];
  const seenEdgeKeys = new Set<string>();
  const adj = new Map<string, string[]>(); // predecessor -> successors
  const revAdj = new Map<string, string[]>(); // successor -> predecessors
  const inDegree = new Map<string, number>();

  for (const id of scheduledLeafIds) {
    adj.set(id, []);
    revAdj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const dep of dependencies) {
    if (dep.type === 'RELATES_TO') continue;
    const fromId = dep.dependsOnTaskId;
    const toId = dep.taskId;
    if (fromId === toId) continue;
    if (!scheduledLeafIds.has(fromId) || !scheduledLeafIds.has(toId)) continue;

    const key = `${fromId}->${toId}`;
    if (seenEdgeKeys.has(key)) continue;
    seenEdgeKeys.add(key);

    validEdges.push({ id: dep.id, fromTaskId: fromId, toTaskId: toId, type: dep.type });
    adj.get(fromId)!.push(toId);
    revAdj.get(toId)!.push(fromId);
    inDegree.set(toId, (inDegree.get(toId) || 0) + 1);
  }

  // Kahn's topological sort
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    topoOrder.push(u);
    for (const v of adj.get(u) || []) {
      const nextDeg = (inDegree.get(v) || 0) - 1;
      inDegree.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  const hasCycle = topoOrder.length < scheduledLeafIds.size;
  const cycleTaskIds: string[] = [];
  if (hasCycle) {
    for (const [id, deg] of inDegree.entries()) {
      if (deg > 0) cycleTaskIds.push(id);
    }
    const cycleNames = cycleTaskIds
      .map((id) => `"${taskMap.get(id)?.title || id}"`)
      .join(', ');
    warnings.push(`Phát hiện phụ thuộc vòng tròn (cycle) giữa các công việc: ${cycleNames}. Kết quả đường găng chỉ tính trên phần không có chu trình.`);
  }

  // Forward pass trên phần không có chu trình
  const ES = new Map<string, number>();
  const EF = new Map<string, number>();

  for (const u of topoOrder) {
    const preds = revAdj.get(u) || [];
    const es = preds.length === 0 ? 0 : Math.max(...preds.map((p) => EF.get(p) ?? 0));
    const dur = leafDuration.get(u) ?? 1;
    ES.set(u, es);
    EF.set(u, es + dur);
  }

  // Với các task nằm trong chu trình, gán giá trị an toàn để không treo/lỗi
  for (const u of cycleTaskIds) {
    const dur = leafDuration.get(u) ?? 1;
    ES.set(u, 0);
    EF.set(u, dur);
  }

  const projectDurationDays = topoOrder.length > 0
    ? Math.max(...topoOrder.map((u) => EF.get(u) ?? 0))
    : 0;

  // Backward pass trên topoOrder đảo ngược
  const LS = new Map<string, number>();
  const LF = new Map<string, number>();
  const slackMap = new Map<string, number>();
  const isCriticalMap = new Map<string, boolean>();
  const topoSet = new Set(topoOrder);

  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const u = topoOrder[i];
    const succs = (adj.get(u) || []).filter((s) => topoSet.has(s));
    const lf = succs.length === 0 ? projectDurationDays : Math.min(...succs.map((s) => LS.get(s) ?? projectDurationDays));
    const dur = leafDuration.get(u) ?? 1;
    const ls = lf - dur;
    const slack = ls - (ES.get(u) ?? 0);

    LF.set(u, lf);
    LS.set(u, ls);
    slackMap.set(u, slack);
    isCriticalMap.set(u, slack === 0);
  }

  for (const u of cycleTaskIds) {
    const dur = leafDuration.get(u) ?? 1;
    LS.set(u, 0);
    LF.set(u, dur);
    slackMap.set(u, 0);
    isCriticalMap.set(u, false);
  }

  // Xây dựng kết quả cho leaf tasks
  const scheduledResultMap = new Map<string, ScheduledTaskResult>();

  for (const t of leafTasks) {
    if (unscheduledLeafIds.has(t.id)) {
      scheduledResultMap.set(t.id, {
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        parentId: t.parentId ?? null,
        isParent: false,
        milestoneId: t.milestoneId ?? null,
        assignee: t.assignee ?? null,
        durationDays: 0,
        startDate: null,
        dueDate: null,
        ES: 0,
        EF: 0,
        LS: 0,
        LF: 0,
        slack: 0,
        isCritical: false,
        unscheduled: true,
      });
      continue;
    }

    const es = ES.get(t.id) ?? 0;
    const ef = EF.get(t.id) ?? 1;
    const ls = LS.get(t.id) ?? 0;
    const lf = LF.get(t.id) ?? 1;
    const slack = slackMap.get(t.id) ?? 0;
    const dur = leafDuration.get(t.id) ?? 1;
    const raw = leafRawDates.get(t.id);

    const startIso = raw?.start
      ? raw.start.toISOString()
      : new Date(baselineMs + es * MS_PER_DAY).toISOString();
    const dueIso = raw?.due
      ? raw.due.toISOString()
      : new Date(baselineMs + ef * MS_PER_DAY).toISOString();

    scheduledResultMap.set(t.id, {
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      parentId: t.parentId ?? null,
      isParent: false,
      milestoneId: t.milestoneId ?? null,
      assignee: t.assignee ?? null,
      durationDays: dur,
      startDate: startIso,
      dueDate: dueIso,
      ES: es,
      EF: ef,
      LS: ls,
      LF: lf,
      slack,
      isCritical: isCriticalMap.get(t.id) ?? false,
      unscheduled: false,
      inferred: raw?.inferred ?? false,
      inferredReason: raw?.inferredReason,
    });
  }

  // Task cha (isParent) lấy khoảng thời gian gộp từ task con, không tính hai lần
  for (const p of parentTasks) {
    const children = leafTasks
      .filter((c) => c.parentId === p.id)
      .map((c) => scheduledResultMap.get(c.id))
      .filter((c): c is ScheduledTaskResult => Boolean(c && !c.unscheduled));

    if (children.length === 0) {
      warnings.push(`Công việc cha "${p.title}" chưa có công việc con nào đủ dữ liệu thời gian (unscheduled).`);
      scheduledResultMap.set(p.id, {
        id: p.id,
        title: p.title,
        status: p.status,
        priority: p.priority,
        parentId: p.parentId ?? null,
        isParent: true,
        milestoneId: p.milestoneId ?? null,
        assignee: p.assignee ?? null,
        durationDays: 0,
        startDate: toValidDate(p.startDate)?.toISOString() ?? null,
        dueDate: toValidDate(p.dueDate)?.toISOString() ?? null,
        ES: 0,
        EF: 0,
        LS: 0,
        LF: 0,
        slack: 0,
        isCritical: false,
        unscheduled: true,
      });
      continue;
    }

    const minEs = Math.min(...children.map((c) => c.ES));
    const maxEf = Math.max(...children.map((c) => c.EF));
    const minLs = Math.min(...children.map((c) => c.LS));
    const maxLf = Math.max(...children.map((c) => c.LF));
    const slack = minLs - minEs;
    const startDates = children.map((c) => c.startDate).filter((d): d is string => Boolean(d)).map((d) => new Date(d).getTime());
    const dueDates = children.map((c) => c.dueDate).filter((d): d is string => Boolean(d)).map((d) => new Date(d).getTime());

    scheduledResultMap.set(p.id, {
      id: p.id,
      title: p.title,
      status: p.status,
      priority: p.priority,
      parentId: p.parentId ?? null,
      isParent: true,
      milestoneId: p.milestoneId ?? null,
      assignee: p.assignee ?? null,
      durationDays: Math.max(1, maxEf - minEs),
      startDate: startDates.length > 0 ? new Date(Math.min(...startDates)).toISOString() : null,
      dueDate: dueDates.length > 0 ? new Date(Math.max(...dueDates)).toISOString() : null,
      ES: minEs,
      EF: maxEf,
      LS: minLs,
      LF: maxLf,
      slack,
      isCritical: children.some((c) => c.isCritical) && slack === 0,
      unscheduled: false,
    });
  }

  // Giữ thứ tự tasks ban đầu
  const orderedTasks = tasks
    .map((t) => scheduledResultMap.get(t.id))
    .filter((t): t is ScheduledTaskResult => Boolean(t));

  // Đường găng theo thứ tự ES tăng dần (chỉ tính leaf tasks để không tính trùng task cha)
  const criticalPath = orderedTasks
    .filter((t) => !t.isParent && !t.unscheduled && t.isCritical)
    .sort((a, b) => a.ES - b.ES || a.EF - b.EF)
    .map((t) => ({
      id: t.id,
      title: t.title,
      ES: t.ES,
      EF: t.EF,
      durationDays: t.durationDays,
    }));

  const reasons: string[] = [];
  if (tasks.length === 0) {
    reasons.push('Dự án chưa có công việc nào.');
  } else if (leafTasks.length > 0) {
    if (missingStartCount > 0) {
      reasons.push(`${missingStartCount}/${leafTasks.length} công việc chưa có ngày bắt đầu.`);
    }
    if (missingDueCount > 0) {
      reasons.push(`${missingDueCount}/${leafTasks.length} công việc chưa có hạn chót.`);
    }
    if (missingEstCount > 0) {
      reasons.push(`${missingEstCount}/${leafTasks.length} công việc chưa có giờ ước lượng.`);
    }
    if (inferredCount > 0) {
      reasons.push(`${inferredCount}/${leafTasks.length} công việc đang dùng ngày suy ra (từ ngày tạo hoặc giờ ước lượng).`);
    }
    if (unscheduledLeafIds.size > 0) {
      reasons.push(`${unscheduledLeafIds.size}/${leafTasks.length} công việc chưa đủ dữ liệu lịch trình (unscheduled).`);
    }
  }

  const insufficientData = tasks.length === 0 || scheduledLeafIds.size === 0;

  return {
    tasks: orderedTasks,
    projectDurationDays: Number.isFinite(projectDurationDays) ? Math.max(0, projectDurationDays) : 0,
    criticalPath,
    criticalTaskIds: criticalPath.map((t) => t.id),
    dependencies: validEdges,
    warnings,
    insufficientData,
    reasons,
    hasCycle,
    cycleTaskIds,
    baselineStartDate,
  };
}
