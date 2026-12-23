import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../src/middlewares/authMiddleware';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  updateUser: vi.fn(),
  logActivity: vi.fn(),
}));

vi.mock('../src/config/prisma', () => ({
  prisma: {
    user: {
      findUnique: mocks.findUser,
      update: mocks.updateUser,
    },
  },
}));

vi.mock('../src/services/activityLogService', () => ({
  logActivity: mocks.logActivity,
}));

import { toggleUserStatus } from '../src/controllers/userController';

describe('L8: khóa tài khoản giữa phiên Socket.IO', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUser.mockResolvedValue({
      id: 'employee',
      email: 'employee@test.local',
      name: 'Test Employee',
      isActive: true,
    });
    mocks.updateUser.mockResolvedValue({
      id: 'employee',
      email: 'employee@test.local',
      name: 'Test Employee',
      isActive: false,
    });
    mocks.logActivity.mockResolvedValue(undefined);
  });

  it('disconnects every active socket for the user when admin locks the account', async () => {
    const io = { in: vi.fn().mockReturnThis(), disconnectSockets: vi.fn() };
    const req = {
      params: { id: 'employee' },
      user: { id: 'admin', email: 'admin@test.local', role: 'ADMIN' },
      app: { get: vi.fn(() => io) },
    } as AuthenticatedRequest;
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;

    await toggleUserStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(io.in).toHaveBeenCalledWith('user:employee');
    expect(io.disconnectSockets).toHaveBeenCalledWith(true);
  });
});
