import { Response } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { canManageProjectOrProjectManager } from '../utils/projectAccess';
import { computeCriticalPath } from '../services/schedulingService';
import { DEFAULT_EVM_HOURLY_RATE } from '../services/evmService';
import {
  excludePersonalProjectWhere,
  excludePersonalTaskWhere,
  isPersonalProject,
} from '../utils/personalProject';
import {
  generateContentWithFallback,
  getCurrentAiMeta,
  markAiFallback,
} from '../services/geminiService';
import {
  buildFallbackNarrative,
  buildProjectReportAiPrompt,
  buildProjectReportData,
  computeReportDataHash,
  ProjectReportData,
  ReportPeriod,
} from '../services/projectReportService';

const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;
const reportNarrativeCache = new Map<
  string,
  { narrative: string; source: 'gemini' | 'fallback'; model?: string; expiresAt: number }
>();

async function getEvmHourlyRateFromSettings(): Promise<number> {
  try {
    const setting = await prisma.systemSetting.findFirst({
      where: { key: { in: ['EVM_HOURLY_RATE', 'HOURLY_RATE'] } },
    });
    if (setting?.value) {
      const parsed = Number(setting.value);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Fallback an toàn về giá trị mặc định
  }
  return DEFAULT_EVM_HOURLY_RATE;
}

async function loadProjectReportContext(
  projectId: string,
  period: ReportPeriod
): Promise<{
  data: ProjectReportData;
  tasksForSheet: Array<{
    title: string;
    status: string;
    priority: string;
    assigneeName: string;
    startDate: Date | null;
    dueDate: Date | null;
    estimatedHours: number | null;
    actualHours: number | null;
  }>;
} | null> {
  const [project, tasks, dependencies, workLogs, pendingApprovals, hourlyRate] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId, AND: [excludePersonalProjectWhere] },
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        startDate: true,
        endDate: true,
        members: {
          select: {
            userId: true,
            role: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    }),
    prisma.task.findMany({
      where: { projectId },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        startDate: true,
        dueDate: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        estimatedHours: true,
        actualHours: true,
        assigneeId: true,
        reviewerId: true,
        parentId: true,
        isParent: true,
        assignee: { select: { id: true, name: true } },
        checklists: { select: { isCompleted: true } },
        dependencies: {
          select: {
            type: true,
            dependsOnTask: { select: { id: true, status: true } },
          },
        },
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.taskDependency.findMany({
      where: {
        task: { projectId },
        dependsOnTask: { projectId },
      },
      select: { id: true, taskId: true, dependsOnTaskId: true, type: true },
    }),
    prisma.workLog.findMany({
      where: { task: { projectId } },
      select: { taskId: true, userId: true, hours: true, loggedDate: true },
    }),
    prisma.approvalRequest.findMany({
      where: {
        status: 'PENDING',
        task: { projectId },
      },
      select: {
        id: true,
        title: true,
        type: true,
        priority: true,
        createdAt: true,
        requester: { select: { name: true } },
        task: { select: { title: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    getEvmHourlyRateFromSettings(),
  ]);

  if (!project) return null;

  const taskIds = tasks.map((t) => t.id);
  const memberIds = project.members.map((m) => m.userId);
  const assigneeIds = Array.from(
    new Set([
      ...memberIds,
      ...tasks.map((t) => t.assigneeId).filter((id): id is string => Boolean(id)),
    ])
  );

  // Truy vấn theo lô để tránh N+1
  const [extendApprovals, openGlobalTasks] = await Promise.all([
    taskIds.length > 0
      ? prisma.approvalRequest.groupBy({
          by: ['taskId'],
          where: { taskId: { in: taskIds }, type: 'EXTEND_DEADLINE' },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    assigneeIds.length > 0
      ? prisma.task.findMany({
          where: {
            assigneeId: { in: assigneeIds },
            status: { not: 'DONE' },
            ...excludePersonalTaskWhere,
          },
          select: { assigneeId: true, estimatedHours: true, actualHours: true },
        })
      : Promise.resolve([]),
  ]);

  const extendCountMap = new Map<string, number>();
  for (const row of extendApprovals) {
    if (row.taskId) extendCountMap.set(row.taskId, row._count._all);
  }

  const globalLoadMap = new Map<string, { openCount: number; remainingHours: number }>();
  for (const ot of openGlobalTasks) {
    if (!ot.assigneeId) continue;
    const cur = globalLoadMap.get(ot.assigneeId) || { openCount: 0, remainingHours: 0 };
    cur.openCount += 1;
    cur.remainingHours += Math.max(0, (ot.estimatedHours ?? 0) - (ot.actualHours ?? 0));
    globalLoadMap.set(ot.assigneeId, cur);
  }

  const cpm = computeCriticalPath(tasks, dependencies, project.startDate);
  const criticalSet = new Set(cpm.criticalTaskIds);

  const memberMap = new Map<
    string,
    {
      userId: string;
      name: string;
      email?: string | null;
      role?: string;
      globalOpenTasksCount?: number;
      globalRemainingHours?: number;
    }
  >();

  for (const m of project.members) {
    const load = globalLoadMap.get(m.userId);
    memberMap.set(m.userId, {
      userId: m.userId,
      name: m.user?.name || 'Thành viên',
      email: m.user?.email || null,
      role: m.role,
      globalOpenTasksCount: load?.openCount ?? 0,
      globalRemainingHours: load?.remainingHours ?? 0,
    });
  }

  // Bổ sung người được giao việc nếu chưa nằm trong bảng ProjectMember
  for (const t of tasks) {
    if (t.assigneeId && t.assignee && !memberMap.has(t.assigneeId)) {
      const load = globalLoadMap.get(t.assigneeId);
      memberMap.set(t.assigneeId, {
        userId: t.assigneeId,
        name: t.assignee.name,
        role: 'MEMBER',
        globalOpenTasksCount: load?.openCount ?? 0,
        globalRemainingHours: load?.remainingHours ?? 0,
      });
    }
  }

  const data = buildProjectReportData({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      status: project.status,
      startDate: project.startDate,
      endDate: project.endDate,
    },
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      startDate: t.startDate,
      dueDate: t.dueDate,
      completedAt: t.completedAt,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      estimatedHours: t.estimatedHours,
      actualHours: t.actualHours,
      assigneeId: t.assigneeId,
      assigneeName: t.assignee?.name ?? null,
      reviewerId: t.reviewerId,
      isParent: t.isParent,
      checklistTotal: t.checklists.length,
      checklistCompleted: t.checklists.filter((c) => c.isCompleted).length,
      extendDeadlineCount: extendCountMap.get(t.id) ?? 0,
      unfinishedPredecessorsCount: t.dependencies.filter(
        (d) => d.type !== 'RELATES_TO' && d.dependsOnTask.status !== 'DONE'
      ).length,
      isCriticalPath: criticalSet.has(t.id),
    })),
    workLogs,
    members: Array.from(memberMap.values()),
    pendingApprovals: pendingApprovals.map((a) => ({
      id: a.id,
      title: a.title,
      type: a.type,
      priority: a.priority,
      requesterName: a.requester?.name ?? null,
      taskTitle: a.task?.title ?? null,
      createdAt: a.createdAt,
    })),
    period,
    referenceDate: new Date(),
    hourlyRate,
  });

  return {
    data,
    tasksForSheet: tasks.map((t) => ({
      title: t.title,
      status: t.status,
      priority: t.priority,
      assigneeName: t.assignee?.name || 'Chưa phân công',
      startDate: t.startDate,
      dueDate: t.dueDate,
      estimatedHours: t.estimatedHours,
      actualHours: t.actualHours,
    })),
  };
}

/**
 * POST /api/ai/project-report
 * Tạo báo cáo dự án tự động bằng AI (kèm Smart Fallback theo quy tắc).
 */
export const generateAiProjectReport = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { projectId, period } = req.body as { projectId: string; period: ReportPeriod };

    const existingProject = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true },
    });
    if (!existingProject || isPersonalProject(existingProject)) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const canManage = await canManageProjectOrProjectManager(user, projectId);
    if (!canManage) {
      res.status(403).json({
        success: false,
        message: 'Chỉ quản trị viên hoặc quản lý dự án mới có quyền tạo báo cáo AI.',
      });
      return;
    }

    const context = await loadProjectReportContext(projectId, period);
    if (!context) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const { data } = context;
    const dataHash = computeReportDataHash(data);
    const cached = reportNarrativeCache.get(dataHash);
    let narrative: string;
    let meta = getCurrentAiMeta();

    if (cached && cached.expiresAt > Date.now() && cached.source === 'gemini') {
      narrative = cached.narrative;
      meta = { source: 'gemini', ...(cached.model ? { model: cached.model } : {}) };
    } else {
      try {
        const prompt = buildProjectReportAiPrompt(data);
        const aiResult = await generateContentWithFallback(prompt, {
          useCache: true,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1400,
          },
        });
        narrative = aiResult.text;
        meta = getCurrentAiMeta();
        if (meta.source === 'gemini') {
          reportNarrativeCache.set(dataHash, {
            narrative,
            source: 'gemini',
            model: meta.model,
            expiresAt: Date.now() + REPORT_CACHE_TTL_MS,
          });
        }
      } catch {
        markAiFallback();
        meta = { source: 'fallback' };
        narrative = buildFallbackNarrative(data);
      }
    }

    const generatedAt = new Date().toISOString();
    res.status(200).json({
      success: true,
      data: {
        data,
        narrative,
        meta,
        generatedAt,
      },
      meta,
    });
  } catch (error: any) {
    console.error('[AI][generateAiProjectReport] Lỗi:', error?.message || error);
    res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi tạo báo cáo dự án tự động.',
    });
  }
};

function formatDateCell(val?: string | Date | null): string {
  if (!val) return '-';
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('vi-VN');
}

function styleHeaderRow(row: ExcelJS.Row, fillArgb = 'FF1E3A8A'): void {
  row.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 24;
}

/**
 * GET /api/reports/projects/:projectId/ai-report-excel?period=week|month
 * Xuất Excel 4 sheet: Tóm tắt, Rủi ro, Nhân sự, Công việc (không gọi Gemini).
 */
export const exportAiProjectReportExcel = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const projectId = req.params.projectId || req.params.id;
    const period = (req.query.period === 'month' ? 'month' : 'week') as ReportPeriod;

    const existingProject = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true },
    });
    if (!existingProject || isPersonalProject(existingProject)) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const canManage = await canManageProjectOrProjectManager(user, projectId);
    if (!canManage) {
      res.status(403).json({
        success: false,
        message: 'Chỉ quản trị viên hoặc quản lý dự án mới có quyền xuất báo cáo Excel.',
      });
      return;
    }

    const context = await loadProjectReportContext(projectId, period);
    if (!context) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const { data, tasksForSheet } = context;
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'TaskFlow AI';
    workbook.created = new Date();

    // 1. Sheet Tóm tắt
    const summarySheet = workbook.addWorksheet('Tóm tắt');
    summarySheet.columns = [
      { header: 'Hạng mục', key: 'metric', width: 36 },
      { header: 'Giá trị', key: 'value', width: 42 },
      { header: 'Ghi chú', key: 'note', width: 46 },
    ];
    styleHeaderRow(summarySheet.getRow(1));

    const summaryRows = [
      { metric: 'Tên dự án', value: data.project.name, note: `Trạng thái: ${data.project.status}` },
      {
        metric: 'Kỳ báo cáo',
        value: data.periodLabel,
        note: `${formatDateCell(data.periodStart)} - ${formatDateCell(data.periodEnd)}`,
      },
      { metric: 'Tổng số công việc', value: data.progress.totalTasks, note: 'Tính trên công việc thực thi' },
      { metric: 'Hoàn thành trong kỳ', value: data.progress.completedInPeriod, note: '' },
      {
        metric: 'Tỷ lệ hoàn thành toàn dự án',
        value: `${data.progress.completionRate}%`,
        note: `${data.progress.completedTotal}/${data.progress.totalTasks} công việc`,
      },
      { metric: 'Đang thực hiện / Review', value: data.progress.inProgress, note: '' },
      { metric: 'Công việc quá hạn', value: data.progress.overdue, note: '' },
      {
        metric: 'Chỉ số EVM - SPI / CPI',
        value: `SPI: ${data.evm.SPI ?? 'Chưa đủ dữ liệu'} | CPI: ${data.evm.CPI ?? 'Chưa đủ dữ liệu'}`,
        note: `Trạng thái EVM: ${data.evm.statusSummary}`,
      },
      {
        metric: 'Ngân sách ước tính (BAC) / EAC',
        value: `${Math.round(data.evm.BAC).toLocaleString('vi-VN')} đ`,
        note: data.evm.EAC !== null ? `EAC: ${Math.round(data.evm.EAC).toLocaleString('vi-VN')} đ` : 'EAC: Chưa đủ dữ liệu',
      },
      {
        metric: 'Burndown',
        value: `${data.burndown.currentRemainingHours}h còn lại / ${data.burndown.totalEstimatedHours}h`,
        note: data.burndown.statusText,
      },
      {
        metric: 'Đơn phê duyệt đang chờ',
        value: data.pendingApprovals.count,
        note: 'Cần quản lý xem xét',
      },
      {
        metric: 'Hạn chót trong 7 ngày tới',
        value: data.upcomingDeadlines.count,
        note: 'Công việc sắp đến hạn',
      },
    ];
    for (const r of summaryRows) {
      summarySheet.addRow(r);
    }

    // 2. Sheet Rủi ro
    const riskSheet = workbook.addWorksheet('Rủi ro');
    riskSheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Công việc', key: 'title', width: 38 },
      { header: 'Trạng thái', key: 'status', width: 16 },
      { header: 'Ưu tiên', key: 'priority', width: 14 },
      { header: 'Phụ trách', key: 'assignee', width: 24 },
      { header: 'Hạn chót', key: 'dueDate', width: 16 },
      { header: 'Điểm rủi ro', key: 'score', width: 14 },
      { header: 'Mức độ', key: 'level', width: 14 },
      { header: 'Yếu tố rủi ro chính', key: 'reason', width: 48 },
    ];
    styleHeaderRow(riskSheet.getRow(1), 'FF991B1B');
    data.topRisks.forEach((r, idx) => {
      riskSheet.addRow({
        stt: idx + 1,
        title: r.title,
        status: r.status,
        priority: r.priority,
        assignee: r.assigneeName,
        dueDate: formatDateCell(r.dueDate),
        score: r.score,
        level: r.level,
        reason: r.factors.map((f) => f.detail).join(' | ') || 'Đang theo dõi',
      });
    });

    // 3. Sheet Nhân sự
    const staffSheet = workbook.addWorksheet('Nhân sự');
    staffSheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Họ và tên', key: 'name', width: 28 },
      { header: 'Vai trò dự án', key: 'role', width: 18 },
      { header: 'Giờ log trong kỳ', key: 'hours', width: 18 },
      { header: 'Task đang mở', key: 'openTasks', width: 16 },
      { header: 'Giờ ước lượng còn lại', key: 'remainingHours', width: 22 },
      { header: 'Cảnh báo quá tải', key: 'overload', width: 18 },
      { header: 'Lý do', key: 'reason', width: 38 },
    ];
    styleHeaderRow(staffSheet.getRow(1), 'FF0F766E');
    data.memberWorkloads.forEach((m, idx) => {
      staffSheet.addRow({
        stt: idx + 1,
        name: m.name,
        role: m.role,
        hours: m.hoursLoggedInPeriod,
        openTasks: m.openTasksCount,
        remainingHours: m.remainingHours,
        overload: m.isOverloaded ? 'Quá tải' : 'Bình thường',
        reason: m.overloadReason || '-',
      });
    });

    // 4. Sheet Công việc
    const taskSheet = workbook.addWorksheet('Công việc');
    taskSheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Tên công việc', key: 'title', width: 42 },
      { header: 'Trạng thái', key: 'status', width: 16 },
      { header: 'Ưu tiên', key: 'priority', width: 14 },
      { header: 'Phụ trách', key: 'assignee', width: 24 },
      { header: 'Ngày bắt đầu', key: 'startDate', width: 16 },
      { header: 'Hạn chót', key: 'dueDate', width: 16 },
      { header: 'Giờ ước lượng', key: 'estimatedHours', width: 16 },
      { header: 'Giờ thực tế', key: 'actualHours', width: 16 },
    ];
    styleHeaderRow(taskSheet.getRow(1), 'FF3730A3');
    tasksForSheet.forEach((t, idx) => {
      taskSheet.addRow({
        stt: idx + 1,
        title: t.title,
        status: t.status,
        priority: t.priority,
        assignee: t.assigneeName,
        startDate: formatDateCell(t.startDate),
        dueDate: formatDateCell(t.dueDate),
        estimatedHours: t.estimatedHours ?? 0,
        actualHours: t.actualHours ?? 0,
      });
    });

    const safeProjName = data.project.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'DuAn';
    const fileName = `BaoCao_AI_${safeProjName}_${period}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error: any) {
    console.error('[Report][exportAiProjectReportExcel] Lỗi:', error?.message || error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi xuất báo cáo Excel dự án.',
    });
  }
};
