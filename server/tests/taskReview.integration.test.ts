import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { generateAccessToken } from '../src/utils/jwtUtils';

const mocks = vi.hoisted(() => ({
  prisma: {
    user: { findUnique: vi.fn() },
    task: { findUnique: vi.fn(), update: vi.fn() },
    project: { findUnique: vi.fn(), findFirst: vi.fn() },
    taskDependency: { findMany: vi.fn() },
    taskChecklist: { findMany: vi.fn() },
    projectMember: { upsert: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    kpiLog: { findUnique: vi.fn(), upsert: vi.fn() },
  },
  logActivity: vi.fn().mockResolvedValue(undefined),
  createNotification: vi.fn().mockResolvedValue(undefined),
  sendRealtimeNotification: vi.fn(),
}));

vi.mock('../src/config/prisma', () => ({ prisma: mocks.prisma }));
vi.mock('../src/services/activityLogService', () => ({ logActivity: mocks.logActivity }));
vi.mock('../src/services/notificationService', () => ({
  createNotification: mocks.createNotification,
  sendRealtimeNotification: mocks.sendRealtimeNotification,
}));

import taskRoutes from '../src/routes/taskRoutes';

const project = {
  id: 'project-1',
  name: 'Project Alpha',
  departmentId: 'dept-1',
  createdById: 'manager-1',
};

const projectTask = {
  id: 'task-1',
  title: 'Reviewable project task',
  projectId: project.id,
  project,
  status: 'REVIEW',
  assigneeId: 'employee-1',
  reviewerId: 'reviewer-1',
  createdById: 'creator-1',
  dueDate: null,
  position: 0,
};

const personalTask = {
  ...projectTask,
  id: 'personal-task-1',
  projectId: 'personal-project-1',
  project: { id: 'personal-project-1', name: 'Công việc cá nhân & Lịch hẹn' },
  status: 'TODO',
  assigneeId: 'owner-1',
  reviewerId: null,
  createdById: 'owner-1',
};

const app = express();
app.use(express.json());
app.use('/api/tasks', taskRoutes);

function token(id: string, role: string) {
  return generateAccessToken({ id, email: `${id}@example.test`, role });
}

describe('Task review and personal status API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      email: `${where.id}@example.test`,
      role: where.id === 'manager-1' ? 'MANAGER' : where.id === 'admin-1' ? 'ADMIN' : 'EMPLOYEE',
      name: where.id,
      departmentId: 'dept-1',
      isActive: true,
    }));
    mocks.prisma.project.findUnique.mockResolvedValue(project);
    mocks.prisma.project.findFirst.mockResolvedValue({ id: project.id });
    mocks.prisma.taskDependency.findMany.mockResolvedValue([]);
    mocks.prisma.taskChecklist.findMany.mockResolvedValue([]);
    mocks.prisma.projectMember.findUnique.mockResolvedValue({ id: 'member-1' });
    mocks.prisma.kpiLog.findUnique.mockResolvedValue(null);
    mocks.prisma.kpiLog.upsert.mockResolvedValue({});
    mocks.prisma.task.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === personalTask.id) return personalTask;
      return projectTask;
    });
    mocks.prisma.task.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...projectTask,
      ...data,
    }));
  });

  it('returns 400 when a task status is invalid', async () => {
    const managerToken = token('manager-1', 'MANAGER');
    const response = await request(app)
      .put('/api/tasks/task-1/status')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'INVALID_STATUS' });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('Trạng thái công việc không hợp lệ');
    expect(mocks.prisma.task.update).not.toHaveBeenCalled();
  });

  it('returns 400 for an invalid task status through PATCH', async () => {
    const response = await request(app)
      .patch('/api/tasks/task-1/status')
      .set('Authorization', `Bearer ${token('manager-1', 'MANAGER')}`)
      .send({ status: 'INVALID_STATUS' });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('Trạng thái công việc không hợp lệ');
    expect(mocks.prisma.task.update).not.toHaveBeenCalled();
  });

  it('returns 400 for negative and fractional task positions', async () => {
    const managerToken = token('manager-1', 'MANAGER');
    const invalidPositionResponse = await request(app)
      .patch('/api/tasks/task-1/status')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'TODO', position: -1 });

    expect(invalidPositionResponse.status).toBe(400);
    expect(invalidPositionResponse.body.message).toBe('Vị trí công việc phải là số nguyên không âm.');
    expect(mocks.prisma.task.update).not.toHaveBeenCalled();

    const fractionalPositionResponse = await request(app)
      .patch('/api/tasks/task-1/status')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'TODO', position: 1.5 });

    expect(fractionalPositionResponse.status).toBe(400);
    expect(mocks.prisma.task.update).not.toHaveBeenCalled();
  });

  it('rejects review approval for personal tasks and tasks not in REVIEW', async () => {
    mocks.prisma.task.findUnique.mockResolvedValue({
      ...personalTask,
      createdById: 'admin-1',
    });
    const personalResponse = await request(app)
      .post(`/api/tasks/${personalTask.id}/review-approve`)
      .set('Authorization', `Bearer ${token('admin-1', 'ADMIN')}`);
    expect(personalResponse.status).toBe(400);
    expect(personalResponse.body.message).toBe('Việc cá nhân không cần nghiệm thu.');

    mocks.prisma.task.findUnique.mockResolvedValue({
      ...projectTask,
      status: 'TODO',
    });
    const todoResponse = await request(app)
      .post('/api/tasks/task-1/review-approve')
      .set('Authorization', `Bearer ${token('manager-1', 'MANAGER')}`);
    expect(todoResponse.status).toBe(400);
    expect(todoResponse.body.message).toBe('Công việc chưa ở trạng thái chờ nghiệm thu.');
  });

  it('allows an in-scope manager to approve and denies a non-reviewer employee', async () => {
    const managerResponse = await request(app)
      .post('/api/tasks/task-1/review-approve')
      .set('Authorization', `Bearer ${token('manager-1', 'MANAGER')}`);
    expect(managerResponse.status).toBe(200);
    expect(managerResponse.body.data.status).toBe('DONE');

    const employeeResponse = await request(app)
      .post('/api/tasks/task-1/review-approve')
      .set('Authorization', `Bearer ${token('employee-1', 'EMPLOYEE')}`);
    expect(employeeResponse.status).toBe(403);
  });

  it('lets the personal-task owner complete without recording KPI and hides it from other users', async () => {
    const ownerResponse = await request(app)
      .patch(`/api/tasks/${personalTask.id}/status`)
      .set('Authorization', `Bearer ${token('owner-1', 'EMPLOYEE')}`)
      .send({ status: 'DONE' });
    expect(ownerResponse.status).toBe(200);
    expect(ownerResponse.body.data.status).toBe('DONE');
    expect(mocks.prisma.kpiLog.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.kpiLog.upsert).not.toHaveBeenCalled();

    const otherResponse = await request(app)
      .patch(`/api/tasks/${personalTask.id}/status`)
      .set('Authorization', `Bearer ${token('employee-1', 'EMPLOYEE')}`)
      .send({ status: 'DONE' });
    expect(otherResponse.status).toBe(404);
  });

  it('lets the personal-task owner update editable details and keeps other users at 404', async () => {
    const dueDate = '2026-12-20T14:45:00.000Z';
    const ownerResponse = await request(app)
      .put(`/api/tasks/${personalTask.id}`)
      .set('Authorization', `Bearer ${token('owner-1', 'EMPLOYEE')}`)
      .send({
        title: 'Việc cá nhân đã sửa',
        description: 'Mô tả đã cập nhật',
        priority: 'URGENT',
        dueDate,
        estimatedHours: 3.5,
        actualHours: 0,
      });

    expect(ownerResponse.status).toBe(200);
    expect(mocks.prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: personalTask.id },
        data: expect.objectContaining({
          title: 'Việc cá nhân đã sửa',
          description: 'Mô tả đã cập nhật',
          priority: 'URGENT',
          dueDate: new Date(dueDate),
          estimatedHours: 3.5,
          actualHours: 0,
        }),
      })
    );

    const otherResponse = await request(app)
      .put(`/api/tasks/${personalTask.id}`)
      .set('Authorization', `Bearer ${token('employee-1', 'EMPLOYEE')}`)
      .send({ title: 'Không được phép sửa' });
    expect(otherResponse.status).toBe(404);
    expect(mocks.prisma.task.update).toHaveBeenCalledTimes(1);
  });
});
