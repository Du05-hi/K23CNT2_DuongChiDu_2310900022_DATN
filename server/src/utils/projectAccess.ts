import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthUser } from '../middlewares/authMiddleware';
import { excludePersonalProjectWhere, isPersonalProject } from './personalProject';

export async function canAccessProject(user: AuthUser, projectId: string): Promise<boolean> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, createdById: true },
  });
  if (!project) return false;
  if (isPersonalProject(project)) {
    return project.createdById === user.id;
  }

  if (user.role === 'ADMIN') {
    return true;
  }

  const scope: Prisma.ProjectWhereInput[] = [
    { createdById: user.id },
    { members: { some: { userId: user.id } } },
    { tasks: { some: { assigneeId: user.id } } },
  ];

  if (user.role === 'MANAGER' && user.departmentId) {
    scope.push({ departmentId: user.departmentId });
  }

  return Boolean(await prisma.project.findFirst({
    where: { id: projectId, AND: [excludePersonalProjectWhere, { OR: scope }] },
    select: { id: true },
  }));
}

export async function canManageProject(user: AuthUser, projectId: string): Promise<boolean> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true },
  });
  if (!project || isPersonalProject(project)) return false;
  if (user.role === 'ADMIN') {
    return true;
  }
  if (user.role !== 'MANAGER') return false;

  const scope: Prisma.ProjectWhereInput[] = [{ createdById: user.id }];
  if (user.departmentId) scope.push({ departmentId: user.departmentId });

  return Boolean(await prisma.project.findFirst({
    where: { id: projectId, AND: [excludePersonalProjectWhere, { OR: scope }] },
    select: { id: true },
  }));
}

/**
 * Kiểm tra quyền quản lý dự án: ADMIN, MANAGER phụ trách dự án/phòng ban,
 * hoặc thành viên có vai trò PROJECT_MANAGER trong dự án.
 */
export async function canManageProjectOrProjectManager(
  user: AuthUser,
  projectId: string
): Promise<boolean> {
  if (await canManageProject(user, projectId)) {
    return true;
  }

  return Boolean(
    await prisma.project.findFirst({
      where: {
        id: projectId,
        AND: [excludePersonalProjectWhere],
        members: {
          some: {
            userId: user.id,
            role: 'PROJECT_MANAGER',
          },
        },
      },
      select: { id: true },
    })
  );
}
