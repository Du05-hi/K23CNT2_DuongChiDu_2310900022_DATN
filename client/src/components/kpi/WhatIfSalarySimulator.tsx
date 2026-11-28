import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Target,
  RotateCcw,
  TrendingUp,
  TrendingDown,
  Minus,
  Sparkles,
  ShieldCheck,
  Users,
  Sliders,
  Briefcase,
  Award,
  Zap,
  Building2,
  Info,
} from 'lucide-react';
import type { EnterprisePayrollRecord, KpiEmployeeRecord } from '../../services/kpiService';

export interface WhatIfCurrentUser {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  avatar?: string | null;
  departmentName?: string;
}

export interface WhatIfSalarySimulatorProps {
  canManage: boolean;
  isEmployee: boolean;
  currentUser: WhatIfCurrentUser | null;
  payrollRecords: EnterprisePayrollRecord[];
  kpiList: KpiEmployeeRecord[];
  activePeriod: string;
  initialSelectedUserId?: string;
}

interface SampleTemplate {
  id: string;
  name: string;
  roleLabel: string;
  seniorityLabel: string;
  p1: number;
  p2: number;
  p3Base: number;
  actualKpi: number;
  description: string;
}

const SAMPLE_TEMPLATES: SampleTemplate[] = [
  {
    id: 'TPL_JUNIOR',
    name: 'Mẫu Nhân Viên Junior',
    roleLabel: 'Nhân viên (Junior)',
    seniorityLabel: 'JUNIOR (+10%)',
    p1: 10_000_000,
    p2: 2_000_000,
    p3Base: 8_000_000,
    actualKpi: 75,
    description: 'Khung lương chuẩn nhân sự mới (0–2 năm kinh nghiệm)',
  },
  {
    id: 'TPL_MIDDLE',
    name: 'Mẫu Chuyên Viên Middle',
    roleLabel: 'Chuyên viên (Middle)',
    seniorityLabel: 'MIDDLE (+20%)',
    p1: 15_000_000,
    p2: 5_000_000,
    p3Base: 12_000_000,
    actualKpi: 80,
    description: 'Khung lương chuẩn chuyên viên độc lập triển khai dự án',
  },
  {
    id: 'TPL_SENIOR',
    name: 'Mẫu Senior / Chuyên Gia',
    roleLabel: 'Senior Engineer',
    seniorityLabel: 'SENIOR (+40%)',
    p1: 22_000_000,
    p2: 8_000_000,
    p3Base: 20_000_000,
    actualKpi: 85,
    description: 'Khung lương chuyên gia nòng cốt và R&D trọng điểm',
  },
  {
    id: 'TPL_MANAGER',
    name: 'Mẫu Quản Lý / Tech Lead',
    roleLabel: 'Quản lý (PM/Lead)',
    seniorityLabel: 'TECH_LEAD_DIRECTOR (+60%)',
    p1: 30_000_000,
    p2: 12_000_000,
    p3Base: 28_000_000,
    actualKpi: 88,
    description: 'Khung lương cấp quản lý điều hành & dẫn dắt đội ngũ',
  },
  {
    id: 'TPL_CUSTOM',
    name: 'Tùy Chỉnh P1 / P2 / P3 Tự Do',
    roleLabel: 'Kịch bản tùy biến',
    seniorityLabel: 'CUSTOM',
    p1: 18_000_000,
    p2: 6_000_000,
    p3Base: 16_000_000,
    actualKpi: 80,
    description: 'Tự nhập thông số P1, P2, P3 gốc để thử nghiệm chính sách lương mới',
  },
];

interface RankConfig {
  code: 'S' | 'A' | 'B' | 'C' | 'D';
  label: string;
  badgeText: string;
  badgeClass: string;
  accentTextClass: string;
  gradientBarClass: string;
  thumbRingClass: string;
}

function getWhatIfRankConfig(score: number): RankConfig {
  if (score >= 90) {
    return {
      code: 'S',
      label: 'Xuất sắc',
      badgeText: 'Hạng S (Xuất sắc)',
      badgeClass:
        'bg-purple-100 text-purple-700 border-purple-300 dark:bg-purple-950/70 dark:text-purple-300 dark:border-purple-700 shadow-purple-500/20',
      accentTextClass: 'text-purple-600 dark:text-purple-400',
      gradientBarClass: 'from-indigo-500 via-purple-500 to-fuchsia-500',
      thumbRingClass: 'border-purple-600 shadow-purple-500/40',
    };
  }
  if (score >= 80) {
    return {
      code: 'A',
      label: 'Tốt',
      badgeText: 'Hạng A (Tốt)',
      badgeClass:
        'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700 shadow-emerald-500/20',
      accentTextClass: 'text-emerald-600 dark:text-emerald-400',
      gradientBarClass: 'from-teal-500 via-emerald-500 to-green-500',
      thumbRingClass: 'border-emerald-600 shadow-emerald-500/40',
    };
  }
  if (score >= 70) {
    return {
      code: 'B',
      label: 'Khá',
      badgeText: 'Hạng B (Khá)',
      badgeClass:
        'bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-700 shadow-blue-500/20',
      accentTextClass: 'text-blue-600 dark:text-blue-400',
      gradientBarClass: 'from-cyan-500 via-blue-500 to-indigo-500',
      thumbRingClass: 'border-blue-600 shadow-blue-500/40',
    };
  }
  if (score >= 50) {
    return {
      code: 'C',
      label: 'Đạt',
      badgeText: 'Hạng C (Đạt)',
      badgeClass:
        'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700 shadow-amber-500/20',
      accentTextClass: 'text-amber-600 dark:text-amber-400',
      gradientBarClass: 'from-orange-400 via-amber-500 to-yellow-400',
      thumbRingClass: 'border-amber-500 shadow-amber-500/40',
    };
  }
  return {
    code: 'D',
    label: 'Cần cải thiện',
    badgeText: 'Hạng D (Cần cải thiện)',
    badgeClass:
      'bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700 shadow-rose-500/20',
    accentTextClass: 'text-rose-600 dark:text-rose-400',
    gradientBarClass: 'from-rose-600 via-red-500 to-orange-500',
    thumbRingClass: 'border-rose-600 shadow-rose-500/40',
  };
}

function useAnimatedNumber(target: number, duration = 260): number {
  const [display, setDisplay] = useState<number>(target);
  const currentRef = useRef<number>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = currentRef.current;
    const diff = target - startVal;

    if (Math.abs(diff) < 1) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(startVal + diff * eased);
      currentRef.current = nextVal;
      setDisplay(nextVal);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [target, duration]);

  return display;
}

const AnimatedVnd: React.FC<{ value: number; className?: string; suffix?: string }> = ({
  value,
  className = '',
  suffix = ' đ',
}) => {
  const animated = useAnimatedNumber(value);
  return (
    <span className={`tabular-nums ${className}`}>
      {animated.toLocaleString('vi-VN')}
      {suffix}
    </span>
  );
};

interface Derived3PProfile {
  displayName: string;
  subtitle: string;
  avatar?: string | null;
  roleLabel: string;
  seniorityLabel: string;
  p1: number;
  p2: number;
  baseMaxP3: number;
  p3BaseExact: number;
  p3BaseDisplay: number;
  p3Current: number;
  currentSalary: number;
  actualKpiRaw: number;
  actualKpiRounded: number;
  isRealRecord: boolean;
}

function derive3PFromRecord(
  rec: EnterprisePayrollRecord,
  kpiMatch?: KpiEmployeeRecord | null
): Derived3PProfile {
  const rawKpi = Math.max(0, Math.min(100, Number(kpiMatch?.totalScore ?? rec.kpiScore ?? 80)));
  const currentScore = Number(rawKpi.toFixed(1));

  const p1 = Math.max(0, Math.round(rec.managementSalary || 0));
  const totalSal = Math.max(0, Math.round(rec.totalSalary || 0));
  const remainingAfterP1 = Math.max(0, totalSal - p1);

  let p2 = 0;
  if ((rec.seniorityAllowance || 0) > 0) {
    p2 = Math.min(remainingAfterP1, Math.round(rec.seniorityAllowance));
  } else if (remainingAfterP1 > 0) {
    const factor = rec.seniorityFactor || 0.2;
    p2 = Math.min(remainingAfterP1, Math.round(p1 * factor));
  }

  const currentP3 = Math.max(0, totalSal - p1 - p2);
  const baseMaxP3 = currentScore > 0 ? currentP3 / (currentScore / 100) : currentP3;
  const currentTotal = p1 + p2 + currentP3;

  const isMgr = rec.isManager || rec.role === 'ADMIN' || rec.role === 'MANAGER';
  const seniorityMap: Record<string, string> = {
    JUNIOR: 'Junior (+10%)',
    MIDDLE: 'Middle (+20%)',
    SENIOR: 'Senior (+40%)',
    TECH_LEAD_DIRECTOR: 'Tech Lead / Director (+60%)',
  };

  return {
    displayName: rec.userName || 'Nhân sự',
    subtitle: `${rec.departmentName || 'Phòng Dự Án & Vận Hành'}${rec.userEmail ? ` • ${rec.userEmail}` : ''}`,
    avatar: rec.userAvatar,
    roleLabel: isMgr ? 'Quản lý (PM/Lead)' : 'Chuyên viên / Nhân viên',
    seniorityLabel: seniorityMap[rec.seniorityLevel] || rec.seniorityLevel || 'Middle (+20%)',
    p1,
    p2,
    baseMaxP3,
    p3BaseExact: baseMaxP3,
    p3BaseDisplay: Math.round(baseMaxP3),
    p3Current: currentP3,
    currentSalary: currentTotal,
    actualKpiRaw: currentScore,
    actualKpiRounded: currentScore,
    isRealRecord: true,
  };
}

export const WhatIfSalarySimulator: React.FC<WhatIfSalarySimulatorProps> = ({
  canManage,
  isEmployee,
  currentUser,
  payrollRecords,
  kpiList,
  activePeriod,
  initialSelectedUserId,
}) => {
  // Điểm KPI giả định được mô phỏng (bắt đầu đồng bộ tự động theo nhân viên)
  const [simulatedScore, setSimulatedScore] = useState<number>(80);

  // Nguồn dữ liệu mô phỏng (Chỉ ADMIN & MANAGER được chọn nguồn khác nhau)
  const [sourceMode, setSourceMode] = useState<'STAFF' | 'TEMPLATE'>('STAFF');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('TPL_MIDDLE');

  // Cho phép ADMIN & MANAGER thử nghiệm mức P1/P2/P3 tùy biến khi chọn mẫu TPL_CUSTOM
  const [customP1, setCustomP1] = useState<number>(18_000_000);
  const [customP2, setCustomP2] = useState<number>(6_000_000);
  const [customP3Base, setCustomP3Base] = useState<number>(16_000_000);
  const [customActualKpi, setCustomActualKpi] = useState<number>(80);

  // RBAC: EMPLOYEE chỉ được phép nạp bản ghi của chính mình
  const availableStaff = useMemo(() => {
    if (isEmployee || !canManage) {
      return payrollRecords.filter((r) => !currentUser?.id || r.userId === currentUser.id);
    }
    return payrollRecords;
  }, [payrollRecords, isEmployee, canManage, currentUser?.id]);

  // Đồng bộ với initialSelectedUserId khi component cha truyền vào hoặc thay đổi
  useEffect(() => {
    if (!canManage || isEmployee) return;
    if (initialSelectedUserId && availableStaff.some((s) => s.userId === initialSelectedUserId)) {
      if (selectedStaffId !== initialSelectedUserId) {
        setSelectedStaffId(initialSelectedUserId);
      }
    }
  }, [initialSelectedUserId, availableStaff, canManage, isEmployee, selectedStaffId]);

  // Đồng bộ lựa chọn nhân sự ban đầu khi danh sách tải xong
  useEffect(() => {
    if (!canManage || isEmployee) return;
    if (availableStaff.length === 0) return;

    const isValid = availableStaff.some((s) => s.userId === selectedStaffId);
    if (!isValid) {
      const preferred =
        (initialSelectedUserId && availableStaff.find((s) => s.userId === initialSelectedUserId)) ||
        availableStaff[0];
      if (preferred) {
        setSelectedStaffId(preferred.userId);
      }
    }
  }, [availableStaff, selectedStaffId, initialSelectedUserId, canManage, isEmployee]);

  // Nếu không có nhân sự thực tế nào và là Admin/Manager thì tự động gợi ý chế độ Mẫu
  useEffect(() => {
    if (canManage && availableStaff.length === 0 && sourceMode === 'STAFF') {
      setSourceMode('TEMPLATE');
    }
  }, [canManage, availableStaff.length, sourceMode]);

  // Bản đồ tra cứu KPI thực tế nhanh theo userId, id, userEmail
  const kpiByUserId = useMemo(() => {
    const map = new Map<string, KpiEmployeeRecord>();
    for (const item of kpiList) {
      if (item.userId) map.set(item.userId, item);
      if (item.id) map.set(item.id, item);
      if (item.userEmail) map.set(item.userEmail.toLowerCase(), item);
    }
    return map;
  }, [kpiList]);

  const getKpiForStaff = (rec: EnterprisePayrollRecord) => {
    return (
      kpiByUserId.get(rec.userId) ||
      kpiByUserId.get(rec.id) ||
      (rec.userEmail ? kpiByUserId.get(rec.userEmail.toLowerCase()) : undefined) ||
      null
    );
  };

  // Hồ sơ 3P đang dùng để mô phỏng
  const activeProfile: Derived3PProfile = useMemo(() => {
    if (isEmployee || !canManage) {
      const myPayroll =
        availableStaff.find((r) => r.userId === currentUser?.id || r.userEmail === currentUser?.email) ||
        availableStaff[0] ||
        null;
      const myKpi =
        (currentUser?.id ? kpiByUserId.get(currentUser.id) : undefined) ||
        (currentUser?.email ? kpiByUserId.get(currentUser.email.toLowerCase()) : undefined) ||
        kpiList.find((k) => k.userId === currentUser?.id || k.userEmail === currentUser?.email) ||
        null;

      if (myPayroll) {
        return derive3PFromRecord(myPayroll, myKpi);
      }

      // Fallback an toàn cho tài khoản EMPLOYEE khi chưa có dữ liệu bảng lương kỳ này
      const fallbackKpi = Math.max(0, Math.min(100, Number(myKpi?.totalScore ?? 80)));
      const fallbackP1 = 15_000_000;
      const fallbackP2 = 4_000_000;
      const fallbackP3Base = 12_000_000;
      const fallbackP3Current = Math.round(fallbackP3Base * (fallbackKpi / 100));
      return {
        displayName: currentUser?.name || 'Nhân sự của bạn',
        subtitle: `${currentUser?.departmentName || 'Tài khoản cá nhân'}${
          currentUser?.email ? ` • ${currentUser.email}` : ''
        }`,
        avatar: currentUser?.avatar,
        roleLabel: 'Nhân viên (Tự mô phỏng)',
        seniorityLabel: 'Mức chuẩn vị trí',
        p1: fallbackP1,
        p2: fallbackP2,
        baseMaxP3: fallbackP3Base,
        p3BaseExact: fallbackP3Base,
        p3BaseDisplay: fallbackP3Base,
        p3Current: fallbackP3Current,
        currentSalary: fallbackP1 + fallbackP2 + fallbackP3Current,
        actualKpiRaw: fallbackKpi,
        actualKpiRounded: fallbackKpi,
        isRealRecord: false,
      };
    }

    // ADMIN / MANAGER mode
    if (sourceMode === 'STAFF') {
      const staff =
        availableStaff.find((r) => r.userId === selectedStaffId) || availableStaff[0] || null;
      if (staff) {
        return derive3PFromRecord(staff, getKpiForStaff(staff));
      }
    }

    const tpl = SAMPLE_TEMPLATES.find((t) => t.id === selectedTemplateId) || SAMPLE_TEMPLATES[1];
    if (tpl.id === 'TPL_CUSTOM') {
      const safeP1 = Math.max(0, Math.round(customP1 || 0));
      const safeP2 = Math.max(0, Math.round(customP2 || 0));
      const safeP3Base = Math.max(0, Math.round(customP3Base || 0));
      const safeActualKpi = Math.max(0, Math.min(100, Number(customActualKpi || 0)));
      const p3Cur = Math.round(safeP3Base * (safeActualKpi / 100));
      return {
        displayName: tpl.name,
        subtitle: tpl.description,
        roleLabel: tpl.roleLabel,
        seniorityLabel: tpl.seniorityLabel,
        p1: safeP1,
        p2: safeP2,
        baseMaxP3: safeP3Base,
        p3BaseExact: safeP3Base,
        p3BaseDisplay: safeP3Base,
        p3Current: p3Cur,
        currentSalary: safeP1 + safeP2 + p3Cur,
        actualKpiRaw: safeActualKpi,
        actualKpiRounded: safeActualKpi,
        isRealRecord: false,
      };
    }

    const p3Cur = Math.round(tpl.p3Base * (tpl.actualKpi / 100));
    return {
      displayName: tpl.name,
      subtitle: tpl.description,
      roleLabel: tpl.roleLabel,
      seniorityLabel: tpl.seniorityLabel,
      p1: tpl.p1,
      p2: tpl.p2,
      baseMaxP3: tpl.p3Base,
      p3BaseExact: tpl.p3Base,
      p3BaseDisplay: tpl.p3Base,
      p3Current: p3Cur,
      currentSalary: tpl.p1 + tpl.p2 + p3Cur,
      actualKpiRaw: tpl.actualKpi,
      actualKpiRounded: tpl.actualKpi,
      isRealRecord: false,
    };
  }, [
    isEmployee,
    canManage,
    availableStaff,
    currentUser,
    kpiByUserId,
    sourceMode,
    selectedStaffId,
    selectedTemplateId,
    customP1,
    customP2,
    customP3Base,
    customActualKpi,
  ]);

  // HẠNG MỤC 1: Tự động đồng bộ điểm KPI khi chọn nhân viên (Không cần bấm đặt lại)
  const currentEntityKey = useMemo(() => {
    if (isEmployee || !canManage) {
      return `EMP_${currentUser?.id || 'self'}`;
    }
    return sourceMode === 'STAFF' ? `STAFF_${selectedStaffId}` : `TPL_${selectedTemplateId}`;
  }, [isEmployee, canManage, currentUser?.id, sourceMode, selectedStaffId, selectedTemplateId]);

  const prevEntityKeyRef = useRef<string>('');
  const hasUserInteractedRef = useRef<boolean>(false);

  useEffect(() => {
    const isNewEntity = prevEntityKeyRef.current !== currentEntityKey;
    if (isNewEntity) {
      prevEntityKeyRef.current = currentEntityKey;
      hasUserInteractedRef.current = false;
      setSimulatedScore(activeProfile.actualKpiRaw);
    } else if (!hasUserInteractedRef.current && activeProfile.actualKpiRaw !== simulatedScore) {
      setSimulatedScore(activeProfile.actualKpiRaw);
    }
  }, [currentEntityKey, activeProfile.actualKpiRaw, simulatedScore]);

  // HẠNG MỤC 3: CHUẨN HÓA CÔNG THỨC TÍNH LƯƠNG P3 & XẾP LOẠI
  // Lấy currentScore, p1, p2, currentP3, currentTotal = p1 + p2 + currentP3
  // baseMaxP3 = currentScore > 0 ? currentP3 / (currentScore / 100) : currentP3
  // projectedP3 = Math.round(baseMaxP3 * (simulatedScore / 100))
  // projectedTotal = p1 + p2 + projectedP3
  // diffAmount = projectedTotal - currentTotal, diffPercent
  const simulationResult = useMemo(() => {
    const currentScore = activeProfile.actualKpiRaw;
    const p1 = activeProfile.p1;
    const p2 = activeProfile.p2;
    const currentP3 = activeProfile.p3Current;
    const currentTotal = activeProfile.currentSalary; // = p1 + p2 + currentP3

    const baseMaxP3 = currentScore > 0 ? currentP3 / (currentScore / 100) : currentP3;

    const isAtActual = Math.abs(simulatedScore - currentScore) < 0.001;

    const projectedP3 = isAtActual
      ? currentP3
      : Math.round(baseMaxP3 * (simulatedScore / 100));

    const projectedTotal = isAtActual ? currentTotal : p1 + p2 + projectedP3;

    const diffAmount = isAtActual ? 0 : projectedTotal - currentTotal;
    const diffPercent =
      currentTotal > 0 && diffAmount !== 0
        ? Math.round((diffAmount / currentTotal) * 1000) / 10
        : 0;

    return {
      currentScore,
      p1,
      p2,
      currentP3,
      currentTotal,
      baseMaxP3,
      projectedP3,
      projectedTotal,
      diffAmount,
      diffPercent,
    };
  }, [activeProfile, simulatedScore]);

  // Dự phóng tác động quỹ lương toàn công ty / phòng ban (chỉ dùng cho ADMIN & MANAGER)
  const companyProjection = useMemo(() => {
    if (!canManage || isEmployee || availableStaff.length === 0) return null;

    let totalCurrent = 0;
    let totalProjected = 0;

    for (const rec of availableStaff) {
      const profile = derive3PFromRecord(rec, getKpiForStaff(rec));
      const isExact =
        profile.actualKpiRaw > 0 && Math.abs(simulatedScore - profile.actualKpiRaw) < 0.001;
      const baseMax =
        profile.actualKpiRaw > 0 ? profile.p3Current / (profile.actualKpiRaw / 100) : profile.p3Current;
      const p3Sim = isExact
        ? profile.p3Current
        : Math.round(baseMax * (simulatedScore / 100));
      totalCurrent += profile.currentSalary;
      totalProjected += profile.p1 + profile.p2 + p3Sim;
    }

    const delta = totalProjected - totalCurrent;
    const deltaPercent =
      totalCurrent > 0 && delta !== 0
        ? Math.round((delta / totalCurrent) * 1000) / 10
        : 0;

    return {
      staffCount: availableStaff.length,
      currentTotal: totalCurrent,
      projectedTotal: totalProjected,
      delta,
      deltaPercent,
    };
  }, [canManage, isEmployee, availableStaff, simulatedScore]);

  const rankInfo = getWhatIfRankConfig(simulatedScore);
  const actualRankInfo = getWhatIfRankConfig(activeProfile.actualKpiRaw);

  const handleResetToActualKpi = () => {
    hasUserInteractedRef.current = false;
    setSimulatedScore(activeProfile.actualKpiRaw);
  };

  return (
    <div className="print:hidden rounded-3xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-br from-white via-indigo-50/35 to-purple-50/40 dark:from-slate-900 dark:via-indigo-950/25 dark:to-slate-900 shadow-sm p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-indigo-100 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
              🎯 Công Cụ Mô Phỏng Lương 3P Theo Mục Tiêu KPI (What-If Analysis)
            </h3>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5" />
              Chế độ giả lập • Bảo toàn dữ liệu thật
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isEmployee
              ? `Tự động nạp cơ cấu lương P1, P2 & P3 của bạn trong kỳ ${activePeriod} để ước lượng thu nhập theo mục tiêu điểm KPI.`
              : `Kéo thanh điểm KPI giả định (0–100) để mô phỏng thu nhập 3P cho từng nhân sự hoặc theo mẫu chuẩn toàn công ty kỳ ${activePeriod}.`}
          </p>
        </div>

        {/* Reset to Actual KPI Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleResetToActualKpi}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 shadow-xs transition active:scale-95 cursor-pointer"
            title={`Đưa thanh kéo về điểm KPI thực tế (${simulationResult.currentScore} điểm)`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Đặt lại mặc định</span>
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-200">
              {simulationResult.currentScore}đ
            </span>
          </button>
        </div>
      </div>

      {/* RBAC Source Controls (Admin & Manager vs Employee) */}
      {canManage && !isEmployee ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Source Mode Switcher & Selector */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setSourceMode('STAFF')}
                  disabled={availableStaff.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    sourceMode === 'STAFF'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Nhân sự thực tế ({availableStaff.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('TEMPLATE')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    sourceMode === 'TEMPLATE'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Sử dụng mẫu 3P</span>
                </button>
              </div>
            </div>

            {sourceMode === 'STAFF' ? (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  Chọn nhân sự để mô phỏng thu nhập What-If:
                </label>
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  className="w-full text-xs rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  {availableStaff.map((staff) => {
                    const kpiVal = kpiByUserId.get(staff.userId)?.totalScore ?? staff.kpiScore ?? 80;
                    return (
                      <option key={staff.userId} value={staff.userId}>
                        {staff.userName} — {staff.departmentName} — KPI hiện tại: {kpiVal}đ (Lương:{' '}
                        {staff.totalSalary.toLocaleString('vi-VN')} đ)
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        selectedTemplateId === tpl.id
                          ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-purple-400'
                      }`}
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>

                {selectedTemplateId === 'TPL_CUSTOM' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-2xl bg-white/80 dark:bg-slate-800/70 border border-purple-200 dark:border-purple-800/60 text-xs">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block">
                        P1 Chức danh (đ)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={500000}
                        value={customP1}
                        onChange={(e) => setCustomP1(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full mt-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block">
                        P2 Năng lực (đ)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={500000}
                        value={customP2}
                        onChange={(e) => setCustomP2(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full mt-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block">
                        P3 Gốc 100% (đ)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={500000}
                        value={customP3Base}
                        onChange={(e) => setCustomP3Base(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full mt-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block">
                        KPI Hiện Tại (đ)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={customActualKpi}
                        onChange={(e) =>
                          setCustomActualKpi(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                        }
                        className="w-full mt-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Active Profile Summary Pill */}
          <div className="lg:col-span-5 p-3.5 rounded-2xl bg-white/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white flex items-center justify-center font-black text-sm shrink-0 overflow-hidden shadow-xs">
                {activeProfile.avatar ? (
                  <img
                    src={activeProfile.avatar}
                    alt={activeProfile.displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  activeProfile.displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {activeProfile.displayName}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    {activeProfile.roleLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {activeProfile.subtitle}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                KPI thực tế
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border ${actualRankInfo.badgeClass}`}
              >
                {activeProfile.actualKpiRaw}đ • {actualRankInfo.code}
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* EMPLOYEE: Tự động nạp thông tin chính tài khoản đang đăng nhập */
        <div className="p-3.5 rounded-2xl bg-white/90 dark:bg-slate-800/80 border border-indigo-200/80 dark:border-indigo-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white flex items-center justify-center font-black text-sm shrink-0 overflow-hidden shadow-xs">
              {activeProfile.avatar ? (
                <img
                  src={activeProfile.avatar}
                  alt={activeProfile.displayName}
                  className="h-full w-full object-cover"
                />
              ) : (
                activeProfile.displayName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {activeProfile.displayName}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {activeProfile.seniorityLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {activeProfile.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-left sm:text-right">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                KPI Thực Tế Kỳ {activePeriod}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black border ${actualRankInfo.badgeClass}`}
              >
                {activeProfile.actualKpiRaw} điểm • Hạng {actualRankInfo.code}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Range Slider Block */}
      <div className="p-5 rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white shadow-sm">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Điểm KPI Giả Định (Mục tiêu phấn đấu)
              </span>
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`text-2xl sm:text-3xl font-black font-mono tabular-nums transition-colors duration-200 ${rankInfo.accentTextClass}`}
                >
                  {simulatedScore}
                </span>
                <span className="text-xs font-bold text-slate-400">/ 100 điểm</span>
                {Math.abs(simulatedScore - simulationResult.currentScore) < 0.001 && (
                  <span className="ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    Mức thực tế
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Automatic Rank Badge */}
          <motion.div
            key={rankInfo.code}
            initial={{ scale: 0.92, opacity: 0.7 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.18 }}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-black border shadow-sm self-start sm:self-center ${rankInfo.badgeClass}`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>{rankInfo.badgeText}</span>
          </motion.div>
        </div>

        {/* HẠNG MỤC 2: Modern Rounded Gradient Range Slider (Tỷ lệ vật lý 0 - 100) */}
        <div className="relative pt-3 pb-2">
          <div className="relative h-4 w-full rounded-full bg-slate-200/90 dark:bg-slate-800 shadow-inner overflow-visible flex items-center">
            {/* Thanh màu xanh tiến độ (progress fill) phía sau nút kéo có chiều rộng chính xác bằng style={{ width: `${simulatedScore}%` }} */}
            <div
              className={`h-full rounded-full bg-gradient-to-r ${rankInfo.gradientBarClass} transition-[width] duration-75 ease-out shadow-sm`}
              style={{ width: `${simulatedScore}%` }}
            />

            {/* Vạch đánh dấu KPI thực tế (currentScore) trên thanh trượt định vị bằng phần trăm chính xác: style={{ left: `${currentScore}%` }} */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-6 rounded-full bg-slate-800 dark:bg-white pointer-events-none z-10 ring-2 ring-white dark:ring-slate-900 shadow-md flex items-center justify-center"
              style={{ left: `${simulationResult.currentScore}%` }}
              title={`Điểm KPI thực tế: ${simulationResult.currentScore}đ`}
            >
              <div className="w-1 h-3 rounded-full bg-indigo-500" />
            </div>

            {/* Nút kéo trực quan (thumb) */}
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-white dark:bg-slate-950 border-[3px] shadow-lg pointer-events-none z-10 transition-transform duration-75 ${rankInfo.thumbRingClass}`}
              style={{ left: `${simulatedScore}%` }}
            >
              <div className="w-1.5 h-1.5 rounded-full bg-current mx-auto mt-[6px] opacity-70" />
            </div>

            {/* Cấu hình thanh kéo: <input type="range" min={0} max={100} step={0.1} value={simulatedScore} ... /> */}
            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={simulatedScore}
              onChange={(e) => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(parseFloat(Number(e.target.value).toFixed(1)));
              }}
              aria-label="Thanh trượt điểm KPI giả định từ 0 đến 100"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
            />
          </div>

          {/* Thanh chứa các mốc nhãn bên dưới định vị bằng absolute theo đúng tỷ lệ phần trăm */}
          <div className="relative w-full h-7 mt-2 select-none">
            {/* Mốc 0đ: style={{ left: '0%' }} (căn trái translate-x-0) */}
            <div
              style={{ left: '0%' }}
              className="absolute top-0 translate-x-0 flex flex-col items-start cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(0);
              }}
            >
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 group-hover:text-indigo-600 transition">
                0đ
              </span>
            </div>

            {/* Mốc 40đ (Hạng D): style={{ left: '40%' }} (-translate-x-1/2) */}
            <div
              style={{ left: '40%' }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(40);
              }}
            >
              <span className="text-[11px] font-bold text-rose-500 group-hover:text-rose-600 transition whitespace-nowrap">
                40đ <span className="hidden sm:inline">(Hạng D)</span>
              </span>
            </div>

            {/* Mốc 50đ (Hạng C): style={{ left: '50%' }} (-translate-x-1/2) */}
            <div
              style={{ left: '50%' }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(50);
              }}
            >
              <span className="text-[11px] font-bold text-amber-500 group-hover:text-amber-600 transition whitespace-nowrap">
                50đ <span className="hidden sm:inline">(Hạng C)</span>
              </span>
            </div>

            {/* Mốc 70đ (Hạng B): style={{ left: '70%' }} (-translate-x-1/2) */}
            <div
              style={{ left: '70%' }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(70);
              }}
            >
              <span className="text-[11px] font-bold text-blue-500 group-hover:text-blue-600 transition whitespace-nowrap">
                70đ <span className="hidden sm:inline">(Hạng B)</span>
              </span>
            </div>

            {/* Mốc 80đ (Hạng A): style={{ left: '80%' }} (-translate-x-1/2) */}
            <div
              style={{ left: '80%' }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(80);
              }}
            >
              <span className="text-[11px] font-bold text-emerald-500 group-hover:text-emerald-600 transition whitespace-nowrap">
                80đ <span className="hidden sm:inline">(Hạng A)</span>
              </span>
            </div>

            {/* Mốc 90đ (Hạng S): style={{ left: '90%' }} (-translate-x-1/2) */}
            <div
              style={{ left: '90%' }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(90);
              }}
            >
              <span className="text-[11px] font-bold text-purple-500 group-hover:text-purple-600 transition whitespace-nowrap">
                90đ <span className="hidden sm:inline">(Hạng S)</span>
              </span>
            </div>

            {/* Mốc 100đ: style={{ left: '100%' }} (-translate-x-full) */}
            <div
              style={{ left: '100%' }}
              className="absolute top-0 -translate-x-full flex flex-col items-end cursor-pointer group"
              onClick={() => {
                hasUserInteractedRef.current = true;
                setSimulatedScore(100);
              }}
            >
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 group-hover:text-indigo-600 transition">
                100đ
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live 3P Salary Breakdown Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* P1: Lương chức danh (Cố định) */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                P1 • POSITION
              </span>
              <Briefcase className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200 mt-2">
              P1 (Lương chức danh)
            </p>
            <p className="text-xl font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1">
              <AnimatedVnd value={simulationResult.p1} />
            </p>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
            Giữ nguyên theo mức chuẩn vị trí ({activeProfile.roleLabel})
          </p>
        </div>

        {/* P2: Lương năng lực / thâm niên (Cố định) */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300">
                P2 • PERSON
              </span>
              <Target className="w-4 h-4 text-cyan-500 shrink-0" />
            </div>
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200 mt-2">
              P2 (Lương năng lực/thâm niên)
            </p>
            <p className="text-xl font-black text-cyan-600 dark:text-cyan-400 font-mono mt-1">
              <AnimatedVnd value={simulationResult.p2} />
            </p>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
            Giữ nguyên theo bậc ({activeProfile.seniorityLabel})
          </p>
        </div>

        {/* P3: Lương hiệu suất (Biến thiên trực tiếp theo KPI giả định) */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border-2 border-purple-200 dark:border-purple-800/70 shadow-xs space-y-2 flex flex-col justify-between relative overflow-hidden">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-600 text-white">
                P3 • PERFORMANCE ({simulatedScore}%)
              </span>
              <Zap className="w-4 h-4 text-purple-500 shrink-0" />
            </div>
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200 mt-2">
              P3 (Lương hiệu suất dự kiến)
            </p>
            <p className={`text-xl font-black font-mono mt-1 ${rankInfo.accentTextClass}`}>
              <AnimatedVnd value={simulationResult.projectedP3} />
            </p>
            <div className="mt-2 w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${rankInfo.gradientBarClass} transition-all duration-150`}
                style={{ width: `${simulatedScore}%` }}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 font-mono">
            {Math.round(simulationResult.baseMaxP3).toLocaleString('vi-VN')} đ × ({simulatedScore}/100)
          </p>
        </div>

        {/* Tổng thu nhập thực tế dự kiến & So sánh +/- */}
        <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-white shadow-lg border border-indigo-700/40 space-y-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400/20 text-amber-300 border border-amber-400/30">
                TỔNG THU NHẬP DỰ KIẾN
              </span>
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
            </div>
            <p className="text-2xl font-black text-amber-300 font-mono tracking-tight mt-2">
              <AnimatedVnd value={simulationResult.projectedTotal} />
            </p>
            <p className="text-[11px] text-indigo-200/80 mt-0.5">
              = P1 + P2 + P3 dự kiến
            </p>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>Mức lương hiện tại:</span>
              <span className="font-mono font-bold">
                {simulationResult.currentTotal.toLocaleString('vi-VN')} đ
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 text-xs font-black">
              <span className="text-[11px] text-slate-300 font-normal">Chênh lệch:</span>
              {simulationResult.diffAmount > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-mono">
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                  +<AnimatedVnd value={simulationResult.diffAmount} suffix=" đ" /> (+
                  {simulationResult.diffPercent.toFixed(1)}%)
                </span>
              ) : simulationResult.diffAmount < 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-400/30 font-mono">
                  <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                  -<AnimatedVnd value={Math.abs(simulationResult.diffAmount)} suffix=" đ" /> (
                  {simulationResult.diffPercent.toFixed(1)}%)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/10 text-indigo-200 border border-white/20 font-mono">
                  <Minus className="w-3.5 h-3.5 shrink-0" />
                  0 đ (0.0%)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Company/Department-wide KPI Impact Preview (chỉ hiển thị cho ADMIN & MANAGER) */}
      {companyProjection && (
        <div className="p-4 rounded-2xl bg-slate-900/5 dark:bg-white/5 border border-slate-200/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-extrabold text-slate-800 dark:text-slate-200">
                Ước lượng tác động quỹ lương {companyProjection.staffCount} nhân sự nếu đồng loạt đạt{' '}
                <strong className={rankInfo.accentTextClass}>{simulatedScore} điểm ({rankInfo.badgeText})</strong>:
              </span>
              <span className="mt-0.5 sm:mt-0 sm:ml-1.5 text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                <Info className="w-3 h-3 shrink-0" />
                <span>Chỉ mô phỏng trên trình duyệt, không ghi dữ liệu.</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
            <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">Quỹ hiện tại</span>
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                {companyProjection.currentTotal.toLocaleString('vi-VN')} đ
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800">
              <span className="text-[10px] text-indigo-500 block uppercase font-bold">
                Quỹ dự kiến ({simulatedScore}đ)
              </span>
              <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                <AnimatedVnd value={companyProjection.projectedTotal} />
              </span>
            </div>
            <div
              className={`px-3 py-1.5 rounded-xl border font-mono font-black ${
                companyProjection.delta > 0
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : companyProjection.delta < 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              <span className="text-[10px] block uppercase font-sans font-bold opacity-80">
                Biến động quỹ lương
              </span>
              {companyProjection.delta > 0 ? '+' : companyProjection.delta < 0 ? '-' : ''}
              <AnimatedVnd value={Math.abs(companyProjection.delta)} /> ({companyProjection.delta > 0 ? '+' : ''}
              {companyProjection.deltaPercent}%)
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WhatIfSalarySimulator;
