import { describe, expect, it } from 'vitest';
import { getTaskPermissions } from './useTaskPermissions';
import type { Task } from '@/services/taskService';

const projectTask: Task = {
  id: 'project-task',
  title: 'Project task',
  status: 'REVIEW',
  priority: 'MEDIUM',
  projectId: 'project-1',
  project: { id: 'project-1', name: 'Project', createdById: 'manager-1', departmentId: 'dept-1' },
  createdById: 'creator-1',
  assigneeId: 'employee-1',
  reviewerId: 'reviewer-1',
  createdAt: '',
  updatedAt: '',
};

const personalTask: Task = {
  ...projectTask,
  id: 'personal-task',
  project: { id: 'personal-project', name: 'Công việc cá nhân & Lịch hẹn' },
  projectId: 'personal-project',
  isPersonal: true,
  status: 'TODO',
  assigneeId: null,
  reviewerId: null,
  createdById: 'employee-1',
};

describe('getTaskPermissions', () => {
  it('grants project management to admins and same-department or owning managers', () => {
    expect(getTaskPermissions(projectTask, { id: 'admin', role: 'ADMIN' })).toMatchObject({
      canManage: true,
      canAssign: true,
      canEditSubtasks: true,
      canReview: true,
      canChangeStatus: true,
    });
    expect(getTaskPermissions(projectTask, { id: 'manager-2', role: 'MANAGER', departmentId: 'dept-1' }).canManage).toBe(true);
    expect(getTaskPermissions(projectTask, { id: 'manager-1', role: 'MANAGER', departmentId: 'dept-2' }).canManage).toBe(true);
    expect(getTaskPermissions(projectTask, { id: 'manager-2', role: 'MANAGER', departmentId: 'dept-2' })).toMatchObject({
      canManage: false,
      canAssign: false,
      canEditSubtasks: false,
      canReview: false,
    });
  });

  it('allows assigned employees to edit subtasks and change status, but not assign or review', () => {
    expect(getTaskPermissions(projectTask, { id: 'employee-1', role: 'EMPLOYEE', departmentId: 'dept-1' })).toMatchObject({
      canManage: false,
      canAssign: false,
      canEditSubtasks: true,
      canReview: false,
      canChangeStatus: true,
    });
    expect(getTaskPermissions(projectTask, { id: 'unrelated', role: 'EMPLOYEE' })).toMatchObject({
      canManage: false,
      canAssign: false,
      canEditSubtasks: false,
      canReview: false,
      canChangeStatus: false,
    });
  });

  it('grants review only to the assigned reviewer while the task awaits review', () => {
    expect(getTaskPermissions(projectTask, { id: 'reviewer-1', role: 'EMPLOYEE' })).toMatchObject({
      canReview: true,
      canChangeStatus: false,
    });
    expect(getTaskPermissions({ ...projectTask, status: 'TODO' }, { id: 'reviewer-1', role: 'EMPLOYEE' }).canReview).toBe(false);
  });

  it('limits personal tasks to owner status controls and disables project permissions', () => {
    expect(getTaskPermissions(personalTask, { id: 'employee-1', role: 'EMPLOYEE' })).toMatchObject({
      isOwnPersonal: true,
      canManage: false,
      canAssign: false,
      canEditSubtasks: false,
      canReview: false,
      canChangeStatus: true,
    });
    expect(getTaskPermissions(personalTask, { id: 'other', role: 'ADMIN' })).toMatchObject({
      isOwnPersonal: false,
      canManage: false,
      canAssign: false,
      canEditSubtasks: false,
      canReview: false,
      canChangeStatus: false,
    });
    expect(getTaskPermissions(undefined, undefined)).toMatchObject({
      canManage: false,
      canAssign: false,
      canEditSubtasks: false,
      canReview: false,
      canChangeStatus: false,
    });
  });
});
