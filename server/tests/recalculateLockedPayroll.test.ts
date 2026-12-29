import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERSONAL_PROJECT_NAME } from '../src/utils/personalProject';

const TEST_PERIOD = '2098-06';
const TEST_EMPTY_PERIOD = '2098-07';

describe('KPI/Payroll fixes & POST /api/kpi/enterprise-payroll/recalculate-locked', () => {
  let app: typeof import('../src/server').default;
  let prisma: typeof import('../src/config/prisma').prisma;
  let generateToken: (payload: { id: string; email: string; role: string }) => string;

  let suffix: string;
  let deptId: string;
  let adminUser: { id: string; email: string; role: string };
  let managerUser: { id: string; email: string; role: string };
  let employeeUser: { id: string; email: string; role: string };
  let workProjectId: string;
  let personalProjectId: string;
  // Chỉ có giá trị khi test tự tạo dự án "việc cá nhân" (CI có DB trống) -> phải tự dọn.
  let createdPersonalProjectId: string | undefined;
  let adminToken: string;
  let managerToken: string;
  let employeeToken: string;
  const createdTaskIds: string[] = [];

  beforeAll(async () => {
    const serverMod = await import('../src/server');
    app = serverMod.default;
    const prismaMod = await import('../src/config/prisma');
    prisma = prismaMod.prisma;
    const jwtMod = await import('../src/utils/jwtUtils');
    generateToken = jwtMod.generateAccessToken;

    suffix = randomUUID().slice(0, 8);

    const dept = await prisma.department.create({
      data: { name: `Dept-Recalc-${suffix}` },
    });
    deptId = dept.id;

    const [admin, manager, employee] = await Promise.all([
      prisma.user.create({
        data: {
          email: `admin-recalc-${suffix}@test.local`,
          name: `Admin Test ${suffix}`,
          role: 'ADMIN',
          isActive: true,
          departmentId: deptId,
        },
      }),
      prisma.user.create({
        data: {
          email: `manager-recalc-${suffix}@test.local`,
          name: `Manager Test ${suffix}`,
          role: 'MANAGER',
          isActive: true,
          departmentId: deptId,
        },
      }),
      prisma.user.create({
        data: {
          email: `employee-recalc-${suffix}@test.local`,
          name: `Employee Test ${suffix}`,
          role: 'EMPLOYEE',
          isActive: true,
          departmentId: deptId,
        },
      }),
    ]);

    adminUser = admin;
    managerUser = manager;
    employeeUser = employee;

    adminToken = generateToken({ id: admin.id, email: admin.email, role: admin.role });
    managerToken = generateToken({ id: manager.id, email: manager.email, role: manager.role });
    employeeToken = generateToken({ id: employee.id, email: employee.email, role: employee.role });

    const workProject = await prisma.project.create({
      data: {
        name: `Project Recalc ${suffix}`,
        createdById: admin.id,
        departmentId: deptId,
      },
    });
    workProjectId = workProject.id;

    // Ensure personal project exists (reuse if already seeded)
    const existingPersonal = await prisma.project.findFirst({
      where: { name: PERSONAL_PROJECT_NAME },
    });
    if (existingPersonal) {
      personalProjectId = existingPersonal.id;
    } else {
      const createdPersonal = await prisma.project.create({
        data: {
          name: PERSONAL_PROJECT_NAME,
          createdById: employee.id,
        },
      });
      personalProjectId = createdPersonal.id;
      createdPersonalProjectId = createdPersonal.id;
    }
  }, 30_000);

  afterAll(async () => {
    if (!prisma) return;
    try {
      const testUserIds = [adminUser?.id, managerUser?.id, employeeUser?.id].filter(Boolean) as string[];

      await prisma.activityLog.deleteMany({
        where: { userId: { in: testUserIds } },
      });
      await prisma.notification.deleteMany({
        where: { userId: { in: testUserIds } },
      });
      await prisma.payrollRecord.deleteMany({
        where: { period: { in: [TEST_PERIOD, TEST_EMPTY_PERIOD] } },
      });
      await prisma.payrollPeriod.deleteMany({
        where: { period: { in: [TEST_PERIOD, TEST_EMPTY_PERIOD] } },
      });
      await prisma.kpiLog.deleteMany({
        where: { period: { in: [TEST_PERIOD, TEST_EMPTY_PERIOD] } },
      });

      // Xóa mọi task do test tạo (theo id) và mọi task còn tham chiếu tới user test,
      // để không vướng ràng buộc khóa ngoại khi xóa user.
      if (testUserIds.length > 0 || createdTaskIds.length > 0) {
        await prisma.task.deleteMany({
          where: {
            OR: [
              { id: { in: createdTaskIds } },
              { createdById: { in: testUserIds } },
              { assigneeId: { in: testUserIds } },
            ],
          },
        });
      }
      if (workProjectId) {
        await prisma.project.deleteMany({ where: { id: workProjectId } });
      }
      if (createdPersonalProjectId) {
        await prisma.project.deleteMany({ where: { id: createdPersonalProjectId } });
      }
      await prisma.user.deleteMany({
        where: { id: { in: testUserIds } },
      });
      if (deptId) {
        await prisma.department.deleteMany({ where: { id: deptId } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  it('từ chối 401 khi chưa đăng nhập', async () => {
    const res = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .send({ period: TEST_PERIOD, reason: 'Điều chỉnh số giờ dự án sau khi kiểm tra lại' });
    expect(res.status).toBe(401);
  });

  it('từ chối 403 khi EMPLOYEE hoặc MANAGER gọi endpoint', async () => {
    const empRes = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ period: TEST_PERIOD, reason: 'Nhân viên không được phép tính lại' });
    expect(empRes.status).toBe(403);

    const mgrRes = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ period: TEST_PERIOD, reason: 'Quản lý không được phép tính lại sau chốt' });
    expect(mgrRes.status).toBe(403);
  });

  it('từ chối 400 khi thiếu hoặc lý do quá ngắn (< 10 ký tự)', async () => {
    const missingRes = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ period: TEST_PERIOD });
    expect(missingRes.status).toBe(400);

    const shortRes = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ period: TEST_PERIOD, reason: 'Quá ngắn' });
    expect(shortRes.status).toBe(400);
  });

  it('từ chối 400 khi kỳ lương chưa chốt', async () => {
    const res = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        period: TEST_EMPTY_PERIOD,
        reason: 'Thử tính lại kỳ chưa chốt lương',
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Kỳ lương chưa chốt');
  });

  it('tasksCompleted trả về số thật (0 khi không có task hoàn thành) và confirmedBy là null khi chưa có người xác nhận', async () => {
    const res = await request(app)
      .get('/api/kpi/enterprise-payroll')
      .set('Authorization', `Bearer ${adminToken}`)
      .query({ period: TEST_EMPTY_PERIOD, departmentId: deptId });

    expect(res.status).toBe(200);
    const empRow = res.body.data.find((r: any) => r.userId === employeeUser.id);
    expect(empRow).toBeDefined();
    expect(empRow.tasksCompleted).toBe(0);
    expect(empRow.confirmedBy).toBeNull();
  });

  it('calculateKPI gửi tiêu đề thông báo theo vai trò ADMIN/MANAGER', async () => {
    await prisma.notification.deleteMany({ where: { userId: employeeUser.id } });

    const adminCalc = await request(app)
      .post('/api/kpi/calculate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ period: TEST_EMPTY_PERIOD, departmentId: deptId });
    expect(adminCalc.status).toBe(200);

    const adminNotif = await prisma.notification.findFirst({
      where: { userId: employeeUser.id, type: 'KPI_GENERATED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(adminNotif?.title).toBe('Quản trị viên đã tính lại điểm KPI');

    const mgrCalc = await request(app)
      .post('/api/kpi/calculate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ period: TEST_EMPTY_PERIOD, departmentId: deptId });
    expect(mgrCalc.status).toBe(200);

    const mgrNotif = await prisma.notification.findFirst({
      where: { userId: employeeUser.id, type: 'KPI_GENERATED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(mgrNotif?.title).toBe('Quản lý đã tính lại điểm KPI');
  });

  it('tính lại kỳ LOCKED khi đổi task: lương cập nhật đúng, giữ nguyên status LOCKED, có ActivityLog + snapshot và bỏ qua việc cá nhân', async () => {
    const inPeriodDate = new Date('2098-06-15T10:00:00.000Z');
    const dueDate = new Date('2098-06-20T10:00:00.000Z');

    // Create a locked period + locked record for employee
    const periodRow = await prisma.payrollPeriod.create({
      data: {
        period: TEST_PERIOD,
        status: 'LOCKED',
        isLocked: true,
        totalStaff: 1,
        totalConfirmedStaff: 1,
        totalPendingStaff: 0,
        lockedAt: inPeriodDate,
        lockedBy: null,
      },
    });

    await prisma.payrollRecord.create({
      data: {
        periodId: periodRow.id,
        period: TEST_PERIOD,
        userId: employeeUser.id,
        status: 'LOCKED',
        managementHours: 0,
        projectHours: 0,
        projectConvertedHours: 0,
        rdHours: 0,
        rdCappedHours: 0,
        totalConvertedHours: 0,
        standardHourRate: 100000,
        projectHourRate: 180000,
        projectScaleFactor: 1.2,
        seniorityLevel: 'MIDDLE',
        seniorityFactor: 0.2,
        totalSalary: 0,
        confirmedBy: null,
      },
    });

    // Add a real DONE project task (20h)
    const realTask = await prisma.task.create({
      data: {
        title: `Xây dựng API thanh toán ${suffix}`,
        status: 'DONE',
        projectId: workProjectId,
        assigneeId: employeeUser.id,
        createdById: adminUser.id,
        actualHours: 20,
        dueDate,
        completedAt: inPeriodDate,
      },
    });
    createdTaskIds.push(realTask.id);

    const reason = 'Bổ sung task đã nghiệm thu muộn trong kỳ kiểm thử';
    const recalcRes1 = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ period: TEST_PERIOD, reason, departmentId: deptId });

    expect(recalcRes1.status).toBe(200);
    expect(recalcRes1.body.success).toBe(true);
    expect(recalcRes1.body.changedCount).toBe(1);

    const changedRow = recalcRes1.body.data[0];
    expect(changedRow.userId).toBe(employeeUser.id);
    expect(changedRow.oldSalary).toBe(0);
    expect(changedRow.newSalary).toBeGreaterThan(0);
    expect(changedRow.diff).toBe(changedRow.newSalary);
    expect(changedRow.status).toBe('LOCKED');

    // Verify DB record status stays LOCKED
    const afterRec1 = await prisma.payrollRecord.findUnique({
      where: { userId_period: { userId: employeeUser.id, period: TEST_PERIOD } },
    });
    expect(afterRec1?.status).toBe('LOCKED');
    expect(afterRec1?.totalSalary).toBe(changedRow.newSalary);

    // Verify ActivityLog & snapshot metadata
    const activity = await prisma.activityLog.findFirst({
      where: {
        userId: adminUser.id,
        action: 'PAYROLL_RECALCULATED_AFTER_LOCK',
        entityId: `${TEST_PERIOD}_RECALC`,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(activity).not.toBeNull();
    const meta = activity?.metadata as any;
    expect(meta?.reason).toBe(reason);
    expect(meta?.changedCount).toBe(1);
    expect(Array.isArray(meta?.revisions)).toBe(true);
    expect(meta.revisions[0].oldData.totalSalary).toBe(0);
    expect(meta.revisions[0].newData.totalSalary).toBe(changedRow.newSalary);

    // Verify realtime notification persisted
    const recalcNotif = await prisma.notification.findFirst({
      where: {
        userId: employeeUser.id,
        message: { contains: reason },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(recalcNotif).not.toBeNull();

    // Add a DONE personal task (100h) and recalculate again — MUST NOT change KPI or salary
    const personalTask = await prisma.task.create({
      data: {
        title: `Việc riêng cá nhân ${suffix}`,
        status: 'DONE',
        projectId: personalProjectId,
        assigneeId: employeeUser.id,
        createdById: employeeUser.id,
        actualHours: 100,
        dueDate,
        completedAt: inPeriodDate,
      },
    });
    createdTaskIds.push(personalTask.id);

    const kpiBefore = await prisma.kpiLog.findUnique({
      where: { userId_period: { userId: employeeUser.id, period: TEST_PERIOD } },
    });

    const recalcRes2 = await request(app)
      .post('/api/kpi/enterprise-payroll/recalculate-locked')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        period: TEST_PERIOD,
        reason: 'Kiểm tra việc cá nhân không ảnh hưởng KPI và lương',
        departmentId: deptId,
      });

    expect(recalcRes2.status).toBe(200);
    expect(recalcRes2.body.changedCount).toBe(0);

    const afterRec2 = await prisma.payrollRecord.findUnique({
      where: { userId_period: { userId: employeeUser.id, period: TEST_PERIOD } },
    });
    const kpiAfter = await prisma.kpiLog.findUnique({
      where: { userId_period: { userId: employeeUser.id, period: TEST_PERIOD } },
    });

    expect(afterRec2?.totalSalary).toBe(afterRec1?.totalSalary);
    expect(afterRec2?.status).toBe('LOCKED');
    expect(kpiAfter?.totalScore).toBe(kpiBefore?.totalScore);
    expect(kpiAfter?.tasksCompleted).toBe(kpiBefore?.tasksCompleted);
  });
});
