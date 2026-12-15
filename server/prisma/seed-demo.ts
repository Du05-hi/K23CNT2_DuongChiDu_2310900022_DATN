import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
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
} from '@prisma/client';
import { calculateKpiForUser } from '../src/services/kpiEngine';
import { categorizeTaskHours, computeEnterprisePayroll } from '../src/services/payrollEngine';

const prisma = new PrismaClient();

// PRNG cố định (Mulberry32) để dữ liệu tái lập được 100%
function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertSafeEnvironment(): void {
  const dbUrl = process.env.DATABASE_URL || '';
  let hostname = '';
  try {
    const normalized = dbUrl.replace(/^mysql:\/\//i, 'http://');
    hostname = new URL(normalized).hostname.toLowerCase();
  } catch {
    throw new Error('DATABASE_URL không hợp lệ.');
  }

  if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    throw new Error(`Từ chối chạy seed-demo vì DATABASE_URL không trỏ localhost (host: ${hostname}).`);
  }

  const hasEnvConfirm = process.env.CONFIRM_SEED_DEMO === 'true';
  const hasArgConfirm = process.argv.includes('--confirm');
  if (!hasEnvConfirm && !hasArgConfirm) {
    throw new Error(
      'Thiếu xác nhận an toàn. Vui lòng đặt CONFIRM_SEED_DEMO=true hoặc truyền cờ --confirm.'
    );
  }
}

const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Đặng', 'Bùi'];
const TEN_DEM = ['Văn', 'Thị', 'Minh', 'Hoàng', 'Đức', 'Thanh', 'Ngọc', 'Quốc', 'Anh', 'Hải'];
const TEN = ['An', 'Bình', 'Châu', 'Dũng', 'Giang', 'Hà', 'Hùng', 'Khánh', 'Linh', 'Long', 'Mai', 'Nam', 'Phương', 'Quân', 'Trang'];

async function main() {
  assertSafeEnvironment();

  const rand = createSeededRandom(20261128);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

  let rawPassword = process.env.SEED_DEMO_PASSWORD?.trim();
  let generatedPassword = false;
  if (!rawPassword) {
    rawPassword = crypto.randomBytes(9).toString('base64url');
    generatedPassword = true;
  }
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  if (generatedPassword) {
    console.log(`[SEED-DEMO] Mật khẩu demo ngẫu nhiên (chỉ in 1 lần): ${rawPassword}`);
  } else {
    console.log('[SEED-DEMO] Sử dụng mật khẩu từ biến môi trường SEED_DEMO_PASSWORD.');
  }

  // 1. Tạo 3 phòng ban
  const deptSpecs = [
    { name: 'Phòng Kỹ Thuật & Sản Phẩm (Demo)', description: 'Phát triển nền tảng lõi và sản phẩm khách hàng' },
    { name: 'Phòng R&D & AI (Demo)', description: 'Nghiên cứu mô hình AI, tối ưu kiến trúc và thử nghiệm POC' },
    { name: 'Phòng Vận Hành & PMO (Demo)', description: 'Quản trị dự án, quy trình chất lượng và vận hành nội bộ' },
  ];

  const departments = [];
  for (const d of deptSpecs) {
    const dept = await prisma.department.upsert({
      where: { name: d.name },
      update: { description: d.description },
      create: d,
    });
    departments.push(dept);
  }

  // 2. Tạo 30 nhân sự (3 ADMIN, 4 MANAGER, 23 EMPLOYEE)
  const users: Array<{ id: string; email: string; name: string; role: Role; departmentId: string }> = [];

  for (let i = 1; i <= 30; i++) {
    let role: Role = Role.EMPLOYEE;
    let email = `emp.demo${i - 7}@taskflow.local`;
    let jobTitle = 'Chuyên viên Phát triển Phần mềm';
    if (i <= 3) {
      role = Role.ADMIN;
      email = `admin.demo${i}@taskflow.local`;
      jobTitle = i === 1 ? 'Tổng Giám Đốc' : 'Phó Giám Đốc Điều Hành';
    } else if (i <= 7) {
      role = Role.MANAGER;
      email = `manager.demo${i - 3}@taskflow.local`;
      jobTitle = 'Trưởng phòng / Quản lý Dự án';
    }

    const fullName = `${HO[i % HO.length]} ${TEN_DEM[(i * 3) % TEN_DEM.length]} ${TEN[(i * 7) % TEN.length]} (Demo ${i})`;
    const dept = departments[i % departments.length];

    const u = await prisma.user.upsert({
      where: { email },
      update: { name: fullName, role, departmentId: dept.id, jobTitle, isActive: true },
      create: {
        email,
        name: fullName,
        password: passwordHash,
        role,
        departmentId: dept.id,
        jobTitle,
        isActive: true,
      },
    });
    users.push({ id: u.id, email: u.email, name: u.name, role: u.role, departmentId: dept.id });
  }

  const admins = users.filter((u) => u.role === Role.ADMIN);
  const managers = users.filter((u) => u.role === Role.MANAGER);
  const employees = users.filter((u) => u.role === Role.EMPLOYEE);
  const overloadedEmployee = employees[0]; // Nhân sự quá tải

  // 3. Tạo 5 dự án ở các trạng thái khác nhau
  const now = new Date();
  const addDays = (base: Date, days: number) => new Date(base.getTime() + days * 86400000);

  const projectSpecs = [
    {
      name: 'Nền tảng TaskFlow Enterprise v3 (Demo)',
      description: 'Nâng cấp hệ thống quản trị công việc, Gantt/CPM và tính lương 3P',
      status: ProjectStatus.IN_PROGRESS,
      startDate: addDays(now, -45),
      endDate: addDays(now, 30),
      departmentId: departments[0].id,
      createdById: managers[0].id,
    },
    {
      name: 'Trợ lý AI Copilot & Phân tích Rủi ro (Demo)',
      description: 'Nghiên cứu mô hình dự báo trễ hạn và xử lý ngôn ngữ tự nhiên tiếng Việt',
      status: ProjectStatus.IN_PROGRESS,
      startDate: addDays(now, -30),
      endDate: addDays(now, 45),
      departmentId: departments[1].id,
      createdById: managers[1].id,
    },
    {
      name: 'Chuẩn hóa Quy trình PMO & ISO 27001 (Demo)',
      description: 'Xây dựng bộ tiêu chuẩn vận hành và kiểm soát bảo mật nội bộ',
      status: ProjectStatus.PLANNING,
      startDate: addDays(now, 5),
      endDate: addDays(now, 60),
      departmentId: departments[2].id,
      createdById: managers[2].id,
    },
    {
      name: 'Cổng Khách hàng & Thanh toán Tự động (Demo)',
      description: 'Hoàn thiện cổng thanh toán trực tuyến và đối soát tự động',
      status: ProjectStatus.COMPLETED,
      startDate: addDays(now, -90),
      endDate: addDays(now, -10),
      departmentId: departments[0].id,
      createdById: admins[0].id,
    },
    {
      name: 'Hệ thống Báo cáo Di sản v1 (Demo)',
      description: 'Dự án lưu trữ sau khi chuyển đổi sang nền tảng mới',
      status: ProjectStatus.ARCHIVED,
      startDate: addDays(now, -180),
      endDate: addDays(now, -100),
      departmentId: departments[2].id,
      createdById: admins[1].id,
    },
  ];

  const projects = [];
  for (const pSpec of projectSpecs) {
    const existing = await prisma.project.findFirst({ where: { name: pSpec.name } });
    const proj = existing
      ? existing
      : await prisma.project.create({ data: pSpec });
    projects.push(proj);

    // Gán thành viên vào dự án
    const memberPool = [admins[0], ...managers, ...employees.slice(0, 12)];
    for (const m of memberPool) {
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: proj.id, userId: m.id } },
        update: {},
        create: {
          projectId: proj.id,
          userId: m.id,
          role: m.role === Role.EMPLOYEE ? ProjectMemberRole.MEMBER : ProjectMemberRole.PROJECT_MANAGER,
        },
      });
    }
  }

  // 4. Milestones cho từng dự án
  const milestonesByProject = new Map<string, string[]>();
  for (const proj of projects) {
    const m1 = await prisma.milestone.create({
      data: {
        projectId: proj.id,
        title: `Giai đoạn 1 - Khởi động (${proj.name.slice(0, 18)})`,
        startDate: proj.startDate,
        dueDate: proj.startDate ? addDays(proj.startDate, 20) : addDays(now, 15),
        status: proj.status === ProjectStatus.COMPLETED ? MilestoneStatus.COMPLETED : MilestoneStatus.IN_PROGRESS,
      },
    });
    const m2 = await prisma.milestone.create({
      data: {
        projectId: proj.id,
        title: `Giai đoạn 2 - Nghiệm thu (${proj.name.slice(0, 18)})`,
        startDate: proj.startDate ? addDays(proj.startDate, 21) : addDays(now, 16),
        dueDate: proj.endDate || addDays(now, 40),
        status: proj.status === ProjectStatus.COMPLETED ? MilestoneStatus.COMPLETED : MilestoneStatus.PLANNING,
      },
    });
    milestonesByProject.set(proj.id, [m1.id, m2.id]);
  }

  // 5. Tạo ~180 tasks đủ trạng thái, cha-con, phụ thuộc đường găng, quá hạn & người quá tải
  const createdTasks: Array<{
    id: string;
    projectId: string;
    assigneeId: string | null;
    status: TaskStatus;
    title: string;
    estimatedHours: number;
    actualHours: number;
    dueDate: Date | null;
    completedAt: Date | null;
    updatedAt: Date;
    priority: TaskPriority;
  }> = [];

  // 5a. Chuỗi đường găng rõ ràng (5 task liên hoàn trên Dự án 1)
  const mainProj = projects[0];
  const mainMs = milestonesByProject.get(mainProj.id)!;
  const cpmChainIds: string[] = [];
  const cpmTitles = [
    'Phân tích nghiệp vụ & Kiến trúc lõi CPM',
    'Thiết kế lược đồ dữ liệu & Migration',
    'Xây dựng API tính toán Đường găng & EVM',
    'Tích hợp giao diện Gantt & Biểu đồ Burndown',
    'Kiểm thử tích hợp & Nghiệm thu sản phẩm',
  ];

  for (let i = 0; i < cpmTitles.length; i++) {
    const sDate = addDays(now, -20 + i * 5);
    const dDate = addDays(sDate, 5);
    const isDone = i < 2;
    const t = await prisma.task.create({
      data: {
        title: `[CPM] ${cpmTitles[i]}`,
        description: 'Công việc nằm trên đường găng trọng điểm của dự án',
        status: isDone ? TaskStatus.DONE : i === 2 ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        category: TaskCategory.CORE_PROJECT,
        priority: TaskPriority.URGENT,
        startDate: sDate,
        dueDate: dDate,
        completedAt: isDone ? addDays(dDate, -1) : null,
        estimatedHours: 40,
        actualHours: isDone ? 38 : i === 2 ? 18 : 0,
        projectId: mainProj.id,
        milestoneId: mainMs[i < 2 ? 0 : 1],
        assigneeId: employees[(i + 1) % employees.length].id,
        createdById: managers[0].id,
        reviewerId: managers[0].id,
      },
    });
    cpmChainIds.push(t.id);
    createdTasks.push({
      id: t.id,
      projectId: t.projectId,
      assigneeId: t.assigneeId,
      status: t.status,
      title: t.title,
      estimatedHours: 40,
      actualHours: t.actualHours || 0,
      dueDate: t.dueDate,
      completedAt: t.completedAt,
      updatedAt: t.updatedAt,
      priority: t.priority,
    });
  }

  for (let i = 1; i < cpmChainIds.length; i++) {
    await prisma.taskDependency.create({
      data: {
        taskId: cpmChainIds[i],
        dependsOnTaskId: cpmChainIds[i - 1],
        type: DependencyType.BLOCKS,
      },
    });
  }

  // 5b. Tạo các nhóm task cha-con và task thường trên 5 dự án (tổng ~180 task)
  const taskVerbs = [
    'Triển khai module',
    'Tối ưu hiệu năng',
    'Nghiên cứu POC AI',
    'Họp rà soát tiến độ',
    'Viết tài liệu hướng dẫn',
    'Kiểm thử bảo mật',
    'Cải tiến giao diện',
    'Xử lý báo cáo định kỳ',
  ];

  const statuses: TaskStatus[] = [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.REVIEW, TaskStatus.DONE];
  const priorities: TaskPriority[] = [TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT];
  const categories: TaskCategory[] = [TaskCategory.CORE_PROJECT, TaskCategory.RD, TaskCategory.OPERATIONS];

  const projectMemberPool = [admins[0], ...managers, ...employees.slice(0, 12)];

  for (let pIdx = 0; pIdx < projects.length; pIdx++) {
    const proj = projects[pIdx];
    const msIds = milestonesByProject.get(proj.id)!;
    const taskAssigneePool = pIdx === 0 ? projectMemberPool : users;
    const childEmployeePool = pIdx === 0 ? employees.slice(0, 12) : employees;

    // 2 task cha mỗi dự án, mỗi task cha có 3 task con
    for (let parentIdx = 0; parentIdx < 2; parentIdx++) {
      const parent = await prisma.task.create({
        data: {
          title: `Gói công việc #${parentIdx + 1} - ${proj.name.slice(0, 20)}`,
          status: proj.status === ProjectStatus.COMPLETED ? TaskStatus.DONE : TaskStatus.IN_PROGRESS,
          category: TaskCategory.CORE_PROJECT,
          priority: TaskPriority.HIGH,
          isParent: true,
          projectId: proj.id,
          milestoneId: msIds[parentIdx % msIds.length],
          createdById: managers[pIdx % managers.length].id,
          assigneeId: managers[pIdx % managers.length].id,
        },
      });

      for (let cIdx = 0; cIdx < 3; cIdx++) {
        const st = proj.status === ProjectStatus.COMPLETED ? TaskStatus.DONE : pick(statuses);
        const est = 16 + Math.floor(rand() * 24);
        const act = st === TaskStatus.DONE ? est : Math.floor(est * rand() * 0.8);
        const sDate = addDays(now, -25 + Math.floor(rand() * 20));
        const dDate = addDays(sDate, 4 + Math.floor(rand() * 8));
        const compAt = st === TaskStatus.DONE ? addDays(dDate, rand() > 0.2 ? -1 : 2) : null;
        const assignee = pick(childEmployeePool);

        const child = await prisma.task.create({
          data: {
            title: `${pick(taskVerbs)} (${proj.name.slice(0, 12)} - Con ${parentIdx + 1}.${cIdx + 1})`,
            status: st,
            category: pick(categories),
            priority: pick(priorities),
            parentId: parent.id,
            startDate: sDate,
            dueDate: dDate,
            completedAt: compAt,
            estimatedHours: est,
            actualHours: act,
            projectId: proj.id,
            milestoneId: msIds[parentIdx % msIds.length],
            assigneeId: assignee.id,
            createdById: managers[pIdx % managers.length].id,
            reviewerId: managers[pIdx % managers.length].id,
          },
        });
        createdTasks.push({
          id: child.id,
          projectId: child.projectId,
          assigneeId: child.assigneeId,
          status: child.status,
          title: child.title,
          estimatedHours: est,
          actualHours: act,
          dueDate: child.dueDate,
          completedAt: child.completedAt,
          updatedAt: child.updatedAt,
          priority: child.priority,
        });
      }
    }

    // Thêm 28 task thường cho mỗi dự án (5 * 28 = 140 + 30 con + 10 cha + 5 CPM = 185 tasks)
    for (let tIdx = 0; tIdx < 28; tIdx++) {
      const isOverdueDemo = pIdx < 2 && tIdx < 3; // Vài task quá hạn rủi ro cao
      const isOverloadTask = pIdx === 0 && tIdx >= 3 && tIdx < 15; // 12 task cho overloadedEmployee
      const st = isOverdueDemo || isOverloadTask
        ? TaskStatus.IN_PROGRESS
        : proj.status === ProjectStatus.COMPLETED
        ? TaskStatus.DONE
        : pick(statuses);

      const est = 12 + Math.floor(rand() * 32);
      const act = st === TaskStatus.DONE ? est : Math.floor(est * rand() * 0.5);
      const sDate = isOverdueDemo ? addDays(now, -20) : addDays(now, -35 + Math.floor(rand() * 30));
      const dDate = isOverdueDemo ? addDays(now, -5 - tIdx) : addDays(sDate, 5 + Math.floor(rand() * 10));
      const compAt = st === TaskStatus.DONE ? addDays(dDate, rand() > 0.25 ? -1 : 1) : null;
      const assignee = isOverloadTask ? overloadedEmployee : pick(taskAssigneePool);

      const task = await prisma.task.create({
        data: {
          title: `${pick(taskVerbs)} #${pIdx + 1}-${tIdx + 1}`,
          description: isOverdueDemo
            ? 'Công việc đang gặp vướng mắc kỹ thuật và quá hạn xử lý'
            : 'Nhiệm vụ triển khai theo kế hoạch quý',
          status: st,
          category: pick(categories),
          priority: isOverdueDemo ? TaskPriority.URGENT : pick(priorities),
          startDate: sDate,
          dueDate: dDate,
          completedAt: compAt,
          estimatedHours: est,
          actualHours: act,
          projectId: proj.id,
          milestoneId: msIds[tIdx % msIds.length],
          assigneeId: assignee.id,
          createdById: managers[pIdx % managers.length].id,
          reviewerId: managers[pIdx % managers.length].id,
        },
      });
      createdTasks.push({
        id: task.id,
        projectId: task.projectId,
        assigneeId: task.assigneeId,
        status: task.status,
        title: task.title,
        estimatedHours: est,
        actualHours: act,
        dueDate: task.dueDate,
        completedAt: task.completedAt,
        updatedAt: task.updatedAt,
        priority: task.priority,
      });
    }
  }

  // 5c. Thêm 1 dự án mẫu "Khỏe" đúng tiến độ (SPI ~ 1.00, CPI ~ 0.97, không task quá hạn, có milestone & dependency)
  const healthyProjName = 'Cổng Dịch vụ Nội bộ & Tối ưu Quy trình (Demo Khỏe)';
  const existingHealthy = await prisma.project.findFirst({ where: { name: healthyProjName } });
  const healthyProj = existingHealthy
    ? existingHealthy
    : await prisma.project.create({
        data: {
          name: healthyProjName,
          description: 'Dự án đối chứng đạt chuẩn tiến độ và ngân sách (SPI ~ 1.00, CPI ~ 0.97)',
          status: ProjectStatus.IN_PROGRESS,
          startDate: addDays(now, -30),
          endDate: addDays(now, 30),
          departmentId: departments[0].id,
          createdById: managers[0].id,
        },
      });
  projects.push(healthyProj);

  for (const m of [admins[0], managers[0], ...employees.slice(0, 6)]) {
    await prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: healthyProj.id, userId: m.id } },
      update: {},
      create: {
        projectId: healthyProj.id,
        userId: m.id,
        role: m.role === Role.EMPLOYEE ? ProjectMemberRole.MEMBER : ProjectMemberRole.PROJECT_MANAGER,
      },
    });
  }

  const healthyM1 = await prisma.milestone.create({
    data: {
      projectId: healthyProj.id,
      title: 'Giai đoạn 1 - Phân tích & Lõi nghiệp vụ',
      startDate: addDays(now, -30),
      dueDate: addDays(now, -5),
      status: MilestoneStatus.COMPLETED,
    },
  });
  const healthyM2 = await prisma.milestone.create({
    data: {
      projectId: healthyProj.id,
      title: 'Giai đoạn 2 - Tích hợp & Kiểm thử UAT',
      startDate: addDays(now, -5),
      dueDate: addDays(now, 30),
      status: MilestoneStatus.IN_PROGRESS,
    },
  });

  const healthyTaskSpecs = [
    { title: 'Khảo sát yêu cầu cổng dịch vụ nội bộ', status: TaskStatus.DONE, s: -28, d: -23, c: -24, est: 20, act: 19, ms: healthyM1.id },
    { title: 'Thiết kế kiến trúc & API chuẩn hóa', status: TaskStatus.DONE, s: -23, d: -18, c: -19, est: 20, act: 19, ms: healthyM1.id },
    { title: 'Xây dựng module xác thực & phân quyền', status: TaskStatus.DONE, s: -18, d: -13, c: -14, est: 20, act: 19, ms: healthyM1.id },
    { title: 'Phát triển luồng tiếp nhận yêu cầu tự động', status: TaskStatus.DONE, s: -13, d: -8, c: -9, est: 20, act: 19, ms: healthyM1.id },
    { title: 'Hoàn thiện kiểm thử đơn vị giai đoạn 1', status: TaskStatus.DONE, s: -10, d: -5, c: -6, est: 20, act: 19, ms: healthyM1.id },
    { title: 'Tích hợp thông báo realtime & dashboard', status: TaskStatus.IN_PROGRESS, s: -4, d: 8, c: null, est: 20, act: 4, ms: healthyM2.id },
    { title: 'Xây dựng báo cáo SLA & xuất Excel', status: TaskStatus.IN_PROGRESS, s: -3, d: 12, c: null, est: 20, act: 4, ms: healthyM2.id },
    { title: 'Kiểm thử hiệu năng & tải hệ thống', status: TaskStatus.TODO, s: 5, d: 18, c: null, est: 20, act: 0, ms: healthyM2.id },
    { title: 'Đào tạo vận hành cho đội ngũ nội bộ', status: TaskStatus.TODO, s: 12, d: 24, c: null, est: 20, act: 0, ms: healthyM2.id },
    { title: 'Nghiệm thu & bàn giao chính thức', status: TaskStatus.TODO, s: 20, d: 29, c: null, est: 20, act: 0, ms: healthyM2.id },
  ];

  const healthyTaskIds: string[] = [];
  for (let i = 0; i < healthyTaskSpecs.length; i++) {
    const sp = healthyTaskSpecs[i];
    const ht = await prisma.task.create({
      data: {
        title: sp.title,
        description: 'Công việc thuộc dự án đối chứng đúng tiến độ (Demo Khỏe)',
        status: sp.status,
        category: TaskCategory.CORE_PROJECT,
        priority: i < 4 ? TaskPriority.HIGH : TaskPriority.MEDIUM,
        startDate: addDays(now, sp.s),
        dueDate: addDays(now, sp.d),
        completedAt: sp.c !== null ? addDays(now, sp.c) : null,
        estimatedHours: sp.est,
        actualHours: sp.act,
        projectId: healthyProj.id,
        milestoneId: sp.ms,
        assigneeId: employees[(i + 2) % 6].id,
        createdById: managers[0].id,
        reviewerId: managers[0].id,
      },
    });
    healthyTaskIds.push(ht.id);
    createdTasks.push({
      id: ht.id,
      projectId: ht.projectId,
      assigneeId: ht.assigneeId,
      status: ht.status,
      title: ht.title,
      estimatedHours: sp.est,
      actualHours: sp.act,
      dueDate: ht.dueDate,
      completedAt: ht.completedAt,
      updatedAt: ht.updatedAt,
      priority: ht.priority,
    });
  }

  // Tạo chuỗi phụ thuộc (dependency) cho dự án khỏe
  for (let i = 1; i <= 5; i++) {
    await prisma.taskDependency.create({
      data: {
        taskId: healthyTaskIds[i],
        dependsOnTaskId: healthyTaskIds[i - 1],
        type: DependencyType.BLOCKS,
      },
    });
  }

  // 6. Tạo WorkLog nhất quán với actualHours của từng task (tổng WorkLog theo task === actualHours)
  let totalWorkLogsCreated = 0;
  for (let i = 0; i < createdTasks.length; i++) {
    const wt = createdTasks[i];
    if (!wt.assigneeId || wt.actualHours <= 0) continue;

    let remaining = Math.round(wt.actualHours * 10) / 10;
    let chunkIdx = 0;
    while (remaining > 0) {
      const chunk = remaining > 8 ? 8 : Math.round(remaining * 10) / 10;
      remaining = Math.round((remaining - chunk) * 10) / 10;
      const baseDate = wt.completedAt || wt.dueDate || now;
      const logDate = addDays(baseDate, -(chunkIdx + (i % 3)));
      await prisma.workLog.create({
        data: {
          taskId: wt.id,
          userId: wt.assigneeId,
          hours: chunk,
          description: `Ghi nhận giờ công thực tế (${chunk}h) cho ${wt.title}`,
          loggedDate: logDate,
        },
      });
      totalWorkLogsCreated += 1;
      chunkIdx += 1;
    }
  }

  // 7. Đơn phê duyệt đủ 4 loại và 3 trạng thái
  const approvalTypes = ['LEAVE', 'OT', 'EXTEND_DEADLINE', 'RESOURCE'];
  const approvalStatuses = ['PENDING', 'APPROVED', 'REJECTED'];
  for (let i = 0; i < 12; i++) {
    const type = approvalTypes[i % approvalTypes.length];
    const status = approvalStatuses[i % approvalStatuses.length];
    const requester = employees[i % employees.length];
    const reviewer = managers[i % managers.length];
    await prisma.approvalRequest.create({
      data: {
        title: `[Demo] Đề xuất ${type} #${i + 1}`,
        type,
        description: `Yêu cầu phê duyệt loại ${type} từ nhân sự ${requester.name}`,
        priority: i % 3 === 0 ? 'HIGH' : 'MEDIUM',
        status,
        responseNote: status === 'PENDING' ? null : `Đã xử lý (${status}) bởi quản lý`,
        requesterId: requester.id,
        reviewerId: status === 'PENDING' ? null : reviewer.id,
        taskId: type === 'EXTEND_DEADLINE' ? createdTasks[i].id : null,
        startDate: addDays(now, -2),
        endDate: addDays(now, 3),
      },
    });
  }

  // 8. KpiLog & PayrollPeriod + PayrollRecord cho 3 kỳ gần nhất (2 kỳ trước LOCKED, kỳ hiện tại DRAFT)
  const periodOffsets = [-2, -1, 0];
  for (const offset of periodOffsets) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const periodStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const isLocked = offset < 0;

    const periodRecord = await prisma.payrollPeriod.upsert({
      where: { period: periodStr },
      update: {},
      create: {
        period: periodStr,
        status: isLocked ? 'LOCKED' : 'DRAFT',
        isLocked,
        totalStaff: users.length,
        totalConfirmedStaff: isLocked ? users.length : 0,
        totalPendingStaff: isLocked ? 0 : users.length,
        lockedAt: isLocked ? addDays(d, 28) : null,
        lockedBy: isLocked ? admins[0].name : null,
      },
    });

    let sumConverted = 0;
    let sumPayroll = 0;
    let sumPercent = 0;

    for (let uIdx = 0; uIdx < users.length; uIdx++) {
      const u = users[uIdx];
      const uTasks = createdTasks.filter((t) => t.assigneeId === u.id);
      const kpiCalc = calculateKpiForUser({
        tasks: uTasks,
        existingDetails: { bonusScore: 12 + (uIdx % 7) },
      });

      await prisma.kpiLog.upsert({
        where: { userId_period: { userId: u.id, period: periodStr } },
        update: {
          tasksCompleted: kpiCalc.completedTasksCount,
          tasksOnTime: kpiCalc.onTimeTasksCount,
          totalScore: kpiCalc.totalScore,
          rank: kpiCalc.rank,
        },
        create: {
          userId: u.id,
          period: periodStr,
          tasksCompleted: kpiCalc.completedTasksCount,
          tasksOnTime: kpiCalc.onTimeTasksCount,
          totalScore: kpiCalc.totalScore,
          rank: kpiCalc.rank,
          details: {
            ...kpiCalc,
            seededDemo: true,
          },
        },
      });

      // Điều chỉnh giờ công & đơn giá mẫu thực tế:
      // Nhân viên: ~12-35 triệu; Quản lý / Admin: ~30-60 triệu (Admin có giờ quản lý hợp lý, P1 > 0)
      let taskMgmt = 0;
      let taskProj = 0;
      let taskRd = 0;
      for (const ut of uTasks) {
        const cat = categorizeTaskHours({ title: ut.title, actualHours: ut.actualHours, estimatedHours: ut.estimatedHours });
        if (cat.type === 'MANAGEMENT') taskMgmt += cat.hours;
        else if (cat.type === 'RD') taskRd += cat.hours;
        else taskProj += cat.hours;
      }

      const isMgrOrAdmin = u.role !== Role.EMPLOYEE;
      const mgmtH = isMgrOrAdmin
        ? 180 + (uIdx % 4) * 20 + Math.min(40, Math.round(taskMgmt * 0.3))
        : 60 + (uIdx % 3) * 15 + Math.min(30, Math.round(taskMgmt * 0.25));
      const projH = isMgrOrAdmin
        ? 90 + (uIdx % 3) * 15 + Math.min(30, Math.round(taskProj * 0.25))
        : 80 + (uIdx % 4) * 20 + Math.min(40, Math.round(taskProj * 0.25));
      const rdH = isMgrOrAdmin
        ? 70 + (uIdx % 3) * 20 + Math.min(30, Math.round(taskRd * 0.25))
        : 40 + (uIdx % 4) * 20 + Math.min(30, Math.round(taskRd * 0.25));

      const demoStandardRate = 60000;
      const demoProjectRate = 100000;

      const payroll = computeEnterprisePayroll({
        role: u.role,
        managementHours: mgmtH,
        projectHours: projH,
        rdHours: rdH,
        standardHourRate: demoStandardRate,
        projectHourRate: demoProjectRate,
        seniorityLevel: u.role === Role.ADMIN ? 'TECH_LEAD_DIRECTOR' : u.role === Role.MANAGER ? 'SENIOR' : 'MIDDLE',
        kpiRank: kpiCalc.rank,
      });

      sumConverted += payroll.totalConvertedHours;
      sumPayroll += payroll.totalSalary;
      sumPercent += payroll.totalPercent;

      await prisma.payrollRecord.upsert({
        where: { userId_period: { userId: u.id, period: periodStr } },
        update: {},
        create: {
          periodId: periodRecord.id,
          period: periodStr,
          userId: u.id,
          status: isLocked ? 'LOCKED' : 'PENDING',
          managementHours: payroll.managementHours,
          projectHours: payroll.projectHours,
          projectConvertedHours: payroll.projectConvertedHours,
          rdHours: payroll.rdHours,
          rdCappedHours: payroll.rdCappedHours,
          rdExceededHours: payroll.rdExceededHours,
          totalConvertedHours: payroll.totalConvertedHours,
          standardHourRate: payroll.standardHourRate,
          projectHourRate: payroll.projectHourRate,
          projectScaleFactor: payroll.projectScaleFactor,
          seniorityLevel: payroll.seniorityLevel,
          seniorityFactor: payroll.seniorityFactor,
          managementSalary: payroll.managementSalary,
          seniorityAllowance: payroll.seniorityAllowance,
          rdSalary: payroll.rdSalary,
          projectSalary: payroll.projectSalary,
          kpiRank: payroll.kpiRank,
          kpiMultiplier: payroll.kpiMultiplier,
          performanceBonus: payroll.performanceBonus,
          totalSalary: payroll.totalSalary,
          monthlySalaryEstimate: payroll.monthlySalaryEstimate,
          formulaDescription: payroll.formulaDescription,
          confirmedAt: isLocked ? addDays(d, 28) : null,
          confirmedBy: isLocked ? admins[0].name : null,
        },
      });
    }

    await prisma.payrollPeriod.update({
      where: { id: periodRecord.id },
      data: {
        totalCompanyConvertedHours: Math.round(sumConverted * 10) / 10,
        totalCompanyPayroll: Math.round(sumPayroll),
        avgCompletionPercent: users.length > 0 ? Math.round(sumPercent / users.length) : 0,
      },
    });
  }

  const totalTaskCount = await prisma.task.count();
  console.log(
    `[SEED-DEMO] Hoàn tất! Đã tạo/cập nhật: 3 phòng ban, ${users.length} nhân sự, ${projects.length} dự án, ${totalTaskCount} công việc, ${totalWorkLogsCreated} worklog, 12 đơn phê duyệt, 3 kỳ KPI & Lương.`
  );
}

main()
  .catch((err) => {
    console.error('[SEED-DEMO] Lỗi:', err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
