import 'dotenv/config';
import { execSync, spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';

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

  let serverProc: ChildProcess | null = null;
  const startedAt = new Date();

  try {
    console.log(`[SMOKE] Tạo DB tạm ${SMOKE_DB_NAME}...`);
    await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${SMOKE_DB_NAME}\``);
    await adminPrisma.$executeRawUnsafe(
      `CREATE DATABASE \`${SMOKE_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );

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
    serverProc = spawn('npx', ['ts-node', 'src/server.ts'], {
      cwd: serverDir,
      env: childEnv,
      shell: true,
      stdio: 'pipe',
    });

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
    const pdfRes = await apiReq('GET', '/reports/my-payroll-pdf', employee.token);
    const pdfTotal = pdfRes.json?.data?.salaryBreakdown?.netSalary;
    const empPayrollList: any[] = Array.isArray(payrollEmpRes.json?.data) ? payrollEmpRes.json.data : [];
    const empPayrollRow = empPayrollList.find((r) => r.userId === employee.user.id);
    const payrollMatch =
      pdfRes.status === 200 &&
      typeof pdfTotal === 'number' &&
      typeof empPayrollRow?.totalSalary === 'number' &&
      Math.abs(pdfTotal - empPayrollRow.totalSalary) < 1;
    record(
      'Đối chiếu tổng lương phiếu lương = bảng lương',
      payrollMatch,
      `my-payroll-pdf=${pdfTotal}, enterprise-payroll=${empPayrollRow?.totalSalary}`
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

    if (serverStderr.trim()) {
      console.warn('[SMOKE][Server stderr]:', serverStderr.trim().slice(0, 500));
    }
  } finally {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
      if (process.platform === 'win32' && serverProc.pid) {
        try {
          execSync(`taskkill /pid ${serverProc.pid} /T /F`, { stdio: 'ignore' });
        } catch {
          // ignore
        }
      }
    }

    console.log(`[SMOKE] Đang xóa DB tạm ${SMOKE_DB_NAME}...`);
    try {
      await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${SMOKE_DB_NAME}\``);
      console.log(`[SMOKE] Đã xóa DB tạm ${SMOKE_DB_NAME}.`);
    } finally {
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
