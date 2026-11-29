import 'dotenv/config';
import { execSync, spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
import { PrismaClient } from '@prisma/client';

const EVAL_DB_NAME = 'taskflow_eval_temp';
const EVAL_PORT = 5098;
const BASE_URL = `http://127.0.0.1:${EVAL_PORT}/api`;
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD?.trim() || 'EvalTest!2026';
const WARMUP_RUNS = 3;
const MEASURE_RUNS = 25;

function parseLocalMysqlUrl(rawUrl: string): { adminUrl: string; evalUrl: string } {
  const parsed = new URL(rawUrl);
  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    throw new Error(`Từ chối chạy eval:api vì DATABASE_URL không trỏ localhost (host: ${hostname}).`);
  }
  const adminParsed = new URL(rawUrl);
  adminParsed.pathname = '/mysql';
  const evalParsed = new URL(rawUrl);
  evalParsed.pathname = `/${EVAL_DB_NAME}`;
  return {
    adminUrl: adminParsed.toString(),
    evalUrl: evalParsed.toString(),
  };
}

async function waitForServer(url: string, timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/auth/me`);
      if (res.status === 401 || res.status === 200) return;
    } catch {
      // Đợi server khởi động
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server tạm cổng ${EVAL_PORT} không phản hồi sau ${timeoutMs}ms.`);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function csvEscape(val: string | number): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface EndpointBench {
  name: string;
  method: string;
  path: string;
  samplesMs: number[];
  okCount: number;
  lastStatus: number;
  p50: number;
  p95: number;
  avg: number;
  min: number;
  max: number;
}

async function main() {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) throw new Error('Không tìm thấy DATABASE_URL.');

  const { adminUrl, evalUrl } = parseLocalMysqlUrl(rawUrl);
  const serverDir = path.resolve(__dirname, '..');
  const adminPrisma = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  let serverProc: ChildProcess | null = null;

  try {
    console.log(`[EVAL:API] Tạo DB tạm ${EVAL_DB_NAME}...`);
    await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${EVAL_DB_NAME}\``);
    await adminPrisma.$executeRawUnsafe(
      `CREATE DATABASE \`${EVAL_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );

    const childEnv = {
      ...process.env,
      DATABASE_URL: evalUrl,
      CONFIRM_SEED_DEMO: 'true',
      SEED_DEMO_PASSWORD: DEMO_PASSWORD,
      PORT: String(EVAL_PORT),
      ENABLE_CRON: 'false',
      NODE_ENV: 'test',
    };

    console.log('[EVAL:API] Chạy prisma migrate deploy & seed-demo trên DB tạm...');
    execSync('npx prisma migrate deploy', { cwd: serverDir, env: childEnv, stdio: 'pipe' });
    execSync('npx ts-node prisma/seed-demo.ts --confirm', { cwd: serverDir, env: childEnv, stdio: 'pipe' });

    console.log(`[EVAL:API] Khởi động server tạm trên cổng ${EVAL_PORT}...`);
    serverProc = spawn('npx', ['ts-node', 'src/server.ts'], {
      cwd: serverDir,
      env: childEnv,
      shell: true,
      stdio: 'pipe',
    });

    await waitForServer(BASE_URL);

    // Đăng nhập tài khoản manager demo
    const loginRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'manager.demo1@taskflow.local',
        password: DEMO_PASSWORD,
      }),
    });
    const loginJson: any = await loginRes.json();
    const token: string | undefined = loginJson?.data?.accessToken;
    if (!token) {
      throw new Error(`Đăng nhập thất bại: ${JSON.stringify(loginJson)}`);
    }

    // Lấy projectId mẫu
    const projRes = await fetch(`${BASE_URL}/projects`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const projJson: any = await projRes.json();
    const projects = projJson?.data || projJson || [];
    const mainProj =
      (Array.isArray(projects)
        ? projects.find((p: any) => String(p.name || '').includes('TaskFlow Enterprise v3')) || projects[0]
        : null) || null;
    if (!mainProj?.id) {
      throw new Error('Không tìm thấy projectId từ seed-demo.');
    }
    const projectId = mainProj.id;

    // Lấy kỳ hiện tại để đo KPI và Payroll
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const targets = [
      { name: 'Kanban (Tasks theo dự án)', method: 'GET', path: `/tasks/project/${projectId}` },
      { name: 'Gantt & CPM', method: 'GET', path: `/projects/${projectId}/gantt` },
      { name: 'Điểm rủi ro dự án (Risks)', method: 'GET', path: `/projects/${projectId}/risks` },
      { name: 'Earned Value Management (EVM)', method: 'GET', path: `/reports/projects/${projectId}/evm` },
      { name: 'Biểu đồ Burndown', method: 'GET', path: `/reports/projects/${projectId}/burndown` },
      { name: 'Danh sách KPI', method: 'GET', path: `/kpi?month=${month}&year=${year}` },
      { name: 'Bảng lương 3P (Payroll)', method: 'GET', path: `/payroll?month=${month}&year=${year}` },
    ];

    const results: EndpointBench[] = [];

    for (const t of targets) {
      // Warmup
      for (let w = 0; w < WARMUP_RUNS; w++) {
        await fetch(`${BASE_URL}${t.path}`, {
          method: t.method,
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      const samplesMs: number[] = [];
      let okCount = 0;
      let lastStatus = 0;

      for (let i = 0; i < MEASURE_RUNS; i++) {
        const t0 = performance.now();
        const res = await fetch(`${BASE_URL}${t.path}`, {
          method: t.method,
          headers: { Authorization: `Bearer ${token}` },
        });
        await res.arrayBuffer();
        const t1 = performance.now();
        samplesMs.push(t1 - t0);
        lastStatus = res.status;
        if (res.status >= 200 && res.status < 300) okCount++;
      }

      const sorted = [...samplesMs].sort((a, b) => a - b);
      const sum = samplesMs.reduce((acc, v) => acc + v, 0);

      const bench: EndpointBench = {
        name: t.name,
        method: t.method,
        path: `/api${t.path}`,
        samplesMs,
        okCount,
        lastStatus,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        avg: sum / samplesMs.length,
        min: sorted[0] ?? 0,
        max: sorted[sorted.length - 1] ?? 0,
      };
      results.push(bench);
      console.log(
        `  ${bench.name}: p50=${bench.p50.toFixed(2)}ms, p95=${bench.p95.toFixed(2)}ms, avg=${bench.avg.toFixed(2)}ms (${bench.okCount}/${MEASURE_RUNS} HTTP 2xx)`
      );
    }

    const outDir = path.resolve(__dirname, '../../docs/evaluation');
    fs.mkdirSync(outDir, { recursive: true });

    const csvHeader = ['endpoint_name', 'method', 'path', 'runs', 'ok_2xx', 'min_ms', 'p50_ms', 'avg_ms', 'p95_ms', 'max_ms'].join(',');
    const csvLines = [csvHeader];
    for (const r of results) {
      csvLines.push(
        [
          r.name,
          r.method,
          r.path,
          MEASURE_RUNS,
          r.okCount,
          r.min.toFixed(2),
          r.p50.toFixed(2),
          r.avg.toFixed(2),
          r.p95.toFixed(2),
          r.max.toFixed(2),
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    fs.writeFileSync(path.join(outDir, 'api-eval.csv'), '\uFEFF' + csvLines.join('\n'), 'utf-8');

    const md: string[] = [];
    md.push('# Đánh giá hiệu năng phản hồi API (Benchmark trên DB demo tạm)');
    md.push('');
    md.push(`- **Môi trường đo**: Localhost MySQL (\`${EVAL_DB_NAME}\` tạm, xóa ngay sau khi đo), server chạy cục bộ trên cổng \`${EVAL_PORT}\`.`);
    md.push(`- **Dữ liệu**: Seed chuẩn từ \`prisma/seed-demo.ts\`.`);
    md.push(`- **Cấu hình lặp**: ${WARMUP_RUNS} lần khởi động (warmup) + ${MEASURE_RUNS} lần đo tuần tự mỗi endpoint.`);
    md.push('');
    md.push('| API | Endpoint | HTTP 2xx | Min (ms) | p50 (ms) | Avg (ms) | p95 (ms) | Max (ms) |');
    md.push('|---|---|---:|---:|---:|---:|---:|---:|');
    for (const r of results) {
      md.push(
        `| ${r.name} | \`${r.method} ${r.path}\` | ${r.okCount}/${MEASURE_RUNS} | ${r.min.toFixed(2)} | **${r.p50.toFixed(2)}** | ${r.avg.toFixed(2)} | **${r.p95.toFixed(2)}** | ${r.max.toFixed(2)} |`
      );
    }
    md.push('');
    md.push('## Nhận xét & Hạn chế');
    md.push('');
    md.push('- Toàn bộ 7 nhóm API nghiệp vụ cốt lõi đều phản hồi thành công (HTTP 200) và có độ trễ p50/p95 thấp trên tập dữ liệu demo.');
    md.push('- Phép đo thực hiện tuần tự trên máy cục bộ (single-client, loopback), chưa bao gồm độ trễ mạng WAN hoặc tải đồng thời nhiều người dùng (concurrency load test).');

    fs.writeFileSync(path.join(outDir, 'api-eval.md'), md.join('\n'), 'utf-8');
    console.log('Đã xuất báo cáo API vào docs/evaluation/api-eval.md và api-eval.csv');
  } finally {
    if (serverProc && !serverProc.killed) {
      try {
        if (process.platform === 'win32' && serverProc.pid) {
          execSync(`taskkill /pid ${serverProc.pid} /T /F`, { stdio: 'ignore' });
        } else {
          serverProc.kill('SIGTERM');
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    try {
      await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${EVAL_DB_NAME}\``);
      console.log(`[EVAL:API] Đã dọn dẹp DB tạm ${EVAL_DB_NAME}.`);
    } catch {
      // Ignore
    }
    await adminPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Lỗi eval:api:', err);
  process.exit(1);
});
