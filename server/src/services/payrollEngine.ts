import { determineKpiRank, KpiRank } from './kpiEngine';

export const ENTERPRISE_NORMS = {
  // Nhóm 1: Quản trị dự án & Vận hành nội bộ (Management & Internal Operations)
  MANAGEMENT_INTERNAL_STANDARD_HOURS: 660, // 660 giờ chuẩn hành chính/kỳ
  // Nhóm 2: Thực thi Dự án trọng điểm & Phát triển sản phẩm (Core Project Delivery)
  PROJECT_CORE_HOURS: 200, // 200 giờ chuẩn cốt lõi
  PROJECT_CONVERSION_RATIO: 3, // 1 giờ dự án = 3 giờ hành chính
  PROJECT_CONVERTED_STANDARD_HOURS: 600, // 200 * 3 = 600 giờ chuẩn quy đổi
  // Nhóm 3: Nghiên cứu phát triển (R&D), Sáng kiến & Tối ưu hệ thống (R&D & Innovation)
  RD_INNOVATION_MAX_HOURS: 500, // Định mức chuẩn 500 giờ/kỳ (Trần nhận thưởng)
  // Tổng định mức chuẩn toàn diện quy đổi: 660 + 600 + 500 = 1760h
  TOTAL_ANNUAL_STANDARD_HOURS: 1760,

  // Tham số cấu hình mặc định (cho phép điều chỉnh trên giao diện)
  DEFAULT_STANDARD_HOUR_RATE: 100000, // 100,000 VNĐ / giờ
  DEFAULT_PROJECT_HOUR_RATE: 180000, // 180,000 VNĐ / giờ
  DEFAULT_PROJECT_SCALE_FACTOR: 1.2, // 1.0 đến 1.5 (mặc định 1.2)
  SENIORITY_FACTORS: {
    JUNIOR: 0.1,
    MIDDLE: 0.2,
    SENIOR: 0.4,
    TECH_LEAD_DIRECTOR: 0.6,
  },
};

export const DEFAULT_P3_KPI_RATES: Record<KpiRank, number> = {
  S: 0.15,
  A: 0.1,
  B: 0.05,
  C: 0,
  D: -0.05,
};

export interface CategorizableTask {
  title?: string | null;
  description?: string | null;
  actualHours?: number | null;
  estimatedHours?: number | null;
  project?: { name?: string | null } | null;
}

export interface EnterprisePayrollParams {
  role: string;
  managementHours: number;
  projectHours: number;
  rdHours: number;
  standardHourRate?: number;
  projectHourRate?: number;
  projectScaleFactor?: number;
  seniorityLevel?: 'JUNIOR' | 'MIDDLE' | 'SENIOR' | 'TECH_LEAD_DIRECTOR' | string;
}

export interface EnterprisePayrollResult {
  role: string;
  isManager: boolean;
  managementHours: number;
  projectHours: number;
  projectConvertedHours: number;
  rdHours: number;
  rdCappedHours: number;
  rdExceededHours: number;
  rdMeritEligible: boolean;
  totalConvertedHours: number;
  managementTarget: number;
  projectTarget: number;
  projectConvertedTarget: number;
  rdTarget: number;
  totalTarget: number;
  managementPercent: number;
  projectPercent: number;
  rdPercent: number;
  totalPercent: number;
  standardHourRate: number;
  projectHourRate: number;
  projectScaleFactor: number;
  seniorityLevel: string;
  seniorityFactor: number;
  managementSalary: number;
  seniorityAllowance: number;
  rdSalary: number;
  projectSalary: number;
  totalSalary: number;
  monthlySalaryEstimate: number;
  formulaDescription: string;
}

function safePercent(numerator: number, denominator: number): number {
  if (!denominator || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

/**
 * Phân loại công việc vào 3 nhóm cốt lõi và lấy số giờ thực tế.
 */
export function categorizeTaskHours(task: CategorizableTask): {
  type: 'MANAGEMENT' | 'PROJECT' | 'RD';
  hours: number;
} {
  const content = `${task.title || ''} ${task.description || ''} ${task.project?.name || ''}`.toLowerCase();
  const rawHours =
    Number(task.actualHours) > 0
      ? Number(task.actualHours)
      : Number(task.estimatedHours) > 0
      ? Number(task.estimatedHours)
      : 8;

  // Nhóm 3: R&D & Sáng kiến
  if (
    content.includes('r&d') ||
    content.includes('nghiên cứu') ||
    content.includes('sáng kiến') ||
    content.includes('tối ưu') ||
    content.includes('innovation') ||
    content.includes('ai') ||
    content.includes('poc') ||
    content.includes('thử nghiệm') ||
    content.includes('kiến trúc') ||
    content.includes('cải tiến')
  ) {
    return { type: 'RD', hours: rawHours };
  }

  // Nhóm 1: Quản trị & Vận hành nội bộ
  if (
    content.includes('quản trị') ||
    content.includes('vận hành') ||
    content.includes('họp') ||
    content.includes('meeting') ||
    content.includes('báo cáo') ||
    content.includes('admin') ||
    content.includes('operation') ||
    content.includes('management') ||
    content.includes('pmo') ||
    content.includes('kế hoạch') ||
    content.includes('review') ||
    content.includes('hỗ trợ') ||
    content.includes('nội bộ')
  ) {
    return { type: 'MANAGEMENT', hours: rawHours };
  }

  // Nhóm 2: Thực thi dự án cốt lõi (mặc định)
  return { type: 'PROJECT', hours: rawHours };
}

/**
 * Tính toán lương doanh nghiệp chuẩn theo 2 công thức: Quản lý vs Nhân viên.
 */
export function computeEnterprisePayroll(params: EnterprisePayrollParams): EnterprisePayrollResult {
  const standardHourRate =
    params.standardHourRate !== undefined && params.standardHourRate !== null
      ? Number(params.standardHourRate) || ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE
      : ENTERPRISE_NORMS.DEFAULT_STANDARD_HOUR_RATE;
  const projectHourRate =
    params.projectHourRate !== undefined && params.projectHourRate !== null
      ? Number(params.projectHourRate) || ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE
      : ENTERPRISE_NORMS.DEFAULT_PROJECT_HOUR_RATE;
  const projectScaleFactor =
    params.projectScaleFactor !== undefined && params.projectScaleFactor !== null
      ? Number(params.projectScaleFactor) || ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR
      : ENTERPRISE_NORMS.DEFAULT_PROJECT_SCALE_FACTOR;

  const isManager = params.role === 'ADMIN' || params.role === 'MANAGER';

  const levelUpper = (params.seniorityLevel || (isManager ? 'TECH_LEAD_DIRECTOR' : 'MIDDLE')).toUpperCase();
  let seniorityFactor = ENTERPRISE_NORMS.SENIORITY_FACTORS.MIDDLE;
  if (levelUpper.includes('JUNIOR')) seniorityFactor = ENTERPRISE_NORMS.SENIORITY_FACTORS.JUNIOR;
  else if (levelUpper.includes('SENIOR')) seniorityFactor = ENTERPRISE_NORMS.SENIORITY_FACTORS.SENIOR;
  else if (levelUpper.includes('LEAD') || levelUpper.includes('DIRECTOR') || levelUpper.includes('MANAGER'))
    seniorityFactor = ENTERPRISE_NORMS.SENIORITY_FACTORS.TECH_LEAD_DIRECTOR;

  const managementHours = Math.max(0, Math.round((Number(params.managementHours) || 0) * 10) / 10);
  const projectHours = Math.max(0, Math.round((Number(params.projectHours) || 0) * 10) / 10);
  const projectConvertedHours = Math.round(projectHours * ENTERPRISE_NORMS.PROJECT_CONVERSION_RATIO * 10) / 10;
  const rdHours = Math.max(0, Math.round((Number(params.rdHours) || 0) * 10) / 10);

  const rdCappedHours = Math.min(rdHours, ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS);
  const rdExceededHours = Math.max(0, rdHours - ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS);
  const rdMeritEligible = rdHours > ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS;

  const totalConvertedHours = Math.round((managementHours + projectConvertedHours + rdCappedHours) * 10) / 10;

  const managementPercent = safePercent(managementHours, ENTERPRISE_NORMS.MANAGEMENT_INTERNAL_STANDARD_HOURS);
  const projectPercent = safePercent(projectConvertedHours, ENTERPRISE_NORMS.PROJECT_CONVERTED_STANDARD_HOURS);
  const rdPercent = safePercent(rdCappedHours, ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS);
  const totalPercent = safePercent(totalConvertedHours, ENTERPRISE_NORMS.TOTAL_ANNUAL_STANDARD_HOURS);

  let managementSalary = 0;
  let seniorityAllowance = 0;
  let rdSalary = 0;
  let projectSalary = 0;
  let totalSalary = 0;
  let formulaDescription = '';

  if (isManager) {
    managementSalary = Math.round(managementHours * standardHourRate * projectScaleFactor);
    seniorityAllowance = Math.round(managementSalary * seniorityFactor);
    rdSalary = Math.round(rdCappedHours * standardHourRate);
    projectSalary = Math.round(projectHours * projectHourRate);
    totalSalary = managementSalary + seniorityAllowance + rdSalary + projectSalary;
    formulaDescription = `Lương quản lý (${managementSalary.toLocaleString('vi-VN')} đ) + Phụ cấp thu hút (${seniorityAllowance.toLocaleString('vi-VN')} đ) + Lương R&D (${rdSalary.toLocaleString('vi-VN')} đ) + Lương dự án (${projectSalary.toLocaleString('vi-VN')} đ)`;
  } else {
    managementSalary = Math.round(managementHours * standardHourRate);
    seniorityAllowance = 0;
    rdSalary = Math.round(rdCappedHours * standardHourRate);
    projectSalary = Math.round(projectHours * projectHourRate);
    totalSalary = projectSalary + rdSalary + managementSalary;
    formulaDescription = `Lương thực thi dự án (${projectSalary.toLocaleString('vi-VN')} đ) + Lương R&D (${rdSalary.toLocaleString('vi-VN')} đ) + Lương hỗ trợ vận hành (${managementSalary.toLocaleString('vi-VN')} đ)`;
  }

  return {
    role: params.role,
    isManager,
    managementHours,
    projectHours,
    projectConvertedHours,
    rdHours,
    rdCappedHours,
    rdExceededHours,
    rdMeritEligible,
    totalConvertedHours,
    managementTarget: ENTERPRISE_NORMS.MANAGEMENT_INTERNAL_STANDARD_HOURS,
    projectTarget: ENTERPRISE_NORMS.PROJECT_CORE_HOURS,
    projectConvertedTarget: ENTERPRISE_NORMS.PROJECT_CONVERTED_STANDARD_HOURS,
    rdTarget: ENTERPRISE_NORMS.RD_INNOVATION_MAX_HOURS,
    totalTarget: ENTERPRISE_NORMS.TOTAL_ANNUAL_STANDARD_HOURS,
    managementPercent,
    projectPercent,
    rdPercent,
    totalPercent,
    standardHourRate,
    projectHourRate,
    projectScaleFactor,
    seniorityLevel: levelUpper,
    seniorityFactor,
    managementSalary,
    seniorityAllowance,
    rdSalary,
    projectSalary,
    totalSalary,
    monthlySalaryEstimate: totalSalary,
    formulaDescription,
  };
}

export interface PayrollWhatIfParams extends EnterprisePayrollParams {
  kpiScore?: number;
  kpiRank?: KpiRank;
  p3Rates?: Partial<Record<KpiRank, number>>;
}

export interface PayrollWhatIfResult extends EnterprisePayrollResult {
  kpiScore: number;
  kpiRank: KpiRank;
  p1Salary: number;
  p2Salary: number;
  p3Rate: number;
  p3Salary: number;
  totalWithP3Salary: number;
}

/**
 * Mô phỏng lương 3P (P1 vị trí + P2 dự án/R&D + P3 thưởng KPI) không ghi DB.
 */
export function computePayroll3PWhatIf(params: PayrollWhatIfParams): PayrollWhatIfResult {
  const base = computeEnterprisePayroll(params);
  const rankDefaultScore: Record<KpiRank, number> = {
    S: 95,
    A: 85,
    B: 72,
    C: 58,
    D: 40,
  };

  let kpiRank: KpiRank;
  let kpiScore: number;

  if (typeof params.kpiScore === 'number' && !Number.isNaN(params.kpiScore)) {
    kpiScore = Math.max(0, Math.min(100, Math.round(params.kpiScore * 10) / 10));
    kpiRank = determineKpiRank(kpiScore);
  } else if (params.kpiRank && params.kpiRank in rankDefaultScore) {
    kpiRank = params.kpiRank;
    kpiScore = rankDefaultScore[kpiRank];
  } else {
    kpiScore = 80;
    kpiRank = determineKpiRank(kpiScore);
  }

  const rates: Record<KpiRank, number> = {
    ...DEFAULT_P3_KPI_RATES,
    ...(params.p3Rates || {}),
  };

  const p1Salary = base.managementSalary + base.seniorityAllowance;
  const p2Salary = base.projectSalary + base.rdSalary;
  const p3Rate = typeof rates[kpiRank] === 'number' ? rates[kpiRank] : 0;
  const p3Salary = Math.round(p1Salary * p3Rate);
  const totalWithP3Salary = base.totalSalary + p3Salary;

  return {
    ...base,
    kpiScore,
    kpiRank,
    p1Salary,
    p2Salary,
    p3Rate,
    p3Salary,
    totalWithP3Salary,
  };
}
