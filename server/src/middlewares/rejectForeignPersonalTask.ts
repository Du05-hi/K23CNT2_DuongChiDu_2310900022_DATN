import { NextFunction, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from './authMiddleware';
import { isPersonalProject } from '../utils/personalProject';

export async function rejectForeignPersonalTask(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const taskId = req.params.id;
    if (!taskId || !req.user) {
      next();
      return;
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        createdById: true,
        project: { select: { name: true } },
      },
    });
    if (task && isPersonalProject(task.project) && task.createdById !== req.user.id) {
      res.status(404).json({ success: false, message: 'Công việc không tồn tại.' });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}
