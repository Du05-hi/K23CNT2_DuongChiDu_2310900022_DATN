import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Seeding demo accounts is disabled in production.');
  }

  if (process.env.SEED_DEMO_USERS !== 'true') {
    console.log('Skipped demo user seeding. Set SEED_DEMO_USERS=true to enable it.');
    return;
  }

  const seedPassword = process.env.SEED_DEMO_PASSWORD;
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('SEED_DEMO_PASSWORD must be configured with at least 12 characters.');
  }

  const hashedPassword = await bcrypt.hash(seedPassword, 12);

  const accounts = [
    { email: 'admin@taskflow.vn', name: 'Quản Trị Viên Demo', role: Role.ADMIN },
    { email: 'manager@taskflow.vn', name: 'Quản Lý Demo', role: Role.MANAGER },
    { email: 'user@taskflow.vn', name: 'Nhân Viên Demo', role: Role.EMPLOYEE },
  ];

  const createdEmails: string[] = [];
  const existingEmails: string[] = [];

  for (const account of accounts) {
    const existingUser = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true },
    });

    if (existingUser) {
      existingEmails.push(account.email);
      continue;
    }

    await prisma.user.create({
      data: {
        ...account,
        password: hashedPassword,
      },
    });
    createdEmails.push(account.email);
  }

  console.log(`Created demo accounts: ${createdEmails.join(', ') || 'none'}`);
  if (existingEmails.length > 0) {
    console.log(`Skipped existing accounts without changing them: ${existingEmails.join(', ')}`);
  }

  // Tạo dự án & công việc mẫu có startDate nếu chưa có dự án nào
  const projectCount = await prisma.project.count();
  if (projectCount === 0) {
    const adminUser = await prisma.user.findUnique({ where: { email: 'admin@taskflow.vn' } });
    const empUser = await prisma.user.findUnique({ where: { email: 'user@taskflow.vn' } });
    if (adminUser) {
      const now = new Date();
      const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
      const inFourDays = new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000);
      const inTenDays = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);

      const sampleProject = await prisma.project.create({
        data: {
          name: 'Dự án Khởi tạo TaskFlow AI',
          description: 'Dự án mẫu kiểm thử luồng công việc và lịch trình',
          status: 'IN_PROGRESS',
          startDate: threeDaysAgo,
          endDate: inTenDays,
          createdById: adminUser.id,
        },
      });

      await prisma.task.createMany({
        data: [
          {
            title: 'Thiết kế kiến trúc dữ liệu & API',
            description: 'Xây dựng schema Prisma và tài liệu API',
            status: 'IN_PROGRESS',
            priority: 'HIGH',
            projectId: sampleProject.id,
            createdById: adminUser.id,
            assigneeId: empUser?.id || adminUser.id,
            startDate: threeDaysAgo,
            dueDate: inFourDays,
            estimatedHours: 8,
            position: 0,
          },
          {
            title: 'Kiểm thử tích hợp toàn hệ thống',
            description: 'Chạy kiểm thử end-to-end các phân hệ chính',
            status: 'TODO',
            priority: 'MEDIUM',
            projectId: sampleProject.id,
            createdById: adminUser.id,
            assigneeId: empUser?.id || adminUser.id,
            startDate: now,
            dueDate: inTenDays,
            estimatedHours: 6,
            position: 1,
          },
        ],
      });
      console.log('Created sample project and tasks with startDate.');
    }
  }

  await prisma.systemSetting.upsert({
    where: { key: 'KPI_PERFORMANCE_MULTIPLIERS' },
    update: {},
    create: {
      key: 'KPI_PERFORMANCE_MULTIPLIERS',
      value: JSON.stringify({ S: 1.2, A: 1.1, B: 1.0, C: 0.9, D: 0.8 }),
      description: 'Hệ số thưởng/phạt hiệu suất KPI theo hạng S/A/B/C/D (giá trị trong [0.5, 1.5])',
    },
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });