import { NextFunction, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from './authMiddleware';
import { isPersonalProject } from '../utils/personalProject';

export async function rejectPersonalProject(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const projectId = String(
      req.params.projectId ||
      req.params.id ||
      req.query.projectId ||
      req.body?.projectId ||
      ''
    ).trim();
    if (!projectId) {
      next();
      return;
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true },
    });
    if (isPersonalProject(project)) {
      res.status(404).json({ success: false, message: 'Dự án không tồn tại.' });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}
