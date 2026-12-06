import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  payrollPeriod: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  payrollRecord: {
    findUnique: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  task: {
    findMany: vi.fn(),
  },
  kpiLog: {
    findFirst: vi.fn(),
  },
  systemSetting: {
    findUnique: vi.fn(),
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

import { calculateUserPayrollData } from '../src/controllers/reportController';

describe('reportController.calculateUserPayrollData (thống nhất với payrollEngine)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'mgr-1',
      name: 'Quản Lý Test',
      email: 'mgr@test.com',
      role: 'MANAGER',
      avatar: null,
      createdAt: new Date('2026-01-01'),
      department: { id: 'dept-1', name: 'Kỹ Thuật' },
    });
    mockPrisma.task.findMany.mockResolvedValue([]);
    mockPrisma.kpiLog.findFirst.mockResolvedValue({ totalScore: 92, rank: 'S' });
    mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
  });

  it('lấy số liệu trực tiếp từ PayrollRecord và ánh xạ đúng P1/P2/P3', async () => {
    mockPrisma.payrollPeriod.findMany.mockResolvedValue([
      { period: '2026-11', status: 'LOCKED', isLocked: true },
    ]);
    mockPrisma.payrollRecord.findUnique.mockResolvedValue({
      id: 'rec-1',
      userId: 'mgr-1',
      period: '2026-11',
      status: 'CONFIRMED',
      managementHours: 580,
      projectHours: 180,
      projectConvertedHours: 540,
      rdHours: 460,
      rdCappedHours: 460,
      totalConvertedHours: 1580,
      standardHourRate: 100000,
      projectHourRate: 180000,
      projectScaleFactor: 1.2,
      seniorityLevel: 'SENIOR',
      seniorityFactor: 0.4,
      managementSalary: 69600000,
      seniorityAllowance: 27840000,
      rdSalary: 46000000,
      projectSalary: 32400000,
      totalSalary: 175840000,
      confirmedBy: 'Tổng Giám Đốc',
      confirmedAt: new Date('2026-11-28'),
    });

    const data = await calculateUserPayrollData('mgr-1', '2026-11');
    expect(data).not.toBeNull();
    expect(data!.p1).toBe(69600000);
    expect(data!.p2).toBe(27840000 + 46000000);
    expect(data!.p3).toBe(32400000);
    expect(data!.totalNet).toBe(175840000);
    expect(data!.salaryBreakdown.p2_seniorityAllowance).toBe(27840000);
    expect(data!.salaryBreakdown.p2_rdSalary).toBe(46000000);
    expect(data!.salaryBreakdown.p2_kpiBonus).toBe(0);
    expect(data!.availablePeriods).toHaveLength(1);
    expect(data!.availablePeriods[0].period).toBe('2026-11');
    expect(data!.availablePeriods[0].isLocked).toBe(true);
  });

  it('trả danh sách kỳ trống kèm thông báo thân thiện khi DB chưa có PayrollPeriod', async () => {
    mockPrisma.payrollPeriod.findMany.mockResolvedValue([]);
    mockPrisma.payrollPeriod.findUnique.mockResolvedValue(null);
    mockPrisma.payrollRecord.findUnique.mockResolvedValue(null);

    const data = await calculateUserPayrollData('mgr-1', '2026-11');
    expect(data).not.toBeNull();
    expect(data!.availablePeriods).toEqual([]);
    expect(data!.emptyPeriodMessage).toBeTruthy();
    expect(data!.totalNet).toBe(0);
  });

  it('phiếu lương bản ghi DRAFT/chưa chốt tính performanceBonus theo KpiLog khớp payrollEngine', async () => {
    mockPrisma.payrollPeriod.findMany.mockResolvedValue([
      { period: '2026-11', status: 'DRAFT', isLocked: false },
    ]);
    mockPrisma.payrollPeriod.findUnique.mockResolvedValue({
      period: '2026-11',
      status: 'DRAFT',
      isLocked: false,
    });
    mockPrisma.payrollRecord.findUnique.mockResolvedValue({
      status: 'PENDING',
      managementHours: 0,
      projectHours: 500,
      rdHours: 0,
    });
    mockPrisma.task.findMany.mockResolvedValue([
      {
        status: 'DONE',
        title: 'Xây dựng module thanh toán',
        actualHours: 100,
        dueDate: new Date('2026-11-20'),
        completedAt: new Date('2026-11-18'),
        project: { name: 'Dự án thật' },
      },
      {
        status: 'DONE',
        title: 'Việc cá nhân',
        actualHours: 500,
        dueDate: new Date('2026-11-20'),
        completedAt: new Date('2026-11-18'),
        project: { name: 'Công việc cá nhân & Lịch hẹn' },
      },
    ]);
    mockPrisma.kpiLog.findFirst.mockResolvedValue({ totalScore: 92, rank: 'S' });

    const data = await calculateUserPayrollData('mgr-1', '2026-11');
    expect(data).not.toBeNull();
    // projectSalary = 100 * 180,000 = 18,000,000; S multiplier = 1.2 => performanceBonus = +3,600,000; p3 = 21,600,000
    expect(data!.salaryBreakdown.p2_kpiBonus).toBe(0);
    expect(data!.salaryBreakdown.p3_baseProjectSalary).toBe(18000000);
    expect(data!.salaryBreakdown.p3_performanceBonus).toBe(3600000);
    expect(data!.p3).toBe(21600000);
    expect(data!.totalNet).toBe(21600000);
    expect(data!.salaryBreakdown.p3_baseProjectSalary).toBe(18000000);
    expect(mockPrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          project: { NOT: { name: 'Công việc cá nhân & Lịch hẹn' } },
        }),
      })
    );
  });
});
