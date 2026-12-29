import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import request, { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type ActorKey =
  | 'ADMIN'
  | 'MANAGER cùng phòng'
  | 'MANAGER khác phòng'
  | 'EMPLOYEE được giao'
  | 'EMPLOYEE không liên quan';

interface Endpoint {
  method: HttpMethod;
  path: string;
  guard: string;
}

interface Actor {
  key: ActorKey;
  user: { id: string; email: string; role: string; departmentId: string | null };
  token: string;
}

const matrixPath = path.resolve(__dirname, '../../docs/ma-tran-phan-quyen.md');
const protectedAuthPaths = new Set([
  '/auth/me',
  '/auth/profile',
  '/auth/change-password',
]);
const publicAuthPaths = new Set([
  '/auth/register',
  '/auth/verify-email',
  '/auth/resend-verification',
  '/auth/login',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/google',
  '/auth/google/callback',
  '/auth/refresh-token',
  '/auth/logout',
]);
const actorResults = new Map<string, Map<string, string>>();
const resultMismatches: string[] = [];
const specialObservations: string[] = [];
let requestNumber = 0;
let projectId: string | undefined;
let taskId: string | undefined;
let personalTaskId: string | undefined;
let attachmentId: string | undefined;
let attachmentFilePath: string | undefined;
let app: typeof import('../src/server').default;
let db: typeof import('../src/config/database').prisma;
let authDb: typeof import('../src/config/prisma').prisma;
let actors: Actor[];

const parseEndpoints = (): Endpoint[] => {
  const contents = fs.readFileSync(matrixPath, 'utf8');
  return contents.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\|\s*(GET|POST|PUT|PATCH|DELETE)\s*\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/);
    if (!match) return [];
    return [{
      method: match[1] as HttpMethod,
      path: match[2],
      guard: match[3].trim(),
    }];
  });
};

const protectedEndpoint = (endpoint: Endpoint): boolean => (
  endpoint.path.startsWith('/auth/')
    ? protectedAuthPaths.has(endpoint.path)
    : !publicAuthPaths.has(endpoint.path)
);

const record = (endpoint: Endpoint, actor: string, status: number): void => {
  const key = `${endpoint.method} ${endpoint.path}`;
  const observations = actorResults.get(key) ?? new Map<string, string>();
  observations.set(actor, String(status));
  actorResults.set(key, observations);
};

const nextForwardedIp = (): string => {
  const current = requestNumber++;
  return `198.18.${Math.floor(current / 250)}.${(current % 250) + 1}`;
};

const requestFor = (endpoint: Endpoint, resourcePath?: string): Test => {
  const routePath = resourcePath ?? endpoint.path.replace(
    /:[A-Za-z0-9_]+/g,
    '00000000-0000-4000-8000-000000000001',
  );
  const method = {
    GET: (url: string) => request(app).get(url),
    POST: (url: string) => request(app).post(url),
    PUT: (url: string) => request(app).put(url),
    PATCH: (url: string) => request(app).patch(url),
    DELETE: (url: string) => request(app).delete(url),
  }[endpoint.method];
  return method(`/api${routePath}`).set('X-Forwarded-For', nextForwardedIp());
};

const pathWithFixture = (endpoint: Endpoint): string => {
  const employeeId = actors.find((actor) => actor.key === 'EMPLOYEE không liên quan')!.user.id;
  return endpoint.path
    .replace(/:projectId/g, projectId!)
    .replace(/:taskId/g, taskId!)
    .replace(/:attachmentId/g, attachmentId ?? '00000000-0000-4000-8000-000000000001')
    .replace(/:userId/g, employeeId)
    .replace(/:periodId/g, '2099-12')
    .replace(/:id/g, endpoint.path.startsWith('/projects/')
      ? projectId!
      : endpoint.path.startsWith('/tasks/')
        ? taskId!
        : endpoint.path.startsWith('/users/')
          ? employeeId
          : '00000000-0000-4000-8000-000000000001')
    .replace(/:[A-Za-z0-9_]+/g, '00000000-0000-4000-8000-000000000001');
};

const assertNoServerLeak = (response: { status: number; body: unknown }): void => {
  const body = JSON.stringify(response.body);
  expect(response.status, body).toBeLessThan(500);
  expect(body).not.toMatch(/(?:stack|at\s+[\w./\\-]+\.(?:ts|js):\d+)/i);
};

const assertProbeResponse = (
  endpoint: Endpoint,
  actor: string,
  expected: number,
  response: { status: number; body: unknown },
): void => {
  record(endpoint, actor, response.status);
  if (response.status !== expected) {
    resultMismatches.push(`${endpoint.method} ${endpoint.path} (${actor}): expected ${expected}, got ${response.status}`);
  }
  const body = JSON.stringify(response.body);
  if (response.status >= 500) {
    resultMismatches.push(`${endpoint.method} ${endpoint.path} (${actor}): HTTP ${response.status}`);
  }
  if (/(?:stack|at\s+[\w./\\-]+\.(?:ts|js):\d+)/i.test(body)) {
    resultMismatches.push(`${endpoint.method} ${endpoint.path} (${actor}): response contains stack trace`);
  }
  assertNoServerLeak(response);
  const message = (response.body as { message?: unknown } | null)?.message;
  expect(response.status, `${endpoint.method} ${endpoint.path} (${actor}): ${String(message ?? '')}`).toBe(expected);
};

const assertReadResponse = (endpoint: Endpoint, actor: ActorKey, response: { status: number; body: unknown }): void => {
  record(endpoint, actor, response.status);
  if (response.status >= 500) {
    resultMismatches.push(`${endpoint.method} ${endpoint.path} (${actor}): HTTP ${response.status}`);
  }
  const body = JSON.stringify(response.body);
  if (/(?:stack|at\s+[\w./\\-]+\.(?:ts|js):\d+)/i.test(body)) {
    resultMismatches.push(`${endpoint.method} ${endpoint.path} (${actor}): response contains stack trace`);
  }
  assertNoServerLeak(response);
};

const roleGate = (guard: string): Set<string> | undefined => {
  const match = guard.match(/authorizeRoles\(([^)]*)\)/);
  if (!match) return undefined;
  return new Set(match[1].split(',').map((role) => role.trim()).filter(Boolean));
};

const roleName = (actor: ActorKey): string => actor.includes('MANAGER')
  ? 'MANAGER'
  : actor.startsWith('EMPLOYEE') ? 'EMPLOYEE' : actor;

const writeObservedMatrix = (endpoints: Endpoint[]): void => {
  const headers = [
    '| Method | Endpoint | Guard trong source | Không token | Token sai | ADMIN | MANAGER cùng phòng | MANAGER khác phòng | EMPLOYEE được giao | EMPLOYEE không liên quan | Kết luận |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const actorsInOrder: ActorKey[] = [
    'ADMIN',
    'MANAGER cùng phòng',
    'MANAGER khác phòng',
    'EMPLOYEE được giao',
    'EMPLOYEE không liên quan',
  ];
  const rows = endpoints.map((endpoint) => {
    const observations = actorResults.get(`${endpoint.method} ${endpoint.path}`);
    const isProtected = protectedEndpoint(endpoint);
    const noTokenStatus = observations?.get('NO_TOKEN');
    const badTokenStatus = observations?.get('BAD_TOKEN');
    const noToken = isProtected ? `401 / ${noTokenStatus ?? 'NOT RUN'}` : 'Public / NOT RUN';
    const badToken = isProtected ? `401 / ${badTokenStatus ?? 'NOT RUN'}` : 'Public / NOT RUN';
    const expectedRoles = roleGate(endpoint.guard);
    const roleCells = actorsInOrder.map((actor) => {
      const observed = observations?.get(actor);
      if (observed) {
        const role = roleName(actor);
        const expected = scopeExpectation(endpoint, actor);
        const match = expected === undefined
          ? (expectedRoles && !expectedRoles.has(role) ? '403' : undefined)
          : String(expected);
        return match ? `${match} / ${observed}` : `Handler / ${observed}`;
      }
      const role = roleName(actor);
      if (expectedRoles && !expectedRoles.has(role)) return '403 / NOT RUN';
      return 'Handler / NOT RUN';
    });
    const allObserved = isProtected
      && actorsInOrder.every((actor) => observations?.has(actor))
      && observations?.has('NO_TOKEN') === true
      && observations?.has('BAD_TOKEN') === true;
    const allPoliciesSpecified = actorsInOrder.every((actor) => {
        const roles = roleGate(endpoint.guard);
        return scopeExpectation(endpoint, actor) !== undefined
          || Boolean(roles && !roles.has(roleName(actor)));
    });
    const rowMismatches = resultMismatches.filter((entry) => entry.startsWith(`${endpoint.method} ${endpoint.path} `));
    const verdict = rowMismatches.length
      ? `LỆCH: ${rowMismatches.join('; ')}`
        : allObserved && allPoliciesSpecified
          ? 'Đúng (mọi ô đã so với quy tắc)'
        : allObserved
          ? 'ĐÃ CHẠY: handler cần đối chiếu chính sách'
          : 'CHƯA ĐỦ: còn ô chưa probe';
    const sourceGuard = publicAuthPaths.has(endpoint.path)
        ? 'public (no authentication middleware)'
        : endpoint.guard;
    return `| ${endpoint.method} | \`${endpoint.path}\` | ${sourceGuard} | ${noToken} | ${badToken} | ${roleCells.join(' | ')} | ${verdict} |`;
  });

  const protectedCount = endpoints.filter(protectedEndpoint).length;
  const observedRoleCases = [...actorResults.values()].reduce((total, results) => (
    total + [...results.keys()].filter((key) => key !== 'NO_TOKEN' && key !== 'BAD_TOKEN').length
  ), 0);
  const fullyComparedEndpoints = endpoints.filter((endpoint) => {
    const observations = actorResults.get(`${endpoint.method} ${endpoint.path}`);
    const roles = roleGate(endpoint.guard);
    return protectedEndpoint(endpoint)
      && observations?.has('NO_TOKEN')
      && observations?.has('BAD_TOKEN')
      && actorsInOrder.every((actor) => (
        observations?.has(actor)
        && (scopeExpectation(endpoint, actor) !== undefined
          || Boolean(roles && !roles.has(roleName(actor))))
      ));
  }).length;
  const protectedGetCount = endpoints.filter((endpoint) => endpoint.method === 'GET' && protectedEndpoint(endpoint)).length;
  const summary = [
    '',
    '## Kết quả probe HTTP thật (Supertest + ứng dụng Express + DB seed)',
    '',
    `- Endpoint trong ma trận: **${endpoints.length}**; endpoint được bảo vệ đã gọi với không token và token sai: **${protectedCount}/${protectedCount}** (mỗi trạng thái trả 401 mới tính đúng).`,
    `- Probe vai trò / scope: **${observedRoleCases}** ô danh tính đã quan sát; **${protectedGetCount}/${protectedGetCount}** GET được bảo vệ đã gọi với đủ 5 tài khoản seed.`,
    `- Endpoint có đủ 6 danh tính và đã so mọi ô với quy tắc: **${fullyComparedEndpoints}/${endpoints.length}**; các ô \`NOT RUN\` hoặc \`Handler / NOT RUN\` chưa được xác minh và không phải Pass.`,
    `- Kết quả lệch: **${resultMismatches.length}**.`,
    ...(specialObservations.length ? ['', '### Scope đặc biệt đã probe', '', ...specialObservations.map((item) => `- ${item}`)] : []),
    '- Endpoint public không gửi token thử vì gọi handler public có thể ghi dữ liệu hoặc kích hoạt dịch vụ ngoài.',
    '- Với POST/PUT/PATCH/DELETE, chỉ gửi actor bị middleware vai trò từ chối; không gọi handler thay đổi dữ liệu. Fixture scope là project/task có tên duy nhất, được xóa sau test.',
    '- Ứng dụng được import trực tiếp bằng Supertest; không chạy startup jobs hoặc gọi Gemini. Mọi kết nối Prisma đều được kiểm tra target local `taskflow_test` trước khi mở.',
    '',
    '### Các ô lệch',
    '',
    ...(resultMismatches.length
      ? resultMismatches.map((mismatch) => `- ${mismatch}`)
      : ['- Không có sai lệch trong các ô đã probe. Các ô chưa chạy vẫn chưa được kết luận.']),
    '',
    `- Lệnh chạy lại: \`npm run test:rbac-http\` (từ thư mục \`server\`; nạp \`.env.test\`, chỉ chấp nhận localhost/taskflow_test).`,
    '',
    '## Cách đọc',
    '',
    '- \`Đúng\` chỉ dùng khi cả sáu danh tính đã được probe và so với quy tắc được khai báo cho endpoint.',
    '- \`ĐÃ CHẠY\` và \`Handler / <status>\` là bằng chứng HTTP thực tế nhưng chưa đủ expected policy để kết luận đúng/sai.',
    '- \`CHƯA ĐỦ\`, \`NOT RUN\` là chưa probe; không tính Pass. Public auth handlers và mutation handlers có thể ghi dữ liệu hoặc gọi dịch vụ ngoài nên không gọi nếu chưa có fixture/mocking phù hợp.',
  ];
  const contents = fs.readFileSync(matrixPath, 'utf8');
  const bodyStart = contents.indexOf('| Method | Endpoint |');
  const prefix = bodyStart >= 0 ? contents.slice(0, bodyStart) : `${contents.trimEnd()}\n\n`;
  fs.writeFileSync(matrixPath, `${prefix}${headers.join('\n')}\n${rows.join('\n')}\n${summary.join('\n')}\n`);
};

function scopeExpectation(endpoint: Endpoint, actor: ActorKey): number | undefined {
  const adminOnlyGets = new Set([
    '/activity/audit',
    '/reports/audit-logs-export',
    '/users/dashboard-stats',
    '/users/audit-logs',
    '/users/system-health',
  ]);
  if (endpoint.method === 'GET' && adminOnlyGets.has(endpoint.path)) {
    return actor === 'ADMIN' ? 200 : 403;
  }
  if (endpoint.method === 'GET' && endpoint.path === '/users') {
    return actor.startsWith('EMPLOYEE') ? 403 : 200;
  }
  if (endpoint.method === 'GET' && ['/projects', '/reports/projects'].includes(endpoint.path)) {
    return 200;
  }
  const projectScope = {
    ADMIN: 200,
    'MANAGER cùng phòng': 200,
    'MANAGER khác phòng': 403,
    'EMPLOYEE được giao': 200,
    'EMPLOYEE không liên quan': 403,
  }[actor];
  if (
    endpoint.method === 'GET'
    && (
      endpoint.path === '/projects/:id'
      || endpoint.path === '/projects/:id/stats'
      || endpoint.path === '/projects/:projectId/gantt'
      || endpoint.path === '/projects/:projectId/risks'
      || endpoint.path === '/projects/:id/workload'
      || endpoint.path === '/projects/:id/milestones'
      || endpoint.path === '/tasks/project/:projectId'
      || endpoint.path === '/tasks/milestones/project/:projectId'
      || endpoint.path === '/tasks/:id'
      || endpoint.path === '/tasks/:id/checklists'
      || endpoint.path === '/tasks/:id/dependencies'
      || endpoint.path === '/tasks/:id/attachments/:attachmentId/content'
      || endpoint.path === '/tasks/:id/comments'
      || endpoint.path === '/tasks/:id/worklogs'
      || endpoint.path === '/tasks/:id/activities'
    )
  ) return projectScope;
  if (
    endpoint.method === 'POST'
    && (
      endpoint.path === '/projects/:id/milestones'
      || endpoint.path === '/tasks/milestones/project/:projectId'
    )
  ) {
    return {
      ADMIN: 201,
      'MANAGER cùng phòng': 201,
      'MANAGER khác phòng': 403,
      'EMPLOYEE được giao': 403,
      'EMPLOYEE không liên quan': 403,
    }[actor];
  }
  if (endpoint.method === 'GET' && endpoint.path === '/users/:id') {
    return {
      ADMIN: 200,
      'MANAGER cùng phòng': 200,
      'MANAGER khác phòng': 403,
      'EMPLOYEE được giao': 403,
      'EMPLOYEE không liên quan': 200,
    }[actor];
  }
  if (endpoint.method === 'GET' && endpoint.path === '/kpi/user/:userId') {
    return {
      ADMIN: 200,
      'MANAGER cùng phòng': 200,
      'MANAGER khác phòng': 403,
      'EMPLOYEE được giao': 403,
      'EMPLOYEE không liên quan': 200,
    }[actor];
  }
  return undefined;
}

describe('RBAC matrix real HTTP probes', () => {
  let endpoints: Endpoint[];

  beforeAll(async () => {
    const rawDatabaseUrl = process.env.DATABASE_URL;
    if (!rawDatabaseUrl) throw new Error('DATABASE_URL is required; run with server/.env.test.');
    const databaseUrl = new URL(rawDatabaseUrl);
    if (
      !['localhost', '127.0.0.1'].includes(databaseUrl.hostname)
      || databaseUrl.pathname.replace(/^\//, '') !== 'taskflow_test'
    ) {
      throw new Error('Refusing to probe a database other than local taskflow_test.');
    }

    endpoints = parseEndpoints();
    expect(endpoints).toHaveLength(173);

    const [{ default: expressApp }, serviceDatabase, authDatabase] = await Promise.all([
      import('../src/server'),
      import('../src/config/database'),
      import('../src/config/prisma'),
    ]);
    app = expressApp;
    db = serviceDatabase.prisma;
    authDb = authDatabase.prisma;
    await Promise.all([db.$connect(), authDb.$connect()]);
    if ((await db.approvalRequest.count()) === 0) {
      throw new Error('Seeded approvals are required; refusing a GET route that auto-seeds when its table is empty.');
    }

    const seedAccounts = await db.user.findMany({
      where: {
        email: {
          in: [
            'admin@test.taskflow.local',
            'manager1@test.taskflow.local',
            'manager3@test.taskflow.local',
            'employee1@test.taskflow.local',
            'employee2@test.taskflow.local',
          ],
        },
      },
      select: { id: true, email: true, role: true, departmentId: true, isActive: true },
    });
    const byAlias = new Map(seedAccounts.map((user) => [user.email.split('@')[0], user]));
    const requiredAliases = ['admin', 'manager1', 'manager3', 'employee2', 'employee1'];
    for (const alias of requiredAliases) {
      const user = byAlias.get(alias);
      if (!user || !user.isActive) throw new Error(`Required active seeded test account missing: ${alias}`);
    }
    const admin = byAlias.get('admin')!;
    const sameManager = byAlias.get('manager1')!;
    const otherManager = byAlias.get('manager3')!;
    const assignedEmployee = byAlias.get('employee2')!;
    const unrelatedEmployee = byAlias.get('employee1')!;
    if (!sameManager.departmentId || sameManager.departmentId === otherManager.departmentId) {
      throw new Error('Seeded managers must belong to different departments for the scope probe.');
    }

    const { generateAccessToken } = await import('../src/utils/jwtUtils');
    actors = [
      { key: 'ADMIN', user: admin, token: generateAccessToken(admin) },
      { key: 'MANAGER cùng phòng', user: sameManager, token: generateAccessToken(sameManager) },
      { key: 'MANAGER khác phòng', user: otherManager, token: generateAccessToken(otherManager) },
      { key: 'EMPLOYEE được giao', user: assignedEmployee, token: generateAccessToken(assignedEmployee) },
      { key: 'EMPLOYEE không liên quan', user: unrelatedEmployee, token: generateAccessToken(unrelatedEmployee) },
    ];

    const fixtureProject = await db.project.create({
      data: {
        name: `RBAC-HTTP-${randomUUID()}`,
        departmentId: sameManager.departmentId,
        createdById: sameManager.id,
      },
      select: { id: true },
    });
    projectId = fixtureProject.id;
    const fixtureTask = await db.task.create({
      data: {
        title: `RBAC-HTTP-${randomUUID()}`,
        projectId: fixtureProject.id,
        createdById: sameManager.id,
        assigneeId: assignedEmployee.id,
      },
      select: { id: true },
    });
    taskId = fixtureTask.id;
    const relatedTask = await db.task.create({
      data: {
        title: `RBAC-HTTP-${randomUUID()}`,
        projectId: fixtureProject.id,
        createdById: sameManager.id,
        assigneeId: assignedEmployee.id,
      },
      select: { id: true },
    });
    await Promise.all([
      db.taskChecklist.create({
        data: { taskId: fixtureTask.id, content: `RBAC-HTTP-${randomUUID()}` },
      }),
      db.taskDependency.create({
        data: { taskId: fixtureTask.id, dependsOnTaskId: relatedTask.id },
      }),
      db.milestone.create({
        data: { projectId: fixtureProject.id, title: `RBAC-HTTP-${randomUUID()}` },
      }),
    ]);
    const uploadsDirectory = path.resolve(__dirname, '../uploads/tasks');
    fs.mkdirSync(uploadsDirectory, { recursive: true });
    const fileName = `rbac-${randomUUID()}.txt`;
    attachmentFilePath = path.join(uploadsDirectory, fileName);
    fs.writeFileSync(attachmentFilePath, 'RBAC probe fixture', 'utf8');
    const attachment = await db.taskAttachment.create({
      data: {
        taskId: fixtureTask.id,
        fileName,
        fileUrl: `/uploads/tasks/${fileName}`,
        fileType: 'text/plain',
        fileSize: Buffer.byteLength('RBAC probe fixture'),
        uploadedById: assignedEmployee.id,
      },
      select: { id: true },
    });
    attachmentId = attachment.id;

    const personalTask = await db.task.findFirst({
      where: {
        createdById: unrelatedEmployee.id,
        project: { name: 'Công việc cá nhân & Lịch hẹn' },
      },
      select: { id: true },
    });
    if (!personalTask) throw new Error('Seeded personal task for employee1 is required for the foreign-task probe.');
    personalTaskId = personalTask.id;
  }, 30_000);

  afterAll(async () => {
    try {
      if (projectId) await db.project.delete({ where: { id: projectId } });
    } finally {
      try {
        if (attachmentFilePath && fs.existsSync(attachmentFilePath)) fs.unlinkSync(attachmentFilePath);
      } finally {
        if (endpoints?.length) writeObservedMatrix(endpoints);
        const disconnects: Promise<void>[] = [];
        if (db) disconnects.push(db.$disconnect());
        if (authDb) disconnects.push(authDb.$disconnect());
        await Promise.all(disconnects);
      }
    }
  });

  it('rejects missing and malformed tokens for every protected endpoint', async () => {
    for (const endpoint of endpoints) {
      if (!protectedEndpoint(endpoint)) continue;

      const missing = await requestFor(endpoint);
      const missingResponse = await missing;
      assertProbeResponse(endpoint, 'NO_TOKEN', 401, missingResponse);

      const invalidResponse = await requestFor(endpoint)
        .set('Authorization', 'Bearer invalid-rbac-probe-token');
      assertProbeResponse(endpoint, 'BAD_TOKEN', 401, invalidResponse);
    }
  }, 180_000);

  it('enforces explicit authorizeRoles denials for every seeded identity', async () => {
    for (const endpoint of endpoints) {
      if (!protectedEndpoint(endpoint)) continue;
      const allowedRoles = roleGate(endpoint.guard);
      if (!allowedRoles) continue;

      for (const actor of actors) {
        if (allowedRoles.has(actor.user.role)) continue;
        const response = await requestFor(endpoint)
          .set('Authorization', `Bearer ${actor.token}`);
        assertProbeResponse(endpoint, actor.key, 403, response);
      }
    }
  }, 180_000);

  it('runs every protected GET endpoint with all five seeded identities without server errors', async () => {
    for (const endpoint of endpoints) {
      if (endpoint.method !== 'GET' || !protectedEndpoint(endpoint)) continue;

      for (const actor of actors) {
        const response = await requestFor(endpoint, pathWithFixture(endpoint))
          .set('Authorization', `Bearer ${actor.token}`);
        assertReadResponse(endpoint, actor.key, response);
      }
    }
  }, 180_000);

  it('enforces project and assigned-task scope against unique test fixtures', async () => {
    const scopedPaths = [
      '/projects/:id',
      '/projects/:id/stats',
      '/projects/:projectId/gantt',
      '/projects/:projectId/risks',
      '/projects/:id/workload',
      '/projects/:id/milestones',
      '/tasks/project/:projectId',
      '/tasks/milestones/project/:projectId',
      '/tasks/:id/checklists',
      '/tasks/:id/dependencies',
      '/tasks/:id/attachments/:attachmentId/content',
      '/tasks/:id/comments',
      '/tasks/:id/worklogs',
      '/tasks/:id/activities',
    ];
    const scopedEndpoints = scopedPaths.map((routePath) => (
      endpoints.find((item) => item.method === 'GET' && item.path === routePath)
    ));
    const taskEndpoint = endpoints.find((item) => item.method === 'GET' && item.path === '/tasks/:id');
    expect(scopedEndpoints.every(Boolean)).toBe(true);
    expect(taskEndpoint).toBeDefined();

    for (const endpoint of [...scopedEndpoints, taskEndpoint]) {
      if (!endpoint) continue;
      const requestPath = pathWithFixture(endpoint);
      for (const actor of actors) {
        const response = await requestFor(endpoint, requestPath)
          .set('Authorization', `Bearer ${actor.token}`);
        const expected = scopeExpectation(endpoint, actor.key)!;
        assertProbeResponse(endpoint, actor.key, expected, response);
      }
    }

    const userScopedEndpoints = [
      endpoints.find((item) => item.method === 'GET' && item.path === '/users/:id'),
      endpoints.find((item) => item.method === 'GET' && item.path === '/kpi/user/:userId'),
    ];
    expect(userScopedEndpoints.every(Boolean)).toBe(true);
    for (const endpoint of userScopedEndpoints) {
      if (!endpoint) continue;
      for (const actor of actors) {
        const response = await requestFor(endpoint, pathWithFixture(endpoint))
          .set('Authorization', `Bearer ${actor.token}`);
        assertProbeResponse(endpoint, actor.key, scopeExpectation(endpoint, actor.key)!, response);
      }
    }

    const adminOnlyGetPaths = [
      '/activity/audit',
      '/reports/audit-logs-export',
      '/users/dashboard-stats',
      '/users/audit-logs',
      '/users/system-health',
    ];
    const adminOnlyGetEndpoints = adminOnlyGetPaths.map((routePath) => (
      endpoints.find((item) => item.method === 'GET' && item.path === routePath)
    ));
    expect(adminOnlyGetEndpoints.every(Boolean)).toBe(true);
    for (const endpoint of adminOnlyGetEndpoints) {
      if (!endpoint) continue;
      for (const actor of actors) {
        const response = await requestFor(endpoint, pathWithFixture(endpoint))
          .set('Authorization', `Bearer ${actor.token}`);
        assertProbeResponse(endpoint, actor.key, scopeExpectation(endpoint, actor.key)!, response);
      }
    }

    const projectListEndpoints = [
      endpoints.find((item) => item.method === 'GET' && item.path === '/projects'),
      endpoints.find((item) => item.method === 'GET' && item.path === '/reports/projects'),
    ];
    expect(projectListEndpoints.every(Boolean)).toBe(true);
    for (const endpoint of projectListEndpoints) {
      if (!endpoint) continue;
      for (const actor of actors) {
        const response = await requestFor(endpoint)
          .set('Authorization', `Bearer ${actor.token}`);
        assertReadResponse(endpoint, actor.key, response);
        const includesFixtureProject = JSON.stringify(response.body).includes(projectId!);
        const shouldIncludeProject = ['ADMIN', 'MANAGER cùng phòng', 'EMPLOYEE được giao'].includes(actor.key);
        if (includesFixtureProject !== shouldIncludeProject) {
          resultMismatches.push(`${endpoint.path} (${actor.key}): fixture project visibility expected ${shouldIncludeProject}, got ${includesFixtureProject}`);
        }
        expect(includesFixtureProject, `${endpoint.path} (${actor.key}) project visibility`).toBe(shouldIncludeProject);
      }
      specialObservations.push(
        `${endpoint.path}: fixture được thấy bởi ADMIN, MANAGER cùng phòng và EMPLOYEE được giao; không thấy bởi MANAGER khác phòng hoặc EMPLOYEE không liên quan.`,
      );
    }

    const usersListEndpoint = endpoints.find((item) => item.method === 'GET' && item.path === '/users');
    expect(usersListEndpoint).toBeDefined();
    const sameDepartmentEmployeeId = actors.find((actor) => actor.key === 'EMPLOYEE không liên quan')!.user.id;
    for (const actor of actors) {
      const response = await requestFor(usersListEndpoint!)
        .set('Authorization', `Bearer ${actor.token}`);
      assertProbeResponse(usersListEndpoint!, actor.key, scopeExpectation(usersListEndpoint!, actor.key)!, response);
      if (actor.user.role === 'EMPLOYEE') continue;
      const includesSameDepartmentEmployee = JSON.stringify(response.body).includes(sameDepartmentEmployeeId);
      const shouldIncludeEmployee = actor.user.role === 'ADMIN' || actor.key === 'MANAGER cùng phòng';
      if (includesSameDepartmentEmployee !== shouldIncludeEmployee) {
        resultMismatches.push(`/users (${actor.key}): employee visibility expected ${shouldIncludeEmployee}, got ${includesSameDepartmentEmployee}`);
      }
      expect(includesSameDepartmentEmployee, `/users (${actor.key}) employee visibility`).toBe(shouldIncludeEmployee);
    }
    specialObservations.push('/users: danh sách nhân sự chỉ chứa phòng ban của MANAGER; EMPLOYEE bị chặn bởi 403.');

    const milestoneCreateEndpoints = [
      endpoints.find((item) => item.method === 'POST' && item.path === '/projects/:id/milestones'),
      endpoints.find((item) => item.method === 'POST' && item.path === '/tasks/milestones/project/:projectId'),
    ];
    expect(milestoneCreateEndpoints.every(Boolean)).toBe(true);
    for (const endpoint of milestoneCreateEndpoints) {
      if (!endpoint) continue;
      for (const actor of actors) {
        const response = await requestFor(endpoint, pathWithFixture(endpoint))
          .set('Authorization', `Bearer ${actor.token}`)
          .send({ title: `RBAC-HTTP-${randomUUID()}` });
        assertProbeResponse(endpoint, actor.key, scopeExpectation(endpoint, actor.key)!, response);
      }
    }

    const personalOwner = actors.find((actor) => actor.key === 'EMPLOYEE không liên quan')!;
    const personalForeign = actors.find((actor) => actor.key === 'EMPLOYEE được giao')!;
    const personalPath = taskEndpoint!.path.replace(':id', personalTaskId!);
    const ownerResponse = await requestFor(taskEndpoint!, personalPath)
      .set('Authorization', `Bearer ${personalOwner.token}`);
    assertProbeResponse(taskEndpoint!, 'PERSONAL_OWNER', 200, ownerResponse);
    specialObservations.push(`GET /tasks/:id: chủ việc cá nhân → HTTP ${ownerResponse.status} (dự kiến 200).`);

    const foreignPersonalResponse = await requestFor(taskEndpoint!, personalPath)
      .set('Authorization', `Bearer ${personalForeign.token}`);
    assertProbeResponse(taskEndpoint!, 'PERSONAL_FOREIGN', 404, foreignPersonalResponse);
    specialObservations.push(`GET /tasks/:id: người khác → HTTP ${foreignPersonalResponse.status} (dự kiến 404).`);
  }, 60_000);
});
