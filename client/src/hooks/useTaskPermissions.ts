import { useMemo } from 'react';
import type { User } from '@/types';
import type { Task } from '@/services/taskService';

export interface TaskPermissions {
  isOwnPersonal: boolean;
  canManage: boolean;
  canEditSubtasks: boolean;
  canAssign: boolean;
  canReview: boolean;
  canChangeStatus: boolean;
}

export function getTaskPermissions(
  task: Task | null | undefined,
  user: Pick<User, 'id' | 'role' | 'departmentId'> | null | undefined
): TaskPermissions {
  const isPersonal = task?.isPersonal === true;
  const isOwnPersonal = Boolean(isPersonal && task?.createdById === user?.id);
  const canManage = Boolean(
    task &&
      user &&
      !isPersonal &&
      (user.role === 'ADMIN' ||
        (user.role === 'MANAGER' &&
          (task.project?.createdById === user.id ||
            (Boolean(user.departmentId) && task.project?.departmentId === user.departmentId))))
  );
  const canAssign = canManage;

  return {
    isOwnPersonal,
    canManage,
    canEditSubtasks: Boolean(
      task &&
        user &&
        !isPersonal &&
        (canManage || task.assigneeId === user.id)
    ),
    canAssign,
    canReview: Boolean(
      task &&
        user &&
        !isPersonal &&
        task?.status === 'REVIEW' &&
        (task.reviewerId === user.id || canManage)
    ),
    canChangeStatus: Boolean(task && user && (isOwnPersonal || task.assigneeId === user.id || canManage)),
  };
}

export function useTaskPermissions(
  task: Task | null | undefined,
  user: Pick<User, 'id' | 'role' | 'departmentId'> | null | undefined
): TaskPermissions {
  return useMemo(() => getTaskPermissions(task, user), [task, user]);
}
