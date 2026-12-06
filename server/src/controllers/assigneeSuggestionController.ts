import { Response } from 'express';
import { TaskCategory } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { canManageProjectOrProjectManager } from '../utils/projectAccess';
import { excludePersonalProjectWhere, excludePersonalTaskWhere } from '../utils/personalProject';
import { sendError, sendSuccess } from '../utils/responseHelper';
import {
  AssigneeCandidateInput,
  suggestAssignees,
} from '../services/assigneeSuggestionService';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_WEEKLY_CAPACITY = 40;

/**
 * GET /api/tasks/assignee-suggestions
 * Gợi ý Top N người phụ trách phù hợp nhất cho task trong dự án.
 * Chỉ ADMIN, MANAGER (phụ trách dự án/phòng ban) hoặc PROJECT_MANAGER của dự án được gọi.
 */
export const getAssigneeSuggestions = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      sendError(res, 'Chưa xác thực người dùng.', 401);
      return;
    }

    const projectId = String(req.query.projectId || '').trim();
    const category = (req.query.category as TaskCategory | undefined) || 'CORE_PROJECT';
    const priority = req.query.priority ? String(req.query.priority) : undefined;
    const dueDate = req.query.dueDate ? String(req.query.dueDate) : undefined;
    const estimatedHours =
      req.query.estimatedHours !== undefined ? Number(req.query.estimatedHours) : undefined;
    const topN = req.query.topN !== undefined ? Number(req.query.topN) : 3;

    const project = await prisma.project.findUnique({
      where: { id: projectId, AND: [excludePersonalProjectWhere] },
      select: {
        id: true,
        members: {
          where: {
            role: { in: ['MEMBER', 'PROJECT_MANAGER'] },
            user: { isActive: true },
          },
          select: {
            role: true,
            user: {
              select: {
                id: true,
                name: true,
                isActive: true,
              },
            },
          },
        },
      },
    });

    if (!project) {
      sendError(res, 'Không tìm thấy dự án.', 404);
      return;
    }

    const hasPermission = await canManageProjectOrProjectManager(user, projectId);
    if (!hasPermission) {
      sendError(
        res,
        'Bạn không có quyền xem gợi ý người phụ trách cho dự án này.',
        403
      );
      return;
    }

    if (project.members.length === 0) {
      sendSuccess(
        res,
        {
          projectId,
          weeklyCapacity: DEFAULT_WEEKLY_CAPACITY,
          suggestions: [],
        },
        'Dự án chưa có thành viên phù hợp để gợi ý.'
      );
      return;
    }

    const candidateIds = project.members.map((m) => m.user.id);
    const now = new Date();
    const next7Days = new Date(now.getTime() + 7 * MS_PER_DAY);

    // Lấy dữ liệu theo lô (tránh N+1)
    const [settings, openTasks, doneSameCategoryTasks, kpiLogs, approvedLeaves] =
      await Promise.all([
        prisma.systemSetting.findMany({
          where: {
            key: { in: ['DEFAULT_SPRINT_CAPACITY', 'WEEKLY_CAPACITY'] },
          },
          select: { key: true, value: true },
        }),
        prisma.task.findMany({
          where: {
            assigneeId: { in: candidateIds },
            status: { not: 'DONE' },
            ...excludePersonalTaskWhere,
          },
          select: {
            assigneeId: true,
            estimatedHours: true,
            actualHours: true,
            dueDate: true,
          },
        }),
        prisma.task.findMany({
          where: {
            assigneeId: { in: candidateIds },
            status: 'DONE',
            category,
            ...excludePersonalTaskWhere,
          },
          select: {
            assigneeId: true,
            projectId: true,
          },
        }),
        prisma.kpiLog.findMany({
          where: {
            userId: { in: candidateIds },
          },
          orderBy: { period: 'desc' },
          select: {
            userId: true,
            period: true,
            tasksCompleted: true,
            tasksOnTime: true,
          },
        }),
        prisma.approvalRequest.findMany({
          where: {
            requesterId: { in: candidateIds },
            type: 'LEAVE',
            status: 'APPROVED',
          },
          select: {
            requesterId: true,
            startDate: true,
            endDate: true,
          },
        }),
      ]);

    const weeklyCapSetting =
      settings.find((s) => s.key === 'WEEKLY_CAPACITY') ??
      settings.find((s) => s.key === 'DEFAULT_SPRINT_CAPACITY');
    const parsedCap = weeklyCapSetting ? Number(weeklyCapSetting.value) : NaN;
    const weeklyCapacity =
      Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : DEFAULT_WEEKLY_CAPACITY;

    // Gom nhóm dữ liệu theo userId trong bộ nhớ
    const openCountMap = new Map<string, number>();
    const remHoursMap = new Map<string, number>();
    for (const t of openTasks) {
      if (!t.assigneeId) continue;
      openCountMap.set(t.assigneeId, (openCountMap.get(t.assigneeId) || 0) + 1);
      if (!t.dueDate || t.dueDate.getTime() <= next7Days.getTime()) {
        const rem = Math.max(0, (t.estimatedHours ?? 0) - (t.actualHours ?? 0));
        remHoursMap.set(t.assigneeId, (remHoursMap.get(t.assigneeId) || 0) + rem);
      }
    }

    const expTotalMap = new Map<string, number>();
    const expProjMap = new Map<string, number>();
    for (const t of doneSameCategoryTasks) {
      if (!t.assigneeId) continue;
      expTotalMap.set(t.assigneeId, (expTotalMap.get(t.assigneeId) || 0) + 1);
      if (t.projectId === projectId) {
        expProjMap.set(t.assigneeId, (expProjMap.get(t.assigneeId) || 0) + 1);
      }
    }

    const kpiMap = new Map<
      string,
      Array<{ period: string; tasksCompleted: number; tasksOnTime: number }>
    >();
    for (const log of kpiLogs) {
      const list = kpiMap.get(log.userId) || [];
      if (list.length < 3) {
        list.push({
          period: log.period,
          tasksCompleted: log.tasksCompleted,
          tasksOnTime: log.tasksOnTime,
        });
        kpiMap.set(log.userId, list);
      }
    }

    const leaveMap = new Map<
      string,
      Array<{ startDate: Date | null; endDate: Date | null }>
    >();
    for (const lv of approvedLeaves) {
      const list = leaveMap.get(lv.requesterId) || [];
      list.push({ startDate: lv.startDate, endDate: lv.endDate });
      leaveMap.set(lv.requesterId, list);
    }

    const candidates: AssigneeCandidateInput[] = project.members.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      isActive: m.user.isActive,
      projectRole: m.role,
      openTasksCount: openCountMap.get(m.user.id) || 0,
      remainingHoursNext7Days: remHoursMap.get(m.user.id) || 0,
      kpiLogs: kpiMap.get(m.user.id) || [],
      doneSameCategoryCount: expTotalMap.get(m.user.id) || 0,
      doneSameCategoryInProjectCount: expProjMap.get(m.user.id) || 0,
      approvedLeaves: leaveMap.get(m.user.id) || [],
    }));

    const suggestions = suggestAssignees(
      {
        projectId,
        category,
        priority,
        dueDate,
        estimatedHours,
      },
      candidates,
      {
        topN: Number.isFinite(topN) ? topN : 3,
        weeklyCapacityHours: weeklyCapacity,
        now,
      }
    );

    sendSuccess(
      res,
      {
        projectId,
        weeklyCapacity,
        suggestions,
      },
      'Gợi ý người phụ trách thành công.'
    );
  } catch (err: any) {
    console.error('Lỗi gợi ý người phụ trách:', err?.message || err);
    sendError(res, 'Không thể tải gợi ý người phụ trách.', 500);
  }
};
