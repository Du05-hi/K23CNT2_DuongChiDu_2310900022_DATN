import { createServer, type Server as HttpServer } from 'http';
import path from 'path';
import { createRequire } from 'module';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  findTask: vi.fn(),
  canAccessProject: vi.fn(),
  canManageProject: vi.fn(),
}));

vi.mock('../src/config/prisma', () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    task: { findFirst: mocks.findTask },
  },
}));

vi.mock('../src/config/env', () => ({
  allowedOrigins: ['http://127.0.0.1'],
  env: { JWT_ACCESS_SECRET: 'socket-test-secret-not-for-production' },
}));

vi.mock('../src/utils/projectAccess', () => ({
  canAccessProject: mocks.canAccessProject,
  canManageProject: mocks.canManageProject,
}));

import { configureSocket } from '../src/config/socket';

type TestSocket = {
  once(event: string, callback: (payload?: unknown) => void): void;
  emit(event: string, payload?: unknown): void;
  disconnect(): void;
};

const requireFromClient = createRequire(path.resolve(process.cwd(), '../client/package.json'));
const socketClientModule = requireFromClient('socket.io-client') as {
  io: (url: string, options: { auth?: { token?: string }; transports: string[] }) => TestSocket;
};
const JWT_SECRET = 'socket-test-secret-not-for-production';
const testServers: Array<{ io: ReturnType<typeof configureSocket>; http: HttpServer }> = [];

function createTestServer() {
  const http = createServer();
  const io = configureSocket(http);
  testServers.push({ io, http });
  return new Promise<{ io: typeof io; url: string }>((resolve) => {
    http.listen(0, '127.0.0.1', () => {
      const address = http.address();
      if (!address || typeof address === 'string') throw new Error('Socket test server did not bind a TCP port.');
      resolve({ io, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

function connect(url: string, userId: string): TestSocket {
  const token = jwt.sign({ id: userId, email: `${userId}@test.local`, role: 'EMPLOYEE' }, JWT_SECRET);
  return socketClientModule.io(url, { auth: { token }, transports: ['websocket'] });
}

function waitForConnection(socket: TestSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (error) => reject(error));
  });
}

describe('L8: Socket.IO multi-session behavior with mocked persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUser.mockImplementation(({ where }: { where: { id: string } }) => Promise.resolve({
      id: where.id,
      email: `${where.id}@test.local`,
      role: where.id === 'admin' ? 'ADMIN' : where.id === 'manager' ? 'MANAGER' : 'EMPLOYEE',
      isActive: true,
      departmentId: 'department-1',
    }));
    mocks.canAccessProject.mockResolvedValue(true);
    mocks.canManageProject.mockImplementation((user: { role: string }) => Promise.resolve(user.role !== 'EMPLOYEE'));
    mocks.findTask.mockResolvedValue({
      id: 'task-1',
      projectId: 'project-1',
      status: 'IN_PROGRESS',
      position: 1,
      assigneeId: 'employee',
    });
  });

  afterEach(async () => {
    for (const { io } of testServers.splice(0)) {
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  });

  it('rejects a client without an access token', async () => {
    const { io, url } = await createTestServer();
    const client = socketClientModule.io(url, { transports: ['websocket'] });
    const connectError = new Promise<unknown>((resolve) => client.once('connect_error', resolve));

    await expect(connectError).resolves.toBeTruthy();
    client.disconnect();
    io.close();
  });

  it('authenticates admin, manager, employee and broadcasts an assigned task move to both peers', async () => {
    const { io, url } = await createTestServer();
    const clients = ['admin', 'manager', 'employee'].map((userId) => connect(url, userId));
    await Promise.all(clients.map(waitForConnection));

    const roomReady = clients.map((client) => new Promise<unknown>((resolve) => client.once('room_ready', resolve)));
    clients.forEach((client) => client.emit('join_project', { projectId: 'project-1' }));
    await vi.waitFor(() => expect(mocks.canAccessProject).toHaveBeenCalledTimes(3));
    io.to('project:project-1').emit('room_ready', { projectId: 'project-1' });
    await expect(Promise.all(roomReady)).resolves.toHaveLength(3);

    const adminUpdate = new Promise<unknown>((resolve) => clients[0].once('task_updated', resolve));
    const managerUpdate = new Promise<unknown>((resolve) => clients[1].once('task_updated', resolve));
    clients[2].emit('task_moved', {
      projectId: 'project-1',
      taskId: 'task-1',
      status: 'IN_PROGRESS',
      position: 1,
    });

    const [adminEvent, managerEvent] = await Promise.all([adminUpdate, managerUpdate]);
    expect(adminEvent).toMatchObject({ movedBy: 'employee', task: { id: 'task-1' } });
    expect(managerEvent).toMatchObject({ movedBy: 'employee', task: { id: 'task-1' } });
    expect(mocks.findTask).toHaveBeenCalledOnce();
    clients.forEach((client) => client.disconnect());
  });
});
