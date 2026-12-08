import 'dotenv/config';
import { execSync, spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';
import { excludePersonalTaskWhere } from '../src/utils/personalProject';
import { generateAccessToken } from '../src/utils/jwtUtils';

const SMOKE_DB_NAME = 'taskflow_smoke_temp';
const SMOKE_PORT = 5099;
const BASE_URL = `http://127.0.0.1:${SMOKE_PORT}/api`;
const SMOKE_PASSWORD = process.env.SEED_DEMO_PASSWORD?.trim() || 'SmokeTest!2026';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function parseLocalMysqlUrl(rawUrl: string): {
  adminUrl: string;
  smokeUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL không hợp lệ.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    throw new Error(`Từ chối chạy smoke vì DATABASE_URL không trỏ localhost (host: ${hostname}).`);
  }

  const adminParsed = new URL(rawUrl);
  adminParsed.pathname = '/mysql';

  const smokeParsed = new URL(rawUrl);
  smokeParsed.pathname = `/${SMOKE_DB_NAME}`;

  return {
    adminUrl: adminParsed.toString(),
    smokeUrl: smokeParsed.toString(),
  };
}

async function waitForServer(url: string, timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/auth/me`);
      if (res.status === 401 || res.status === 200) {
        return;
      }
    } catch {
      // Server chưa sẵn sàng
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server tạm trên cổng ${SMOKE_PORT} không phản hồi sau ${timeoutMs}ms.`);
}

async function apiReq(
  method: string,
  endpoint: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function hasInvalidNumber(obj: unknown, pathPrefix = ''): string | null {
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) {
      return `${pathPrefix}=${obj}`;
    }
    return null;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const found = hasInvalidNumber(obj[i], `${pathPrefix}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const found = hasInvalidNumber(v, pathPrefix ? `${pathPrefix}.${k}` : k);
      if (found) return found;
    }
  }
  return null;
}

async function login(email: string): Promise<{ token: string; user: any }> {
  const res = await apiReq('POST', '/auth/login', undefined, {
    email,
    password: SMOKE_PASSWORD,
  });
  if (res.status !== 200 || !res.json?.data?.accessToken) {
    throw new Error(`Đăng nhập thất bại cho ${email}: HTTP ${res.status} - ${JSON.stringify(res.json)}`);
  }
  return {
    token: res.json.data.accessToken,
    user: res.json.data.user,
  };
}

async function main(): Promise<void> {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error('Không tìm thấy DATABASE_URL trong server/.env.');
  }

  const { adminUrl, smokeUrl } = parseLocalMysqlUrl(rawUrl);
  const serverDir = path.resolve(__dirname, '..');
  const rootDir = path.resolve(serverDir, '..');
  const checks: CheckResult[] = [];
  const record = (name: string, passed: boolean, detail: string) => {
    checks.push({ name, passed, detail });
    const icon = passed ? '✅' : '❌';
    console.log(`${icon} ${name}: ${detail}`);
  };

  const adminPrisma = new PrismaClient({
    datasources: { db: { url: adminUrl } },
  });
  const smokePrisma = new PrismaClient({
    datasources: { db: { url: smokeUrl } },
  });

  let serverProc: ChildProcess | null = null;
  let smokeDbCreated = false;
  const startedAt = new Date();

  try {
    console.log(`[SMOKE] Tạo DB tạm ${SMOKE_DB_NAME}...`);
    const existingSmokeDb = await adminPrisma.$queryRaw<Array<{ SCHEMA_NAME: string }>>`
      SELECT SCHEMA_NAME
      FROM INFORMATION_SCHEMA.SCHEMATA
      WHERE SCHEMA_NAME = ${SMOKE_DB_NAME}
    `;
    if (existingSmokeDb.length > 0) {
      throw new Error(`Từ chối ghi đè DB tạm đã tồn tại: ${SMOKE_DB_NAME}.`);
    }
    await adminPrisma.$executeRawUnsafe(
      `CREATE DATABASE \`${SMOKE_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    smokeDbCreated = true;

    const childEnv = {
      ...process.env,
      DATABASE_URL: smokeUrl,
      CONFIRM_SEED_DEMO: 'true',
      SEED_DEMO_PASSWORD: SMOKE_PASSWORD,
      PORT: String(SMOKE_PORT),
      ENABLE_CRON: 'false',
      NODE_ENV: 'test',
      GEMINI_API_KEY: '',
    };

    console.log('[SMOKE] Chạy prisma migrate deploy...');
    execSync('npx prisma migrate deploy', {
      cwd: serverDir,
      env: childEnv,
      stdio: 'inherit',
    });

    console.log('[SMOKE] Chạy seed-demo...');
    execSync('npx ts-node prisma/seed-demo.ts --confirm', {
      cwd: serverDir,
      env: childEnv,
      stdio: 'inherit',
    });

    console.log(`[SMOKE] Khởi động server tạm trên cổng ${SMOKE_PORT}...`);
    serverProc = spawn(
      process.execPath,
      [path.join(serverDir, 'node_modules', 'ts-node', 'dist', 'bin.js'), 'src/server.ts'],
      {
      cwd: serverDir,
      env: childEnv,
      stdio: 'pipe',
      }
    );

    let serverStderr = '';
    serverProc.stderr?.on('data', (chunk) => {
      serverStderr += chunk.toString();
    });

    await waitForServer(BASE_URL);
    record('Khởi động server tạm', true, `Cổng ${SMOKE_PORT} sẵn sàng`);

    // 1. Đăng nhập 3 vai trò (+1 employee ngoài phạm vi dự án)
    const admin = await login('admin.demo1@taskflow.local');
    const manager = await login('manager.demo1@taskflow.local');
    const employee = await login('emp.demo1@taskflow.local');
    const outsider = await login('emp.demo15@taskflow.local');
    record('Đăng nhập 3 vai trò', true, 'ADMIN, MANAGER, EMPLOYEE (và outsider) đăng nhập thành công');

    // 2. Projects & Tasks
    const projRes = await apiReq('GET', '/projects', manager.token);
    const projects = projRes.json?.data || projRes.json || [];
    const mainProj = Array.isArray(projects)
      ? projects.find((p: any) => String(p.name || '').includes('TaskFlow Enterprise v3')) || projects[0]
      : null;
    record(
      'GET /api/projects (MANAGER)',
      projRes.status === 200 && Boolean(mainProj?.id),
      `HTTP ${projRes.status}, số dự án: ${Array.isArray(projects) ? projects.length : 0}`
    );

    const projectId = mainProj?.id;

    // Kiểm thử riêng tư việc cá nhân và cách ly API dự án cho đủ 3 vai trò.
    const calendarDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const roleUsers = [
      { role: 'ADMIN', account: admin },
      { role: 'MANAGER', account: manager },
      { role: 'EMPLOYEE', account: employee },
    ];
    const personalCases: Array<{ role: string; userId: string; taskId: string; projectId: string; title: string }> = [];
    for (const { role, account } of roleUsers) {
      const title = `SMOKE_PRIVATE_${role}_${Date.now()}`;
      const created = await apiReq('POST', '/calendar/quick-task', account.token, {
        title,
        date: calendarDate,
        time: '15:45',
        projectId: 'PERSONAL',
        priority: 'MEDIUM',
      });
      const item = created.json?.data;
      if (created.status === 201 && item?.id && item?.projectId) {
        personalCases.push({
          role,
          userId: account.user.id,
          taskId: item.id,
          projectId: item.projectId,
          title,
        });
      }
    }
    record(
      'Tạo việc cá nhân bằng API Lịch cho đủ 3 vai trò',
      personalCases.length === 3,
      `ADMIN=${personalCases.some((x) => x.role === 'ADMIN')}, MANAGER=${personalCases.some((x) => x.role === 'MANAGER')}, EMPLOYEE=${personalCases.some((x) => x.role === 'EMPLOYEE')}`
    );

    if (personalCases.length === 3) {
      let privateViewsOk = true;
      const privateTitles = personalCases.map((item) => item.title);
      for (const { role, account } of roleUsers) {
        const reportEndpoint = role === 'ADMIN'
          ? '/reports/enterprise-summary'
          : role === 'MANAGER'
            ? '/reports/manager-summary'
            : '/reports/my-performance';
        const [calendar, myTasks, projectsRes, dashboard, report] = await Promise.all([
          apiReq('GET', '/calendar/events', account.token),
          apiReq('GET', '/tasks/my-tasks', account.token),
          apiReq('GET', '/projects', account.token),
          apiReq('GET', '/users/role-dashboard', account.token),
          apiReq('GET', reportEndpoint, account.token),
        ]);
        const events: any[] = calendar.json?.data?.tasks || [];
        const myTaskItems: any[] = myTasks.json?.data?.tasks || myTasks.json?.data || [];
        const projectItems: any[] = projectsRes.json?.data || [];
        const ownCase = personalCases.find((item) => item.role === role)!;
        const dashboardJson = JSON.stringify(dashboard.json || {});
        const reportJson = JSON.stringify(report.json || {});
        const foreignTaskReads = await Promise.all(
          personalCases
            .filter((item) => item.userId !== account.user.id)
            .map((item) => apiReq('GET', `/tasks/${item.taskId}`, account.token))
        );
        const ownVisible =
          events.some((item) => item.id === ownCase.taskId) &&
          myTaskItems.some((item) => item.id === ownCase.taskId);
        const otherPrivateDataHidden =
          personalCases
            .filter((item) => item.userId !== account.user.id)
            .every((item) =>
              !events.some((event) => event.id === item.taskId) &&
              !myTaskItems.some((task) => task.id === item.taskId)
            ) &&
          foreignTaskReads.every((result) => result.status === 404) &&
          privateTitles.every((title) => !dashboardJson.includes(title));
        const otherPrivateDataHiddenFromReport = personalCases
          .filter((item) => item.userId !== account.user.id)
          .every((item) => !reportJson.includes(item.title));
        const noPersonalProject =
          !projectItems.some((project: any) => personalCases.some((item) => item.projectId === project.id));
        privateViewsOk =
          privateViewsOk &&
          ownVisible &&
          otherPrivateDataHidden &&
          otherPrivateDataHiddenFromReport &&
          noPersonalProject;
      }
      record(
        'Riêng tư Lịch/Việc của tôi/Dashboard và danh sách dự án',
        privateViewsOk,
        'Mỗi vai trò chỉ thấy việc cá nhân của mình ở Lịch/Việc của tôi; dashboard và danh sách dự án không lộ dự án cá nhân'
      );

      let hiddenProjectApisReturn404 = true;
      const hiddenProjectFailures: string[] = [];
      for (const { role, account } of roleUsers) {
        for (const personal of personalCases) {
          const checks = await Promise.all([
            apiReq('GET', `/projects/${personal.projectId}`, account.token),
            apiReq('GET', `/tasks/project/${personal.projectId}`, account.token),
            apiReq('GET', `/projects/${personal.projectId}/gantt`, account.token),
            apiReq('GET', `/projects/${personal.projectId}/risks`, account.token),
            apiReq('GET', `/projects/${personal.projectId}/workload`, account.token),
            apiReq('GET', `/reports/projects/${personal.projectId}/burndown`, account.token),
            apiReq('GET', `/reports/projects/${personal.projectId}/evm`, account.token),
            apiReq('GET', `/reports/projects/${personal.projectId}/ai-report-excel`, account.token),
            apiReq('GET', `/reports/projects/${personal.projectId}/export-excel`, account.token),
            apiReq('GET', `/tasks/assignee-suggestions?projectId=${personal.projectId}&category=CORE_PROJECT`, account.token),
            apiReq('POST', '/ai/project-report', account.token, {
              projectId: personal.projectId,
              period: 'week',
            }),
          ]);
          if (checks.some((result) => result.status !== 404)) {
            hiddenProjectApisReturn404 = false;
            hiddenProjectFailures.push(`${role}/${personal.role}: ${checks.map((result) => result.status).join(',')}`);
          }
        }

        const ownCase = personalCases.find((item) => item.role === role)!;
        const ownTaskRead = await apiReq('GET', `/tasks/${ownCase.taskId}`, account.token);
        const ownTaskEdit = await apiReq('PUT', `/tasks/${ownCase.taskId}`, account.token, {
          title: `${ownCase.title}_UPDATED`,
        });
        if (ownTaskRead.status !== 200 || ownTaskEdit.status !== 200) {
          hiddenProjectApisReturn404 = false;
          hiddenProjectFailures.push(`${role}/own-task read=${ownTaskRead.status}, edit=${ownTaskEdit.status}`);
        }
      }
      record(
        'Dự án cá nhân trả 404 qua mọi API; chủ sở hữu vẫn xem/sửa task',
        hiddenProjectApisReturn404,
        hiddenProjectFailures.length ? hiddenProjectFailures.join('; ') : 'Tất cả API bị chặn đúng cho cả 3 vai trò, task của chính chủ vẫn thao tác được'
      );
    }

    const projectEmployeeUser = await smokePrisma.user.findFirst({
      where: {
        role: 'EMPLOYEE',
        departmentId: manager.user.departmentId,
        isActive: true,
      },
      select: { email: true },
    });
    if (!projectEmployeeUser) {
      throw new Error('Không tìm thấy nhân viên cùng phòng ban với manager để kiểm tra quyền dự án thật.');
    }
    const projectEmployee = await login(projectEmployeeUser.email);
    const projectRoleUsers = roleUsers.map((entry) =>
      entry.role === 'EMPLOYEE' ? { ...entry, account: projectEmployee } : entry
    );
    const realProjectCreate = await apiReq('POST', '/projects', manager.token, {
      name: `SMOKE_REAL_PROJECT_${Date.now()}`,
      description: 'Dự án kiểm thử quyền truy cập 3 vai trò',
      status: 'IN_PROGRESS',
      memberIds: [projectEmployee.user.id],
    });
    const realProjectId = realProjectCreate.json?.data?.id;
    let realProjectWorksForAllRoles = Boolean(realProjectId);
    if (realProjectId) {
      for (const { account } of projectRoleUsers) {
        const [details, projectTasks, gantt, risks, burndown] = await Promise.all([
          apiReq('GET', `/projects/${realProjectId}`, account.token),
          apiReq('GET', `/tasks/project/${realProjectId}`, account.token),
          apiReq('GET', `/projects/${realProjectId}/gantt`, account.token),
          apiReq('GET', `/projects/${realProjectId}/risks`, account.token),
          apiReq('GET', `/reports/projects/${realProjectId}/burndown`, account.token),
        ]);
        realProjectWorksForAllRoles =
          realProjectWorksForAllRoles &&
          details.status === 200 &&
          projectTasks.status === 200 &&
          gantt.status === 200 &&
          risks.status === 200 &&
          burndown.status === 200;
      }
    }
    record(
      'Dự án thật hoạt động cho ADMIN, MANAGER, EMPLOYEE có quyền',
      realProjectWorksForAllRoles,
      `create=${realProjectCreate.status}, projectId=${realProjectId || 'none'}`
    );

    const calculationPeriod = '2035-01';
    const calculationStart = new Date(Date.UTC(2035, 0, 1) - 24 * 60 * 60 * 1000);
    const calculationEnd = new Date(Date.UTC(2035, 1, 0, 23, 59, 59, 999) + 24 * 60 * 60 * 1000);
    const calculationDueDate = new Date('2035-01-15T12:00:00.000Z');
    let calculationTasksReady = Boolean(realProjectId) && personalCases.length === 3;

    for (const personal of personalCases) {
      await smokePrisma.task.update({
        where: { id: personal.taskId },
        data: {
          status: 'DONE',
          dueDate: calculationDueDate,
          completedAt: startedAt,
          actualHours: null,
        },
      });

      const createdProjectTask = await apiReq('POST', '/tasks', manager.token, {
        title: `SMOKE_KPI_PROJECT_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        description: 'Task dự án thật dùng kiểm thử KPI và giờ lương',
        status: 'DONE',
        priority: 'LOW',
        projectId: realProjectId,
        assigneeId: personal.userId,
        dueDate: calculationDueDate.toISOString(),
        actualHours: 777,
        estimatedHours: 1,
      });
      const projectTaskId = createdProjectTask.json?.data?.id;
      if (createdProjectTask.status !== 201 || !projectTaskId) {
        calculationTasksReady = false;
      }
    }

    const recalculateKpi = await apiReq('POST', '/kpi/calculate', admin.token, {
      period: calculationPeriod,
    });
    let recalculatedKpiMatchesProjectTasks =
      calculationTasksReady && recalculateKpi.status === 200;
    for (const { role, userId } of personalCases) {
      const expectedTasks = await smokePrisma.task.findMany({
        where: {
          assigneeId: userId,
          ...excludePersonalTaskWhere,
          OR: [
            { completedAt: { gte: calculationStart, lte: calculationEnd } },
            { updatedAt: { gte: calculationStart, lte: calculationEnd } },
            { dueDate: { gte: calculationStart, lte: calculationEnd } },
            { createdAt: { gte: calculationStart, lte: calculationEnd } },
            { status: { not: 'DONE' }, createdAt: { lte: calculationEnd } },
          ],
        },
        select: { status: true, dueDate: true, completedAt: true, updatedAt: true },
      });
      const expectedCompleted = expectedTasks.filter((task) => task.status === 'DONE');
      const expectedOnTime = expectedCompleted.filter(
        (task) =>
          !task.dueDate ||
          new Date(task.completedAt || task.updatedAt) <= new Date(task.dueDate)
      ).length;
      const kpiLog = await smokePrisma.kpiLog.findUnique({
        where: { userId_period: { userId, period: calculationPeriod } },
      });
      const details =
        kpiLog?.details && typeof kpiLog.details === 'object'
          ? (kpiLog.details as Record<string, any>)
          : {};
      recalculatedKpiMatchesProjectTasks =
        recalculatedKpiMatchesProjectTasks &&
        Boolean(kpiLog) &&
        details.totalTasksCount === expectedTasks.length &&
        kpiLog?.tasksCompleted === expectedCompleted.length &&
        kpiLog?.tasksOnTime === expectedOnTime;
      if (!kpiLog) {
        console.error(`[SMOKE] KPI log missing for ${role} ${userId}`);
      }
    }
    record(
      'Tính lại KPI không tính việc cá nhân cho đủ 3 vai trò',
      recalculatedKpiMatchesProjectTasks,
      `POST=${recalculateKpi.status}; so sánh số task/hoàn thành/đúng hạn với tập dự án thật sau bộ lọc`
    );

    await smokePrisma.payrollRecord.create({
      data: {
        period: calculationPeriod,
        userId: admin.user.id,
        status: 'PENDING',
        projectHours: 999,
      },
    });

    let payrollHoursExcludePersonal = calculationTasksReady;
    for (const { role, account } of roleUsers) {
      const payroll = await apiReq(
        'GET',
        `/kpi/enterprise-payroll?period=${calculationPeriod}`,
        account.token
      );
      const rows: any[] = Array.isArray(payroll.json?.data) ? payroll.json.data : [];
      const row = rows.find((item) => item.userId === account.user.id);
      payrollHoursExcludePersonal =
        payrollHoursExcludePersonal &&
        payroll.status === 200 &&
        row?.projectHours === 777;
      if (row?.projectHours !== 777) {
        console.error(
          `[SMOKE] Payroll ${role}: HTTP ${payroll.status}, projectHours=${row?.projectHours}`
        );
      }
    }
    record(
      'Giờ công/lương chỉ lấy task dự án thật cho đủ 3 vai trò',
      payrollHoursExcludePersonal,
      'Mỗi người có task dự án 777 giờ và task cá nhân hoàn thành; kết quả giờ dự án bằng đúng 777'
    );

    const scopeTag = Date.now();
    const [scopeDepartmentA, scopeDepartmentB] = await Promise.all([
      smokePrisma.department.create({
        data: { name: `SMOKE_KPI_SCOPE_A_${scopeTag}` },
      }),
      smokePrisma.department.create({
        data: { name: `SMOKE_KPI_SCOPE_B_${scopeTag}` },
      }),
    ]);
    const scopeUsers = await Promise.all([
      smokePrisma.user.create({
        data: {
          email: `scope.manager.a.${scopeTag}@smoke.local`,
          name: 'Scope Manager A',
          role: 'MANAGER',
          departmentId: scopeDepartmentA.id,
        },
      }),
      smokePrisma.user.create({
        data: {
          email: `scope.employee.a1.${scopeTag}@smoke.local`,
          name: 'Scope Employee A1',
          role: 'EMPLOYEE',
          departmentId: scopeDepartmentA.id,
        },
      }),
      smokePrisma.user.create({
        data: {
          email: `scope.employee.a2.${scopeTag}@smoke.local`,
          name: 'Scope Employee A2',
          role: 'EMPLOYEE',
          departmentId: scopeDepartmentA.id,
        },
      }),
      smokePrisma.user.create({
        data: {
          email: `scope.manager.b.${scopeTag}@smoke.local`,
          name: 'Scope Manager B',
          role: 'MANAGER',
          departmentId: scopeDepartmentB.id,
        },
      }),
      smokePrisma.user.create({
        data: {
          email: `scope.employee.b.${scopeTag}@smoke.local`,
          name: 'Scope Employee B',
          role: 'EMPLOYEE',
          departmentId: scopeDepartmentB.id,
        },
      }),
      smokePrisma.user.create({
        data: {
          email: `scope.manager.unassigned.${scopeTag}@smoke.local`,
          name: 'Scope Manager Unassigned',
          role: 'MANAGER',
        },
      }),
    ]);
    const [scopeManagerA, scopeEmployeeA1, scopeEmployeeA2, scopeManagerB, scopeEmployeeB, scopeManagerUnassigned] =
      scopeUsers;
    const tokenForScopeUser = (user: (typeof scopeUsers)[number]) =>
      generateAccessToken({ id: user.id, email: user.email, role: user.role });
    const scopePeriod = '2035-02';
    const managerAExpectedIds = new Set([
      scopeManagerA.id,
      scopeEmployeeA1.id,
      scopeEmployeeA2.id,
    ]);
    const managerAFirstFetch = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}&departmentId=ALL`,
      tokenForScopeUser(scopeManagerA)
    );
    const managerAExistingLogFetch = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}&departmentId=${scopeDepartmentB.id}`,
      tokenForScopeUser(scopeManagerA)
    );
    const managerALeaderboard = await apiReq(
      'GET',
      `/kpi/leaderboard?period=${scopePeriod}`,
      tokenForScopeUser(scopeManagerA)
    );
    const rowsFor = (response: { json: any }): Array<{ userId: string }> =>
      Array.isArray(response.json?.data) ? response.json.data : [];
    const hasExactScope = (rows: Array<{ userId: string }>, expectedIds: Set<string>) =>
      rows.length === expectedIds.size && rows.every((row) => expectedIds.has(row.userId));
    const managerAExpectedInLeaderboard =
      rowsFor(managerALeaderboard).some((row) => row.userId === scopeManagerA.id);
    record(
      'MANAGER thấy mình và đủ thành viên cùng phòng ban khi tính mới/đọc log',
      managerAFirstFetch.status === 200 &&
        managerAExistingLogFetch.status === 200 &&
        hasExactScope(rowsFor(managerAFirstFetch), managerAExpectedIds) &&
        hasExactScope(rowsFor(managerAExistingLogFetch), managerAExpectedIds) &&
        managerALeaderboard.status === 200 &&
        managerAExpectedInLeaderboard,
      'GET /kpi lần đầu tính KPI (chưa có KpiLog), lần sau đọc KpiLog; bộ lọc phòng ban khác không vượt phạm vi; Manager xuất hiện trong Top 3 của nhóm 3 người'
    );

    const managerBExpectedIds = new Set([scopeManagerB.id, scopeEmployeeB.id]);
    const managerBResult = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}`,
      tokenForScopeUser(scopeManagerB)
    );
    const managerBLeaderboard = await apiReq(
      'GET',
      `/kpi/leaderboard?period=${scopePeriod}`,
      tokenForScopeUser(scopeManagerB)
    );
    record(
      'MANAGER không thấy thành viên phòng ban khác',
      managerBResult.status === 200 &&
        hasExactScope(rowsFor(managerBResult), managerBExpectedIds) &&
        managerBLeaderboard.status === 200 &&
        rowsFor(managerBLeaderboard).every((row) => managerBExpectedIds.has(row.userId)),
      'Phòng ban B chỉ có Manager B và Employee B; không có dữ liệu phòng ban A'
    );

    const unassignedManagerResult = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}`,
      tokenForScopeUser(scopeManagerUnassigned)
    );
    record(
      'MANAGER chưa có phòng ban chỉ thấy chính mình',
      unassignedManagerResult.status === 200 &&
        hasExactScope(rowsFor(unassignedManagerResult), new Set([scopeManagerUnassigned.id])),
      'GET /kpi trả đúng một bản ghi cho Manager chưa phân bổ'
    );

    const employeeScopeResult = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}&departmentId=${scopeDepartmentB.id}`,
      tokenForScopeUser(scopeEmployeeA1)
    );
    record(
      'EMPLOYEE chỉ thấy KPI của chính mình',
      employeeScopeResult.status === 200 &&
        hasExactScope(rowsFor(employeeScopeResult), new Set([scopeEmployeeA1.id])),
      'Tham số departmentId không mở rộng phạm vi EMPLOYEE'
    );

    const adminScopeResult = await apiReq(
      'GET',
      `/kpi?period=${scopePeriod}&departmentId=ALL`,
      admin.token
    );
    const allActiveUserIds = new Set(
      (
        await smokePrisma.user.findMany({
          where: { isActive: true },
          select: { id: true },
        })
      ).map((user) => user.id)
    );
    record(
      'ADMIN thấy KPI của toàn bộ nhân sự đang hoạt động',
      adminScopeResult.status === 200 &&
        hasExactScope(rowsFor(adminScopeResult), allActiveUserIds),
      `Kết quả bao gồm toàn bộ ${allActiveUserIds.size} tài khoản đang hoạt động trong DB tạm`
    );

    const activeUsersForScope = await smokePrisma.user.findMany({
      where: { isActive: true },
      select: { id: true, role: true, departmentId: true, email: true },
    });
    let roleScopedKpiPayroll = true;
    for (const { role, account } of roleUsers) {
      const [kpiList, leaderboard, payroll] = await Promise.all([
        apiReq('GET', `/kpi?period=${calculationPeriod}`, account.token),
        apiReq('GET', `/kpi/leaderboard?period=${calculationPeriod}`, account.token),
        apiReq(
          'GET',
          `/kpi/enterprise-payroll?period=${calculationPeriod}`,
          account.token
        ),
      ]);
      const expectedUserIds = new Set(
        activeUsersForScope
          .filter((user) =>
            role === 'ADMIN'
              ? true
              : role === 'MANAGER'
                ? (account.user.departmentId
                    ? user.departmentId === account.user.departmentId
                    : false) || user.id === account.user.id
                : user.id === account.user.id
          )
          .map((user) => user.id)
      );
      const kpiRows: any[] = Array.isArray(kpiList.json?.data) ? kpiList.json.data : [];
      const leaderboardRows: any[] = Array.isArray(leaderboard.json?.data)
        ? leaderboard.json.data
        : [];
      const payrollRows: any[] = Array.isArray(payroll.json?.data) ? payroll.json.data : [];
      const inScope = (rows: any[]) => rows.every((row) => expectedUserIds.has(row.userId));
      roleScopedKpiPayroll =
        roleScopedKpiPayroll &&
        kpiList.status === 200 &&
        leaderboard.status === 200 &&
        payroll.status === 200 &&
        kpiRows.length > 0 &&
        inScope(kpiRows) &&
        inScope(leaderboardRows) &&
        inScope(payrollRows);
    }
    record(
      'Phạm vi KPI/lương theo ADMIN, MANAGER và EMPLOYEE',
      roleScopedKpiPayroll,
      'EMPLOYEE chỉ nhận bản ghi của mình; MANAGER trong phòng ban; ADMIN toàn công ty'
    );

    const managerPayrollExportFetch = await fetch(
      `${BASE_URL}/reports/company-payroll-excel?period=${calculationPeriod}`,
      { headers: { Authorization: `Bearer ${manager.token}` } }
    );
    let managerPayrollExportScoped = false;
    let exportedPayrollEmails: string[] = [];
    if (managerPayrollExportFetch.status === 200) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await managerPayrollExportFetch.arrayBuffer());
      const sheet = workbook.worksheets[0];
      exportedPayrollEmails = Array.from(
        new Set(
          sheet
            ? Array.from({ length: Math.max(0, sheet.rowCount - 4) }, (_, index) =>
                sheet.getCell(index + 5, 4).text.trim()
              ).filter((email) => email.includes('@'))
            : []
        )
      ).sort();
      const expectedPayrollEmails = activeUsersForScope
        .filter(
          (user) =>
            (manager.user.departmentId &&
              user.departmentId === manager.user.departmentId) ||
            user.id === manager.user.id
        )
        .map((user) => user.email)
        .sort();
      managerPayrollExportScoped =
        JSON.stringify(exportedPayrollEmails) === JSON.stringify(expectedPayrollEmails);
    }
    record(
      'Báo cáo Excel lương của MANAGER chỉ chứa phòng ban mình',
      managerPayrollExportFetch.status === 200 && managerPayrollExportScoped,
      `HTTP ${managerPayrollExportFetch.status}, emails=${exportedPayrollEmails.length}`
    );

    const otherDepartmentEmployee = manager.user.departmentId
      ? await smokePrisma.user.findFirst({
          where: {
            role: 'EMPLOYEE',
            isActive: true,
            departmentId: { not: manager.user.departmentId },
          },
          select: { id: true, departmentId: true },
        })
      : null;
    const managerPayrollScopeChecks = otherDepartmentEmployee
      ? await Promise.all([
          apiReq('POST', '/kpi/enterprise-payroll/confirm', manager.token, {
            period: '2035-03',
            userId: otherDepartmentEmployee.id,
            managementHours: 0,
            projectHours: 0,
            rdHours: 0,
          }),
          apiReq('POST', '/kpi/enterprise-payroll/confirm-all', manager.token, {
            period: '2035-03',
          }),
          apiReq('POST', '/payroll/lock-period', manager.token, { period: '2035-03' }),
          apiReq('POST', '/payroll/unlock-period', manager.token, { period: '2035-03' }),
        ])
      : [];
    record(
      'MANAGER không xác nhận lương ngoài phòng ban hoặc khóa toàn công ty',
      Boolean(otherDepartmentEmployee) &&
        managerPayrollScopeChecks.length === 4 &&
        managerPayrollScopeChecks.every((result) => result.status === 403),
      managerPayrollScopeChecks.length
        ? managerPayrollScopeChecks.map((result) => result.status).join(', ')
        : 'Không tìm thấy user khác phòng ban để kiểm tra'
    );

    const personalAiReview = await apiReq('POST', '/kpi/ai-review', admin.token, {
      userId: employee.user.id,
      period: calculationPeriod,
    });
    const employeePersonalTitle = personalCases.find((item) => item.role === 'EMPLOYEE')?.title;
    const aiReviewExcludesPersonal =
      personalAiReview.status === 200 &&
      !JSON.stringify(personalAiReview.json || {}).includes(employeePersonalTitle || 'SMOKE_PRIVATE');
    record(
      'AI nhận xét KPI không đưa việc cá nhân vào dữ liệu',
      aiReviewExcludesPersonal,
      `HTTP ${personalAiReview.status}, không chứa tiêu đề việc cá nhân của nhân viên`
    );

    const lockedPeriod = await smokePrisma.payrollPeriod.create({
      data: {
        period: calculationPeriod,
        status: 'LOCKED',
        isLocked: true,
        lockedAt: startedAt,
        lockedBy: admin.user.id,
        totalStaff: 2,
        totalCompanyConvertedHours: 9999,
        totalCompanyPayroll: 9999999,
        avgCompletionPercent: 99,
      },
    });
    const lockedRecord = await smokePrisma.payrollRecord.create({
      data: {
        periodId: lockedPeriod.id,
        period: calculationPeriod,
        userId: manager.user.id,
        status: 'LOCKED',
        projectHours: 321,
        totalSalary: 123456,
        confirmedAt: startedAt,
        confirmedBy: admin.user.id,
      },
    });
    const lockedOtherDepartmentRecord = otherDepartmentEmployee
      ? await smokePrisma.payrollRecord.create({
          data: {
            periodId: lockedPeriod.id,
            period: calculationPeriod,
            userId: otherDepartmentEmployee.id,
            status: 'LOCKED',
            projectHours: 222,
            totalSalary: 765432,
            confirmedAt: startedAt,
            confirmedBy: admin.user.id,
          },
        })
      : null;
    const [adminLockedPayroll, managerLockedPayroll, employeeLockedPayroll] =
      await Promise.all([
        apiReq('GET', `/payroll?period=${calculationPeriod}`, admin.token),
        apiReq(
          'GET',
          `/payroll?period=${calculationPeriod}&departmentId=${encodeURIComponent(otherDepartmentEmployee?.departmentId || '')}`,
          manager.token
        ),
        apiReq('GET', `/payroll?period=${calculationPeriod}`, employee.token),
      ]);
    const adminLockedRows: any[] = Array.isArray(adminLockedPayroll.json?.data)
      ? adminLockedPayroll.json.data
      : [];
    const managerLockedRows: any[] = Array.isArray(managerLockedPayroll.json?.data)
      ? managerLockedPayroll.json.data
      : [];
    const employeeLockedRows: any[] = Array.isArray(employeeLockedPayroll.json?.data)
      ? employeeLockedPayroll.json.data
      : [];
    const managerRowsPayrollTotal = managerLockedRows.reduce(
      (sum, row) => sum + Number(row.totalSalary || 0),
      0
    );
    const employeeRowsPayrollTotal = employeeLockedRows.reduce(
      (sum, row) => sum + Number(row.totalSalary || 0),
      0
    );
    const managerRowsConvertedHours = managerLockedRows.reduce(
      (sum, row) => sum + Number(row.totalConvertedHours || 0),
      0
    );
    const employeeRowsConvertedHours = employeeLockedRows.reduce(
      (sum, row) => sum + Number(row.totalConvertedHours || 0),
      0
    );
    const managerRowsAverageCompletion =
      managerLockedRows.length > 0
        ? Math.round(
            managerLockedRows.reduce((sum, row) => sum + Number(row.totalPercent || 0), 0) /
              managerLockedRows.length
          )
        : 0;
    const employeeRowsAverageCompletion =
      employeeLockedRows.length > 0
        ? Math.round(
            employeeLockedRows.reduce((sum, row) => sum + Number(row.totalPercent || 0), 0) /
              employeeLockedRows.length
          )
        : 0;
    const lockedPayrollScopeValid =
      Boolean(lockedOtherDepartmentRecord) &&
      adminLockedPayroll.status === 200 &&
      adminLockedRows.some((row) => row.userId === otherDepartmentEmployee?.id) &&
      adminLockedPayroll.json?.summary?.totalCompanyPayroll === 9999999 &&
      adminLockedPayroll.json?.summary?.totalCompanyConvertedHours === 9999 &&
      adminLockedPayroll.json?.summary?.avgCompletionPercent === 99 &&
      managerLockedPayroll.status === 200 &&
      managerLockedRows.every(
        (row) =>
          row.departmentId === manager.user.departmentId ||
          row.userId === manager.user.id
      ) &&
      managerLockedPayroll.json?.summary?.totalStaff === managerLockedRows.length &&
      !managerLockedRows.some((row) => row.userId === otherDepartmentEmployee?.id) &&
      managerLockedPayroll.json?.summary?.totalCompanyPayroll === managerRowsPayrollTotal &&
      managerLockedPayroll.json?.summary?.totalCompanyConvertedHours === managerRowsConvertedHours &&
      managerLockedPayroll.json?.summary?.avgCompletionPercent === managerRowsAverageCompletion &&
      employeeLockedPayroll.status === 200 &&
      employeeLockedPayroll.json?.summary?.totalStaff === employeeLockedRows.length &&
      employeeLockedRows.every((row) => row.userId === employee.user.id) &&
      !employeeLockedRows.some(
        (row) => row.userId === manager.user.id || row.userId === otherDepartmentEmployee?.id
      ) &&
      employeeLockedPayroll.json?.summary?.totalCompanyPayroll === employeeRowsPayrollTotal &&
      employeeLockedPayroll.json?.summary?.totalCompanyConvertedHours === employeeRowsConvertedHours &&
      employeeLockedPayroll.json?.summary?.avgCompletionPercent === employeeRowsAverageCompletion;
    record(
      'GET /api/payroll giữ dữ liệu LOCKED trong đúng phạm vi vai trò',
      lockedPayrollScopeValid,
      `admin=${adminLockedRows.length}, manager=${managerLockedRows.length}, employee=${employeeLockedRows.length}; tổng quỹ theo dòng của Manager/Employee`
    );
    const employeePayrollMutationChecks = await Promise.all([
      apiReq('POST', '/kpi/payroll-what-if', employee.token, {
        userId: admin.user.id,
        managementHours: 0,
        projectHours: 0,
        rdHours: 0,
      }),
      apiReq('POST', '/kpi/enterprise-payroll/confirm', employee.token, {
        period: '2035-04',
        userId: employee.user.id,
        managementHours: 0,
        projectHours: 0,
        rdHours: 0,
      }),
      apiReq('POST', '/kpi/enterprise-payroll/confirm-all', employee.token, { period: '2035-04' }),
      apiReq('POST', '/payroll/lock-period', employee.token, { period: '2035-04' }),
      apiReq('POST', '/payroll/unlock-period', employee.token, { period: '2035-04' }),
    ]);
    record(
      'EMPLOYEE chỉ mô phỏng lương của mình và không thể chốt/mở khóa',
      employeePayrollMutationChecks.every((result) => result.status === 403),
      employeePayrollMutationChecks.map((result) => result.status).join(', ')
    );
    const lockedRecordBefore = {
      id: lockedRecord.id,
      status: lockedRecord.status,
      projectHours: lockedRecord.projectHours,
      totalSalary: lockedRecord.totalSalary,
      updatedAt: lockedRecord.updatedAt.toISOString(),
      confirmedAt: lockedRecord.confirmedAt?.toISOString() || null,
      confirmedBy: lockedRecord.confirmedBy,
    };
    const recalculateLockedPeriod = await apiReq('POST', '/kpi/calculate', admin.token, {
      period: calculationPeriod,
    });
    const confirmLockedPeriod = await apiReq(
      'POST',
      '/kpi/enterprise-payroll/confirm-all',
      admin.token,
      { period: calculationPeriod }
    );
    const lockedRecordAfter = await smokePrisma.payrollRecord.findUnique({
      where: { id: lockedRecord.id },
    });
    const lockedPeriodAfter = await smokePrisma.payrollPeriod.findUnique({
      where: { id: lockedPeriod.id },
    });
    const lockedRecordUnchanged =
      recalculateLockedPeriod.status === 200 &&
      confirmLockedPeriod.status === 400 &&
      lockedRecordAfter?.status === lockedRecordBefore.status &&
      lockedRecordAfter.projectHours === lockedRecordBefore.projectHours &&
      lockedRecordAfter.totalSalary === lockedRecordBefore.totalSalary &&
      lockedRecordAfter.updatedAt.toISOString() === lockedRecordBefore.updatedAt &&
      lockedRecordAfter.confirmedAt?.toISOString() === lockedRecordBefore.confirmedAt &&
      lockedRecordAfter.confirmedBy === lockedRecordBefore.confirmedBy &&
      lockedPeriodAfter?.status === 'LOCKED' &&
      lockedPeriodAfter.updatedAt.toISOString() === lockedPeriod.updatedAt.toISOString();
    record(
      'Phiếu lương và kỳ LOCKED bất biến khi tính lại/chốt hàng loạt',
      lockedRecordUnchanged,
      `KPI=${recalculateLockedPeriod.status}, confirm-all=${confirmLockedPeriod.status}, record và kỳ giữ nguyên`
    );

    const mixedConfirmPeriod = '2035-02';
    const existingLockedRecord = await smokePrisma.payrollRecord.create({
      data: {
        period: mixedConfirmPeriod,
        userId: manager.user.id,
        status: 'LOCKED',
        projectHours: 456,
        totalSalary: 654321,
        confirmedAt: startedAt,
        confirmedBy: manager.user.id,
      },
    });
    const existingConfirmedRecord = await smokePrisma.payrollRecord.create({
      data: {
        period: mixedConfirmPeriod,
        userId: employee.user.id,
        status: 'CONFIRMED',
        projectHours: 789,
        totalSalary: 987654,
        confirmedAt: startedAt,
        confirmedBy: admin.user.id,
      },
    });
    const immutableRecordsBefore = [existingLockedRecord, existingConfirmedRecord].map((record) => ({
      id: record.id,
      status: record.status,
      projectHours: record.projectHours,
      totalSalary: record.totalSalary,
      updatedAt: record.updatedAt.toISOString(),
      confirmedAt: record.confirmedAt?.toISOString() || null,
      confirmedBy: record.confirmedBy,
    }));
    const confirmMixedPeriod = await apiReq(
      'POST',
      '/kpi/enterprise-payroll/confirm-all',
      admin.token,
      { period: mixedConfirmPeriod }
    );
    const immutableRecordsAfter = await Promise.all(
      [existingLockedRecord.id, existingConfirmedRecord.id].map((id) =>
        smokePrisma.payrollRecord.findUnique({ where: { id } })
      )
    );
    const immutableExistingPayrolls =
      confirmMixedPeriod.status === 200 &&
      immutableRecordsAfter.every((record, index) => {
        const before = immutableRecordsBefore[index];
        return (
          record?.id === before.id &&
          record.status === before.status &&
          record.projectHours === before.projectHours &&
          record.totalSalary === before.totalSalary &&
          record.updatedAt.toISOString() === before.updatedAt &&
          record.confirmedAt?.toISOString() === before.confirmedAt &&
          record.confirmedBy === before.confirmedBy
        );
      });
    record(
      'Confirm-all giữ nguyên bản ghi LOCKED/CONFIRMED trong kỳ nháp',
      immutableExistingPayrolls,
      `HTTP ${confirmMixedPeriod.status}; dữ liệu và trạng thái của cả hai phiếu lương không đổi`
    );

    const myTasksRes = await apiReq('GET', '/tasks/my-tasks', employee.token);
    const projTasksRes = await apiReq('GET', `/tasks/project/${projectId}`, manager.token);
    record(
      'GET /api/tasks/my-tasks & project tasks',
      myTasksRes.status === 200 && projTasksRes.status === 200,
      `my-tasks=${myTasksRes.status}, project-tasks=${projTasksRes.status}`
    );

    // 3. Gantt, Risks, Burndown, EVM
    const ganttRes = await apiReq('GET', `/projects/${projectId}/gantt`, manager.token);
    const ganttData = ganttRes.json?.data?.gantt;
    const ganttInvalidNum = hasInvalidNumber(ganttData);
    record(
      'GET /api/projects/:id/gantt',
      ganttRes.status === 200 && Array.isArray(ganttData?.tasks) && ganttData.tasks.length > 0 && ganttInvalidNum === null,
      `HTTP ${ganttRes.status}, tasks=${ganttData?.tasks?.length ?? 0}, criticalPath=${ganttData?.criticalTaskIds?.length ?? ganttData?.criticalPathTaskIds?.length ?? 0}, invalidNum=${ganttInvalidNum ?? 'none'}`
    );

    const risksRes = await apiReq('GET', `/projects/${projectId}/risks`, manager.token);
    const risksData = risksRes.json?.data;
    const risksInvalidNum = hasInvalidNumber(risksData);
    record(
      'GET /api/projects/:id/risks',
      risksRes.status === 200 && Array.isArray(risksData?.tasks) && risksInvalidNum === null,
      `HTTP ${risksRes.status}, tasks=${risksData?.tasks?.length ?? 0}, invalidNum=${risksInvalidNum ?? 'none'}`
    );

    const bdRes = await apiReq('GET', `/reports/projects/${projectId}/burndown`, employee.token);
    const bdData = bdRes.json?.data?.burndown;
    const bdInvalidNum = hasInvalidNumber(bdData);
    record(
      'GET /api/reports/projects/:id/burndown',
      bdRes.status === 200 && Boolean(bdData) && bdInvalidNum === null,
      `HTTP ${bdRes.status}, hasEnoughData=${bdData?.hasEnoughData}, invalidNum=${bdInvalidNum ?? 'none'}`
    );

    const evmMgrRes = await apiReq('GET', `/reports/projects/${projectId}/evm`, manager.token);
    const evmData = evmMgrRes.json?.data?.evm;
    const evmInvalidNum = hasInvalidNumber(evmData);
    record(
      'GET /api/reports/projects/:id/evm (MANAGER)',
      evmMgrRes.status === 200 && Boolean(evmData) && evmInvalidNum === null,
      `HTTP ${evmMgrRes.status}, BAC=${evmData?.BAC}, CPI=${evmData?.CPI}, SPI=${evmData?.SPI}, invalidNum=${evmInvalidNum ?? 'none'}`
    );

    // 4. Approvals, KPI, Payroll, What-if
    const appRes = await apiReq('GET', '/approvals', employee.token);
    record('GET /api/approvals', appRes.status === 200, `HTTP ${appRes.status}`);

    const kpiListRes = await apiReq('GET', '/kpi', admin.token);
    const myKpiRes = await apiReq('GET', '/kpi/my-kpi', employee.token);
    record(
      'GET /api/kpi & /api/kpi/my-kpi',
      kpiListRes.status === 200 && myKpiRes.status === 200,
      `kpi=${kpiListRes.status}, my-kpi=${myKpiRes.status}`
    );

    const payrollAdminRes = await apiReq('GET', '/kpi/enterprise-payroll', admin.token);
    const payrollEmpRes = await apiReq('GET', '/kpi/enterprise-payroll', employee.token);
    const payrollInvalidNum = hasInvalidNumber(payrollAdminRes.json?.data);
    record(
      'GET /api/kpi/enterprise-payroll',
      payrollAdminRes.status === 200 && payrollEmpRes.status === 200 && payrollInvalidNum === null,
      `admin=${payrollAdminRes.status} (${payrollAdminRes.json?.data?.length ?? 0} bản ghi), emp=${payrollEmpRes.status}, invalidNum=${payrollInvalidNum ?? 'none'}`
    );

    const whatIfRes = await apiReq('POST', '/kpi/payroll-what-if', employee.token, {
      userId: employee.user.id,
      managementHours: 80,
      projectHours: 100,
      rdHours: 40,
      kpiRank: 'A',
    });
    const whatIfInvalidNum = hasInvalidNumber(whatIfRes.json?.data);
    record(
      'POST /api/kpi/payroll-what-if',
      whatIfRes.status === 200 && typeof whatIfRes.json?.data?.totalWithP3Salary === 'number' && whatIfInvalidNum === null,
      `HTTP ${whatIfRes.status}, totalWithP3Salary=${whatIfRes.json?.data?.totalWithP3Salary}`
    );

    // 5. Đối chiếu tổng lương phiếu lương PDF vs bảng lương của đúng người
    const payrollComparePeriod = await smokePrisma.payrollPeriod.findFirst({
      where: {
        status: 'LOCKED',
        isLocked: true,
        period: { lt: calculationPeriod },
      },
      orderBy: { period: 'desc' },
      select: { period: true },
    });
    const [pdfRes, lockedPayrollRes] = payrollComparePeriod
      ? await Promise.all([
          apiReq(
            'GET',
            `/reports/my-payroll-pdf?period=${encodeURIComponent(payrollComparePeriod.period)}`,
            employee.token
          ),
          apiReq(
            'GET',
            `/kpi/enterprise-payroll?period=${encodeURIComponent(payrollComparePeriod.period)}`,
            employee.token
          ),
        ])
      : [{ status: 404, json: null }, { status: 404, json: null }];
    const pdfTotal = pdfRes.json?.data?.salaryBreakdown?.netSalary;
    const empPayrollList: any[] = Array.isArray(lockedPayrollRes.json?.data)
      ? lockedPayrollRes.json.data
      : [];
    const empPayrollRow = empPayrollList.find((r) => r.userId === employee.user.id);
    const payrollMatch =
      pdfRes.status === 200 &&
      lockedPayrollRes.status === 200 &&
      typeof pdfTotal === 'number' &&
      typeof empPayrollRow?.totalSalary === 'number' &&
      Math.abs(pdfTotal - empPayrollRow.totalSalary) < 1;
    record(
      'Đối chiếu phiếu lương và bảng lương của kỳ LOCKED',
      payrollMatch,
      `period=${payrollComparePeriod?.period || 'none'}, my-payroll-pdf=${pdfTotal}, enterprise-payroll=${empPayrollRow?.totalSalary}`
    );

    // 6. Reports summary, AI Chat, Notifications
    const myPerfRes = await apiReq('GET', '/reports/my-performance', employee.token);
    const mgrSumRes = await apiReq('GET', '/reports/manager-summary', manager.token);
    const entSumRes = await apiReq('GET', '/reports/enterprise-summary', admin.token);
    record(
      'GET /api/reports/* (my-performance, manager-summary, enterprise-summary)',
      myPerfRes.status === 200 && mgrSumRes.status === 200 && entSumRes.status === 200,
      `my-perf=${myPerfRes.status}, mgr-sum=${mgrSumRes.status}, ent-sum=${entSumRes.status}`
    );

    const aiChatRes = await apiReq('POST', '/ai/chat', manager.token, {
      query: 'Tóm tắt tình hình dự án hiện tại',
    });
    record(
      'POST /api/ai/chat',
      aiChatRes.status === 200 && Boolean(aiChatRes.json?.answer || aiChatRes.json?.data?.answer),
      `HTTP ${aiChatRes.status}`
    );

    const notifRes = await apiReq('GET', '/notifications', employee.token);
    record('GET /api/notifications', notifRes.status === 200, `HTTP ${notifRes.status}`);

    // 7. Kiểm tra phân quyền RBAC (EMPLOYEE phải bị 403)
    const rbacChecks = [
      { label: 'EMPLOYEE -> /users/dashboard-stats', res: await apiReq('GET', '/users/dashboard-stats', employee.token) },
      { label: 'EMPLOYEE -> /reports/enterprise-summary', res: await apiReq('GET', '/reports/enterprise-summary', employee.token) },
      { label: 'EMPLOYEE -> /reports/manager-summary', res: await apiReq('GET', '/reports/manager-summary', employee.token) },
      { label: 'EMPLOYEE -> /reports/projects/:id/evm', res: await apiReq('GET', `/reports/projects/${projectId}/evm`, employee.token) },
      { label: 'EMPLOYEE -> POST /kpi/calculate', res: await apiReq('POST', '/kpi/calculate', employee.token, { period: '2026-11' }) },
      { label: 'EMPLOYEE -> /kpi/user/:otherId', res: await apiReq('GET', `/kpi/user/${manager.user.id}`, employee.token) },
    ];
    const all403 = rbacChecks.every((c) => c.res.status === 403);
    record(
      'RBAC EMPLOYEE bị chặn 403 ở API quản trị/KPI người khác',
      all403,
      rbacChecks.map((c) => `${c.label}=${c.res.status}`).join(', ')
    );

    // 8. Kiểm tra không lộ dữ liệu dự án ngoài phạm vi
    const outsiderProjectsRes = await apiReq('GET', '/projects', outsider.token);
    const outsiderProjects: any[] = Array.isArray(outsiderProjectsRes.json?.data)
      ? outsiderProjectsRes.json.data
      : [];
    const seesMainProj = outsiderProjects.some((p) => p.id === projectId);
    const outsiderGantt = await apiReq('GET', `/projects/${projectId}/gantt`, outsider.token);
    const outsiderRisks = await apiReq('GET', `/projects/${projectId}/risks`, outsider.token);
    const outsiderBd = await apiReq('GET', `/reports/projects/${projectId}/burndown`, outsider.token);
    const scopeOk =
      !seesMainProj &&
      outsiderGantt.status === 403 &&
      outsiderRisks.status === 403 &&
      outsiderBd.status === 403;
    record(
      'Cô lập phạm vi dự án (non-member bị chặn)',
      scopeOk,
      `seesMainProj=${seesMainProj}, gantt=${outsiderGantt.status}, risks=${outsiderRisks.status}, burndown=${outsiderBd.status}`
    );

    // 9. Báo cáo dự án tự động AI & Xuất Excel 4 sheet
    const empProjReport = await apiReq('POST', '/ai/project-report', employee.token, {
      projectId,
      period: 'week',
    });
    const outProjReport = await apiReq('POST', '/ai/project-report', outsider.token, {
      projectId,
      period: 'week',
    });
    record(
      'RBAC POST /api/ai/project-report (EMPLOYEE & outsider bị 403)',
      empProjReport.status === 403 && outProjReport.status === 403,
      `employee=${empProjReport.status}, outsider=${outProjReport.status}`
    );

    const mgrProjReport = await apiReq('POST', '/ai/project-report', manager.token, {
      projectId,
      period: 'week',
    });
    const repPayload = mgrProjReport.json?.data;
    const repInvalidNum = hasInvalidNumber(repPayload?.data);
    record(
      'POST /api/ai/project-report (Gemini tắt -> 200 Smart Fallback)',
      mgrProjReport.status === 200 &&
        Boolean(repPayload?.data) &&
        typeof repPayload?.narrative === 'string' &&
        repPayload.narrative.includes('## Tóm tắt điều hành') &&
        mgrProjReport.json?.meta?.source === 'fallback' &&
        repInvalidNum === null,
      `HTTP ${mgrProjReport.status}, source=${mgrProjReport.json?.meta?.source}, invalidNum=${repInvalidNum ?? 'none'}`
    );

    const excelFetch = await fetch(
      `${BASE_URL}/reports/projects/${projectId}/ai-report-excel?period=week`,
      {
        headers: { Authorization: `Bearer ${manager.token}` },
      }
    );
    let excelSheetsOk = false;
    let excelSheetNames: string[] = [];
    if (excelFetch.status === 200) {
      const ab = await excelFetch.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(ab);
      excelSheetNames = wb.worksheets.map((ws) => ws.name);
      excelSheetsOk = ['Tóm tắt', 'Rủi ro', 'Nhân sự', 'Công việc'].every((name) =>
        excelSheetNames.includes(name)
      );
    }
    record(
      'GET /api/reports/projects/:id/ai-report-excel (mở được & đủ 4 sheet)',
      excelFetch.status === 200 && excelSheetsOk,
      `HTTP ${excelFetch.status}, sheets=[${excelSheetNames.join(', ')}]`
    );

    // 10. Gợi ý người phụ trách khi giao task
    const suggestOutsider = await apiReq(
      'GET',
      `/tasks/assignee-suggestions?projectId=${projectId}&category=CORE_PROJECT`,
      outsider.token
    );
    const suggestEmp = await apiReq(
      'GET',
      `/tasks/assignee-suggestions?projectId=${projectId}&category=CORE_PROJECT`,
      employee.token
    );
    record(
      'RBAC GET /api/tasks/assignee-suggestions (outsider & EMPLOYEE bị 403)',
      suggestOutsider.status === 403 && suggestEmp.status === 403,
      `outsider=${suggestOutsider.status}, employee=${suggestEmp.status}`
    );

    const suggestMgr = await apiReq(
      'GET',
      `/tasks/assignee-suggestions?projectId=${projectId}&category=CORE_PROJECT&estimatedHours=4`,
      manager.token
    );
    const suggestList = suggestMgr.json?.data?.suggestions;
    const suggestBreakdownOk =
      Array.isArray(suggestList) &&
      suggestList.length > 0 &&
      Array.isArray(suggestList[0].breakdown) &&
      suggestList[0].breakdown.length === 4 &&
      suggestList[0].breakdown.every(
        (b: any) => typeof b.key === 'string' && typeof b.label === 'string' && typeof b.points === 'number' && typeof b.detail === 'string'
      );
    record(
      'GET /api/tasks/assignee-suggestions (không nhầm :id & đủ breakdown)',
      suggestMgr.status === 200 && suggestBreakdownOk,
      `HTTP ${suggestMgr.status}, count=${Array.isArray(suggestList) ? suggestList.length : 'invalid'}`
    );

    // 9. Kiểm tra Audit Log (/api/activity/audit & /api/reports/audit-logs-export)
    const auditEmp = await apiReq('GET', '/activity/audit', employee.token);
    const auditMgr = await apiReq('GET', '/activity/audit', manager.token);
    record(
      'RBAC GET /api/activity/audit (EMPLOYEE & MANAGER bị 403)',
      auditEmp.status === 403 && auditMgr.status === 403,
      `employee=${auditEmp.status}, manager=${auditMgr.status}`
    );

    await smokePrisma.activityLog.create({
      data: {
        userId: admin.user.id,
        action: 'AUDIT_MASK_TEST',
        entityType: 'TEST',
        entityId: 'audit-mask',
        description: 'Audit metadata masking smoke test',
        metadata: {
          Password: 'smoke-password-value',
          nested: [{ api_key: 'smoke-api-key', safe: 'visible' }],
          REFRESH_TOKEN: 'smoke-token-value',
        },
      },
    });
    const maskedAuditRes = await apiReq(
      'GET',
      '/activity/audit?page=1&pageSize=10&action=AUDIT_MASK_TEST&userId=' +
        encodeURIComponent(admin.user.id) +
        '&q=Audit%20metadata%20masking%20smoke%20test',
      admin.token
    );
    const maskedAuditItem = maskedAuditRes.json?.data?.items?.[0];
    const maskedMetadataOk =
      maskedAuditRes.status === 200 &&
      maskedAuditRes.json?.data?.items?.length === 1 &&
      maskedAuditItem?.metadata?.Password === '***' &&
      maskedAuditItem?.metadata?.nested?.[0]?.api_key === '***' &&
      maskedAuditItem?.metadata?.REFRESH_TOKEN === '***' &&
      maskedAuditItem?.metadata?.nested?.[0]?.safe === 'visible' &&
      !JSON.stringify(maskedAuditItem?.metadata).includes('smoke-');
    record(
      'GET /api/activity/audit (lọc q/user/action và che metadata lồng nhau)',
      maskedMetadataOk,
      `HTTP ${maskedAuditRes.status}, metadataMasked=${maskedMetadataOk}`
    );

    // Thực hiện hành động nhạy cảm trên DB tạm: đổi vai trò nhân viên rồi đổi lại
    const roleUpd1 = await apiReq('PUT', `/users/${employee.user.id}/role`, admin.token, { role: 'MANAGER' });
    const roleUpd2 = await apiReq('PUT', `/users/${employee.user.id}/role`, admin.token, { role: 'EMPLOYEE' });
    const auditAdminRes = await apiReq(
      'GET',
      `/activity/audit?page=1&pageSize=1&action=USER_ROLE_CHANGED&userId=${encodeURIComponent(admin.user.id)}`,
      admin.token
    );
    const auditPage2Res = await apiReq(
      'GET',
      `/activity/audit?page=2&pageSize=1&action=USER_ROLE_CHANGED&userId=${encodeURIComponent(admin.user.id)}`,
      admin.token
    );
    const auditPayload = auditAdminRes.json?.data;
    const auditItems: any[] = Array.isArray(auditPayload?.items) ? auditPayload.items : [];
    const auditPage2Items: any[] = Array.isArray(auditPage2Res.json?.data?.items)
      ? auditPage2Res.json.data.items
      : [];
    const hasRoleChangeLog = auditItems.some(
      (item) => item.action === 'USER_ROLE_CHANGED' && item.entityId === employee.user.id
    );
    const paginationAndFiltersOk =
      auditPayload?.page === 1 &&
      auditPayload?.pageSize === 1 &&
      auditPayload?.total >= 2 &&
      auditItems.length === 1 &&
      auditPage2Res.json?.data?.page === 2 &&
      auditPage2Items.length === 1 &&
      auditItems[0]?.id !== auditPage2Items[0]?.id &&
      [auditItems[0], auditPage2Items[0]].every(
        (item) => item.action === 'USER_ROLE_CHANGED' && item.userId === admin.user.id
      );
    const hasSummary =
      typeof auditPayload?.summary?.totalLast7Days === 'number' &&
      Array.isArray(auditPayload?.summary?.byAction) &&
      Array.isArray(auditPayload?.summary?.topUsers);
    const invalidPageSizeRes = await apiReq(
      'GET',
      '/activity/audit?pageSize=101',
      admin.token
    );
    record(
      'GET /api/activity/audit (ADMIN phân trang, lọc, summary & ghi nhận hành động nhạy cảm)',
      roleUpd1.status === 200 &&
        roleUpd2.status === 200 &&
        auditAdminRes.status === 200 &&
        auditPage2Res.status === 200 &&
        paginationAndFiltersOk &&
        hasRoleChangeLog &&
        hasSummary &&
        invalidPageSizeRes.status === 400,
      `HTTP ${auditAdminRes.status}, page1=${auditItems.length}, page2=${auditPage2Items.length}, total=${auditPayload?.total ?? 0}, paginationFilters=${paginationAndFiltersOk}, hasRoleChangeLog=${hasRoleChangeLog}`
    );

    const pendingLeave = await smokePrisma.approvalRequest.findFirst({
      where: { status: 'PENDING', type: 'LEAVE' },
      select: { id: true, title: true },
    });
    const pendingResource = await smokePrisma.approvalRequest.findFirst({
      where: { status: 'PENDING', type: 'RESOURCE' },
      select: { id: true, title: true },
    });
    const approveResult = pendingLeave
      ? await apiReq('PATCH', `/approvals/${pendingLeave.id}/review`, admin.token, { action: 'APPROVE' })
      : { status: 404, json: null };
    const rejectResult = pendingResource
      ? await apiReq('PATCH', `/approvals/${pendingResource.id}/review`, admin.token, {
          action: 'REJECT',
          responseNote: 'Smoke test rejection reason',
        })
      : { status: 404, json: null };
    const approveLogRes = pendingLeave
      ? await apiReq(
          'GET',
          `/activity/audit?page=1&pageSize=10&action=APPROVAL_APPROVED&userId=${encodeURIComponent(admin.user.id)}&q=${encodeURIComponent(pendingLeave.title)}`,
          admin.token
        )
      : { status: 404, json: null };
    const rejectLogRes = pendingResource
      ? await apiReq(
          'GET',
          `/activity/audit?page=1&pageSize=10&action=APPROVAL_REJECTED&userId=${encodeURIComponent(admin.user.id)}&q=${encodeURIComponent(pendingResource.title)}`,
          admin.token
        )
      : { status: 404, json: null };
    const approvalActionsLogged =
      approveResult.status === 200 &&
      rejectResult.status === 200 &&
      approveLogRes.status === 200 &&
      rejectLogRes.status === 200 &&
      approveLogRes.json?.data?.items?.some(
        (item: any) => item.action === 'APPROVAL_APPROVED' && item.entityId === pendingLeave?.id
      ) &&
      rejectLogRes.json?.data?.items?.some(
        (item: any) => item.action === 'APPROVAL_REJECTED' && item.entityId === pendingResource?.id
      );
    record(
      'Ghi log duyệt và từ chối đơn phê duyệt đơn lẻ',
      Boolean(approvalActionsLogged),
      `approve=${approveResult.status}, reject=${rejectResult.status}, bothLogged=${Boolean(approvalActionsLogged)}`
    );

    const exportAuditRes = await apiReq(
      'GET',
      '/reports/audit-logs-export?action=USER_ROLE_CHANGED',
      admin.token
    );
    record(
      'GET /api/reports/audit-logs-export (ADMIN lọc theo action)',
      exportAuditRes.status === 200,
      `HTTP ${exportAuditRes.status}`
    );

    if (serverStderr.trim()) {
      console.warn('[SMOKE][Server stderr]:', serverStderr.trim().slice(0, 500));
    }
  } finally {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }

    if (smokeDbCreated) {
      console.log(`[SMOKE] Đang xóa DB tạm ${SMOKE_DB_NAME}...`);
      try {
        await adminPrisma.$executeRawUnsafe(`DROP DATABASE \`${SMOKE_DB_NAME}\``);
        console.log(`[SMOKE] Đã xóa DB tạm ${SMOKE_DB_NAME}.`);
      } finally {
        await smokePrisma.$disconnect();
        await adminPrisma.$disconnect();
      }
    } else {
      await smokePrisma.$disconnect();
      await adminPrisma.$disconnect();
    }
  }

  // Ghi báo cáo docs/smoke-report.md
  const docsDir = path.join(rootDir, 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  const lines = [
    '# Báo cáo Smoke Test Toàn Hệ Thống',
    '',
    `- Thời gian chạy: ${startedAt.toISOString()}`,
    `- DB tạm sử dụng: \`${SMOKE_DB_NAME}\` (đã xóa sau khi chạy xong)`,
    `- Kết quả tổng hợp: **${passedCount}/${checks.length} đạt** (${failedCount} lỗi)`,
    '',
    '| # | Hạng mục kiểm tra | Trạng thái | Chi tiết |',
    '|---|---|---|---|',
    ...checks.map(
      (c, idx) =>
        `| ${idx + 1} | ${c.name} | ${c.passed ? 'PASS' : 'FAIL'} | ${c.detail.replace(/\|/g, '\\|')} |`
    ),
    '',
  ];
  const reportPath = path.join(docsDir, 'smoke-report.md');
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
  console.log(`\n📄 Đã ghi báo cáo tại: ${reportPath}`);

  process.exit(failedCount > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('❌ [SMOKE] Lỗi nghiêm trọng:', err?.message || err);
  process.exit(1);
});
