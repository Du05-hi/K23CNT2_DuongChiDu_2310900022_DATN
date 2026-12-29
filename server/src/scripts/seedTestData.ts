import 'dotenv/config';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  PrismaClient,
  Role,
  ProjectStatus,
  ProjectMemberRole,
  MilestoneStatus,
  TaskStatus,
  TaskCategory,
  TaskPriority,
  DependencyType,
  NotificationType,
} from '@prisma/client';

const prisma = new PrismaClient();

function assertTestEnvironment(): void {
  const raw = process.env.DATABASE_URL || '';
  let url: URL;
  try {
    url = new URL(raw.replace(/^mysql:/i, 'http:'));
  } catch {
    throw new Error('DATABASE_URL test không hợp lệ.');
  }
  const host = url.hostname.toLowerCase();
  const dbName = decodeURIComponent(url.pathname.replace(/^\/|\/$/g, ''));
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
    throw new Error('Từ chối seed: CSDL không trỏ localhost.');
  }
  if (dbName !== 'taskflow_test') {
    throw new Error('Từ chối seed: chỉ cho phép taskflow_test.');
  }
}

async function upsertUser(
  email: string,
  name: string,
  role: Role,
  departmentId: string,
  passwordHash: string,
  isActive = true
) {
  return prisma.user.upsert({
    where: { email },
    update: { name, role, departmentId, isActive, password: passwordHash },
    create: { email, name, role, departmentId, isActive, password: passwordHash, jobTitle: 'Nhân viên kiểm thử' },
  });
}

async function main(): Promise<void> {
  assertTestEnvironment();
  const password = process.env.TEST_PASSWORD?.trim();
  if (!password || password.length < 12) throw new Error('TEST_PASSWORD chưa hợp lệ.');
  const passwordHash = await bcrypt.hash(password, 10);
  const attachmentDir = path.resolve(process.cwd(), 'uploads/tasks');
  fs.mkdirSync(attachmentDir, { recursive: true });
  fs.writeFileSync(path.join(attachmentDir, 'mau.txt'), 'Tap tin mau cho TaskFlow test\n');

  const deptSpecs = [
    ['Công nghệ', 'Phát triển nền tảng và sản phẩm'],
    ['Kinh doanh', 'Kinh doanh và chăm sóc khách hàng'],
    ['Nhân sự', 'Quản trị nhân sự và đào tạo'],
    ['Vận hành', 'Vận hành và quản trị quy trình'],
  ] as const;
  const departments = [];
  for (const [name, description] of deptSpecs) {
    departments.push(await prisma.department.upsert({
      where: { name },
      update: { description },
      create: { name, description },
    }));
  }

  const admin = await upsertUser('admin@test.taskflow.local', 'Nguyễn Quản Trị', Role.ADMIN, departments[0].id, passwordHash);
  const managerTech1 = await upsertUser('manager1@test.taskflow.local', 'Trần Quản Lý Công Nghệ', Role.MANAGER, departments[0].id, passwordHash);
  const managerTech2 = await upsertUser('manager2@test.taskflow.local', 'Lê Trưởng Nhóm Công Nghệ', Role.MANAGER, departments[0].id, passwordHash);
  const managerOther = await upsertUser('manager3@test.taskflow.local', 'Phạm Quản Lý Kinh Doanh', Role.MANAGER, departments[1].id, passwordHash);
  const employees = [];
  const employeeNames = ['An', 'Bình', 'Châu', 'Dũng', 'Giang', 'Hà', 'Khánh', 'Linh', 'Mai', 'Quân'];
  for (let i = 0; i < employeeNames.length; i++) {
    const isLocked = i === 7;
    const dept = departments[i % departments.length];
    employees.push(await upsertUser(
      `employee${i + 1}@test.taskflow.local`,
      `${employeeNames[i]} - Nhân viên ${i + 1} 🚀`,
      Role.EMPLOYEE,
      dept.id,
      passwordHash,
      !isLocked
    ));
  }

  await prisma.oneTimeCode.upsert({
    where: { email_purpose: { email: employees[0].email, purpose: 'VERIFY_EMAIL' } },
    update: { codeHash: crypto.createHash('sha256').update('123456').digest('hex'), expiresAt: new Date(Date.now() + 86400000) },
    create: { email: employees[0].email, purpose: 'VERIFY_EMAIL', codeHash: crypto.createHash('sha256').update('123456').digest('hex'), expiresAt: new Date(Date.now() + 86400000) },
  });

  const now = new Date();
  const addDays = (days: number) => new Date(now.getTime() + days * 86400000);
  const projectSpecs = [
    ['Nền tảng TaskFlow AI', ProjectStatus.IN_PROGRESS, -30, 40],
    ['Dự án Hoàn thiện API', ProjectStatus.COMPLETED, -60, -5],
    ['Chương trình R&D 500 giờ', ProjectStatus.IN_PROGRESS, -20, 60],
    ['Chiến dịch Kinh doanh Q4', ProjectStatus.ARCHIVED, -100, -40],
    ['Hệ thống Vận hành Tự động', ProjectStatus.PLANNING, 10, 70],
    ['Dự án quá hạn kiểm thử', ProjectStatus.IN_PROGRESS, -90, -10],
  ] as const;
  const projects = [];
  const statuses = [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.REVIEW, TaskStatus.DONE];
  const categories = [TaskCategory.CORE_PROJECT, TaskCategory.RD, TaskCategory.OPERATIONS];
  const priorities = [TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT];

  for (let pIndex = 0; pIndex < projectSpecs.length; pIndex++) {
    const [name, status, startOffset, endOffset] = projectSpecs[pIndex];
    let project = await prisma.project.findFirst({ where: { name } });
    if (!project) {
      project = await prisma.project.create({
        data: {
          name,
          description: pIndex === 5 ? 'Dự án chặn xác minh hạn và rủi ro'.repeat(20) : `Mô tả dữ liệu seed cho ${name}`,
          status,
          startDate: addDays(startOffset),
          endDate: addDays(endOffset),
          departmentId: departments[pIndex % departments.length].id,
          createdById: pIndex % 2 === 0 ? managerTech1.id : managerOther.id,
        },
      });
    }

    const members = [managerTech1, managerTech2, managerOther, ...employees.slice(0, 6)];
    for (let m = 0; m < members.length; m++) {
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: project.id, userId: members[m].id } },
        update: {},
        create: { projectId: project.id, userId: members[m].id, role: m < 3 ? ProjectMemberRole.PROJECT_MANAGER : ProjectMemberRole.MEMBER },
      });
    }

    const milestone = await prisma.milestone.findFirst({ where: { projectId: project.id, title: `Milestone ${pIndex + 1}` } })
      ?? await prisma.milestone.create({ data: { projectId: project.id, title: `Milestone ${pIndex + 1}`, dueDate: addDays(pIndex === 5 ? -5 : 20), status: pIndex === 1 ? MilestoneStatus.COMPLETED : MilestoneStatus.IN_PROGRESS } });

    for (let t = 1; t <= 12; t++) {
      const title = t === 1 ? 'X'.repeat(191) : `Task ${pIndex + 1}.${t} - ${statuses[(t - 1) % statuses.length]}`;
      let task = await prisma.task.findFirst({ where: { projectId: project.id, title } });
      if (!task) {
        task = await prisma.task.create({
          data: {
            title,
            description: t === 12 ? 'Mô tả dài '.repeat(300) : `Mô tả ${title}`,
            status: statuses[(t - 1) % statuses.length],
            category: categories[(t - 1) % categories.length],
            priority: priorities[(t - 1) % priorities.length],
            startDate: addDays(-20 + t),
            dueDate: addDays(t % 4 === 0 ? -7 : 15 + t),
            projectId: project.id,
            assigneeId: employees[(pIndex + t) % employees.length].id,
            reviewerId: t % 3 === 0 ? managerTech1.id : managerTech2.id,
            createdById: pIndex % 2 === 0 ? managerTech1.id : managerOther.id,
            milestoneId: milestone.id,
            estimatedHours: 2 + (t % 8),
            actualHours: t % 5 === 0 ? 12 : 4,
            rejectReason: t === 11 ? 'Chưa đủ bằng chứng nghiệm thu.' : null,
            isParent: t === 12,
          },
        });
        await prisma.taskChecklist.createMany({
          data: [
            { taskId: task.id, content: 'DoD bắt buộc đã hoàn thành', isRequired: true, isCompleted: t % 2 === 0 },
            { taskId: task.id, content: 'DoD tùy chọn', isRequired: false, isCompleted: t % 3 === 0 },
          ],
        });
        await prisma.comment.create({ data: { taskId: task.id, authorId: employees[(pIndex + t) % employees.length].id, content: 'Bình luận kiểm thử có dấu tiếng Việt và emoji ✅' } });
        await prisma.workLog.create({ data: { taskId: task.id, userId: task.assigneeId!, hours: t % 4 === 0 ? 6.5 : 2.25, description: 'Log giờ công test' } });
        await prisma.taskAttachment.create({ data: { taskId: task.id, fileName: 'mau.txt', fileUrl: '/uploads/tasks/mau.txt', fileType: 'text/plain', fileSize: 24, uploadedById: task.assigneeId } });
        if (t === 12) {
          await prisma.subTask.create({ data: { taskId: task.id, title: 'Việc con cấp 1', isCompleted: false } });
        }
      }
    }
    projects.push(project);
  }

  const zeroTaskProject = await prisma.project.findFirst({ where: { name: 'Dự án biên 0 task' } })
    ?? await prisma.project.create({ data: { name: 'Dự án biên 0 task', description: 'Dự án không có công việc', status: ProjectStatus.PLANNING, departmentId: departments[3].id, createdById: admin.id } });

  const personalProject = await prisma.project.findFirst({ where: { name: 'Công việc cá nhân & Lịch hẹn' } })
    ?? await prisma.project.create({ data: { name: 'Công việc cá nhân & Lịch hẹn', status: ProjectStatus.IN_PROGRESS, departmentId: departments[3].id, createdById: admin.id } });
  for (let i = 0; i < employees.length; i++) {
    const title = `Việc cá nhân ${i + 1}`;
    const existing = await prisma.task.findFirst({ where: { projectId: personalProject.id, title } });
    if (!existing) {
      await prisma.task.create({ data: { projectId: personalProject.id, title, status: i % 3 === 0 ? TaskStatus.DONE : TaskStatus.IN_PROGRESS, category: TaskCategory.OPERATIONS, priority: TaskPriority.MEDIUM, assigneeId: employees[i].id, createdById: employees[i].id, dueDate: i % 2 === 0 ? addDays(-3) : addDays(10) } });
    }
  }

  const periods = ['2026-10', '2026-11', '2026-12'];
  const ranks = ['S', 'A', 'B', 'C', 'D'];
  for (let i = 0; i < employees.length; i++) {
    for (let p = 0; p < periods.length; p++) {
      await prisma.kpiLog.upsert({
        where: { userId_period: { userId: employees[i].id, period: periods[p] } },
        update: { tasksCompleted: 8 + p, tasksOnTime: 6 + p, totalScore: 70 + i + p * 5, rank: ranks[(i + p) % ranks.length] },
        create: { userId: employees[i].id, period: periods[p], tasksCompleted: 8 + p, tasksOnTime: 6 + p, totalScore: 70 + i + p * 5, rank: ranks[(i + p) % ranks.length], details: { source: 'seed-test' } },
      });
    }
  }

  for (let p = 0; p < periods.length; p++) {
    const periodStatus = p === 0 ? 'LOCKED' : p === 1 ? 'LOCKED' : 'DRAFT';
    const payrollPeriod = await prisma.payrollPeriod.upsert({
      where: { period: periods[p] },
      update: { status: periodStatus, isLocked: periodStatus === 'LOCKED' },
      create: { period: periods[p], status: periodStatus, isLocked: periodStatus === 'LOCKED' },
    });
    for (let i = 0; i < employees.length; i++) {
      await prisma.payrollRecord.upsert({
        where: { userId_period: { userId: employees[i].id, period: periods[p] } },
        update: { status: p === 0 ? 'LOCKED' : p === 1 ? 'CONFIRMED' : 'PENDING', rdHours: i === 4 ? 520 : 180, rdCappedHours: i === 4 ? 500 : 180, performanceBonus: i % 2 === 0 ? 900000 : 0, totalSalary: 12000000 + i * 500000 },
        create: { periodId: payrollPeriod.id, period: periods[p], userId: employees[i].id, status: p === 0 ? 'LOCKED' : p === 1 ? 'CONFIRMED' : 'PENDING', rdHours: i === 4 ? 520 : 180, rdCappedHours: i === 4 ? 500 : 180, performanceBonus: i % 2 === 0 ? 900000 : 0, totalSalary: 12000000 + i * 500000 },
      });
    }
  }

  const types = ['LEAVE', 'OT', 'EXTEND_DEADLINE', 'RESOURCE'];
  const approvalStatuses = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
  for (let i = 0; i < types.length; i++) {
    for (let s = 0; s < approvalStatuses.length; s++) {
      const requester = employees[(i + s) % employees.length];
      const title = `Đơn ${types[i]} ${approvalStatuses[s]}`;
      const existing = await prisma.approvalRequest.findFirst({ where: { title, requesterId: requester.id } });
      if (!existing) {
        await prisma.approvalRequest.create({
          data: { title, type: types[i], description: `Mô tả đơn kiểm thử ${types[i]}`, status: approvalStatuses[s], priority: priorities[s].toString(), requesterId: requester.id, reviewerId: approvalStatuses[s] === 'PENDING' ? null : managerOther.id, responseNote: approvalStatuses[s] === 'REJECTED' ? 'Không đáp ứng điều kiện duyệt.' : null, startDate: addDays(i), endDate: addDays(i + 3) },
        });
      }
    }
  }

  for (const employee of employees) {
    const unread = await prisma.notification.findFirst({ where: { userId: employee.id, title: 'Thông báo mới' } });
    if (!unread) {
      await prisma.notification.create({ data: { userId: employee.id, type: NotificationType.SYSTEM, title: 'Thông báo mới', message: 'Thông báo kiểm thử chưa đọc.', isRead: false } });
    }
    const read = await prisma.notification.findFirst({ where: { userId: employee.id, title: 'Đã giao việc' } });
    if (!read) {
      await prisma.notification.create({ data: { userId: employee.id, type: NotificationType.TASK_ASSIGNED, title: 'Đã giao việc', message: 'Bạn có công việc mới.', isRead: true } });
    }
    const activity = await prisma.activityLog.findFirst({ where: { userId: employee.id, action: 'VIEW_PROFILE', entityType: 'User', entityId: employee.id } });
    if (!activity) {
      await prisma.activityLog.create({ data: { userId: employee.id, action: 'VIEW_PROFILE', entityType: 'User', entityId: employee.id, description: 'Nhật ký hoạt động có dữ liệu nhạy cảm: 0123456789', metadata: { testOnly: true } } });
    }
  }

  await prisma.systemSetting.upsert({ where: { key: 'timezone' }, update: { value: 'Asia/Ho_Chi_Minh' }, create: { key: 'timezone', value: 'Asia/Ho_Chi_Minh', description: 'Múi giờ mặc định' } });
  await prisma.systemSetting.upsert({ where: { key: 'company_name' }, update: { value: 'TaskFlow AI Test' }, create: { key: 'company_name', value: 'TaskFlow AI Test', description: 'Tên hệ thống test' } });

  const counts: Record<string, number> = {};
  for (const [name, count] of [
    ['Department', await prisma.department.count()],
    ['User', await prisma.user.count()],
    ['Project', await prisma.project.count()],
    ['Milestone', await prisma.milestone.count()],
    ['Task', await prisma.task.count()],
    ['TaskChecklist', await prisma.taskChecklist.count()],
    ['TaskAttachment', await prisma.taskAttachment.count()],
    ['SubTask', await prisma.subTask.count()],
    ['Comment', await prisma.comment.count()],
    ['WorkLog', await prisma.workLog.count()],
    ['KpiLog', await prisma.kpiLog.count()],
    ['PayrollPeriod', await prisma.payrollPeriod.count()],
    ['PayrollRecord', await prisma.payrollRecord.count()],
    ['ApprovalRequest', await prisma.approvalRequest.count()],
    ['Notification', await prisma.notification.count()],
    ['ActivityLog', await prisma.activityLog.count()],
    ['SystemSetting', await prisma.systemSetting.count()],
  ] as const) counts[name] = count;

  console.log('[SEED-TEST] Tóm tắt dữ liệu:');
  for (const [name, count] of Object.entries(counts)) console.log(`${name}=${count}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Seed CSDL test thất bại.');
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
