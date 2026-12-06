import { describe, it, expect } from 'vitest';
import {
  categorizeTaskHours,
  computeEnterprisePayroll,
  computePayroll3PWhatIf,
  ENTERPRISE_NORMS,
  sumCategorizedTaskHours,
  validateKpiPerformanceMultipliers,
} from '../src/services/payrollEngine';

describe('payrollEngine', () => {
  it('phân loại giờ công task đúng 3 nhóm RD, MANAGEMENT, PROJECT', () => {
    expect(categorizeTaskHours({ title: 'Nghiên cứu AI POC', actualHours: 12 })).toEqual({
      type: 'RD',
      hours: 12,
    });
    expect(categorizeTaskHours({ title: 'Họp PMO tuần', estimatedHours: 4 })).toEqual({
      type: 'MANAGEMENT',
      hours: 4,
    });
    expect(categorizeTaskHours({ title: 'Xây dựng API thanh toán' })).toEqual({
      type: 'PROJECT',
      hours: 8, // fallback 8h
    });
  });

  it('không cộng giờ của việc cá nhân vào tổng giờ công', () => {
    expect(
      sumCategorizedTaskHours([
        {
          title: 'Xây dựng API',
          actualHours: 12,
          project: { name: 'Dự án thật' },
        },
        {
          title: 'Nghiên cứu AI cá nhân',
          actualHours: 30,
          project: { name: 'Công việc cá nhân & Lịch hẹn' },
        },
      ])
    ).toEqual({
      managementHours: 0,
      projectHours: 12,
      rdHours: 0,
    });
  });

  it('tính lương EMPLOYEE đúng chuẩn quota 660h, hệ số dự án 1:3, R&D không vượt trần 500h', () => {
    const res = computeEnterprisePayroll({
      role: 'EMPLOYEE',
      managementHours: 660,
      projectHours: 200,
      rdHours: 500,
      seniorityLevel: 'MIDDLE',
    });

    expect(res.isManager).toBe(false);
    expect(res.projectConvertedHours).toBe(600);
    expect(res.rdCappedHours).toBe(500);
    expect(res.rdExceededHours).toBe(0);
    expect(res.rdMeritEligible).toBe(false);
    expect(res.totalConvertedHours).toBe(1760);
    expect(res.managementPercent).toBe(100);
    expect(res.projectPercent).toBe(100);
    expect(res.rdPercent).toBe(100);
    expect(res.totalPercent).toBe(100);
    expect(res.seniorityAllowance).toBe(0);
    // 660*100k + 200*180k + 500*100k = 66M + 36M + 50M = 152M
    expect(res.totalSalary).toBe(152000000);
  });

  it('khống chế trần R&D 500h khi vượt trần và tính phụ cấp thâm niên cho MANAGER', () => {
    const res = computeEnterprisePayroll({
      role: 'MANAGER',
      managementHours: 500, // dưới 660h
      projectHours: 100,
      rdHours: 650, // vượt trần 150h
      seniorityLevel: 'SENIOR',
      projectScaleFactor: 1.2,
    });

    expect(res.isManager).toBe(true);
    expect(res.rdCappedHours).toBe(ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS);
    expect(res.rdExceededHours).toBe(150);
    expect(res.rdMeritEligible).toBe(true);
    // managementSalary = 500 * 100000 * 1.2 = 60,000,000
    expect(res.managementSalary).toBe(60000000);
    // seniorityAllowance = 60,000,000 * 0.4 = 24,000,000
    expect(res.seniorityAllowance).toBe(24000000);
    // rdSalary = 500 * 100000 = 50,000,000
    expect(res.rdSalary).toBe(50000000);
    // projectSalary = 100 * 180000 = 18,000,000
    expect(res.projectSalary).toBe(18000000);
    expect(res.totalSalary).toBe(152000000);
  });

  it('xử lý an toàn giờ công = 0 (không chia cho 0, không âm)', () => {
    const res = computeEnterprisePayroll({
      role: 'EMPLOYEE',
      managementHours: -10,
      projectHours: 0,
      rdHours: 0,
    });
    expect(res.managementHours).toBe(0);
    expect(res.projectHours).toBe(0);
    expect(res.rdHours).toBe(0);
    expect(res.totalSalary).toBe(0);
    expect(Number.isFinite(res.totalPercent)).toBe(true);
  });

  it('computePayroll3PWhatIf dùng đúng công thức computeEnterprisePayroll và KPI điều chỉnh P3', () => {
    const resS = computePayroll3PWhatIf({
      role: 'EMPLOYEE',
      managementHours: 100,
      projectHours: 200,
      rdHours: 550,
      kpiScore: 95,
    });
    const resD = computePayroll3PWhatIf({
      role: 'EMPLOYEE',
      managementHours: 100,
      projectHours: 200,
      rdHours: 550,
      kpiRank: 'D',
    });

    expect(resS.kpiRank).toBe('S');
    expect(resS.kpiAffectsSalary).toBe(true);
    expect(resS.p1Salary).toBe(10000000); // 100 * 100k
    expect(resS.p2Salary).toBe(50000000); // 0 + 500 * 100k (capped)
    // projectSalary = 36,000,000; S multiplier = 1.2 => performanceBonus = +7,200,000; P3 = 43,200,000
    expect(resS.performanceBonus).toBe(7200000);
    expect(resS.p3Salary).toBe(43200000);
    expect(resS.totalWithP3Salary).toBe(103200000);
    expect(resS.totalWithP3Salary).toBe(resS.totalSalary);

    // Hạng D multiplier = 0.8 => performanceBonus = -7,200,000; P3 = 28,800,000
    expect(resD.kpiRank).toBe('D');
    expect(resD.performanceBonus).toBe(-7200000);
    expect(resD.p3Salary).toBe(28800000);
    expect(resD.totalWithP3Salary).toBe(88800000);
  });

  it('tính thưởng/phạt hiệu suất KPI đúng cho từng hạng S/A/B/C/D và hạng thiếu -> hệ số 1', () => {
    const baseInput = {
      role: 'EMPLOYEE',
      managementHours: 100,
      projectHours: 100, // projectSalary = 18,000,000
      rdHours: 100,
    };

    const rS = computeEnterprisePayroll({ ...baseInput, kpiRank: 'S' });
    const rA = computeEnterprisePayroll({ ...baseInput, kpiRank: 'A' });
    const rB = computeEnterprisePayroll({ ...baseInput, kpiRank: 'B' });
    const rC = computeEnterprisePayroll({ ...baseInput, kpiRank: 'C' });
    const rD = computeEnterprisePayroll({ ...baseInput, kpiRank: 'D' });
    const rNull = computeEnterprisePayroll({ ...baseInput, kpiRank: null });

    expect(rS.kpiMultiplier).toBe(1.2);
    expect(rS.performanceBonus).toBe(3600000);
    expect(rA.kpiMultiplier).toBe(1.1);
    expect(rA.performanceBonus).toBe(1800000);
    expect(rB.kpiMultiplier).toBe(1.0);
    expect(rB.performanceBonus).toBe(0);
    expect(rC.kpiMultiplier).toBe(0.9);
    expect(rC.performanceBonus).toBe(-1800000);
    expect(rD.kpiMultiplier).toBe(0.8);
    expect(rD.performanceBonus).toBe(-3600000);

    expect(rNull.kpiRank).toBeNull();
    expect(rNull.kpiMultiplier).toBe(1);
    expect(rNull.performanceBonus).toBe(0);
    expect(rNull.totalSalary).toBe(rB.totalSalary);
  });

  it('hỗ trợ hệ số KPI tùy chỉnh và chặn giá trị ngoài khoảng [0.5, 1.5]', () => {
    const custom = computeEnterprisePayroll({
      role: 'EMPLOYEE',
      managementHours: 100,
      projectHours: 100, // 18,000,000
      rdHours: 100,
      kpiRank: 'S',
      kpiMultipliers: { S: 1.35 },
    });
    expect(custom.kpiMultiplier).toBe(1.35);
    expect(custom.performanceBonus).toBe(6300000);

    expect(() =>
      computeEnterprisePayroll({
        role: 'EMPLOYEE',
        managementHours: 100,
        projectHours: 100,
        rdHours: 100,
        kpiRank: 'S',
        kpiMultipliers: { S: 1.8 },
      })
    ).toThrow();

    expect(() =>
      validateKpiPerformanceMultipliers({ S: 1.2, A: 1.1, B: 1.0, C: 0.9, D: 0.4 })
    ).toThrow();
  });
});
