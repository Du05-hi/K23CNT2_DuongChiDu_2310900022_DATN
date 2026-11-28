/**
 * Dịch vụ tính toán Burndown Chart và Earned Value Management (EVM).
 * Các hàm đều là HÀM THUẦN (không gọi DB bên trong).
 *
 * Quy ước đơn giá giờ (Hourly Rate):
 * - Lấy từ SystemSetting (key: 'EVM_HOURLY_RATE' hoặc 'HOURLY_RATE') ở tầng controller.
 * - Nếu chưa cấu hình trong SystemSetting, mặc định là 100000 (100.000 VNĐ/giờ).
 */

export const DEFAULT_EVM_HOURLY_RATE = 100000;

export interface EvmTaskInput {
  id: string;
  title: string;
  status: string;
  estimatedHours?: number | null;
  actualHours?: number | null;
  isParent?: boolean;
  completedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export interface EvmWorkLogInput {
  hours: number;
  loggedAt?: Date | string | null;
}

export interface BurndownPoint {
  date: string; // YYYY-MM-DD
  label: string; // DD/MM
  idealRemaining: number;
  actualRemaining: number | null;
  predictedRemaining: number | null;
}

export interface BurndownResult {
  hasEnoughData: boolean;
  message?: string;
  startDate: string;
  endDate: string;
  totalEstimatedHours: number;
  currentRemainingHours: number;
  burnRate7Days: number;
  predictedEndDate: string | null;
  series: BurndownPoint[];
}

export interface EvmResult {
  hasEnoughData: boolean;
  message?: string;
  hourlyRate: number;
  plannedPercent: number;
  BAC: number;
  PV: number;
  EV: number;
  AC: number;
  SPI: number | null;
  CPI: number | null;
  EAC: number | null;
  VAC: number | null;
  nullReasons: {
    SPI?: string;
    CPI?: string;
    EAC?: string;
    VAC?: string;
  };
  interpretations: string[];
  statusSummary: 'ON_TRACK' | 'WARNING' | 'CRITICAL' | 'INSUFFICIENT_DATA';
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidDate(value?: Date | string | null): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfUtcDayMs(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function formatDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortLabel(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day}/${m}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Hàm thuần tính biểu đồ Burndown: đường lý tưởng, đường thực tế, và dự đoán hoàn thành theo tốc độ đốt 7 ngày gần nhất.
 */
export function computeBurndown(
  tasks: EvmTaskInput[],
  startDateInput?: Date | string | null,
  endDateInput?: Date | string | null,
  todayInput?: Date | string | null
): BurndownResult {
  const today = toValidDate(todayInput) ?? new Date();
  const todayMs = startOfUtcDayMs(today);

  const leafTasks = tasks.filter((t) => !t.isParent);
  const totalEstimatedHours = round2(
    leafTasks.reduce((sum, t) => sum + Math.max(0, t.estimatedHours ?? 0), 0)
  );

  const parsedStart = toValidDate(startDateInput);
  const parsedEnd = toValidDate(endDateInput);

  if (!parsedStart || !parsedEnd || totalEstimatedHours <= 0) {
    return {
      hasEnoughData: false,
      message: !parsedStart || !parsedEnd
        ? 'Dự án chưa thiết lập đầy đủ ngày bắt đầu và ngày kết thúc để vẽ Burndown.'
        : 'Các công việc trong dự án chưa có giờ ước lượng (estimatedHours) để tính Burndown.',
      startDate: (parsedStart ?? today).toISOString(),
      endDate: (parsedEnd ?? today).toISOString(),
      totalEstimatedHours,
      currentRemainingHours: totalEstimatedHours,
      burnRate7Days: 0,
      predictedEndDate: null,
      series: [],
    };
  }

  const startMs = startOfUtcDayMs(parsedStart);
  let endMs = startOfUtcDayMs(parsedEnd);
  if (endMs <= startMs) {
    endMs = startMs + 7 * MS_PER_DAY;
  }

  const totalDays = Math.min(365, Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY)));

  // Chuẩn bị mốc hoàn thành của từng task DONE
  const doneEvents = leafTasks
    .filter((t) => t.status === 'DONE' && (t.estimatedHours ?? 0) > 0)
    .map((t) => {
      const doneDate = toValidDate(t.completedAt) ?? toValidDate(t.updatedAt) ?? today;
      return {
        hours: Math.max(0, t.estimatedHours ?? 0),
        dayMs: startOfUtcDayMs(doneDate),
      };
    });

  const remainingAtDay = (dayMs: number): number => {
    const burned = doneEvents
      .filter((e) => e.dayMs <= dayMs)
      .reduce((sum, e) => sum + e.hours, 0);
    return round2(Math.max(0, totalEstimatedHours - burned));
  };

  // Tốc độ đốt 7 ngày gần nhất
  const sevenDaysAgoMs = todayMs - 7 * MS_PER_DAY;
  const remainingToday = remainingAtDay(todayMs);
  const remaining7DaysAgo = remainingAtDay(sevenDaysAgoMs);
  const burned7Days = Math.max(0, remaining7DaysAgo - remainingToday);
  const burnRate7Days = round2(burned7Days / 7);

  let predictedEndDate: string | null = null;
  if (remainingToday <= 0) {
    predictedEndDate = new Date(todayMs).toISOString();
  } else if (burnRate7Days > 0) {
    const daysNeeded = Math.ceil(remainingToday / burnRate7Days);
    predictedEndDate = new Date(todayMs + Math.min(daysNeeded, 730) * MS_PER_DAY).toISOString();
  }

  const series: BurndownPoint[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const dayMs = startMs + i * MS_PER_DAY;
    const idealRemaining = round2(totalEstimatedHours * (1 - i / totalDays));
    const actualRemaining = dayMs <= todayMs ? remainingAtDay(dayMs) : null;

    let predictedRemaining: number | null = null;
    if (dayMs >= todayMs && burnRate7Days > 0 && remainingToday > 0) {
      const daysAhead = (dayMs - todayMs) / MS_PER_DAY;
      predictedRemaining = round2(Math.max(0, remainingToday - burnRate7Days * daysAhead));
    } else if (dayMs === todayMs && remainingToday === 0) {
      predictedRemaining = 0;
    }

    series.push({
      date: formatDateKey(dayMs),
      label: formatShortLabel(dayMs),
      idealRemaining,
      actualRemaining,
      predictedRemaining,
    });
  }

  return {
    hasEnoughData: true,
    startDate: new Date(startMs).toISOString(),
    endDate: new Date(endMs).toISOString(),
    totalEstimatedHours,
    currentRemainingHours: remainingToday,
    burnRate7Days,
    predictedEndDate,
    series,
  };
}

/**
 * Hàm thuần tính các chỉ số EVM (BAC, PV, EV, AC, SPI, CPI, EAC, VAC) và diễn giải bằng quy tắc.
 */
export function computeEvm(
  tasks: EvmTaskInput[],
  workLogs: EvmWorkLogInput[],
  startDateInput?: Date | string | null,
  endDateInput?: Date | string | null,
  todayInput?: Date | string | null,
  hourlyRate: number = DEFAULT_EVM_HOURLY_RATE
): EvmResult {
  const safeRate = Number.isFinite(hourlyRate) && hourlyRate > 0 ? hourlyRate : DEFAULT_EVM_HOURLY_RATE;
  const today = toValidDate(todayInput) ?? new Date();
  const todayMs = startOfUtcDayMs(today);

  const leafTasks = tasks.filter((t) => !t.isParent);
  const totalEstimatedHours = leafTasks.reduce((sum, t) => sum + Math.max(0, t.estimatedHours ?? 0), 0);
  const doneEstimatedHours = leafTasks
    .filter((t) => t.status === 'DONE')
    .reduce((sum, t) => sum + Math.max(0, t.estimatedHours ?? 0), 0);
  const totalWorkLogHours = workLogs.reduce((sum, w) => sum + Math.max(0, w.hours ?? 0), 0);

  const BAC = Math.round(totalEstimatedHours * safeRate);
  const EV = Math.round(doneEstimatedHours * safeRate);
  const AC = Math.round(totalWorkLogHours * safeRate);

  const parsedStart = toValidDate(startDateInput);
  const parsedEnd = toValidDate(endDateInput);

  let plannedPercent = 0;
  if (parsedStart && parsedEnd) {
    const startMs = startOfUtcDayMs(parsedStart);
    const endMs = startOfUtcDayMs(parsedEnd);
    if (endMs <= startMs) {
      plannedPercent = todayMs >= startMs ? 1 : 0;
    } else {
      plannedPercent = Math.max(0, Math.min(1, (todayMs - startMs) / (endMs - startMs)));
    }
  }

  const PV = Math.round(BAC * plannedPercent);

  const nullReasons: EvmResult['nullReasons'] = {};
  let SPI: number | null = null;
  if (PV > 0) {
    SPI = round2(EV / PV);
  } else {
    nullReasons.SPI = 'PV = 0 (dự án chưa đến ngày bắt đầu hoặc chưa có giờ ước lượng) nên chưa tính được SPI.';
  }

  let CPI: number | null = null;
  if (AC > 0) {
    CPI = round2(EV / AC);
  } else {
    nullReasons.CPI = 'AC = 0 (chưa có WorkLog giờ làm thực tế) nên chưa tính được CPI.';
  }

  let EAC: number | null = null;
  let VAC: number | null = null;
  if (CPI !== null && CPI > 0) {
    EAC = Math.round(BAC / CPI);
    VAC = Math.round(BAC - EAC);
  } else {
    nullReasons.EAC = 'Chưa có CPI hợp lệ để dự báo tổng chi phí khi hoàn thành (EAC).';
    nullReasons.VAC = 'Chưa có EAC để tính chênh lệch ngân sách dự kiến (VAC).';
  }

  const hasEnoughData = Boolean(parsedStart && parsedEnd && BAC > 0);
  const interpretations: string[] = [];

  if (!hasEnoughData) {
    return {
      hasEnoughData: false,
      message: !parsedStart || !parsedEnd
        ? 'Dự án chưa có đủ ngày bắt đầu / ngày kết thúc để tính chỉ số EVM.'
        : 'Dự án chưa có giờ ước lượng (estimatedHours) nên chưa thể tính ngân sách kế hoạch (BAC).',
      hourlyRate: safeRate,
      plannedPercent: round2(plannedPercent * 100),
      BAC,
      PV,
      EV,
      AC,
      SPI,
      CPI,
      EAC,
      VAC,
      nullReasons,
      interpretations: ['Chưa đủ dữ liệu kế hoạch để đánh giá EVM.'],
      statusSummary: 'INSUFFICIENT_DATA',
    };
  }

  if (SPI !== null) {
    if (SPI < 0.9) {
      interpretations.push(`Dự án đang chậm tiến độ (SPI = ${SPI} < 0.9). Cần rà soát đường găng và tăng tốc các task trễ.`);
    } else if (SPI < 1) {
      interpretations.push(`Tiến độ hơi chậm nhẹ so với kế hoạch (SPI = ${SPI}).`);
    } else {
      interpretations.push(`Tiến độ đang đạt hoặc vượt kế hoạch (SPI = ${SPI} >= 1.0).`);
    }
  } else if (nullReasons.SPI) {
    interpretations.push(nullReasons.SPI);
  }

  if (CPI !== null) {
    if (CPI < 0.9) {
      interpretations.push(`Dự án đang vượt chi phí (CPI = ${CPI} < 0.9). Chi phí thực tế cao hơn giá trị tạo ra.`);
    } else if (CPI < 1) {
      interpretations.push(`Chi phí đang tiệm cận ngưỡng ngân sách (CPI = ${CPI}).`);
    } else {
      interpretations.push(`Hiệu quả chi phí tốt, đang tiết kiệm ngân sách (CPI = ${CPI} >= 1.0).`);
    }
  } else if (nullReasons.CPI) {
    interpretations.push(nullReasons.CPI);
  }

  let statusSummary: EvmResult['statusSummary'] = 'ON_TRACK';
  if ((SPI !== null && SPI < 0.8) || (CPI !== null && CPI < 0.8)) {
    statusSummary = 'CRITICAL';
  } else if ((SPI !== null && SPI < 0.9) || (CPI !== null && CPI < 0.9)) {
    statusSummary = 'WARNING';
  }

  return {
    hasEnoughData: true,
    hourlyRate: safeRate,
    plannedPercent: round2(plannedPercent * 100),
    BAC,
    PV,
    EV,
    AC,
    SPI,
    CPI,
    EAC,
    VAC,
    nullReasons,
    interpretations,
    statusSummary,
  };
}
