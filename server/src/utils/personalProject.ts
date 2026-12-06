import { Prisma } from '@prisma/client';

export const PERSONAL_PROJECT_NAME = 'Công việc cá nhân & Lịch hẹn';

export function isPersonalProject(
  project: { name?: string | null } | null | undefined
): boolean {
  return project?.name === PERSONAL_PROJECT_NAME;
}

export const personalProjectWhere: Prisma.ProjectWhereInput = {
  name: PERSONAL_PROJECT_NAME,
};

export const excludePersonalProjectWhere: Prisma.ProjectWhereInput = {
  NOT: personalProjectWhere,
};

export const personalProjectTaskWhere: Prisma.TaskWhereInput = {
  project: personalProjectWhere,
};

export const excludePersonalTaskWhere: Prisma.TaskWhereInput = {
  project: excludePersonalProjectWhere,
};
