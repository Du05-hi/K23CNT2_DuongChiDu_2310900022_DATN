import 'dotenv/config';
import { execFileSync } from 'child_process';
import path from 'path';
import { PrismaClient } from '@prisma/client';

function assertTestUrl(rawUrl: string | undefined): URL {
  if (!rawUrl) throw new Error('Thiếu DATABASE_URL trong môi trường test.');
  let url: URL;
  try {
    url = new URL(rawUrl.replace(/^mysql:/i, 'http:'));
  } catch {
    throw new Error('DATABASE_URL test không hợp lệ.');
  }
  const host = url.hostname.toLowerCase();
  const dbName = decodeURIComponent(url.pathname.replace(/^\/|\/$/g, ''));
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
    throw new Error('Từ chối ghi CSDL: DATABASE_URL không trỏ localhost.');
  }
  if (!/(test|demo)/i.test(dbName)) {
    throw new Error(`Từ chối ghi CSDL: tên CSDL "${dbName}" không có test/demo.`);
  }
  return url;
}

async function main(): Promise<void> {
  const testUrl = assertTestUrl(process.env.DATABASE_URL);
  const dbName = 'taskflow_test';
  if (decodeURIComponent(testUrl.pathname.replace(/^\/|\/$/g, '')) !== dbName) {
    throw new Error(`Từ chối ghi CSDL: chỉ cho phép taskflow_test.`);
  }

  const adminUrl = new URL(testUrl.toString());
  adminUrl.pathname = '/mysql';
  const prisma = new PrismaClient({ datasources: { db: { url: adminUrl.toString().replace(/^http:/, 'mysql:') } } });
  try {
    await prisma.$executeRawUnsafe(
      'CREATE DATABASE IF NOT EXISTS `taskflow_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
    );
  } finally {
    await prisma.$disconnect();
  }

  const serverDir = path.resolve(__dirname, '../..');
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { cwd: serverDir, stdio: 'inherit', env: process.env });
  execFileSync(process.execPath, [require.resolve('ts-node/dist/bin.js'), 'src/scripts/seedTestData.ts'], { cwd: serverDir, stdio: 'inherit', env: process.env });
  console.log('Thiết lập CSDL test hoàn tất.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Lỗi thiết lập CSDL test.');
  process.exit(1);
});
