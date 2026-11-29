import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { canAccessProject } from '../utils/projectAccess';
import { computeBurndown, computeEvm, DEFAULT_EVM_HOURLY_RATE } from '../services/evmService';

async function getEvmHourlyRateFromSettings(): Promise<number> {
  try {
    const setting = await prisma.systemSetting.findFirst({
      where: {
        key: { in: ['EVM_HOURLY_RATE', 'HOURLY_RATE'] },
      },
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

/**
 * GET /api/reports/projects/:projectId/burndown
 * Thành viên dự án đều xem được (kiểm tra qua canAccessProject).
 */
export const getProjectBurndown = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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

    const [project, tasks] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, startDate: true, endDate: true },
      }),
      prisma.task.findMany({
        where: { projectId },
        select: {
          id: true,
          title: true,
          status: true,
          startDate: true,
          dueDate: true,
          createdAt: true,
          estimatedHours: true,
          actualHours: true,
          isParent: true,
          completedAt: true,
          updatedAt: true,
        },
      }),
    ]);

    if (!project) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const burndown = computeBurndown(tasks, project.startDate, project.endDate, new Date());

    res.status(200).json({
      success: true,
      data: {
        project,
        burndown,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tính toán biểu đồ Burndown.',
      error: error.message,
    });
  }
};

/**
 * GET /api/reports/projects/:projectId/evm
 * Chỉ ADMIN / MANAGER (trong phạm vi dự án được phép truy cập).
 */
export const getProjectEvm = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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

    const [project, tasks, workLogs, hourlyRate] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, startDate: true, endDate: true },
      }),
      prisma.task.findMany({
        where: { projectId },
        select: {
          id: true,
          title: true,
          status: true,
          startDate: true,
          dueDate: true,
          createdAt: true,
          estimatedHours: true,
          actualHours: true,
          isParent: true,
          completedAt: true,
          updatedAt: true,
        },
      }),
      prisma.workLog.findMany({
        where: { task: { projectId } },
        select: { hours: true, loggedDate: true },
      }),
      getEvmHourlyRateFromSettings(),
    ]);

    if (!project) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }

    const evm = computeEvm(tasks, workLogs, project.startDate, project.endDate, new Date(), hourlyRate);

    res.status(200).json({
      success: true,
      data: {
        project,
        evm,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tính toán chỉ số EVM.',
      error: error.message,
    });
  }
};
