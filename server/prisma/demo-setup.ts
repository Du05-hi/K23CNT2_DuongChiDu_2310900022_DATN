import 'dotenv/config';
import { execSync } from 'child_process';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const DEMO_DB_NAME = 'taskflow_demo';

function parseLocalMysqlUrl(rawUrl: string): {
  parsed: URL;
  originalDbName: string;
  adminUrl: string;
  demoUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL không hợp lệ.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    throw new Error(
      `Từ chối chạy demo:setup vì DATABASE_URL không trỏ localhost (host: ${hostname}).`
    );
  }

  const originalDbName = parsed.pathname.replace(/^\//, '') || 'chat_ai_kpi_db';

  const adminParsed = new URL(rawUrl);
  adminParsed.pathname = '/mysql';

  const demoParsed = new URL(rawUrl);
  demoParsed.pathname = `/${DEMO_DB_NAME}`;

  return {
    parsed,
    originalDbName,
    adminUrl: adminParsed.toString(),
    demoUrl: demoParsed.toString(),
  };
}

async function main(): Promise<void> {
  if (!process.argv.includes('--yes')) {
    console.error('❌ Thiếu tham số xác nhận `--yes`.');
    console.error('Cách dùng: npm run demo:setup -- --yes');
    process.exit(1);
  }

  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error('Không tìm thấy DATABASE_URL trong server/.env.');
  }

  const { parsed, originalDbName, adminUrl, demoUrl } = parseLocalMysqlUrl(rawUrl);
  const serverDir = path.resolve(__dirname, '..');

  console.log(`[DEMO-SETUP] Đang tạo database "${DEMO_DB_NAME}" trên ${parsed.hostname}...`);
  const adminPrisma = new PrismaClient({
    datasources: { db: { url: adminUrl } },
  });

  try {
    await adminPrisma.$executeRawUnsafe(
      `CREATE DATABASE IF NOT EXISTS \`${DEMO_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await adminPrisma.$disconnect();
  }

  const childEnv = {
    ...process.env,
    DATABASE_URL: demoUrl,
    CONFIRM_SEED_DEMO: 'true',
  };

  console.log('[DEMO-SETUP] Đang chạy prisma migrate deploy...');
  execSync('npx prisma migrate deploy', {
    cwd: serverDir,
    env: childEnv,
    stdio: 'inherit',
  });

  console.log('[DEMO-SETUP] Đang chạy seed-demo...');
  execSync('npx ts-node prisma/seed-demo.ts --confirm', {
    cwd: serverDir,
    env: childEnv,
    stdio: 'inherit',
  });

  console.log('\n✅ Đã khởi tạo DB demo thành công (KHÔNG tự động sửa file server/.env).');
  console.log('📌 Hướng dẫn chuyển sang DB demo trong server/.env:');
  console.log(`   - Đổi tên database cuối DATABASE_URL từ "/${originalDbName}" thành "/${DEMO_DB_NAME}"`);
  console.log('   - Sau đó khởi động lại server (npm run dev).');
  console.log('📌 Cách khôi phục về DB cũ:');
  console.log(`   - Đổi lại tên database cuối DATABASE_URL thành "/${originalDbName}" và khởi động lại server.`);
}

main().catch((err) => {
  console.error('❌ [DEMO-SETUP] Lỗi:', err?.message || err);
  process.exit(1);
});
