import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { canAccessProject } from '../utils/projectAccess';
import { computeCriticalPath } from '../services/schedulingService';
import { computeTaskRisk, RiskLevel } from '../services/riskScoreService';
import { excludePersonalTaskWhere } from '../utils/personalProject';

/**
 * GET /api/projects/:projectId/risks
 * Tính điểm rủi ro trễ hạn cho toàn bộ task trong dự án (truy vấn theo lô, tránh N+1).
 */
export const getProjectRisks = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      return;
    }

    const projectId = req.params.projectId || req.params.id;
    const hasAccess = await canAccessProject(user, projectId);
    if (!hasAccess) {
      res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập dự án này.' });
      return;
    }

    // 1. Lấy toàn bộ tasks trong dự án kèm checklist và dependencies theo lô
    const [project, tasks, dependencies] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, startDate: true },
      }),
      prisma.task.findMany({
        where: { projectId },
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          startDate: true,
          createdAt: true,
          dueDate: true,
          estimatedHours: true,
          actualHours: true,
          assigneeId: true,
          reviewerId: true,
          parentId: true,
          isParent: true,
          assignee: {
            select: { id: true, name: true, avatar: true },
          },
          checklists: {
            select: { isCompleted: true },
          },
          dependencies: {
            select: {
              type: true,
              dependsOnTask: {
                select: { id: true, status: true },
              },
            },
          },
        },
      }),
      prisma.taskDependency.findMany({
        where: {
          task: { projectId },
          dependsOnTask: { projectId },
        },
        select: { id: true, taskId: true, dependsOnTaskId: true, type: true },
      }),
    ]);

    if (!project) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const taskIds = tasks.map((t) => t.id);
    const assigneeIds = [...new Set(tasks.map((t) => t.assigneeId).filter((id): id is string => Boolean(id)))];

    // 2. Truy vấn theo lô: số lần xin gia hạn + tải hiện tại của các assignee
    const [extendApprovals, openAssigneeTasks] = await Promise.all([
      taskIds.length > 0
        ? prisma.approvalRequest.groupBy({
            by: ['taskId'],
            where: {
              taskId: { in: taskIds },
              type: 'EXTEND_DEADLINE',
            },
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
            select: {
              assigneeId: true,
              estimatedHours: true,
              actualHours: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const extendCountMap = new Map<string, number>();
    for (const row of extendApprovals) {
      if (row.taskId) extendCountMap.set(row.taskId, row._count._all);
    }

    const assigneeLoadMap = new Map<string, { openCount: number; remainingHours: number }>();
    for (const ot of openAssigneeTasks) {
      if (!ot.assigneeId) continue;
      const cur = assigneeLoadMap.get(ot.assigneeId) || { openCount: 0, remainingHours: 0 };
      cur.openCount += 1;
      cur.remainingHours += Math.max(0, (ot.estimatedHours ?? 0) - (ot.actualHours ?? 0));
      assigneeLoadMap.set(ot.assigneeId, cur);
    }

    // 3. Tính đường găng CPM trong bộ nhớ
    const cpm = computeCriticalPath(tasks, dependencies, project.startDate);
    const criticalSet = new Set(cpm.criticalTaskIds);
    const now = new Date();

    // 4. Tính điểm rủi ro từng task
    const results = tasks.map((t) => {
      const checklistTotal = t.checklists.length;
      const checklistCompleted = t.checklists.filter((c) => c.isCompleted).length;
      const unfinishedPredecessorsCount = t.dependencies.filter(
        (d) => d.type !== 'RELATES_TO' && d.dependsOnTask.status !== 'DONE'
      ).length;
      const load = t.assigneeId ? assigneeLoadMap.get(t.assigneeId) : undefined;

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
        checklistTotal,
        checklistCompleted,
        assigneeOpenTasksCount: load?.openCount ?? 0,
        assigneeRemainingHours: load?.remainingHours ?? 0,
        extendDeadlineCount: extendCountMap.get(t.id) ?? 0,
        unfinishedPredecessorsCount,
        isCriticalPath: criticalSet.has(t.id),
        now,
      });

      return {
        ...risk,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        projectId: project.id,
        projectName: project.name,
        assignee: t.assignee,
      };
    });

    results.sort((a, b) => b.score - a.score);

    const counts: Record<RiskLevel, number> = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
    let scoreSum = 0;
    for (const r of results) {
      counts[r.level] += 1;
      scoreSum += r.score;
    }

    res.status(200).json({
      success: true,
      data: {
        projectId: project.id,
        projectName: project.name,
        tasks: results,
        summary: {
          total: results.length,
          critical: counts.CRITICAL,
          high: counts.HIGH,
          medium: counts.MEDIUM,
          low: counts.LOW,
          averageScore: results.length > 0 ? Math.round(scoreSum / results.length) : 0,
        },
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tính điểm rủi ro công việc.',
      error: error.message,
    });
  }
};
