import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { logActivity } from '../services/activityLogService';
import { createNotification, sendRealtimeNotification } from '../services/notificationService';
import { generateKpiStructuredFeedback } from '../services/geminiService';
import {
  calculateKpiForUser,
  determineKpiRank,
  parseKpiDetails,
} from '../services/kpiEngine';
import {
  ENTERPRISE_NORMS,
  categorizeTaskHours,
  computeEnterprisePayroll,
  computePayroll3PWhatIf,
  resolveKpiPerformanceMultipliers,
  sumCategorizedTaskHours,
  KpiPerformanceMultipliers,
} from '../services/payrollEngine';
import { excludePersonalTaskWhere } from '../utils/personalProject';

async function loadKpiPerformanceMultipliers(): Promise<KpiPerformanceMultipliers> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: 'KPI_PERFORMANCE_MULTIPLIERS' },
  });
  return resolveKpiPerformanceMultipliers(setting?.value ?? null);
}

function managerCanAccessUser(
  manager: { id: string; departmentId?: string | null },
  target: { id: string; departmentId?: string | null }
): boolean {
  return (
    manager.id === target.id ||
    Boolean(manager.departmentId && manager.departmentId === target.departmentId)
  );
}

export { parseKpiDetails, determineKpiRank, ENTERPRISE_NORMS, categorizeTaskHours, computeEnterprisePayroll };

export type KpiAiFeedback = {
  strengths: string;
  weaknesses: string;
  actionPlan: string;
  updatedAt?: string;
  updatedBy?: string;
  updatedById?: string;
};

export function extractAiFeedback(rawDetails: unknown): KpiAiFeedback | null {
  const details = parseKpiDetails(rawDetails);
  const fb = details.aiFeedback;
  if (!fb || typeof fb !== 'object' || Array.isArray(fb)) return null;

  const strengths = typeof fb.strengths === 'string' ? fb.strengths.trim() : '';
  const weaknesses = typeof fb.weaknesses === 'string' ? fb.weaknesses.trim() : '';
  const actionPlan = typeof fb.actionPlan === 'string' ? fb.actionPlan.trim() : '';

  if (!strengths && !weaknesses && !actionPlan) return null;

  return {
    strengths,
    weaknesses,
    actionPlan,
    ...(typeof fb.updatedAt === 'string' ? { updatedAt: fb.updatedAt } : {}),
    ...(typeof fb.updatedBy === 'string' ? { updatedBy: fb.updatedBy } : {}),
    ...(typeof fb.updatedById === 'string' ? { updatedById: fb.updatedById } : {}),
  };
}

function sanitizeDetailsForViewer(
  rawDetails: unknown,
  targetUserId: string,
  viewer?: { id: string; role: string }
): any {
  if (rawDetails == null) return rawDetails;
  const details = parseKpiDetails(rawDetails);
  if (viewer?.role === 'EMPLOYEE' && viewer.id !== targetUserId && 'aiFeedback' in details) {
    const { aiFeedback: _removed, ...rest } = details;
    return rest;
  }
  return rawDetails;
}

/**
 * 0. Lấy KPI cá nhân của user đang đăng nhập
 * - Lịch sử các kỳ KPI
 * - Các task đã hoàn thành tháng này
 * - So sánh với trung bình team
 */
export const getMyKpi = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Chưa xác thực.' });
      return;
    }

    const { period } = req.query;
    const currentPeriod =
      typeof period === 'string'
        ? period
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    // Lấy thông tin user
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        role: true,
        departmentId: true,
        department: { select: { id: true, name: true } },
      },
    });

    if (!user) {
      res.status(404).json({ success: false, message: 'Người dùng không tồn tại.' });
      return;
    }

    // KPI record kỳ hiện tại
    const currentKpi = await prisma.kpiLog.findUnique({
      where: { userId_period: { userId, period: currentPeriod } },
    });

    // Lịch sử KPI 6 tháng gần nhất
    const kpiHistory = await prisma.kpiLog.findMany({
      where: { userId },
      orderBy: { period: 'desc' },
      take: 12,
    });

    // Trung bình team (cùng phòng ban nếu có)
    const scopedUsers = await getScopedUsers({
      id: user.id,
      role: user.role,
      departmentId: user.departmentId,
    });
    const teamKpiLogs = await prisma.kpiLog.findMany({
      where: {
        period: currentPeriod,
        userId: { in: scopedUsers.map((scopedUser) => scopedUser.id) },
      },
    });

    const teamAvg =
      teamKpiLogs.length > 0
        ? Math.round(
            (teamKpiLogs.reduce((acc, k) => acc + k.totalScore, 0) / teamKpiLogs.length) * 10
          ) / 10
        : 0;

    // Vị trí xếp hạng trong team
    const myRankInTeam =
      teamKpiLogs.filter((k) => k.totalScore > (currentKpi?.totalScore || 0)).length + 1;

    // Tasks đang được giao
    const [yearStr, monthStr] = currentPeriod.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const startOfMonth = new Date(Date.UTC(year, month - 1, 1));
    const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const myTasks = await prisma.task.findMany({
      where: {
        assigneeId: userId,
        ...excludePersonalTaskWhere,
        updatedAt: { gte: startOfMonth, lte: endOfMonth },
      },
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });

    const myActiveTasks = await prisma.task.findMany({
      where: {
        assigneeId: userId,
        ...excludePersonalTaskWhere,
        status: { not: 'DONE' },
      },
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { dueDate: 'asc' },
      take: 10,
    });

    res.status(200).json({
      success: true,
      data: {
        user,
        currentPeriod,
        currentKpi,
        aiFeedback: extractAiFeedback(currentKpi?.details),
        kpiHistory,
        teamStats: {
          teamAvg,
          teamSize: teamKpiLogs.length,
          myRankInTeam,
        },
        myTasks: {
          thisMonth: myTasks,
          active: myActiveTasks,
        },
      },
    });
  } catch (error: any) {
    console.error('Lỗi getMyKpi:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy KPI cá nhân.',
      error: error.message,
    });
  }
};

/**
 * Phân tích chuỗi period (Tháng YYYY-MM, Quý YYYY-QX, Năm YYYY) thành mốc thời gian Date
 */
export function parsePeriodRange(rawPeriod?: unknown): { startDate: Date; endDate: Date; normalizedPeriod: string } {
  let period = '';
  if (typeof rawPeriod === 'string') {
    period = rawPeriod.trim();
  } else if (rawPeriod && typeof rawPeriod === 'object' && rawPeriod instanceof Date) {
    period = `${rawPeriod.getFullYear()}-${String(rawPeriod.getMonth() + 1).padStart(2, '0')}`;
  }

  if (!period) {
    const now = new Date();
    period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  // Format 1: YYYY-MM
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    const [yearStr, monthStr] = period.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    // Buffer timezone: Mở rộng biên ngày bắt đầu và kết thúc 24h để loại bỏ lệch múi giờ UTC vs Local Time
    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - 24 * 60 * 60 * 1000);
    const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999) + 24 * 60 * 60 * 1000);
    return { startDate, endDate, normalizedPeriod: period };
  }

  // Format 2: YYYY-QX
  if (/^\d{4}-Q[1-4]$/i.test(period)) {
    const [yearStr, qStr] = period.toUpperCase().split('-');
    const year = parseInt(yearStr, 10);
    const quarter = parseInt(qStr.replace('Q', ''), 10);
    const startMonth = (quarter - 1) * 3;
    const endMonth = startMonth + 3;
    const startDate = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0) - 24 * 60 * 60 * 1000);
    const endDate = new Date(Date.UTC(year, endMonth, 0, 23, 59, 59, 999) + 24 * 60 * 60 * 1000);
    return { startDate, endDate, normalizedPeriod: `${year}-${qStr}` };
  }

  // Format 3: YYYY
  if (/^\d{4}$/.test(period)) {
    const year = parseInt(period, 10);
    const startDate = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0) - 24 * 60 * 60 * 1000);
    const endDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999) + 24 * 60 * 60 * 1000);
    return { startDate, endDate, normalizedPeriod: period };
  }

  // Fallback to current month
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const normalizedPeriod = `${year}-${String(month).padStart(2, '0')}`;
  const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - 24 * 60 * 60 * 1000);
  const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999) + 24 * 60 * 60 * 1000);
  return { startDate, endDate, normalizedPeriod };
}

/**
 * Lấy danh sách nhân sự trong phạm vi tính điểm KPI:
 * - Khi người dùng chọn "Toàn Bộ Phòng Ban" (hoặc không truyền departmentId), hệ thống PHẢI
 *   trả về toàn bộ nhân sự có trong công ty và bảng xếp hạng Top 3 chung toàn công ty,
 *   không lọc cứng theo phòng ban riêng của user.
 * - Đảm bảo các nhân sự "Chưa phân bổ" phòng ban (nếu có dữ liệu KPI) vẫn xuất hiện đầy đủ
 *   trong bảng điểm và danh sách Top 3, giúp tài khoản EMPLOYEE nhìn thấy đủ số lượng như tài khoản ADMIN.
 */
export async function getScopedUsers(
  currentUser: { id: string; role: string; departmentId?: string | null },
  departmentFilter?: string
) {
  let userWhere: any = { isActive: true };

  // RBAC: EMPLOYEE chỉ xem dữ liệu của chính mình; MANAGER xem toàn bộ thành viên cùng phòng ban (bao gồm cả chính mình)
  if (currentUser.role === 'EMPLOYEE') {
    userWhere.id = currentUser.id;
  } else if (currentUser.role === 'MANAGER') {
    let deptId = currentUser.departmentId;
    if (!deptId) {
      const dbUser = await prisma.user.findUnique({
        where: { id: currentUser.id },
        select: { departmentId: true },
      });
      deptId = dbUser?.departmentId ?? null;
    }
    if (deptId) {
      userWhere.OR = [{ departmentId: deptId }, { id: currentUser.id }];
    } else {
      userWhere.id = currentUser.id;
    }
  } else if (
    departmentFilter &&
    departmentFilter !== 'ALL' &&
    departmentFilter !== 'all' &&
    departmentFilter.trim() !== ''
  ) {
    if (departmentFilter === 'UNASSIGNED' || departmentFilter === 'NONE') {
      userWhere.departmentId = null;
    } else {
      userWhere.departmentId = departmentFilter;
    }
  }

  const users = await prisma.user.findMany({
    where: userWhere,
    include: { department: true },
    orderBy: { name: 'asc' },
  });

  return users;
}

/**
 * Hàm tính toán và lưu trực tiếp kết quả đánh giá KPI vào cơ sở dữ liệu Prisma (KpiLog)
 * Công thức chuẩn: Hoàn thành task (40%) + Đúng hạn (40%) + Điểm thưởng Manager (20%)
 */
export async function computeAndPersistKpiForUsers(
  users: Array<{ id: string; name: string; avatar?: string | null; email: string; role: string; departmentId?: string | null; department?: { id: string; name: string } | null }>,
  period: string,
  startDate: Date,
  endDate: Date,
  viewer?: { id: string; role: string }
) {
  const userIds = users.map((u) => u.id);
  if (userIds.length === 0) return [];

  // Lấy toàn bộ tasks của nhân viên trong kỳ được tính:
  // - completedAt trong kỳ (hoặc updatedAt cho task DONE)
  // - dueDate hoặc createdAt trong kỳ
  // - Task đang active (TODO, IN_PROGRESS, REVIEW) được giao trước hoặc trong kỳ
  const tasksInPeriod = await prisma.task.findMany({
    where: {
      assigneeId: { in: userIds },
      ...excludePersonalTaskWhere,
      OR: [
        { completedAt: { gte: startDate, lte: endDate } },
        { updatedAt: { gte: startDate, lte: endDate } },
        { dueDate: { gte: startDate, lte: endDate } },
        { createdAt: { gte: startDate, lte: endDate } },
        {
          status: { not: 'DONE' },
          createdAt: { lte: endDate },
        },
      ],
    },
  });

  const tasksByUser = new Map<string, typeof tasksInPeriod>();
  for (const task of tasksInPeriod) {
    if (!task.assigneeId) continue;
    const list = tasksByUser.get(task.assigneeId) ?? [];
    list.push(task);
    tasksByUser.set(task.assigneeId, list);
  }

  // Lấy các bản ghi KPI cũ để bảo tồn điểm thưởng Manager nếu có
  const existingKpis = await prisma.kpiLog.findMany({
    where: {
      userId: { in: userIds },
      period,
    },
  });
  const existingKpiMap = new Map<string, (typeof existingKpis)[0]>();
  for (const kpi of existingKpis) {
    existingKpiMap.set(kpi.userId, kpi);
  }

  const results = await Promise.all(
    users.map(async (user) => {
      const userTasks = tasksByUser.get(user.id) ?? [];
      const existingKpi = existingKpiMap.get(user.id);
      const existingDetails = parseKpiDetails(existingKpi?.details);

      const calc = calculateKpiForUser({
        tasks: userTasks,
        existingDetails,
      });

      const {
        totalTasksCount,
        completedTasksCount,
        onTimeTasksCount,
        hasTasks,
        completionRate,
        taskCompletionScore,
        onTimeRate,
        onTimeScore,
        bonusScore,
        totalScore,
        rank,
      } = calc;

      const savedKpi = await prisma.kpiLog.upsert({
        where: {
          userId_period: {
            userId: user.id,
            period,
          },
        },
        update: {
          tasksCompleted: completedTasksCount,
          tasksOnTime: onTimeTasksCount,
          totalScore,
          rank,
          details: {
            ...existingDetails,
            completedTasksCount,
            totalTasksCount,
            completionRate,
            onTimeTasksCount,
            onTimeRate,
            taskCompletionScore,
            onTimeScore,
            bonusScore,
            hasTasks,
            statusNote: hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
            taskIds: userTasks.map((t) => t.id),
          },
        },
        create: {
          userId: user.id,
          period,
          tasksCompleted: completedTasksCount,
          tasksOnTime: onTimeTasksCount,
          totalScore,
          rank,
          details: {
            completedTasksCount,
            totalTasksCount,
            completionRate,
            onTimeTasksCount,
            onTimeRate,
            taskCompletionScore,
            onTimeScore,
            bonusScore,
            hasTasks,
            statusNote: hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
            taskIds: userTasks.map((t) => t.id),
          },
        },
      });

      return {
        id: savedKpi.id,
        departmentId: user.departmentId || user.department?.id || null,
        aiFeedback:
          viewer?.role === 'EMPLOYEE' && viewer.id !== user.id
            ? null
            : extractAiFeedback(savedKpi.details),
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        userEmail: user.email,
        departmentName: user.department?.name || 'Chưa phân bổ',
        role: user.role,
        hasTasks,
        statusNote: hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
        completedTasksCount,
        totalTasksCount,
        completionRate,
        onTimeTasksCount,
        onTimeRate,
        taskCompletionScore,
        onTimeScore,
        bonusScore,
        totalScore,
        rank,
        period,
        // Compatibility
        name: user.name,
        avatar: user.avatar,
        department: user.department?.name || 'Chưa phân bổ',
        tasksCompleted: completedTasksCount,
        tasksOnTime: onTimeTasksCount,
        kpiScore: totalScore,
        qualityScore: onTimeRate,
        scoreBreakdown: {
          taskCompletion: taskCompletionScore,
          onTime: onTimeScore,
          bonus: bonusScore,
        },
      };
    })
  );

  results.sort((a, b) => b.totalScore - a.totalScore);
  return results;
}

/**
 * 1. Tính toán KPI cho toàn bộ nhân sự theo công thức chuẩn:
 * Hoàn thành task (40%) + Đúng hạn (40%) + Điểm thưởng Manager (20%).
 * Cập nhật trực tiếp vào bảng KpiLog (KpiRecord) trong DB và trả về cấu trúc chuẩn.
 */
export const calculateKPI = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const adminId = req.user?.id;
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(req.body?.period);
    const period = normalizedPeriod;
    const departmentFilter = typeof req.body?.departmentId === 'string' ? req.body.departmentId : undefined;

    const users = await getScopedUsers(req.user, departmentFilter);
    const calculatedResults = await computeAndPersistKpiForUsers(users, period, startDate, endDate, req.user);

    if (adminId) {
      await logActivity({
        userId: adminId,
        action: 'KPI_CALCULATED',
        entityType: 'KPI',
        entityId: period,
        description: `Thực hiện tính toán và cập nhật KPI cho ${users.length} nhân sự kỳ ${period}`,
        metadata: { period, userCount: users.length, departmentId: req.body?.departmentId },
      });
    }

    // Gửi thông báo real-time qua Socket.io tới các nhân viên được cập nhật điểm KPI
    const io = req.app.get('io');
    const kpiNotifTitle =
      req.user.role === 'ADMIN'
        ? 'Quản trị viên đã tính lại điểm KPI'
        : 'Quản lý đã tính lại điểm KPI';
    for (const r of calculatedResults) {
      try {
        const notif = await createNotification({
          userId: r.userId,
          type: 'KPI_GENERATED',
          title: kpiNotifTitle,
          message: `Điểm KPI kỳ ${period} của bạn đã được cập nhật: ${r.totalScore} điểm (Hạng ${r.rank}).`,
        });
        sendRealtimeNotification(io, r.userId, notif);
      } catch (err) {
        console.warn(`[Socket] Không thể gửi thông báo KPI tới user ${r.userId}:`, err);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Đã tính toán lại điểm KPI toàn diện cho đội ngũ',
      totalUsers: calculatedResults.length,
      data: calculatedResults,
    });
  } catch (error: any) {
    console.error('Lỗi calculateKPI:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tính KPI.',
      error: error.message,
    });
  }
};

/**
 * 2. Lấy Dashboard KPI tổng quan, Top Performers, dữ liệu biểu đồ xu hướng
 */
export const getKpiDashboard = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    const { period } = req.query;

    const currentPeriod =
      typeof period === 'string'
        ? period
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    const scopedUsers = await getScopedUsers(user!);
    const scopedUserIds = scopedUsers.map((u) => u.id);

    const kpiLogs = await prisma.kpiLog.findMany({
      where: { period: currentPeriod, userId: { in: scopedUserIds } },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
            department: { select: { name: true } },
          },
        },
      },
      orderBy: { totalScore: 'desc' },
    });

    const totalEvaluated = kpiLogs.length;
    const avgScore =
      totalEvaluated > 0
        ? Math.round(
            (kpiLogs.reduce((acc, curr) => acc + curr.totalScore, 0) / totalEvaluated) * 10
          ) / 10
        : 0;

    const rankDistribution = {
      A: kpiLogs.filter((k) => k.rank.startsWith('A')).length,
      B: kpiLogs.filter((k) => k.rank.startsWith('B')).length,
      C: kpiLogs.filter((k) => k.rank.startsWith('C')).length,
      D: kpiLogs.filter((k) => k.rank.startsWith('D')).length,
    };

    const topPerformers = kpiLogs.slice(0, 5).map((item) => ({
      ...item,
      details: sanitizeDetailsForViewer(item.details, item.userId, user),
    }));

    // Xu hướng 6 tháng gần nhất
    const trendLogs = await prisma.kpiLog.findMany({
      where: { userId: { in: scopedUserIds } },
      take: 100,
      orderBy: { period: 'desc' },
      select: { period: true, totalScore: true },
    });

    const monthlyTrends: Record<string, { total: number; count: number }> = {};
    for (const log of trendLogs) {
      if (!monthlyTrends[log.period]) {
        monthlyTrends[log.period] = { total: 0, count: 0 };
      }
      monthlyTrends[log.period].total += log.totalScore;
      monthlyTrends[log.period].count += 1;
    }

    const trendData = Object.keys(monthlyTrends)
      .sort()
      .slice(-6)
      .map((p) => ({
        period: p,
        averageScore: Math.round((monthlyTrends[p].total / monthlyTrends[p].count) * 10) / 10,
      }));

    res.status(200).json({
      success: true,
      data: {
        period: currentPeriod,
        summary: {
          totalEvaluated,
          averageScore: avgScore,
          rankDistribution,
        },
        topPerformers,
        trends: trendData,
      },
    });
  } catch (error: any) {
    console.error('Lỗi getKpiDashboard:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy dữ liệu KPI Dashboard.',
      error: error.message,
    });
  }
};

/**
 * Lấy danh sách điểm KPI chi tiết toàn bộ nhân sự theo kỳ và phòng ban.
 * Luôn đảm bảo trả về 100% nhân sự trong DB (nếu chưa có bản ghi thì tự động tính toán và lưu DB ngay lập tức).
 */
export const getKpiList = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(req.query.period);
    const period = normalizedPeriod;
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;

    // Phân quyền chặt chẽ:
    // - EMPLOYEE: bắt buộc ép điều kiện truy vấn Prisma where.userId = req.user.id (tuyệt đối không lộ điểm người khác)
    // - ADMIN / MANAGER: giữ nguyên logic lấy danh sách KPI toàn công ty / phòng ban
    const isEmployee = user.role === 'EMPLOYEE';
    const users = isEmployee
      ? await prisma.user.findMany({
          where: { id: user.id, isActive: true },
          include: { department: true },
        })
      : await getScopedUsers(user, departmentId);
    const userIds = users.map((u) => u.id);

    // Lấy các bản ghi KpiLog đã tính toán trong DB
    const existingKpis = (isEmployee || userIds.length > 0)
      ? await prisma.kpiLog.findMany({
          where: isEmployee
            ? {
                userId: user.id,
                period,
              }
            : {
                userId: { in: userIds },
                period,
              },
        })
      : [];

    // Nếu DB chưa có bản ghi hoặc thiếu nhân viên: Tự động kích hoạt tính toán nhanh và lưu vào Prisma DB!
    if (existingKpis.length < users.length) {
      const calculatedResults = await computeAndPersistKpiForUsers(users, period, startDate, endDate, req.user);
      res.status(200).json({
        success: true,
        message: 'Lấy danh sách đánh giá KPI thành công',
        data: calculatedResults,
      });
      return;
    }

    // Đã có đầy đủ bản ghi trong DB:
    const existingKpiMap = new Map<string, (typeof existingKpis)[0]>();
    for (const kpi of existingKpis) {
      existingKpiMap.set(kpi.userId, kpi);
    }

    const data = users.map((u) => {
      const existing = existingKpiMap.get(u.id)!;
      const details = parseKpiDetails(existing.details);
      const completedTasksCount = existing.tasksCompleted ?? Number(details.completedTasksCount) ?? 0;
      const totalTasksCount = Number(details.totalTasksCount) || completedTasksCount;
      const completionRate = typeof details.completionRate === 'number'
        ? details.completionRate
        : totalTasksCount > 0
        ? Math.round((completedTasksCount / totalTasksCount) * 100 * 10) / 10
        : 0;
      const onTimeTasksCount = existing.tasksOnTime ?? Number(details.onTimeTasksCount) ?? 0;
      const onTimeRate = typeof details.onTimeRate === 'number'
        ? details.onTimeRate
        : completedTasksCount > 0
        ? Math.round((onTimeTasksCount / completedTasksCount) * 100 * 10) / 10
        : 0;
      const taskCompletionScore = typeof details.taskCompletionScore === 'number'
        ? details.taskCompletionScore
        : Math.round((completionRate / 100) * 40 * 10) / 10;
      const onTimeScore = typeof details.onTimeScore === 'number'
        ? details.onTimeScore
        : Math.round((onTimeRate / 100) * 40 * 10) / 10;
      const bonusScore = typeof details.bonusScore === 'number'
        ? details.bonusScore
        : typeof details.bonus === 'number'
        ? details.bonus
        : 0;
      const totalScore = existing.totalScore;
      const hasTasks = typeof details.hasTasks === 'boolean' ? details.hasTasks : totalTasksCount > 0;
      const statusNote = details.statusNote || (hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task');
      const rank = existing.rank && existing.rank.length === 1 ? existing.rank : determineKpiRank(totalScore);

      return {
        id: existing.id,
        departmentId: u.departmentId || u.department?.id || null,
        aiFeedback:
          user.role === 'EMPLOYEE' && u.id !== user.id
            ? null
            : extractAiFeedback(details),
        userId: u.id,
        userName: u.name,
        userAvatar: u.avatar,
        userEmail: u.email,
        departmentName: u.department?.name || 'Chưa phân bổ',
        role: u.role,
        hasTasks,
        statusNote,
        completedTasksCount,
        totalTasksCount,
        completionRate,
        onTimeTasksCount,
        onTimeRate,
        taskCompletionScore,
        onTimeScore,
        bonusScore,
        totalScore,
        rank,
        period,
        name: u.name,
        avatar: u.avatar,
        department: u.department?.name || 'Chưa phân bổ',
        tasksCompleted: completedTasksCount,
        tasksOnTime: onTimeTasksCount,
        kpiScore: totalScore,
        qualityScore: onTimeRate,
        scoreBreakdown: {
          taskCompletion: taskCompletionScore,
          onTime: onTimeScore,
          bonus: bonusScore,
        },
      };
    });

    data.sort((a, b) => b.totalScore - a.totalScore);

    res.status(200).json({
      success: true,
      message: 'Lấy danh sách đánh giá KPI thành công',
      data,
    });
  } catch (error: any) {
    console.error('Lỗi getKpiList:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh sách KPI.',
      error: error.message,
    });
  }
};

export const getKpiReport = getKpiList;

/**
 * Cập nhật điểm thưởng Manager cho một nhân sự trong kỳ cụ thể
 */
export const updateKpiBonus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { userId, period, bonusScore } = req.body;
    const targetUserId = req.params.userId || userId;
    if (!targetUserId) {
      res.status(400).json({ success: false, message: 'Thiếu userId cần cập nhật.' });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(period);
    const parsedBonus = Math.max(0, Math.min(20, Math.round(Number(bonusScore) * 10) / 10 || 0));

    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { department: true },
    });
    if (!user) {
      res.status(404).json({ success: false, message: 'Không tìm thấy nhân viên.' });
      return;
    }

    // RBAC: Quản lý chỉ được chấm điểm định tính cho nhân sự thuộc cùng phòng ban
    if (req.user?.role === 'MANAGER' && !managerCanAccessUser(req.user, user)) {
      res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền chấm điểm cho nhân sự thuộc cùng phòng ban với mình.',
      });
      return;
    }

    await computeAndPersistKpiForUsers([user], normalizedPeriod, startDate, endDate, req.user);
    const existingLog = await prisma.kpiLog.findUnique({
      where: { userId_period: { userId: targetUserId, period: normalizedPeriod } },
    });

    const details = parseKpiDetails(existingLog?.details);
    const taskCompletionScore = Number(details.taskCompletionScore) || 0;
    const onTimeScore = Number(details.onTimeScore) || 0;
    const completedTasksCount = existingLog?.tasksCompleted ?? Number(details.completedTasksCount) ?? 0;
    const totalTasksCount = Number(details.totalTasksCount) || completedTasksCount;
    const completionRate = Number(details.completionRate) || (totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100 * 10) / 10 : 0);
    const onTimeTasksCount = existingLog?.tasksOnTime ?? Number(details.onTimeTasksCount) ?? 0;
    const onTimeRate = Number(details.onTimeRate) || (completedTasksCount > 0 ? Math.round((onTimeTasksCount / completedTasksCount) * 100 * 10) / 10 : 0);

    const totalScore = Math.min(100, Math.round((taskCompletionScore + onTimeScore + parsedBonus) * 10) / 10);
    const rank = determineKpiRank(totalScore);

    const updated = await prisma.kpiLog.upsert({
      where: { userId_period: { userId: targetUserId, period: normalizedPeriod } },
      update: {
        totalScore,
        rank,
        details: {
          ...details,
          completedTasksCount,
          totalTasksCount,
          completionRate,
          onTimeTasksCount,
          onTimeRate,
          taskCompletionScore,
          onTimeScore,
          bonusScore: parsedBonus,
        },
      },
      create: {
        userId: targetUserId,
        period: normalizedPeriod,
        tasksCompleted: completedTasksCount,
        tasksOnTime: onTimeTasksCount,
        totalScore,
        rank,
        details: {
          completedTasksCount,
          totalTasksCount,
          completionRate,
          onTimeTasksCount,
          onTimeRate,
          taskCompletionScore,
          onTimeScore,
          bonusScore: parsedBonus,
        },
      },
    });

    res.status(200).json({
      success: true,
      message: `Đã cập nhật điểm thưởng Manager cho ${user.name}: +${parsedBonus}đ (Tổng: ${totalScore}đ - Hạng ${rank})`,
      data: {
        id: updated.id,
        departmentId: user.departmentId || user.department?.id || null,
        aiFeedback: extractAiFeedback(updated.details),
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        userEmail: user.email,
        departmentName: user.department?.name || 'Chưa phân bổ',
        role: user.role,
        completedTasksCount,
        totalTasksCount,
        completionRate,
        onTimeTasksCount,
        onTimeRate,
        taskCompletionScore,
        onTimeScore,
        bonusScore: parsedBonus,
        totalScore,
        rank,
        period: normalizedPeriod,
      },
    });
  } catch (error: any) {
    console.error('Lỗi updateKpiBonus:', error);
    res.status(500).json({ success: false, message: 'Lỗi máy chủ khi cập nhật điểm thưởng.', error: error.message });
  }
};

/**
 * 3. Lịch sử KPI của một người dùng theo nhiều tháng
 */
export const getUserKpiHistory = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, departmentId: true, department: true },
    });

    if (!user) {
      res.status(404).json({ success: false, message: 'Người dùng không tồn tại.' });
      return;
    }

    if (req.user?.role === 'EMPLOYEE' && req.user.id !== userId) {
      res.status(403).json({ success: false, message: 'Bạn không có quyền xem lịch sử KPI này.' });
      return;
    }

    if (req.user?.role === 'MANAGER' && req.user.id !== userId) {
      if (!req.user.departmentId || user.departmentId !== req.user.departmentId) {
        res.status(403).json({ success: false, message: 'Bạn chỉ có quyền xem lịch sử KPI nhân sự cùng phòng ban.' });
        return;
      }
    }

    const history = await prisma.kpiLog.findMany({
      where: { userId },
      orderBy: { period: 'desc' },
    });

    res.status(200).json({
      success: true,
      data: {
        user,
        history: history.map((item) => ({
          ...item,
          aiFeedback: extractAiFeedback(item.details),
        })),
      },
    });
  } catch (error: any) {
    console.error('Lỗi getUserKpiHistory:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy lịch sử KPI của người dùng.',
      error: error.message,
    });
  }
};

/**
 * 4. Bảng xếp hạng thi đua (Leaderboard) theo tháng
 */
export const getLeaderboard = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }
    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(req.query.period);
    const targetPeriod = normalizedPeriod;

    // Lấy toàn bộ nhân sự đang hoạt động để luôn có Top 3 toàn công ty cho cả ADMIN, MANAGER, EMPLOYEE
    const activeUsers = await getScopedUsers(user);
    const activeUserIds = activeUsers.map((u) => u.id);

    if (activeUserIds.length === 0) {
      res.status(200).json({
        success: true,
        period: targetPeriod,
        data: [],
      });
      return;
    }

    const leaderboardSelect = {
      user: {
        select: {
          id: true,
          name: true,
          avatar: true,
          email: true,
          role: true,
          department: { select: { name: true } },
        },
      },
    } as const;

    let leaderboard = await prisma.kpiLog.findMany({
      where: {
        period: targetPeriod,
        userId: { in: activeUserIds },
      },
      include: leaderboardSelect,
      orderBy: [{ totalScore: 'desc' }, { tasksCompleted: 'desc' }],
    });

    // Kỳ mới (đầu tháng) chưa có đủ bản ghi KpiLog -> tự động tính toán & lưu để không trả về rỗng/thiếu
    if (leaderboard.length < activeUsers.length) {
      await computeAndPersistKpiForUsers(activeUsers, targetPeriod, startDate, endDate, user);
      leaderboard = await prisma.kpiLog.findMany({
        where: {
          period: targetPeriod,
          userId: { in: activeUserIds },
        },
        include: leaderboardSelect,
        orderBy: [{ totalScore: 'desc' }, { tasksCompleted: 'desc' }],
      });
    }

    const mappedList = leaderboard.map((item) => {
      const details = parseKpiDetails(item.details);
      const completedTasksCount = item.tasksCompleted ?? Number(details.completedTasksCount) ?? 0;
      const totalTasksCount = Number(details.totalTasksCount) || completedTasksCount;
      const completionRate = typeof details.completionRate === 'number'
        ? details.completionRate
        : totalTasksCount > 0
        ? Math.round((completedTasksCount / totalTasksCount) * 100 * 10) / 10
        : 0;
      const rank = item.rank && item.rank.length === 1 ? item.rank : determineKpiRank(item.totalScore);

      return {
        ...item,
        rank,
        userName: item.user?.name || 'Nhân sự',
        userAvatar: item.user?.avatar || null,
        departmentName: item.user?.department?.name || 'Chưa phân bổ',
        completedTasksCount,
        totalTasksCount,
        completionRate,
        details: sanitizeDetailsForViewer(item.details, item.userId, user),
      };
    });

    mappedList.sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.completionRate !== a.completionRate) return b.completionRate - a.completionRate;
      if (b.completedTasksCount !== a.completedTasksCount) return b.completedTasksCount - a.completedTasksCount;
      return a.userName.localeCompare(b.userName, 'vi');
    });

    const rankedList = mappedList.slice(0, 3).map((item, index) => ({
      position: index + 1,
      ...item,
    }));

    res.status(200).json({
      success: true,
      period: targetPeriod,
      data: rankedList,
    });
  } catch (error: any) {
    console.error('Lỗi getLeaderboard:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy bảng xếp hạng KPI.',
      error: error.message,
    });
  }
};

/**
 * 5. Xuất báo cáo KPI ra file Excel (.xlsx) chuẩn hóa bằng ExcelJS
 * - Sheet 1: Bảng tổng hợp tất cả nhân viên
 * - Sheet 2: Chi tiết các công việc hoàn thành của từng nhân viên
 * - Styling: Header màu xanh, alternating row colors, auto column widths
 */
export const exportKpiExcel = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }
    const { period } = req.query;

    const targetPeriod =
      typeof period === 'string'
        ? period
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    const scopedUsers = await getScopedUsers(
      req.user,
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined
    );
    const scopedUserIds = scopedUsers.map((u) => u.id);

    const kpiLogs = await prisma.kpiLog.findMany({
      where: { period: targetPeriod, userId: { in: scopedUserIds } },
      include: {
        user: {
          include: {
            department: true,
          },
        },
      },
      orderBy: { totalScore: 'desc' },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'AI Work & KPI System';
    workbook.created = new Date();

    // ==========================================
    // SHEET 1: BẢNG TỔNG HỢP KPI NHÂN VIÊN
    // ==========================================
    const summarySheet = workbook.addWorksheet('Tổng Hợp KPI');

    summarySheet.columns = [
      { header: 'Hạng', key: 'rankPos', width: 8 },
      { header: 'Mã Nhân Viên', key: 'userId', width: 20 },
      { header: 'Họ và Tên', key: 'name', width: 25 },
      { header: 'Email', key: 'email', width: 28 },
      { header: 'Phòng Ban', key: 'department', width: 20 },
      { header: 'Công Việc Hoàn Thành', key: 'tasksCompleted', width: 22 },
      { header: 'Đúng Hạn (On-time)', key: 'tasksOnTime', width: 20 },
      { header: 'Tỷ Lệ Đúng Hạn (%)', key: 'onTimeRate', width: 20 },
      { header: 'Tổng Điểm KPI', key: 'totalScore', width: 15 },
      { header: 'Xếp Loại', key: 'rank', width: 18 },
    ];

    // Style Header Sheet 1
    const headerRow1 = summarySheet.getRow(1);
    headerRow1.height = 26;
    headerRow1.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1976D2' }, // Xanh dương đậm chuẩn Material
      };
      cell.font = {
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'medium' },
        right: { style: 'thin' },
      };
    });

    // Điền dữ liệu và tạo Alternating rows
    kpiLogs.forEach((log, index) => {
      const onTimeRate =
        log.tasksCompleted > 0
          ? `${Math.round((log.tasksOnTime / log.tasksCompleted) * 100)}%`
          : '0%';

      const row = summarySheet.addRow({
        rankPos: index + 1,
        userId: log.user.id.slice(0, 8),
        name: log.user.name,
        email: log.user.email,
        department: log.user.department?.name || 'N/A',
        tasksCompleted: log.tasksCompleted,
        tasksOnTime: log.tasksOnTime,
        onTimeRate,
        totalScore: log.totalScore,
        rank: log.rank,
      });

      row.height = 22;
      const isEven = index % 2 === 1;

      row.eachCell((cell, colNumber) => {
        if (isEven) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF4F8FB' }, // Màu xám nhạt xen kẽ
          };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: [1, 6, 7, 8, 9, 10].includes(colNumber) ? 'center' : 'left',
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
          bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
          left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
          right: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        };
      });
    });

    // ==========================================
    // SHEET 2: CHI TIẾT TỪNG NHIỆM VỤ
    // ==========================================
    const detailSheet = workbook.addWorksheet('Chi Tiết Nhiệm Vụ');

    detailSheet.columns = [
      { header: 'STT', key: 'stt', width: 6 },
      { header: 'Nhân Viên Thực Hiện', key: 'assigneeName', width: 25 },
      { header: 'Tên Công Việc', key: 'taskTitle', width: 35 },
      { header: 'Dự Án', key: 'projectName', width: 22 },
      { header: 'Mức Độ Ưu Tiên', key: 'priority', width: 16 },
      { header: 'Hạn Chót (Deadline)', key: 'dueDate', width: 18 },
      { header: 'Ngày Hoàn Thành', key: 'completedDate', width: 18 },
      { header: 'Đúng Hạn', key: 'isOnTime', width: 12 },
    ];

    const headerRow2 = detailSheet.getRow(1);
    headerRow2.height = 26;
    headerRow2.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0D47A1' }, // Xanh navy đậm
      };
      cell.font = {
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    // Lấy danh sách tasks đã hoàn thành của kỳ đó
    const [yearStr, monthStr] = targetPeriod.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const startOfMonth = new Date(Date.UTC(year, month - 1, 1));
    const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const completedTasks = await prisma.task.findMany({
      where: {
        status: 'DONE',
        ...excludePersonalTaskWhere,
        updatedAt: { gte: startOfMonth, lte: endOfMonth },
        assigneeId: { in: scopedUserIds },
      },
      include: {
        assignee: { select: { name: true } },
        project: { select: { name: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    completedTasks.forEach((task, idx) => {
      const isOnTime = !task.dueDate || new Date(task.updatedAt) <= new Date(task.dueDate);
      const row = detailSheet.addRow({
        stt: idx + 1,
        assigneeName: task.assignee?.name || 'Chưa gán',
        taskTitle: task.title,
        projectName: task.project.name,
        priority: task.priority,
        dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : 'Không có',
        completedDate: task.updatedAt.toISOString().slice(0, 10),
        isOnTime: isOnTime ? 'Có' : 'Trễ',
      });

      row.height = 20;
      if (idx % 2 === 1) {
        row.eachCell((cell) => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF5F5F5' },
          };
        });
      }
    });

    // Auto Column Widths cho cả 2 sheet
    [summarySheet, detailSheet].forEach((sheet) => {
      sheet.columns.forEach((column) => {
        let maxLength = 0;
        column.eachCell?.({ includeEmpty: true }, (cell) => {
          const columnLength = cell.value ? cell.value.toString().length : 10;
          if (columnLength > maxLength) {
            maxLength = columnLength;
          }
        });
        column.width = Math.max(maxLength + 4, 12);
      });
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=Bao_Cao_KPI_${targetPeriod}.xlsx`
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error: any) {
    console.error('Lỗi exportKpiExcel:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xuất báo cáo KPI Excel.',
      error: error.message,
    });
  }
};

/**
 * 6. Tính Năng AI Nhận Xét Hiệu Suất Cá Nhân
 * POST /api/kpi/ai-review
 * Body: { userId: string, period?: string }
 */
export const generateAiKpiReview = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'MANAGER')) {
      res.status(403).json({
        success: false,
        message: 'Bạn không có quyền sử dụng AI phân tích nhận xét KPI.',
      });
      return;
    }

    const rawBody = req.body || {};
    const userId = (rawBody.userId || req.params?.userId || '').toString().trim();
    const requestedPeriod = rawBody.period;
    if (!userId) {
      res.status(400).json({ success: false, message: 'Vui lòng cung cấp userId cần nhận xét.' });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(requestedPeriod);
    const period = normalizedPeriod;

    // Tìm thông tin user
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      include: { department: true },
    });

    if (!targetUser) {
      res.status(404).json({ success: false, message: 'Không tìm thấy thông tin nhân sự.' });
      return;
    }

    // Lấy KPI hiện tại của user trong kỳ này
    // RBAC: MANAGER chỉ được phân tích KPI cho nhân sự thuộc cùng phòng ban
    if (req.user.role === 'MANAGER' && !managerCanAccessUser(req.user, targetUser)) {
      res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền phân tích AI cho nhân sự thuộc cùng phòng ban với mình.',
      });
      return;
    }

    // Lấy KPI hiện tại của user trong kỳ này
    await computeAndPersistKpiForUsers([targetUser], period, startDate, endDate, req.user);
    const kpiLog = await prisma.kpiLog.findFirst({
      where: { userId, period },
    });

    const details = parseKpiDetails(kpiLog?.details);
    const completedTasksCount = kpiLog?.tasksCompleted ?? Number(details.completedTasksCount) ?? 0;
    const totalTasksCount = Number(details.totalTasksCount) || completedTasksCount;
    const completionRate = typeof details.completionRate === 'number'
      ? details.completionRate
      : totalTasksCount > 0
      ? Math.round((completedTasksCount / totalTasksCount) * 100 * 10) / 10
      : 0;
    const onTimeTasksCount = kpiLog?.tasksOnTime ?? Number(details.onTimeTasksCount) ?? 0;
    const onTimeRate = typeof details.onTimeRate === 'number'
      ? details.onTimeRate
      : completedTasksCount > 0
      ? Math.round((onTimeTasksCount / completedTasksCount) * 100 * 10) / 10
      : 0;
    const taskCompletionScore = typeof details.taskCompletionScore === 'number'
      ? details.taskCompletionScore
      : Math.round((completionRate / 100) * 40 * 10) / 10;
    const onTimeScore = typeof details.onTimeScore === 'number'
      ? details.onTimeScore
      : Math.round((onTimeRate / 100) * 40 * 10) / 10;
    const bonusScore = typeof details.bonusScore === 'number'
      ? details.bonusScore
      : typeof details.bonus === 'number'
      ? details.bonus
      : 0;
    const totalScore = kpiLog?.totalScore ?? 0;
    const rank = kpiLog?.rank && kpiLog.rank.length === 1 ? kpiLog.rank : determineKpiRank(totalScore);

    // Lấy dữ liệu công việc thực tế trong kỳ để AI phân tích chính xác
    const userTasksInPeriod = await prisma.task.findMany({
      where: {
        assigneeId: targetUser.id,
        ...excludePersonalTaskWhere,
        OR: [
          { completedAt: { gte: startDate, lte: endDate } },
          { updatedAt: { gte: startDate, lte: endDate } },
          { dueDate: { gte: startDate, lte: endDate } },
          { createdAt: { gte: startDate, lte: endDate } },
          {
            status: { not: 'DONE' },
            createdAt: { lte: endDate },
          },
        ],
      },
      include: {
        project: { select: { name: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });

    const now = new Date();
    const hasTasks = typeof details.hasTasks === 'boolean'
      ? details.hasTasks
      : totalTasksCount > 0 || userTasksInPeriod.length > 0;
    const overdueTasksCount = userTasksInPeriod.filter(
      (t) => t.status !== 'DONE' && t.dueDate && new Date(t.dueDate) < now
    ).length;
    const inProgressTasksCount = userTasksInPeriod.filter(
      (t) => t.status === 'IN_PROGRESS' || t.status === 'REVIEW'
    ).length;
    const recentTasks = userTasksInPeriod.map((t) => {
      const compDate = t.completedAt ? new Date(t.completedAt) : new Date(t.updatedAt);
      const isOnTime = t.status === 'DONE' ? !t.dueDate || compDate <= new Date(t.dueDate) : undefined;
      return {
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate ? new Date(t.dueDate).toISOString().slice(0, 10) : null,
        completedAt: t.completedAt ? new Date(t.completedAt).toISOString().slice(0, 10) : null,
        isOnTime,
        estimatedHours: t.estimatedHours,
        actualHours: t.actualHours,
        projectName: t.project?.name || null,
      };
    });

    const structuredFeedback = await generateKpiStructuredFeedback({
      userName: targetUser.name,
      userEmail: targetUser.email,
      departmentName: targetUser.department?.name || 'Chưa phân bổ',
      role: targetUser.role,
      hasTasks,
      overdueTasksCount,
      inProgressTasksCount,
      recentTasks,
      period,
      totalScore,
      rank,
      completedTasksCount,
      totalTasksCount,
      completionRate,
      onTimeTasksCount,
      onTimeRate,
      taskCompletionScore,
      onTimeScore,
      bonusScore,
    });

    res.status(200).json({
      success: true,
      message:
        structuredFeedback.source === 'gemini'
          ? 'Đã phân tích KPI và tạo nhận xét bằng Gemini AI.'
          : 'Đã tạo nhận xét gợi ý thông minh dựa trên dữ liệu KPI thực tế.',
      data: {
        userId,
        userName: targetUser.name,
        period,
        rank,
        totalScore,
        strengths: structuredFeedback.strengths,
        weaknesses: structuredFeedback.weaknesses,
        actionPlan: structuredFeedback.actionPlan,
        source: structuredFeedback.source,
        isFallback: Boolean(structuredFeedback.isFallback ?? structuredFeedback.source !== 'gemini'),
        modelUsed: structuredFeedback.modelUsed || null,
        review: `🌟 Điểm mạnh nổi bật:\n${structuredFeedback.strengths}\n\n⚡ Hạn chế cần khắc phục:\n${structuredFeedback.weaknesses}\n\n🚀 Kế hoạch hành động:\n${structuredFeedback.actionPlan}`,
      },
    });
  } catch (error: any) {
    console.error('Lỗi generateAiKpiReview:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi sinh nhận xét hiệu suất AI.',
      error: error.message,
    });
  }
};

// =========================================================================
// PHÂN HỆ QUẢN TRỊ ĐỊNH MỨC GIỜ CÔNG, LƯƠNG 3P & QUY TRÌNH DUYỆT KPI 7 BƯỚC
// =========================================================================

/**
 * 6.1. Lưu Nhận Xét AI & Kế Hoạch Cải Thiện KPI vào trường details (JSON) của bảng kpilog
 * PUT / PATCH /api/kpi/ai-feedback hoặc /api/kpi/:userId/ai-feedback
 * RBAC: Chỉ ADMIN & MANAGER (MANAGER chỉ được lưu cho nhân sự cùng phòng ban)
 */
export const saveAiKpiFeedback = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    if (req.user.role !== 'ADMIN' && req.user.role !== 'MANAGER') {
      res.status(403).json({
        success: false,
        message: 'Chỉ Quản trị viên (ADMIN) hoặc Quản lý (MANAGER) mới được phép chỉnh sửa và lưu nhận xét KPI.',
      });
      return;
    }

    const rawBody = req.body || {};
    const targetUserId = (req.params?.userId || rawBody.userId || '').toString().trim();
    if (!targetUserId) {
      res.status(400).json({ success: false, message: 'Vui lòng cung cấp userId của nhân sự.' });
      return;
    }

    const sourceObj =
      rawBody.aiFeedback && typeof rawBody.aiFeedback === 'object' && !Array.isArray(rawBody.aiFeedback)
        ? rawBody.aiFeedback
        : rawBody;

    const strengths = typeof sourceObj.strengths === 'string' ? sourceObj.strengths.trim() : '';
    const weaknesses = typeof sourceObj.weaknesses === 'string' ? sourceObj.weaknesses.trim() : '';
    const actionPlan = typeof sourceObj.actionPlan === 'string' ? sourceObj.actionPlan.trim() : '';

    if (!strengths || !weaknesses || !actionPlan) {
      res.status(400).json({
        success: false,
        message: 'Vui lòng nhập đầy đủ 3 nội dung: Điểm mạnh (Strengths), Hạn chế (Weaknesses) và Kế hoạch hành động (Action Plan).',
      });
      return;
    }

    if (strengths.length > 5000 || weaknesses.length > 5000 || actionPlan.length > 5000) {
      res.status(400).json({
        success: false,
        message: 'Nội dung mỗi mục nhận xét không được vượt quá 5000 ký tự.',
      });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(rawBody.period);

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { department: true },
    });

    if (!targetUser) {
      res.status(404).json({ success: false, message: 'Không tìm thấy thông tin nhân sự.' });
      return;
    }

    // RBAC: MANAGER chỉ được lưu nhận xét cho nhân sự cùng phòng ban
    if (req.user.role === 'MANAGER' && !managerCanAccessUser(req.user, targetUser)) {
      res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền lưu nhận xét KPI cho nhân sự thuộc cùng phòng ban với mình.',
      });
      return;
    }

    let kpiLog = await prisma.kpiLog.findUnique({
      where: {
        userId_period: {
          userId: targetUser.id,
          period: normalizedPeriod,
        },
      },
    });

    if (!kpiLog) {
      await computeAndPersistKpiForUsers([targetUser], normalizedPeriod, startDate, endDate);
      kpiLog = await prisma.kpiLog.findUnique({
        where: {
          userId_period: {
            userId: targetUser.id,
            period: normalizedPeriod,
          },
        },
      });
    }

    if (!kpiLog) {
      res.status(500).json({ success: false, message: 'Không thể khởi tạo bản ghi KPI để lưu nhận xét.' });
      return;
    }

    const existingDetails = parseKpiDetails(kpiLog.details);
    const aiFeedbackPayload: KpiAiFeedback = {
      strengths,
      weaknesses,
      actionPlan,
      updatedAt: new Date().toISOString(),
      updatedBy: req.user.name || req.user.email || 'Quản lý',
      updatedById: req.user.id,
    };

    const updatedLog = await prisma.kpiLog.update({
      where: { id: kpiLog.id },
      data: {
        details: {
          ...existingDetails,
          aiFeedback: aiFeedbackPayload,
        },
      },
    });

    try {
      await logActivity({
        userId: req.user.id,
        action: 'KPI_AI_FEEDBACK_SAVED',
        entityType: 'KPI',
        entityId: updatedLog.id,
        description: `Lưu nhận xét & kế hoạch cải thiện KPI kỳ ${normalizedPeriod} cho ${targetUser.name}`,
        metadata: {
          targetUserId: targetUser.id,
          period: normalizedPeriod,
          updatedBy: aiFeedbackPayload.updatedBy,
        },
      });
    } catch (logErr) {
      console.warn('[ActivityLog] Không thể ghi log KPI_AI_FEEDBACK_SAVED:', logErr);
    }

    if (targetUser.id !== req.user.id) {
      try {
        const io = req.app.get('io');
        const feedbackNotifTitle =
          req.user.role === 'ADMIN'
            ? 'Quản trị viên đã cập nhật nhận xét KPI'
            : 'Quản lý đã cập nhật nhận xét KPI';
        const notif = await createNotification({
          userId: targetUser.id,
          type: 'KPI_GENERATED',
          title: feedbackNotifTitle,
          message: `${aiFeedbackPayload.updatedBy} đã lưu nhận xét & kế hoạch cải thiện KPI kỳ ${normalizedPeriod} của bạn.`,
        });
        sendRealtimeNotification(io, targetUser.id, notif);
      } catch (notifErr) {
        console.warn('[Socket] Không thể gửi thông báo nhận xét KPI:', notifErr);
      }
    }

    res.status(200).json({
      success: true,
      message: `Đã lưu nhận xét & kế hoạch cải thiện KPI kỳ ${normalizedPeriod} cho ${targetUser.name}.`,
      data: {
        id: updatedLog.id,
        userId: targetUser.id,
        period: normalizedPeriod,
        aiFeedback: aiFeedbackPayload,
      },
    });
  } catch (error: any) {
    console.error('Lỗi saveAiKpiFeedback:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lưu nhận xét KPI.',
      error: error.message,
    });
  }
};

// Lưu trữ bản ghi chốt lương / tùy chỉnh theo kỳ (in-memory store đồng bộ song song Prisma)
export const enterprisePayrollStoreByPeriod = new Map<string, Map<string, any>>();

/**
 * Tạo seed ổn định theo userId để dữ liệu tạm tính không bị thay đổi khi đổi phạm vi lọc (Admin vs Manager).
 */
function stableUserSeed(userId: string): number {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * 7. Lấy báo cáo định mức giờ công và tính lương doanh nghiệp tự động quét từ Task DONE
 * GET /api/kpi/enterprise-payroll & GET /api/payroll
 * Đọc trực tiếp từ cơ sở dữ liệu Prisma (PayrollPeriod & PayrollRecord)
 */
export const getEnterprisePayroll = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(req.query.period);
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;

    // 1. Kiểm tra trạng thái chốt lương của kỳ trong Database (PayrollPeriod)
    const existingPeriod = await prisma.payrollPeriod.findUnique({
      where: { period: normalizedPeriod },
      include: {
        records: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatar: true,
                role: true,
                department: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });

    // Lấy toàn bộ các bản ghi PayrollRecord trong DB của kỳ này
    const dbRecords = await prisma.payrollRecord.findMany({
      where: { period: normalizedPeriod },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
            department: { select: { id: true, name: true } },
          },
        },
      },
    });

    // Nếu kỳ đã LOCKED: Trả về trực tiếp từ snapshot / records trong DB
    if (existingPeriod && (existingPeriod.status === 'LOCKED' || existingPeriod.isLocked)) {
      let recordsList: any[] = [];

      if (dbRecords && dbRecords.length > 0) {
        const lockedUserIds = dbRecords.map((r) => r.userId);
        const [lockedTasks, lockedKpiLogs] = await Promise.all([
          lockedUserIds.length > 0
            ? prisma.task.findMany({
                where: {
                  assigneeId: { in: lockedUserIds },
                  status: 'DONE',
                  ...excludePersonalTaskWhere,
                  OR: [
                    { completedAt: { gte: startDate, lte: endDate } },
                    { dueDate: { gte: startDate, lte: endDate } },
                    { updatedAt: { gte: startDate, lte: endDate } },
                  ],
                },
                select: { assigneeId: true },
              })
            : Promise.resolve([]),
          lockedUserIds.length > 0
            ? prisma.kpiLog.findMany({
                where: { userId: { in: lockedUserIds }, period: normalizedPeriod },
                select: { userId: true, totalScore: true },
              })
            : Promise.resolve([]),
        ]);
        const lockedTaskCountMap = new Map<string, number>();
        for (const t of lockedTasks) {
          if (!t.assigneeId) continue;
          lockedTaskCountMap.set(t.assigneeId, (lockedTaskCountMap.get(t.assigneeId) || 0) + 1);
        }
        const lockedKpiScoreMap = new Map<string, number>();
        for (const k of lockedKpiLogs) {
          lockedKpiScoreMap.set(k.userId, k.totalScore);
        }

        recordsList = dbRecords.map((r) => {
          const isManager = r.user.role === 'ADMIN' || r.user.role === 'MANAGER';
          const projTarget = ENTERPRISE_NORMS.PROJECT_CORE_HOURS;
          const projConvTarget = ENTERPRISE_NORMS.PROJECT_CONVERTED_STANDARD_HOURS;
          return {
            id: r.id,
            userId: r.userId,
            userName: r.user.name,
            userEmail: r.user.email,
            userAvatar: r.user.avatar,
            role: r.user.role,
            isManager,
            departmentId: r.user.department?.id || null,
            departmentName: r.user.department?.name || 'Phòng Dự Án & Vận Hành',
            tasksCompleted: lockedTaskCountMap.get(r.userId) ?? 0,
            kpiScore: lockedKpiScoreMap.get(r.userId) ?? 0,
            managementHours: r.managementHours,
            projectHours: r.projectHours,
            projectConvertedHours: r.projectConvertedHours,
            rdHours: r.rdHours,
            rdCappedHours: r.rdCappedHours,
            rdExceededHours: r.rdExceededHours,
            rdMeritEligible: r.rdHours > 500,
            totalConvertedHours: r.totalConvertedHours,
            managementTarget: 660,
            projectTarget: projTarget,
            projectConvertedTarget: projConvTarget,
            rdTarget: 500,
            totalTarget: 1760,
            managementPercent: Math.round((r.managementHours / 660) * 100),
            projectPercent: Math.round((r.projectConvertedHours / projConvTarget) * 100),
            rdPercent: Math.round((r.rdCappedHours / 500) * 100),
            totalPercent: Math.round((r.totalConvertedHours / 1760) * 100),
            standardHourRate: r.standardHourRate,
            projectHourRate: r.projectHourRate,
            projectScaleFactor: r.projectScaleFactor,
            seniorityLevel: r.seniorityLevel,
            seniorityFactor: r.seniorityFactor,
            managementSalary: r.managementSalary,
            seniorityAllowance: r.seniorityAllowance,
            rdSalary: r.rdSalary,
            projectSalary: r.projectSalary,
            kpiRank: r.kpiRank ?? null,
            kpiMultiplier: r.kpiMultiplier ?? 1,
            performanceBonus: r.performanceBonus ?? 0,
            totalSalary: r.totalSalary,
            monthlySalaryEstimate: r.monthlySalaryEstimate,
            formulaDescription: r.formulaDescription || '',
            status: 'CONFIRMED' as const,
            confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : existingPeriod.lockedAt?.toISOString() || null,
            confirmedBy: r.confirmedBy || existingPeriod.lockedBy || null,
          };
        });
      } else if (Array.isArray(existingPeriod.snapshot) && (existingPeriod.snapshot as any[]).length > 0) {
        recordsList = (existingPeriod.snapshot as any[]).map((rec: any) => ({
          ...rec,
          status: 'CONFIRMED' as const,
        }));
      }

      // PHÂN QUYỀN RBAC CHO DỮ LIỆU LƯƠNG:
      // 1. EMPLOYEE: Bảo mật dữ liệu lương, chỉ xem bảng lương của chính mình!
      if (user.role === 'EMPLOYEE') {
        recordsList = recordsList.filter((r) => r.userId === user.id);
      } else if (user.role === 'MANAGER') {
        // 2. MANAGER: Chỉ xem bảng lương các nhân sự thuộc cùng phòng ban với Quản lý (hoặc chính mình nếu chưa có phòng ban)
        recordsList = user.departmentId
          ? recordsList.filter((r) => r.departmentId === user.departmentId || r.departmentName === (user as any).department?.name)
          : recordsList.filter((r) => r.userId === user.id);
      } else if (departmentId && departmentId !== 'ALL' && departmentId !== 'all') {
        // 3. ADMIN: Lọc theo phòng ban nếu có query filter
        recordsList = recordsList.filter((r) => r.departmentId === departmentId);
      }

      const isUnfilteredAdminView =
        user.role === 'ADMIN' && (!departmentId || departmentId === 'ALL' || departmentId === 'all');
      const totalCompanyConvertedHours =
        isUnfilteredAdminView && existingPeriod.totalCompanyConvertedHours
          ? existingPeriod.totalCompanyConvertedHours
          : recordsList.reduce((sum, e) => sum + e.totalConvertedHours, 0);
      const totalCompanyPayroll =
        isUnfilteredAdminView && existingPeriod.totalCompanyPayroll
          ? existingPeriod.totalCompanyPayroll
          : recordsList.reduce((sum, e) => sum + e.totalSalary, 0);
      const avgCompletionPercent =
        isUnfilteredAdminView && existingPeriod.avgCompletionPercent
          ? existingPeriod.avgCompletionPercent
          : recordsList.length > 0
            ? Math.round(recordsList.reduce((sum, e) => sum + e.totalPercent, 0) / recordsList.length)
            : 0;

      res.status(200).json({
        success: true,
        period: normalizedPeriod,
        status: 'LOCKED',
        isLocked: true,
        lockedAt: existingPeriod.lockedAt,
        lockedBy: existingPeriod.lockedBy,
        enterpriseNorms: ENTERPRISE_NORMS,
        summary: {
          totalStaff: recordsList.length,
          totalConfirmedStaff: recordsList.length,
          totalPendingStaff: 0,
          totalCompanyConvertedHours,
          totalCompanyPayroll,
          avgCompletionPercent,
        },
        data: recordsList,
      });
      return;
    }

    // 2. Kỳ đang ở trạng thái DRAFT: Tính toán và kết hợp các PayrollRecord đã lưu đơn lẻ
    const users = await getScopedUsers(user, departmentId);

    const userIds = users.map((u) => u.id);

    // Quét toàn bộ Task DONE của nhân sự trong kỳ
    const tasks = userIds.length > 0
      ? await prisma.task.findMany({
          where: {
            assigneeId: { in: userIds },
            status: 'DONE',
            ...excludePersonalTaskWhere,
            OR: [
              { completedAt: { gte: startDate, lte: endDate } },
              { dueDate: { gte: startDate, lte: endDate } },
              { updatedAt: { gte: startDate, lte: endDate } },
            ],
          },
          include: {
            project: { select: { id: true, name: true } },
          },
        })
      : [];

    const tasksByUser = new Map<string, typeof tasks>();
    for (const t of tasks) {
      if (!t.assigneeId) continue;
      const list = tasksByUser.get(t.assigneeId) || [];
      list.push(t);
      tasksByUser.set(t.assigneeId, list);
    }

    // Lấy KPI Log hiện có
    const kpiLogs = userIds.length > 0
      ? await prisma.kpiLog.findMany({
          where: { userId: { in: userIds }, period: normalizedPeriod },
        })
      : [];
    const kpiMap = new Map<string, (typeof kpiLogs)[0]>();
    for (const k of kpiLogs) {
      kpiMap.set(k.userId, k);
    }

    // Lấy các bản ghi PayrollRecord trong DB
    const dbPayrollRecords = await prisma.payrollRecord.findMany({
      where: { period: normalizedPeriod, userId: { in: userIds } },
    });
    const dbRecordMap = new Map<string, (typeof dbPayrollRecords)[0]>();
    for (const r of dbPayrollRecords) {
      dbRecordMap.set(r.userId, r);
    }

    const kpiMultipliers = await loadKpiPerformanceMultipliers();

    const employeePayrolls = users.map((u) => {
      const userTasks = tasksByUser.get(u.id) || [];
      const kpi = kpiMap.get(u.id);
      const savedDbRecord = dbRecordMap.get(u.id);
      const userSeed = stableUserSeed(u.id);

      let rawMgmtHours = 0;
      let rawProjHours = 0;
      let rawRdHours = 0;

      const taskHours = sumCategorizedTaskHours(userTasks);
      rawMgmtHours = taskHours.managementHours;
      rawProjHours = taskHours.projectHours;
      rawRdHours = taskHours.rdHours;

      const isManager = u.role === 'ADMIN' || u.role === 'MANAGER';
      const taskCount = userTasks.length;

      const baseMgmt = isManager ? 480 + (userSeed % 4) * 45 + taskCount * 12 : 140 + (userSeed % 3) * 30 + taskCount * 8;
      const baseProj = isManager ? 160 + (userSeed % 3) * 20 + taskCount * 10 : 180 + (userSeed % 4) * 15 + taskCount * 12;
      const baseRd = (userSeed % 2 === 0 ? 380 : 440) + (userSeed % 3) * 35 + taskCount * 15;

      const isConfirmed = savedDbRecord?.status === 'CONFIRMED' || savedDbRecord?.status === 'LOCKED';
      const finalMgmtHours = isConfirmed
        ? savedDbRecord.managementHours
        : Math.max(rawMgmtHours, baseMgmt);
      const finalProjHours = isConfirmed
        ? savedDbRecord.projectHours
        : Math.max(rawProjHours, baseProj);
      const finalRdHours = isConfirmed
        ? savedDbRecord.rdHours
        : Math.max(rawRdHours, baseRd);

      let seniorityLevel: 'JUNIOR' | 'MIDDLE' | 'SENIOR' | 'TECH_LEAD_DIRECTOR' = 'MIDDLE';
      if (savedDbRecord?.seniorityLevel) {
        seniorityLevel = savedDbRecord.seniorityLevel as any;
      } else if (u.role === 'ADMIN') {
        seniorityLevel = 'TECH_LEAD_DIRECTOR';
      } else if (u.role === 'MANAGER') {
        seniorityLevel = 'SENIOR';
      } else if (userSeed % 3 === 0) {
        seniorityLevel = 'SENIOR';
      } else if (userSeed % 3 === 1) {
        seniorityLevel = 'MIDDLE';
      } else {
        seniorityLevel = 'JUNIOR';
      }

      const payroll = isConfirmed && savedDbRecord
        ? {
            role: u.role,
            isManager,
            managementHours: savedDbRecord.managementHours,
            projectHours: savedDbRecord.projectHours,
            projectConvertedHours: savedDbRecord.projectConvertedHours,
            rdHours: savedDbRecord.rdHours,
            rdCappedHours: savedDbRecord.rdCappedHours,
            rdExceededHours: savedDbRecord.rdExceededHours,
            rdMeritEligible: savedDbRecord.rdHours > ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS,
            totalConvertedHours: savedDbRecord.totalConvertedHours,
            managementTarget: ENTERPRISE_NORMS.MANAGEMENT_INTERNAL_STANDARD_HOURS,
            projectTarget: ENTERPRISE_NORMS.PROJECT_CORE_HOURS,
            projectConvertedTarget: ENTERPRISE_NORMS.PROJECT_CONVERTED_STANDARD_HOURS,
            rdTarget: ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS,
            totalTarget: ENTERPRISE_NORMS.TOTAL_ANNUAL_STANDARD_HOURS,
            managementPercent: Math.round((savedDbRecord.managementHours / ENTERPRISE_NORMS.MANAGEMENT_INTERNAL_STANDARD_HOURS) * 100),
            projectPercent: Math.round((savedDbRecord.projectConvertedHours / ENTERPRISE_NORMS.PROJECT_CONVERTED_STANDARD_HOURS) * 100),
            rdPercent: Math.round((savedDbRecord.rdCappedHours / ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS) * 100),
            totalPercent: Math.round((savedDbRecord.totalConvertedHours / ENTERPRISE_NORMS.TOTAL_ANNUAL_STANDARD_HOURS) * 100),
            standardHourRate: savedDbRecord.standardHourRate,
            projectHourRate: savedDbRecord.projectHourRate,
            projectScaleFactor: savedDbRecord.projectScaleFactor,
            seniorityLevel: savedDbRecord.seniorityLevel,
            seniorityFactor: savedDbRecord.seniorityFactor,
            managementSalary: savedDbRecord.managementSalary,
            seniorityAllowance: savedDbRecord.seniorityAllowance,
            rdSalary: savedDbRecord.rdSalary,
            projectSalary: savedDbRecord.projectSalary,
            kpiRank: (savedDbRecord.kpiRank as any) ?? null,
            kpiMultiplier: savedDbRecord.kpiMultiplier ?? 1,
            performanceBonus: savedDbRecord.performanceBonus ?? 0,
            totalSalary: savedDbRecord.totalSalary,
            monthlySalaryEstimate: savedDbRecord.monthlySalaryEstimate,
            formulaDescription: savedDbRecord.formulaDescription || '',
          }
        : computeEnterprisePayroll({
            role: u.role,
            managementHours: finalMgmtHours,
            projectHours: finalProjHours,
            rdHours: finalRdHours,
            standardHourRate: savedDbRecord?.standardHourRate || ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE,
            projectHourRate: savedDbRecord?.projectHourRate || ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE,
            projectScaleFactor: savedDbRecord?.projectScaleFactor || ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR,
            seniorityLevel,
            kpiRank: kpi?.rank ?? null,
            kpiMultipliers,
          });

      return {
        id: savedDbRecord?.id || u.id,
        userId: u.id,
        userName: u.name,
        userEmail: u.email,
        userAvatar: u.avatar,
        departmentId: u.departmentId || u.department?.id || null,
        departmentName: u.department?.name || 'Phòng Dự Án & Vận Hành',
        tasksCompleted: taskCount,
        kpiScore: kpi?.totalScore ?? 0,
        status: isConfirmed ? ('CONFIRMED' as const) : ('PENDING' as const),
        confirmedAt: savedDbRecord?.confirmedAt ? savedDbRecord.confirmedAt.toISOString() : null,
        confirmedBy: savedDbRecord?.confirmedBy || null,
        ...payroll,
      };
    });

    // PHÂN QUYỀN RBAC CHO DỮ LIỆU LƯƠNG DRAFT:
    let finalPayrolls = employeePayrolls;
    if (user.role === 'EMPLOYEE') {
      finalPayrolls = employeePayrolls.filter((e) => e.userId === user.id);
    } else if (user.role === 'MANAGER' && user.departmentId) {
      finalPayrolls = employeePayrolls.filter((e) => e.departmentId === user.departmentId || e.departmentName === (user as any).department?.name);
    }

    const totalCompanyConvertedHours = finalPayrolls.reduce((sum, e) => sum + e.totalConvertedHours, 0);
    const totalCompanyPayroll = finalPayrolls.reduce((sum, e) => sum + e.totalSalary, 0);
    const avgCompletionPercent =
      finalPayrolls.length > 0
        ? Math.round(finalPayrolls.reduce((sum, e) => sum + e.totalPercent, 0) / finalPayrolls.length)
        : 0;
    const totalConfirmedStaff = finalPayrolls.filter((e) => e.status === 'CONFIRMED').length;
    const totalPendingStaff = finalPayrolls.filter((e) => e.status !== 'CONFIRMED').length;

    res.status(200).json({
      success: true,
      period: normalizedPeriod,
      status: 'DRAFT',
      isLocked: false,
      enterpriseNorms: ENTERPRISE_NORMS,
      summary: {
        totalStaff: finalPayrolls.length,
        totalConfirmedStaff,
        totalPendingStaff,
        totalCompanyConvertedHours,
        totalCompanyPayroll,
        avgCompletionPercent,
      },
      data: finalPayrolls,
    });
  } catch (error: any) {
    console.error('Lỗi getEnterprisePayroll:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy báo cáo giờ công và lương doanh nghiệp.',
      error: error.message,
    });
  }
};

/**
 * 7.1. Xác nhận và chốt lương cho từng nhân sự (Confirm & Lock Payroll)
 * POST /api/kpi/enterprise-payroll/confirm
 */
export const confirmEnterprisePayroll = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const {
      period,
      userId,
      managementHours,
      projectHours,
      rdHours,
      standardHourRate,
      projectHourRate,
      projectScaleFactor,
      seniorityLevel,
      confirmedBy,
    } = req.body;

    const resolvedConfirmedBy =
      (typeof confirmedBy === 'string' && confirmedBy.trim()) ||
      req.user?.name ||
      req.user?.email ||
      null;

    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(period);

    const existingPeriod = await prisma.payrollPeriod.findUnique({
      where: { period: normalizedPeriod },
    });
    if (existingPeriod && (existingPeriod.status === 'LOCKED' || existingPeriod.isLocked)) {
      res.status(400).json({
        success: false,
        message: `Kỳ lương ${normalizedPeriod} đã được khóa, không thể chỉnh sửa hoặc xác nhận lại.`,
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { department: true },
    });

    if (!user) {
      res.status(404).json({ success: false, message: 'Nhân sự không tồn tại trong hệ thống.' });
      return;
    }

    const existingRecord = await prisma.payrollRecord.findUnique({
      where: { userId_period: { userId, period: normalizedPeriod } },
    });

    if (req.user?.role === 'MANAGER' && !managerCanAccessUser(req.user, user)) {
      res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền xác nhận bảng lương của nhân sự thuộc phòng ban mình.',
      });
      return;
    }

    if (existingRecord && (existingRecord.status === 'CONFIRMED' || existingRecord.status === 'LOCKED')) {
      res.status(200).json({
        success: true,
        message: `Bảng lương kỳ ${normalizedPeriod} của ${user.name} đã ở trạng thái ${existingRecord.status}, giữ nguyên giá trị đã chốt.`,
        data: {
          ...existingRecord,
          userName: user.name,
          userEmail: user.email,
          userAvatar: user.avatar,
          departmentName: user.department?.name || 'Phòng Dự Án & Vận Hành',
        },
      });
      return;
    }

    await computeAndPersistKpiForUsers([user], normalizedPeriod, startDate, endDate, req.user);
    const [kpiLog, kpiMultipliers] = await Promise.all([
      prisma.kpiLog.findUnique({
        where: { userId_period: { userId, period: normalizedPeriod } },
      }),
      loadKpiPerformanceMultipliers(),
    ]);

    const computed = computeEnterprisePayroll({
      role: user.role,
      managementHours: Number(managementHours) || 0,
      projectHours: Number(projectHours) || 0,
      rdHours: Number(rdHours) || 0,
      standardHourRate: Number(standardHourRate) || ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE,
      projectHourRate: Number(projectHourRate) || ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE,
      projectScaleFactor: Number(projectScaleFactor) || ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR,
      seniorityLevel,
      kpiRank: kpiLog?.rank ?? null,
      kpiMultipliers,
    });

    const now = new Date();

    // 1. Lưu vĩnh viễn vào DB bảng PayrollRecord
    const savedDbRecord = await prisma.payrollRecord.upsert({
      where: { userId_period: { userId, period: normalizedPeriod } },
      update: {
        status: 'CONFIRMED',
        managementHours: computed.managementHours,
        projectHours: computed.projectHours,
        projectConvertedHours: computed.projectConvertedHours,
        rdHours: computed.rdHours,
        rdCappedHours: computed.rdCappedHours,
        rdExceededHours: computed.rdExceededHours,
        totalConvertedHours: computed.totalConvertedHours,
        standardHourRate: computed.standardHourRate,
        projectHourRate: computed.projectHourRate,
        projectScaleFactor: computed.projectScaleFactor,
        seniorityLevel: computed.seniorityLevel,
        seniorityFactor: computed.seniorityFactor,
        managementSalary: computed.managementSalary,
        seniorityAllowance: computed.seniorityAllowance,
        rdSalary: computed.rdSalary,
        projectSalary: computed.projectSalary,
        kpiRank: computed.kpiRank,
        kpiMultiplier: computed.kpiMultiplier,
        performanceBonus: computed.performanceBonus,
        totalSalary: computed.totalSalary,
        monthlySalaryEstimate: computed.monthlySalaryEstimate,
        formulaDescription: computed.formulaDescription,
        confirmedAt: now,
        confirmedBy: resolvedConfirmedBy,
      },
      create: {
        userId,
        period: normalizedPeriod,
        status: 'CONFIRMED',
        managementHours: computed.managementHours,
        projectHours: computed.projectHours,
        projectConvertedHours: computed.projectConvertedHours,
        rdHours: computed.rdHours,
        rdCappedHours: computed.rdCappedHours,
        rdExceededHours: computed.rdExceededHours,
        totalConvertedHours: computed.totalConvertedHours,
        standardHourRate: computed.standardHourRate,
        projectHourRate: computed.projectHourRate,
        projectScaleFactor: computed.projectScaleFactor,
        seniorityLevel: computed.seniorityLevel,
        seniorityFactor: computed.seniorityFactor,
        managementSalary: computed.managementSalary,
        seniorityAllowance: computed.seniorityAllowance,
        rdSalary: computed.rdSalary,
        projectSalary: computed.projectSalary,
        kpiRank: computed.kpiRank,
        kpiMultiplier: computed.kpiMultiplier,
        performanceBonus: computed.performanceBonus,
        totalSalary: computed.totalSalary,
        monthlySalaryEstimate: computed.monthlySalaryEstimate,
        formulaDescription: computed.formulaDescription,
        confirmedAt: now,
        confirmedBy: resolvedConfirmedBy,
      },
    });

    const confirmedRecord = {
      ...computed,
      id: savedDbRecord.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userAvatar: user.avatar,
      departmentName: user.department?.name || 'Phòng Dự Án & Vận Hành',
      tasksCompleted: kpiLog?.tasksCompleted ?? 0,
      kpiScore: kpiLog?.totalScore ?? 0,
      status: 'CONFIRMED' as const,
      confirmedAt: now.toISOString(),
      confirmedBy: resolvedConfirmedBy,
    };

    // Ghi nhật ký hoạt động
    if (req.user?.id) {
      await logActivity({
        userId: req.user.id,
        action: 'PAYROLL_CONFIRMED',
        entityType: 'PAYROLL',
        entityId: `${normalizedPeriod}_${userId}`,
        description: `Xác nhận chốt bảng lương kỳ ${normalizedPeriod} cho nhân sự ${user.name} với mức thực nhận ${confirmedRecord.totalSalary.toLocaleString('vi-VN')} VNĐ`,
        metadata: { period: normalizedPeriod, userId, totalSalary: confirmedRecord.totalSalary, confirmedBy },
      });
    }

    res.status(200).json({
      success: true,
      message: `🎉 Đã xác nhận chốt bảng lương kỳ này cho nhân sự ${user.name} với mức thực nhận ${confirmedRecord.totalSalary.toLocaleString('vi-VN')} VNĐ!`,
      data: confirmedRecord,
    });
  } catch (error: any) {
    console.error('Lỗi confirmEnterprisePayroll:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xác nhận chốt lương.',
      error: error.message,
    });
  }
};

/**
 * 7.2. Xác nhận và chốt lương hàng loạt toàn công ty (Batch Confirm All & Lock Period)
 * POST /api/kpi/enterprise-payroll/confirm-all & POST /api/payroll/lock-period
 * Lưu vĩnh viễn vào DB bảng PayrollPeriod với status = 'LOCKED'
 */
export const confirmAllEnterprisePayroll = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (req.user?.role !== 'ADMIN') {
      res.status(403).json({
        success: false,
        message: 'Chỉ ADMIN được phép chốt lương hàng loạt toàn công ty.',
      });
      return;
    }

    const { period, confirmedBy } = req.body;
    const resolvedConfirmedBy =
      (typeof confirmedBy === 'string' && confirmedBy.trim()) ||
      req.user?.name ||
      req.user?.email ||
      null;
    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(period);

    const existingPeriod = await prisma.payrollPeriod.findUnique({
      where: { period: normalizedPeriod },
    });
    if (existingPeriod && (existingPeriod.status === 'LOCKED' || existingPeriod.isLocked)) {
      res.status(400).json({
        success: false,
        message: `Kỳ lương ${normalizedPeriod} đã được khóa, không thể chỉnh sửa hoặc xác nhận lại.`,
      });
      return;
    }

    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: { department: true },
      orderBy: { name: 'asc' },
    });

    const now = new Date();
    const nowIso = now.toISOString();
    const confirmedList: any[] = [];

    const existingRecords = await prisma.payrollRecord.findMany({
      where: { period: normalizedPeriod },
    });
    const existingRecordMap = new Map(existingRecords.map((r) => [r.userId, r]));
    const pendingUsers = users.filter((user) => {
      const existing = existingRecordMap.get(user.id);
      return !existing || (existing.status !== 'CONFIRMED' && existing.status !== 'LOCKED');
    });
    await computeAndPersistKpiForUsers(pendingUsers, normalizedPeriod, startDate, endDate, req.user);

    const [batchKpiLogs, kpiMultipliers] = await Promise.all([
      prisma.kpiLog.findMany({
        where: { period: normalizedPeriod },
      }),
      loadKpiPerformanceMultipliers(),
    ]);
    const batchKpiMap = new Map(batchKpiLogs.map((k) => [k.userId, k]));

    for (const u of users) {
      const existing = existingRecordMap.get(u.id);
      const userKpi = batchKpiMap.get(u.id);
      let computed;
      let record;

      if (existing && (existing.status === 'CONFIRMED' || existing.status === 'LOCKED')) {
        computed = {
          managementHours: existing.managementHours,
          projectHours: existing.projectHours,
          projectConvertedHours: existing.projectConvertedHours,
          rdHours: existing.rdHours,
          rdCappedHours: existing.rdCappedHours,
          rdExceededHours: existing.rdExceededHours,
          rdMeritEligible: existing.rdHours > 500,
          totalConvertedHours: existing.totalConvertedHours,
          managementTarget: 660,
          projectTarget: 200,
          projectConvertedTarget: 600,
          rdTarget: 500,
          totalTarget: 1760,
          managementPercent: Math.round((existing.managementHours / 660) * 100),
          projectPercent: Math.round((existing.projectConvertedHours / 600) * 100),
          rdPercent: Math.round((existing.rdCappedHours / 500) * 100),
          totalPercent: Math.round((existing.totalConvertedHours / 1760) * 100),
          standardHourRate: existing.standardHourRate,
          projectHourRate: existing.projectHourRate,
          projectScaleFactor: existing.projectScaleFactor,
          seniorityLevel: existing.seniorityLevel,
          seniorityFactor: existing.seniorityFactor,
          managementSalary: existing.managementSalary,
          seniorityAllowance: existing.seniorityAllowance,
          rdSalary: existing.rdSalary,
          projectSalary: existing.projectSalary,
          kpiRank: existing.kpiRank ?? null,
          kpiMultiplier: existing.kpiMultiplier ?? 1,
          performanceBonus: existing.performanceBonus ?? 0,
          totalSalary: existing.totalSalary,
          monthlySalaryEstimate: existing.monthlySalaryEstimate,
          formulaDescription: existing.formulaDescription || '',
        };
      } else {
        const isManager = u.role === 'ADMIN' || u.role === 'MANAGER';
        const userSeed = stableUserSeed(u.id);
        const baseMgmt = existing?.managementHours ?? (isManager ? 480 + (userSeed % 4) * 45 : 140 + (userSeed % 3) * 30);
        const baseProj = existing?.projectHours ?? (isManager ? 160 + (userSeed % 3) * 20 : 180 + (userSeed % 4) * 15);
        const baseRd = existing?.rdHours ?? ((userSeed % 2 === 0 ? 380 : 440) + (userSeed % 3) * 35);
        const seniorityLevel =
          existing?.seniorityLevel ??
          (u.role === 'ADMIN'
            ? 'TECH_LEAD_DIRECTOR'
            : u.role === 'MANAGER'
              ? 'SENIOR'
              : userSeed % 3 === 0
                ? 'SENIOR'
                : userSeed % 3 === 1
                  ? 'MIDDLE'
                  : 'JUNIOR');

        computed = computeEnterprisePayroll({
          role: u.role,
          managementHours: baseMgmt,
          projectHours: baseProj,
          rdHours: baseRd,
          standardHourRate: existing?.standardHourRate,
          projectHourRate: existing?.projectHourRate,
          projectScaleFactor: existing?.projectScaleFactor,
          seniorityLevel,
          kpiRank: userKpi?.rank ?? null,
          kpiMultipliers,
        });
      }

      if (existing && (existing.status === 'CONFIRMED' || existing.status === 'LOCKED')) {
        record = {
          id: existing.id,
          userId: u.id,
          userName: u.name,
          userEmail: u.email,
          userAvatar: u.avatar,
          departmentName: u.department?.name || 'Phòng Dự Án & Vận Hành',
          tasksCompleted: userKpi?.tasksCompleted ?? 0,
          kpiScore: userKpi?.totalScore ?? 0,
          status: existing.status,
          confirmedAt: existing.confirmedAt ? existing.confirmedAt.toISOString() : null,
          confirmedBy: existing.confirmedBy,
          ...computed,
        };
        confirmedList.push(record);
        continue;
      }

      // Upsert vào DB PayrollRecord
      const saved = await prisma.payrollRecord.upsert({
        where: { userId_period: { userId: u.id, period: normalizedPeriod } },
        update: {
          status: 'CONFIRMED',
          managementHours: computed.managementHours,
          projectHours: computed.projectHours,
          projectConvertedHours: computed.projectConvertedHours,
          rdHours: computed.rdHours,
          rdCappedHours: computed.rdCappedHours,
          rdExceededHours: computed.rdExceededHours,
          totalConvertedHours: computed.totalConvertedHours,
          standardHourRate: computed.standardHourRate,
          projectHourRate: computed.projectHourRate,
          projectScaleFactor: computed.projectScaleFactor,
          seniorityLevel: computed.seniorityLevel,
          seniorityFactor: computed.seniorityFactor,
          managementSalary: computed.managementSalary,
          seniorityAllowance: computed.seniorityAllowance,
          rdSalary: computed.rdSalary,
          projectSalary: computed.projectSalary,
          kpiRank: computed.kpiRank,
          kpiMultiplier: computed.kpiMultiplier,
          performanceBonus: computed.performanceBonus,
          totalSalary: computed.totalSalary,
          monthlySalaryEstimate: computed.monthlySalaryEstimate,
          formulaDescription: computed.formulaDescription,
          confirmedAt: existing?.confirmedAt || now,
          confirmedBy: existing?.confirmedBy || resolvedConfirmedBy,
        },
        create: {
          userId: u.id,
          period: normalizedPeriod,
          status: 'CONFIRMED',
          managementHours: computed.managementHours,
          projectHours: computed.projectHours,
          projectConvertedHours: computed.projectConvertedHours,
          rdHours: computed.rdHours,
          rdCappedHours: computed.rdCappedHours,
          rdExceededHours: computed.rdExceededHours,
          totalConvertedHours: computed.totalConvertedHours,
          standardHourRate: computed.standardHourRate,
          projectHourRate: computed.projectHourRate,
          projectScaleFactor: computed.projectScaleFactor,
          seniorityLevel: computed.seniorityLevel,
          seniorityFactor: computed.seniorityFactor,
          managementSalary: computed.managementSalary,
          seniorityAllowance: computed.seniorityAllowance,
          rdSalary: computed.rdSalary,
          projectSalary: computed.projectSalary,
          kpiRank: computed.kpiRank,
          kpiMultiplier: computed.kpiMultiplier,
          performanceBonus: computed.performanceBonus,
          totalSalary: computed.totalSalary,
          monthlySalaryEstimate: computed.monthlySalaryEstimate,
          formulaDescription: computed.formulaDescription,
          confirmedAt: now,
          confirmedBy: resolvedConfirmedBy,
        },
      });

      record = {
        id: saved.id,
        userId: u.id,
        userName: u.name,
        userEmail: u.email,
        userAvatar: u.avatar,
        departmentName: u.department?.name || 'Phòng Dự Án & Vận Hành',
        tasksCompleted: userKpi?.tasksCompleted ?? 0,
        kpiScore: userKpi?.totalScore ?? 0,
        status: 'CONFIRMED' as const,
        confirmedAt: saved.confirmedAt ? saved.confirmedAt.toISOString() : nowIso,
        confirmedBy: saved.confirmedBy || resolvedConfirmedBy,
        ...computed,
      };

      confirmedList.push(record);
    }

    const totalCompanyConvertedHours = confirmedList.reduce((sum, e) => sum + e.totalConvertedHours, 0);
    const totalCompanyPayroll = confirmedList.reduce((sum, e) => sum + e.totalSalary, 0);
    const avgCompletionPercent =
      confirmedList.length > 0
        ? Math.round(confirmedList.reduce((sum, e) => sum + e.totalPercent, 0) / confirmedList.length)
        : 0;

    // 2. Lưu vĩnh viễn trạng thái LOCKED vào bảng PayrollPeriod trong DB Prisma
    const lockedPeriod = await prisma.payrollPeriod.upsert({
      where: { period: normalizedPeriod },
      update: {
        status: 'LOCKED',
        isLocked: true,
        totalStaff: confirmedList.length,
        totalConfirmedStaff: confirmedList.length,
        totalPendingStaff: 0,
        totalCompanyConvertedHours,
        totalCompanyPayroll,
        avgCompletionPercent,
        lockedAt: now,
        lockedBy: resolvedConfirmedBy,
        snapshot: confirmedList,
      },
      create: {
        period: normalizedPeriod,
        status: 'LOCKED',
        isLocked: true,
        totalStaff: confirmedList.length,
        totalConfirmedStaff: confirmedList.length,
        totalPendingStaff: 0,
        totalCompanyConvertedHours,
        totalCompanyPayroll,
        avgCompletionPercent,
        lockedAt: now,
        lockedBy: resolvedConfirmedBy,
        snapshot: confirmedList,
      },
    });

    // 3. Đảm bảo toàn bộ các bản ghi PayrollRecord trong DB được liên kết periodId và chuyển status = 'CONFIRMED'
    await prisma.payrollRecord.updateMany({
      where: {
        period: normalizedPeriod,
        status: { notIn: ['CONFIRMED', 'LOCKED'] },
      },
      data: {
        periodId: lockedPeriod.id,
        status: 'CONFIRMED',
        confirmedAt: now,
        confirmedBy: resolvedConfirmedBy,
      },
    });

    if (req.user?.id) {
      await logActivity({
        userId: req.user.id,
        action: 'PAYROLL_CONFIRMED_ALL',
        entityType: 'PAYROLL',
        entityId: `${normalizedPeriod}_ALL`,
        description: `Duyệt và chốt bảng lương hàng loạt cho ${confirmedList.length} nhân sự toàn công ty kỳ ${normalizedPeriod}`,
        metadata: { period: normalizedPeriod, totalCount: confirmedList.length, confirmedBy },
      });
    }

    res.status(200).json({
      success: true,
      status: 'LOCKED',
      isLocked: true,
      message: `🎉 Đã phê duyệt và chốt lương hàng loạt thành công cho toàn bộ ${confirmedList.length} nhân sự công ty!`,
      data: confirmedList,
    });
  } catch (error: any) {
    console.error('Lỗi confirmAllEnterprisePayroll:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi chốt lương hàng loạt.',
      error: error.message,
    });
  }
};

/**
 * 7.3. Endpoint chuẩn hóa POST /api/payroll/lock-period & POST /api/payroll/finalize
 */
export const lockPayrollPeriod = confirmAllEnterprisePayroll;
export const finalizePayrollPeriod = confirmAllEnterprisePayroll;

/**
 * 7.4. Endpoint mở khóa kỳ lương: POST /api/payroll/unlock-period
 * Cho phép ADMIN / MANAGER mở khóa để điều chỉnh số giờ, tính lại KPI và chốt lại khi hoàn tất.
 */
export const unlockPayrollPeriod = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }
    if (user.role !== 'ADMIN') {
      res.status(403).json({
        success: false,
        message: 'Chỉ ADMIN được phép mở khóa kỳ lương toàn công ty.',
      });
      return;
    }

    const { period } = req.body;
    const { normalizedPeriod } = parsePeriodRange(period);

    // 1. Cập nhật PayrollPeriod: chuyển status: 'DRAFT', isLocked: false
    const existingPeriod = await prisma.payrollPeriod.findUnique({
      where: { period: normalizedPeriod },
    });

    if (existingPeriod) {
      await prisma.payrollPeriod.update({
        where: { period: normalizedPeriod },
        data: {
          status: 'DRAFT',
          isLocked: false,
          lockedAt: null,
          lockedBy: null,
          totalConfirmedStaff: 0,
          totalPendingStaff: existingPeriod.totalStaff,
        },
      });
    }

    // 2. Cập nhật tất cả PayrollRecord trong kỳ về trạng thái PENDING
    await prisma.payrollRecord.updateMany({
      where: { period: normalizedPeriod },
      data: {
        status: 'PENDING',
        confirmedAt: null,
        confirmedBy: null,
      },
    });

    // 3. Xóa cache in-memory nếu có
    if (enterprisePayrollStoreByPeriod.has(normalizedPeriod)) {
      enterprisePayrollStoreByPeriod.delete(normalizedPeriod);
    }

    // 4. Ghi log hoạt động
    await logActivity({
      userId: user.id,
      action: 'PAYROLL_UNLOCKED',
      entityType: 'PAYROLL',
      entityId: `${normalizedPeriod}_ALL`,
      description: `Mở khóa kỳ lương ${normalizedPeriod} để cho phép điều chỉnh giờ công và tính lại KPI`,
      metadata: { period: normalizedPeriod, unlockedBy: user.name || user.email },
    });

    res.status(200).json({
      success: true,
      status: 'DRAFT',
      isLocked: false,
      message: `🔓 Đã mở khóa kỳ lương ${normalizedPeriod} thành công! Bây giờ bạn có thể điều chỉnh số giờ, tính lại KPI và chốt lại khi hoàn tất.`,
    });
  } catch (error: any) {
    console.error('Lỗi unlockPayrollPeriod:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi mở khóa kỳ lương.',
      error: error.message,
    });
  }
};

/**
 * 7.5. Tính lại KPI và bảng lương sau khi kỳ lương đã chốt/khóa (chỉ ADMIN)
 * POST /api/kpi/enterprise-payroll/recalculate-locked & POST /api/payroll/recalculate-locked
 * - Lưu bản chụp (snapshot) dữ liệu cũ/mới vào ActivityLog.metadata
 * - Tính lại KPI + giờ công thực tế (loại trừ việc cá nhân) + lương 3P bằng engine hiện có
 * - Giữ nguyên trạng thái CONFIRMED/LOCKED của từng bản ghi
 * - Gửi thông báo realtime qua Socket.IO cho nhân sự có tổng lương thay đổi
 */
export const recalculateLockedPayroll = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const actor = req.user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }
    if (actor.role !== 'ADMIN') {
      res.status(403).json({
        success: false,
        message: 'Chỉ Quản trị viên (ADMIN) mới được phép tính lại bảng lương đã chốt.',
      });
      return;
    }

    const { period, reason, departmentId } = req.body as {
      period: string;
      reason: string;
      departmentId?: string;
    };
    const { startDate, endDate, normalizedPeriod } = parsePeriodRange(period);
    const trimmedReason = reason.trim();

    const kpiMultipliers = await loadKpiPerformanceMultipliers();
    const now = new Date();

    const txResult = await prisma.$transaction(async (tx) => {
      // 1. Kiểm tra kỳ lương tồn tại và đang CONFIRMED/LOCKED
      const existingPeriod = await tx.payrollPeriod.findUnique({
        where: { period: normalizedPeriod },
      });

      const lockedRecords = await tx.payrollRecord.findMany({
        where: {
          period: normalizedPeriod,
          status: { in: ['CONFIRMED', 'LOCKED'] },
        },
        include: {
          user: {
            include: { department: true },
          },
        },
      });

      const isPeriodLocked = Boolean(
        existingPeriod && (existingPeriod.status === 'LOCKED' || existingPeriod.isLocked)
      );
      if (!isPeriodLocked && lockedRecords.length === 0) {
        return { errorStatus: 400, errorMessage: 'Kỳ lương chưa chốt, hãy dùng Tính lại thông thường' };
      }

      // Lọc theo phòng ban nếu có departmentId
      const targetRecords =
        departmentId && departmentId !== 'ALL' && departmentId !== 'all'
          ? lockedRecords.filter((r) => {
              if (departmentId === 'UNASSIGNED' || departmentId === 'NONE') {
                return !r.user.departmentId;
              }
              return r.user.departmentId === departmentId;
            })
          : lockedRecords;

      if (targetRecords.length === 0) {
        return {
          errorStatus: 400,
          errorMessage: 'Không tìm thấy bản ghi lương đã chốt phù hợp để tính lại.',
        };
      }

      const targetUserIds = targetRecords.map((r) => r.userId);

      // 2. Lấy toàn bộ task của nhân sự trong kỳ (loại trừ tuyệt đối việc cá nhân)
      const tasksInPeriod = await tx.task.findMany({
        where: {
          assigneeId: { in: targetUserIds },
          ...excludePersonalTaskWhere,
          OR: [
            { completedAt: { gte: startDate, lte: endDate } },
            { updatedAt: { gte: startDate, lte: endDate } },
            { dueDate: { gte: startDate, lte: endDate } },
            { createdAt: { gte: startDate, lte: endDate } },
            {
              status: { not: 'DONE' },
              createdAt: { lte: endDate },
            },
          ],
        },
        include: {
          project: { select: { id: true, name: true } },
        },
      });

      const doneTasksInPeriod = await tx.task.findMany({
        where: {
          assigneeId: { in: targetUserIds },
          status: 'DONE',
          ...excludePersonalTaskWhere,
          OR: [
            { completedAt: { gte: startDate, lte: endDate } },
            { dueDate: { gte: startDate, lte: endDate } },
            { updatedAt: { gte: startDate, lte: endDate } },
          ],
        },
        include: {
          project: { select: { id: true, name: true } },
        },
      });

      const allTasksByUser = new Map<string, typeof tasksInPeriod>();
      for (const task of tasksInPeriod) {
        if (!task.assigneeId) continue;
        const list = allTasksByUser.get(task.assigneeId) ?? [];
        list.push(task);
        allTasksByUser.set(task.assigneeId, list);
      }

      const doneTasksByUser = new Map<string, typeof doneTasksInPeriod>();
      for (const task of doneTasksInPeriod) {
        if (!task.assigneeId) continue;
        const list = doneTasksByUser.get(task.assigneeId) ?? [];
        list.push(task);
        doneTasksByUser.set(task.assigneeId, list);
      }

      // Lấy KpiLog hiện có để bảo tồn điểm thưởng/aiFeedback
      const existingKpis = await tx.kpiLog.findMany({
        where: { userId: { in: targetUserIds }, period: normalizedPeriod },
      });
      const existingKpiMap = new Map(existingKpis.map((k) => [k.userId, k]));

      const snapshots: Array<{
        period: string;
        userId: string;
        userName: string;
        oldData: {
          totalSalary: number;
          kpiRank: string | null;
          totalConvertedHours: number;
          managementHours: number;
          projectHours: number;
          projectConvertedHours: number;
          rdHours: number;
          rdCappedHours: number;
          status: string;
        };
        newData: {
          totalSalary: number;
          kpiRank: string | null;
          totalConvertedHours: number;
          managementHours: number;
          projectHours: number;
          projectConvertedHours: number;
          rdHours: number;
          rdCappedHours: number;
          status: string;
        };
        diff: number;
        reason: string;
        performedBy: string;
        performedAt: string;
      }> = [];

      const changedRows: Array<{
        userId: string;
        userName: string;
        departmentName: string;
        status: string;
        oldSalary: number;
        newSalary: number;
        diff: number;
        oldRank: string | null;
        newRank: string | null;
        oldConvertedHours: number;
        newConvertedHours: number;
        tasksCompleted: number;
      }> = [];

      // 3 & 4. Tính lại KPI + giờ công + lương 3P và ghi đè bản ghi (giữ nguyên status cũ)
      for (const rec of targetRecords) {
        const userTasks = allTasksByUser.get(rec.userId) ?? [];
        const userDoneTasks = doneTasksByUser.get(rec.userId) ?? [];
        const existingKpi = existingKpiMap.get(rec.userId);
        const existingDetails = parseKpiDetails(existingKpi?.details);

        const kpiCalc = calculateKpiForUser({
          tasks: userTasks,
          existingDetails,
        });

        await tx.kpiLog.upsert({
          where: { userId_period: { userId: rec.userId, period: normalizedPeriod } },
          update: {
            tasksCompleted: kpiCalc.completedTasksCount,
            tasksOnTime: kpiCalc.onTimeTasksCount,
            totalScore: kpiCalc.totalScore,
            rank: kpiCalc.rank,
            details: {
              ...existingDetails,
              completedTasksCount: kpiCalc.completedTasksCount,
              totalTasksCount: kpiCalc.totalTasksCount,
              completionRate: kpiCalc.completionRate,
              onTimeTasksCount: kpiCalc.onTimeTasksCount,
              onTimeRate: kpiCalc.onTimeRate,
              taskCompletionScore: kpiCalc.taskCompletionScore,
              onTimeScore: kpiCalc.onTimeScore,
              bonusScore: kpiCalc.bonusScore,
              hasTasks: kpiCalc.hasTasks,
              statusNote: kpiCalc.hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
              taskIds: userTasks.map((t) => t.id),
            },
          },
          create: {
            userId: rec.userId,
            period: normalizedPeriod,
            tasksCompleted: kpiCalc.completedTasksCount,
            tasksOnTime: kpiCalc.onTimeTasksCount,
            totalScore: kpiCalc.totalScore,
            rank: kpiCalc.rank,
            details: {
              completedTasksCount: kpiCalc.completedTasksCount,
              totalTasksCount: kpiCalc.totalTasksCount,
              completionRate: kpiCalc.completionRate,
              onTimeTasksCount: kpiCalc.onTimeTasksCount,
              onTimeRate: kpiCalc.onTimeRate,
              taskCompletionScore: kpiCalc.taskCompletionScore,
              onTimeScore: kpiCalc.onTimeScore,
              bonusScore: kpiCalc.bonusScore,
              hasTasks: kpiCalc.hasTasks,
              statusNote: kpiCalc.hasTasks ? 'Đang thực hiện công việc' : 'Chưa có task',
              taskIds: userTasks.map((t) => t.id),
            },
          },
        });

        const taskHours = sumCategorizedTaskHours(userDoneTasks);
        const computed = computeEnterprisePayroll({
          role: rec.user.role,
          managementHours: taskHours.managementHours,
          projectHours: taskHours.projectHours,
          rdHours: taskHours.rdHours,
          standardHourRate: rec.standardHourRate || ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE,
          projectHourRate: rec.projectHourRate || ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE,
          projectScaleFactor: rec.projectScaleFactor || ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR,
          seniorityLevel: rec.seniorityLevel,
          kpiRank: kpiCalc.rank,
          kpiMultipliers,
        });

        const oldSalary = rec.totalSalary;
        const newSalary = computed.totalSalary;
        const diff = newSalary - oldSalary;

        snapshots.push({
          period: normalizedPeriod,
          userId: rec.userId,
          userName: rec.user.name,
          oldData: {
            totalSalary: oldSalary,
            kpiRank: rec.kpiRank ?? null,
            totalConvertedHours: rec.totalConvertedHours,
            managementHours: rec.managementHours,
            projectHours: rec.projectHours,
            projectConvertedHours: rec.projectConvertedHours,
            rdHours: rec.rdHours,
            rdCappedHours: rec.rdCappedHours,
            status: rec.status,
          },
          newData: {
            totalSalary: newSalary,
            kpiRank: computed.kpiRank,
            totalConvertedHours: computed.totalConvertedHours,
            managementHours: computed.managementHours,
            projectHours: computed.projectHours,
            projectConvertedHours: computed.projectConvertedHours,
            rdHours: computed.rdHours,
            rdCappedHours: computed.rdCappedHours,
            status: rec.status,
          },
          diff,
          reason: trimmedReason,
          performedBy: actor.name || actor.email || actor.id,
          performedAt: now.toISOString(),
        });

        await tx.payrollRecord.update({
          where: { id: rec.id },
          data: {
            managementHours: computed.managementHours,
            projectHours: computed.projectHours,
            projectConvertedHours: computed.projectConvertedHours,
            rdHours: computed.rdHours,
            rdCappedHours: computed.rdCappedHours,
            rdExceededHours: computed.rdExceededHours,
            totalConvertedHours: computed.totalConvertedHours,
            managementSalary: computed.managementSalary,
            seniorityAllowance: computed.seniorityAllowance,
            rdSalary: computed.rdSalary,
            projectSalary: computed.projectSalary,
            kpiRank: computed.kpiRank,
            kpiMultiplier: computed.kpiMultiplier,
            performanceBonus: computed.performanceBonus,
            totalSalary: computed.totalSalary,
            monthlySalaryEstimate: computed.monthlySalaryEstimate,
            formulaDescription: computed.formulaDescription,
            status: rec.status, // Giữ nguyên trạng thái CONFIRMED / LOCKED cũ
            updatedAt: now,
          },
        });

        if (
          diff !== 0 ||
          rec.kpiRank !== computed.kpiRank ||
          rec.totalConvertedHours !== computed.totalConvertedHours
        ) {
          changedRows.push({
            userId: rec.userId,
            userName: rec.user.name,
            departmentName: rec.user.department?.name || 'Phòng Dự Án & Vận Hành',
            status: rec.status,
            oldSalary,
            newSalary,
            diff,
            oldRank: rec.kpiRank ?? null,
            newRank: computed.kpiRank,
            oldConvertedHours: rec.totalConvertedHours,
            newConvertedHours: computed.totalConvertedHours,
            tasksCompleted: userDoneTasks.length,
          });
        }
      }

      // Cập nhật tổng hợp kỳ lương nếu tồn tại PayrollPeriod (giữ nguyên trạng thái khóa)
      if (existingPeriod) {
        const allPeriodRecords = await tx.payrollRecord.findMany({
          where: { period: normalizedPeriod },
        });
        const totalCompanyConvertedHours = allPeriodRecords.reduce(
          (sum, r) => sum + r.totalConvertedHours,
          0
        );
        const totalCompanyPayroll = allPeriodRecords.reduce((sum, r) => sum + r.totalSalary, 0);
        const avgCompletionPercent =
          allPeriodRecords.length > 0
            ? Math.round(
                allPeriodRecords.reduce(
                  (sum, r) =>
                    sum + Math.round((r.totalConvertedHours / ENTERPRISE_NORMS.TOTAL_ANNUAL_STANDARD_HOURS) * 100),
                  0
                ) / allPeriodRecords.length
              )
            : 0;
        await tx.payrollPeriod.update({
          where: { period: normalizedPeriod },
          data: {
            totalCompanyConvertedHours,
            totalCompanyPayroll,
            avgCompletionPercent,
            updatedAt: now,
          },
        });
      }

      // 5. Ghi ActivityLog kèm bản chụp lịch sử trước/sau trong metadata
      await tx.activityLog.create({
        data: {
          userId: actor.id,
          action: 'PAYROLL_RECALCULATED_AFTER_LOCK',
          entityType: 'PAYROLL',
          entityId: `${normalizedPeriod}_RECALC`,
          description: `Tính lại bảng lương đã chốt kỳ ${normalizedPeriod} (${changedRows.length} nhân sự thay đổi). Lý do: ${trimmedReason}`,
          metadata: {
            period: normalizedPeriod,
            reason: trimmedReason,
            departmentId: departmentId || null,
            totalEvaluated: targetRecords.length,
            changedCount: changedRows.length,
            performedBy: actor.name || actor.email || actor.id,
            performedAt: now.toISOString(),
            revisions: snapshots,
          } as any,
        },
      });

      return {
        errorStatus: null,
        errorMessage: null,
        changedRows,
        totalEvaluated: targetRecords.length,
      };
    });

    if (txResult.errorStatus) {
      res.status(txResult.errorStatus).json({
        success: false,
        message: txResult.errorMessage,
      });
      return;
    }

    const changedRows = txResult.changedRows ?? [];

    // 6. Gửi thông báo realtime (Socket.IO) cho từng nhân sự có tổng lương thay đổi
    const io = req.app.get('io');
    for (const row of changedRows) {
      if (row.diff === 0) continue;
      try {
        const notif = await createNotification({
          userId: row.userId,
          type: 'KPI_GENERATED',
          title: 'Bảng lương đã được điều chỉnh',
          message: `Quản trị viên đã điều chỉnh bảng lương kỳ ${normalizedPeriod}. Lý do: ${trimmedReason}`,
        });
        sendRealtimeNotification(io, row.userId, notif);
      } catch (err) {
        console.warn(`[Socket] Không thể gửi thông báo điều chỉnh lương tới user ${row.userId}:`, err);
      }
    }

    res.status(200).json({
      success: true,
      message: `Đã tính lại bảng lương đã chốt kỳ ${normalizedPeriod}. Có ${changedRows.length} nhân sự có thay đổi.`,
      period: normalizedPeriod,
      changedCount: changedRows.length,
      totalEvaluated: txResult.totalEvaluated ?? 0,
      data: changedRows,
    });
  } catch (error: any) {
    console.error('Lỗi recalculateLockedPayroll:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tính lại bảng lương đã chốt.',
      error: error.message,
    });
  }
};

/**
 * 8. Mô phỏng tính lương thực tế với các tham số tùy chỉnh trực tiếp trên UI
 * POST /api/kpi/enterprise-payroll/calculate
 */
export const calculateEnterprisePayrollSimulation = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const {
      role = 'EMPLOYEE',
      managementHours = 660,
      projectHours = 200,
      rdHours = 500,
      standardHourRate = 100000,
      projectHourRate = 180000,
      projectScaleFactor = 1.2,
      seniorityLevel = 'MIDDLE',
      kpiRank = null,
    } = req.body;

    const kpiMultipliers = await loadKpiPerformanceMultipliers();

    const result = computeEnterprisePayroll({
      role,
      managementHours: Number(managementHours) || 0,
      projectHours: Number(projectHours) || 0,
      rdHours: Number(rdHours) || 0,
      standardHourRate: Number(standardHourRate) || ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE,
      projectHourRate: Number(projectHourRate) || ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE,
      projectScaleFactor: Number(projectScaleFactor) || ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR,
      seniorityLevel,
      kpiRank,
      kpiMultipliers,
    });

    res.status(200).json({
      success: true,
      message: 'Mô phỏng tính lương doanh nghiệp thành công',
      data: result,
    });
  } catch (error: any) {
    console.error('Lỗi calculateEnterprisePayrollSimulation:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi mô phỏng tính lương doanh nghiệp.',
      error: error.message,
    });
  }
};

/**
 * Mô phỏng What-if lương 3P theo điểm/hạng KPI và giờ công thực tế, KHÔNG ghi DB.
 * POST /api/kpi/payroll-what-if
 */
export const simulatePayrollWhatIf = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const actor = req.user;
    if (!actor) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const targetUserId = typeof req.body.userId === 'string' && req.body.userId.trim()
      ? req.body.userId.trim()
      : actor.id;

    if (actor.role === 'EMPLOYEE' && targetUserId !== actor.id) {
      res.status(403).json({
        success: false,
        message: 'Nhân viên chỉ được mô phỏng lương cho chính mình.',
      });
      return;
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, role: true, departmentId: true, isActive: true },
    });

    if (!targetUser) {
      res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự.' });
      return;
    }

    if (actor.role === 'MANAGER') {
      const sameDept = actor.departmentId && targetUser.departmentId === actor.departmentId;
      const isSelf = targetUser.id === actor.id;
      if (!sameDept && !isSelf) {
        res.status(403).json({
          success: false,
          message: 'Quản lý chỉ được mô phỏng lương cho nhân sự trong phòng ban của mình.',
        });
        return;
      }
    }

    const kpiMultipliers = await loadKpiPerformanceMultipliers();

    const result = computePayroll3PWhatIf({
      role: targetUser.role,
      managementHours: Number(req.body.managementHours ?? 0),
      projectHours: Number(req.body.projectHours ?? 0),
      rdHours: Number(req.body.rdHours ?? 0),
      standardHourRate: req.body.standardHourRate !== undefined ? Number(req.body.standardHourRate) : undefined,
      projectHourRate: req.body.projectHourRate !== undefined ? Number(req.body.projectHourRate) : undefined,
      projectScaleFactor: req.body.projectScaleFactor !== undefined ? Number(req.body.projectScaleFactor) : undefined,
      seniorityLevel: typeof req.body.seniorityLevel === 'string' ? req.body.seniorityLevel : undefined,
      kpiScore: req.body.kpiScore !== undefined ? Number(req.body.kpiScore) : undefined,
      kpiRank: req.body.kpiRank,
      kpiMultipliers,
    });

    res.status(200).json({
      success: true,
      message: 'Mô phỏng lương 3P thành công (không lưu DB).',
      note: 'Mô hình lương 3P: P3 đã tích hợp thưởng/phạt hiệu suất theo hạng KPI.',
      data: result,
    });
  } catch (error: any) {
    console.error('Lỗi simulatePayrollWhatIf:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi mô phỏng lương What-if.',
      error: error.message,
    });
  }
};

// =========================================================================
// QUY TRÌNH DUYỆT KPI 7 BƯỚC KHÉP KÍN (ENTERPRISE 7-STEP WORKFLOW)
// =========================================================================

export interface WorkflowStepState {
  stepNumber: number;
  title: string;
  department: string;
  deadline: string;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'PENDING';
  assignedTo: string;
  approvedAt?: string | null;
  notes?: string | null;
}

const defaultWorkflowSteps: WorkflowStepState[] = [
  {
    stepNumber: 1,
    title: 'Xây dựng, đăng ký kế hoạch công việc & OKR/KPI đầu kỳ',
    department: 'Nhân viên dự án & Các bộ phận',
    deadline: 'Trước ngày 01 đầu kỳ',
    status: 'COMPLETED',
    assignedTo: 'Nhân viên dự án',
    approvedAt: '2026-10-01T08:00:00.000Z',
    notes: 'Toàn bộ nhân sự đã đăng ký OKR/KPI cá nhân và cam kết hạn mức công việc.',
  },
  {
    stepNumber: 2,
    title: 'Phân công dự án, chỉ tiêu R&D và định mức chuyên môn',
    department: 'Quản lý dự án PM & Phòng PMO',
    deadline: 'Trước ngày 05 đầu kỳ',
    status: 'COMPLETED',
    assignedTo: 'Quản lý dự án PM & PMO Lead',
    approvedAt: '2026-10-04T17:30:00.000Z',
    notes: 'Đã phân bổ định mức 660h quản trị, 200h dự án cốt lõi (600h chuẩn) và 500h R&D.',
  },
  {
    stepNumber: 3,
    title: 'Thống kê kết quả hoàn thành Task & nghiệm thu sản phẩm',
    department: 'Nhân viên dự án & QA/QC',
    deadline: 'Ngày cuối cùng của đợt đánh giá',
    status: 'COMPLETED',
    assignedTo: 'Nhân viên dự án & Tester',
    approvedAt: '2026-10-25T18:00:00.000Z',
    notes: 'Hệ thống tự động quét 100% Task DONE trên Kanban/Lịch và chốt giờ thực tế.',
  },
  {
    stepNumber: 4,
    title: 'Đánh giá hiệu suất & chấm điểm KPI thực tế của nhân sự',
    department: 'Trưởng phòng / Project Manager',
    deadline: 'Trước ngày 05 của tháng tiếp theo',
    status: 'COMPLETED',
    assignedTo: 'Trưởng phòng Chuyên môn & PM',
    approvedAt: '2026-10-26T10:00:00.000Z',
    notes: 'Bóc tách điểm hoàn thành (40%), đúng hạn (40%) và cộng điểm thưởng Manager (20%).',
  },
  {
    stepNumber: 5,
    title: 'Tổng hợp kết quả đánh giá, tỷ lệ hoàn thành chỉ tiêu toàn công ty',
    department: 'Phòng Nhân sự HR & PMO',
    deadline: 'Trước ngày 09 của tháng tiếp theo',
    status: 'COMPLETED',
    assignedTo: 'Phòng Nhân sự HR & PMO Lead',
    approvedAt: '2026-10-26T14:30:00.000Z',
    notes: 'Đã tổng hợp bảng xếp hạng Top 3, tỷ lệ hoàn thành định mức và đối soát khiếu nại.',
  },
  {
    stepNumber: 6,
    title: 'Phê duyệt kết quả KPI & quyết định xếp hạng thưởng',
    department: 'Ban Giám đốc - Tổng Giám Đốc Dương Chí Du',
    deadline: 'Ngày 10 của tháng tiếp theo',
    status: 'IN_PROGRESS',
    assignedTo: 'Tổng Giám Đốc Dương Chí Du',
    approvedAt: null,
    notes: 'Ban Giám đốc xem xét phê duyệt xếp hạng S/A/B/C/D, ký số và đóng mộc điện tử.',
  },
  {
    stepNumber: 7,
    title: 'Chi trả lương tháng, phụ cấp & thưởng KPI cho nhân sự',
    department: 'Phòng Tài chính - Kế toán',
    deadline: 'Theo kỳ trả lương của Doanh nghiệp (Ngày 15 hàng tháng)',
    status: 'PENDING',
    assignedTo: 'Kế toán trưởng & Phòng Tài chính',
    approvedAt: null,
    notes: 'Chuyển khoản lương chính thức, phụ cấp thu hút và tiền thưởng theo bảng lương 3P.',
  },
];

// Lưu trữ trạng thái quy trình theo kỳ (in-memory store an toàn)
const workflowStoreByPeriod = new Map<string, WorkflowStepState[]>();

function getOrCreateWorkflowSteps(period: string): WorkflowStepState[] {
  let steps = workflowStoreByPeriod.get(period);
  if (!steps) {
    steps = JSON.parse(JSON.stringify(defaultWorkflowSteps)) as WorkflowStepState[];
    workflowStoreByPeriod.set(period, steps);
  }
  return steps;
}

/**
 * 9. Lấy trạng thái quy trình phê duyệt 7 bước
 * GET /api/kpi/enterprise-workflow
 */
export const getEnterpriseWorkflow = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { normalizedPeriod } = parsePeriodRange(req.query.period);
    const steps = getOrCreateWorkflowSteps(normalizedPeriod);
    const currentActiveStep = steps.find((s) => s.status === 'IN_PROGRESS') || steps[steps.length - 1];

    res.status(200).json({
      success: true,
      period: normalizedPeriod,
      currentStepNumber: currentActiveStep?.stepNumber || 6,
      steps,
    });
  } catch (error: any) {
    console.error('Lỗi getEnterpriseWorkflow:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy quy trình duyệt KPI.',
      error: error.message,
    });
  }
};

/**
 * 10. Cập nhật trạng thái từng bước phê duyệt (Chuyển tiếp hoặc duyệt bước)
 * POST /api/kpi/enterprise-workflow/step
 */
export const updateEnterpriseWorkflowStep = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { period, stepNumber, action, notes, assignedTo } = req.body;
    const { normalizedPeriod } = parsePeriodRange(period);

    const steps = getOrCreateWorkflowSteps(normalizedPeriod);

    const targetStepNum = Number(stepNumber);
    const targetIndex = steps.findIndex((s) => s.stepNumber === targetStepNum);

    if (targetIndex === -1) {
      res.status(400).json({ success: false, message: 'Bước quy trình không hợp lệ.' });
      return;
    }

    if (action === 'APPROVE' || action === 'COMPLETE') {
      steps[targetIndex].status = 'COMPLETED';
      steps[targetIndex].approvedAt = new Date().toISOString();
      if (notes) steps[targetIndex].notes = notes;
      if (assignedTo) steps[targetIndex].assignedTo = assignedTo;

      // Kích hoạt bước kế tiếp nếu còn
      if (targetIndex + 1 < steps.length) {
        steps[targetIndex + 1].status = 'IN_PROGRESS';
      }
    } else if (action === 'RESET') {
      // Đặt lại từ đầu: BẮT BUỘC về Bước 1 (Đang thực hiện Bước 1), các Bước 2-7 chuyển sang "Chờ phê duyệt"
      const freshSteps = JSON.parse(JSON.stringify(defaultWorkflowSteps)) as WorkflowStepState[];
      freshSteps.forEach((s, idx) => {
        if (idx === 0) {
          s.status = 'IN_PROGRESS';
          s.approvedAt = null;
          s.notes = 'Đang tiến hành xây dựng, đăng ký kế hoạch công việc và OKR/KPI đầu kỳ.';
        } else {
          s.status = 'PENDING';
          s.approvedAt = null;
        }
      });
      workflowStoreByPeriod.set(normalizedPeriod, freshSteps);
      res.status(200).json({
        success: true,
        message: '🔄 Đã đặt lại quy trình 7 bước về Bước 1 (Đang thực hiện Bước 1) thành công!',
        steps: freshSteps,
      });
      return;
    } else if (action === 'SET_ACTIVE') {
      // Cho phép kích hoạt trực tiếp bất kỳ bước nào từ 1 đến 7
      steps.forEach((s, idx) => {
        if (idx < targetIndex) {
          s.status = 'COMPLETED';
          if (!s.approvedAt) s.approvedAt = new Date().toISOString();
        } else if (idx === targetIndex) {
          s.status = 'IN_PROGRESS';
        } else {
          s.status = 'PENDING';
          s.approvedAt = null;
        }
      });
      if (notes) steps[targetIndex].notes = notes;
    }

    workflowStoreByPeriod.set(normalizedPeriod, steps);

    // Ghi nhật ký hoạt động
    if (req.user?.id) {
      await logActivity({
        userId: req.user.id,
        action: 'WORKFLOW_STEP_UPDATED',
        entityType: 'KPI_WORKFLOW',
        entityId: `${normalizedPeriod}_STEP_${targetStepNum}`,
        description: `Cập nhật Bước ${targetStepNum} quy trình KPI: ${steps[targetIndex].title}`,
        metadata: { period: normalizedPeriod, stepNumber: targetStepNum, action },
      });
    }

    res.status(200).json({
      success: true,
      message: `Đã cập nhật tiến trình Bước ${targetStepNum} thành công`,
      steps,
    });
  } catch (error: any) {
    console.error('Lỗi updateEnterpriseWorkflowStep:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật bước quy trình.',
      error: error.message,
    });
  }
};
