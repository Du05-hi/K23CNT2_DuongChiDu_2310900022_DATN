import { describe, it, expect } from 'vitest';
import {
  categorizeTaskHours,
  computeEnterprisePayroll,
  computePayroll3PWhatIf,
  ENTERPRISE_NORMS,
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

  it('computePayroll3PWhatIf dùng đúng công thức computeEnterprisePayroll và KPI không đổi tiền lương', () => {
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
    expect(resS.kpiAffectsSalary).toBe(false);
    expect(resS.p1Salary).toBe(10000000); // 100 * 100k
    expect(resS.p2Salary).toBe(50000000); // 0 + 500 * 100k (capped)
    expect(resS.p3Salary).toBe(36000000); // 200 * 180k
    expect(resS.totalWithP3Salary).toBe(96000000);
    expect(resS.totalWithP3Salary).toBe(resS.totalSalary);

    // Thay đổi KPI không làm thay đổi tiền lương
    expect(resD.kpiRank).toBe('D');
    expect(resD.totalWithP3Salary).toBe(resS.totalWithP3Salary);
  });
});
