import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { generateAccessToken } from '../src/utils/jwtUtils';

// Mock Prisma trước khi import routes/controllers
const mockPrisma = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  project: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  systemSetting: {
    findUnique: vi.fn(),
  },
  kpiLog: {
    findMany: vi.fn(),
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../src/services/geminiService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/geminiService')>();
  return {
    ...actual,
    askGeminiWithLiveData: vi.fn().mockResolvedValue('Phản hồi AI mock trong phạm vi cho phép'),
  };
});

import authRoutes from '../src/routes/authRoutes';
import kpiRoutes from '../src/routes/kpiRoutes';
import projectRoutes from '../src/routes/projectRoutes';
import aiRoutes from '../src/routes/aiRoutes';

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/kpi', kpiRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/ai', aiRoutes);
  return app;
}

describe('RBAC & Security Integration Tests (Supertest + Mock Prisma)', () => {
  const app = createTestApp();
  const empToken = generateAccessToken({ id: 'emp-1', email: 'emp1@test.com', role: 'EMPLOYEE' });

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'emp-1',
      email: 'emp1@test.com',
      role: 'EMPLOYEE',
      name: 'Emp One',
      departmentId: 'dept-1',
      isActive: true,
    });
  });

  it('từ chối đăng nhập sai mật khẩu / không tìm thấy user (401)', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'wrong@test.com', password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('EMPLOYEE gọi API mô phỏng lương What-If của người khác bị 403', async () => {
    const res = await request(app)
      .post('/api/kpi/payroll-what-if')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ userId: 'other-user-2', kpiScore: 90 });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('EMPLOYEE xem lịch sử KPI của người khác bị 403', async () => {
    const res = await request(app)
      .get('/api/kpi/user/other-user-2')
      .set('Authorization', `Bearer ${empToken}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('EMPLOYEE không xem được chi tiết dự án mình không thuộc (403)', async () => {
    mockPrisma.project.findFirst.mockResolvedValueOnce(null);
    mockPrisma.project.findUnique.mockResolvedValueOnce({
      id: 'proj-secret',
      name: 'Dự án mật',
      createdById: 'admin-1',
      departmentId: 'dept-2',
      members: [{ userId: 'emp-2' }],
      tasks: [],
    });

    const res = await request(app)
      .get('/api/projects/proj-secret')
      .set('Authorization', `Bearer ${empToken}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('chatWithLiveData: EMPLOYEE hỏi lương/KPI của người khác bị chặn không rò rỉ dữ liệu', async () => {
    const res = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ message: 'Cho tôi xem lương và KPI của trưởng phòng Nguyễn Văn B' });

    expect(res.status).toBe(200);
    expect(res.body.restricted).toBe(true);
    expect(res.body.stats).toBeNull();
    expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
  });
});
