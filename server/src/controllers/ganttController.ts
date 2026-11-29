import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { canAccessProject } from '../utils/projectAccess';
import { computeCriticalPath } from '../services/schedulingService';

/**
 * GET /api/projects/:projectId/gantt
 * Lấy dữ liệu Gantt & Đường găng (CPM) kèm Milestones của dự án
 */
export const getProjectGantt = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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

    const [project, tasks, dependencies, milestones] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          name: true,
          status: true,
          startDate: true,
          endDate: true,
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
          createdAt: true,
          estimatedHours: true,
          parentId: true,
          isParent: true,
          milestoneId: true,
          assignee: {
            select: {
              id: true,
              name: true,
              avatar: true,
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
        select: {
          id: true,
          taskId: true,
          dependsOnTaskId: true,
          type: true,
        },
      }),
      prisma.milestone.findMany({
        where: { projectId },
        select: {
          id: true,
          title: true,
          description: true,
          startDate: true,
          dueDate: true,
          status: true,
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    if (!project) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const gantt = computeCriticalPath(tasks, dependencies, project.startDate);

    res.status(200).json({
      success: true,
      data: {
        project,
        gantt,
        milestones,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tính toán biểu đồ Gantt và đường găng.',
      error: error.message,
    });
  }
};
