import React, { useEffect, useMemo, useState } from 'react';
import api, { unwrap } from '@/services/apiClient';
import type { EnterprisePayrollRecord } from '@/services/kpiService';
import { Info, Sliders, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';

interface PayrollWhatIfPanelProps {
  records: EnterprisePayrollRecord[];
  isEmployee: boolean;
  currentUserId?: string;
}

const SENIORITY_OPTIONS: Array<{ value: string; label: string; factorLabel: string }> = [
  { value: 'JUNIOR', label: 'Junior', factorLabel: '+10%' },
  { value: 'MIDDLE', label: 'Middle', factorLabel: '+20%' },
  { value: 'SENIOR', label: 'Senior', factorLabel: '+40%' },
  { value: 'TECH_LEAD_DIRECTOR', label: 'Tech Lead / Director', factorLabel: '+60%' },
];

const KPI_RANK_OPTIONS: Array<{ value: 'S' | 'A' | 'B' | 'C' | 'D'; label: string; multLabel: string }> = [
  { value: 'S', label: 'Hạng S', multLabel: '×1.2' },
  { value: 'A', label: 'Hạng A', multLabel: '×1.1' },
  { value: 'B', label: 'Hạng B', multLabel: '×1.0' },
  { value: 'C', label: 'Hạng C', multLabel: '×0.9' },
  { value: 'D', label: 'Hạng D', multLabel: '×0.8' },
];

function formatVnd(val: number): string {
  return `${Math.round(val).toLocaleString('vi-VN')} đ`;
}

export const PayrollWhatIfPanel: React.FC<PayrollWhatIfPanelProps> = ({
  records,
  isEmployee,
  currentUserId,
}) => {
  const selectableRecords = useMemo(() => {
    if (!isEmployee) return records;
    return records.filter((r) => r.userId === currentUserId);
  }, [records, isEmployee, currentUserId]);

  const [selectedUserId, setSelectedUserId] = useState<string>('');

  useEffect(() => {
    if (selectableRecords.length > 0 && !selectableRecords.some((r) => r.userId === selectedUserId)) {
      setSelectedUserId(selectableRecords[0].userId);
    }
  }, [selectableRecords, selectedUserId]);

  const selectedRecord = useMemo(
    () => selectableRecords.find((r) => r.userId === selectedUserId) || selectableRecords[0] || null,
    [selectableRecords, selectedUserId]
  );

  const [managementHours, setManagementHours] = useState<number>(0);
  const [projectHours, setProjectHours] = useState<number>(200);
  const [rdHours, setRdHours] = useState<number>(500);
  const [seniorityLevel, setSeniorityLevel] = useState<string>('MIDDLE');
  const [kpiRank, setKpiRank] = useState<'S' | 'A' | 'B' | 'C' | 'D'>('B');
  const [standardHourRate, setStandardHourRate] = useState<number>(100000);
  const [projectHourRate, setProjectHourRate] = useState<number>(180000);
  const [projectScaleFactor, setProjectScaleFactor] = useState<number>(1.2);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [simResult, setSimResult] = useState<{
    p1Salary: number;
    p2Salary: number;
    p3Salary: number;
    performanceBonus: number;
    kpiMultiplier: number;
    kpiRank: string;
    totalWithP3Salary: number;
  } | null>(null);
  const [calculating, setCalculating] = useState(false);

  const selectedRecordUserId = selectedRecord?.userId;
  const selectedManagementHours = selectedRecord?.managementHours;
  const selectedProjectHours = selectedRecord?.projectHours;
  const selectedRdHours = selectedRecord?.rdHours;
  const selectedRdCappedHours = selectedRecord?.rdCappedHours;
  const selectedSeniorityLevel = selectedRecord?.seniorityLevel;
  const selectedStandardHourRate = selectedRecord?.standardHourRate;
  const selectedProjectHourRate = selectedRecord?.projectHourRate;
  const selectedProjectScaleFactor = selectedRecord?.projectScaleFactor;
  const selectedKpiRank = selectedRecord?.kpiRank;

  // Đồng bộ giá trị đầu vào thật khi đổi nhân viên
  useEffect(() => {
    if (!selectedRecordUserId) return;
    setManagementHours(Math.round(selectedManagementHours || 0));
    setProjectHours(Math.round(selectedProjectHours || 0));
    setRdHours(Math.round(selectedRdHours || selectedRdCappedHours || 0));
    setSeniorityLevel(selectedSeniorityLevel || 'MIDDLE');
    setStandardHourRate(selectedStandardHourRate || 100000);
    setProjectHourRate(selectedProjectHourRate || 180000);
    setProjectScaleFactor(selectedProjectScaleFactor || 1.2);
    const r = (selectedKpiRank || 'B').toUpperCase();
    setKpiRank((['S', 'A', 'B', 'C', 'D'].includes(r) ? r : 'B') as 'S' | 'A' | 'B' | 'C' | 'D');
  }, [
    selectedRecordUserId,
    selectedManagementHours,
    selectedProjectHours,
    selectedRdHours,
    selectedRdCappedHours,
    selectedSeniorityLevel,
    selectedStandardHourRate,
    selectedProjectHourRate,
    selectedProjectScaleFactor,
    selectedKpiRank,
  ]);

  // Debounce 300ms gọi API mô phỏng thật từ payrollEngine (KHÔNG lưu DB)
  useEffect(() => {
    if (!selectedRecord) return;
    const timer = setTimeout(async () => {
      setCalculating(true);
      setSimulationError(null);
      try {
        const res = await api.post<{
          success: boolean;
          data: {
            p1Salary: number;
            p2Salary: number;
            p3Salary: number;
            performanceBonus: number;
            kpiMultiplier: number;
            kpiRank: string;
            totalWithP3Salary: number;
          };
        }>('/kpi/payroll-what-if', {
          userId: selectedRecord.userId,
          managementHours,
          projectHours,
          rdHours,
          standardHourRate,
          projectHourRate,
          projectScaleFactor,
          seniorityLevel,
          kpiRank,
        });
        const simData = unwrap<{
          p1Salary: number;
          p2Salary: number;
          p3Salary: number;
          performanceBonus: number;
          kpiMultiplier: number;
          kpiRank: string;
          totalWithP3Salary: number;
        }>(res);
        if (simData && typeof simData.totalWithP3Salary === 'number') {
          setSimResult(simData);
        }
      } catch (err) {
        console.error('Lỗi mô phỏng lương 3P:', err);
        setSimulationError('Không thể tính mô phỏng. Vui lòng thử lại.');
      } finally {
        setCalculating(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [
    selectedRecord,
    managementHours,
    projectHours,
    rdHours,
    seniorityLevel,
    kpiRank,
    standardHourRate,
    projectHourRate,
    projectScaleFactor,
    retryCount,
  ]);

  if (!selectedRecord) {
    return null;
  }

  // Quy ước ánh xạ 3P thống nhất:
  // P1 = managementSalary, P2 = seniorityAllowance + rdSalary, P3 = projectSalary + performanceBonus
  const currentP1 = selectedRecord.managementSalary || 0;
  const currentP2 = (selectedRecord.seniorityAllowance || 0) + (selectedRecord.rdSalary || 0);
  const currentP3 = (selectedRecord.projectSalary || 0) + (selectedRecord.performanceBonus || 0);
  const currentTotal = selectedRecord.totalSalary || currentP1 + currentP2 + currentP3;

  const simP1 = simResult ? simResult.p1Salary : currentP1;
  const simP2 = simResult ? simResult.p2Salary : currentP2;
  const simP3 = simResult ? simResult.p3Salary : currentP3;
  const simPerfBonus = simResult ? simResult.performanceBonus : (selectedRecord.performanceBonus || 0);
  const simMultiplier = simResult ? simResult.kpiMultiplier : (selectedRecord.kpiMultiplier ?? 1);
  const simTotal = simResult ? simResult.totalWithP3Salary : currentTotal;
  const deltaTotal = simTotal - currentTotal;

  return (
    <div className="rounded-3xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-br from-white to-indigo-50/40 dark:from-slate-900 dark:to-indigo-950/20 p-6 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Mô phỏng Lương 3P</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              Mô phỏng • Không lưu DB
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Điều chỉnh giờ vận hành, giờ dự án, giờ R&D và mức thâm niên để mô phỏng thu nhập theo đúng payrollEngine.
          </p>
        </div>

        {!isEmployee && selectableRecords.length > 1 ? (
          <select
            value={selectedRecord.userId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
          >
            {selectableRecords.map((r) => (
              <option key={r.userId} value={r.userId}>
                {r.userName} ({r.departmentName})
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
            Nhân sự: {selectedRecord.userName}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 px-3.5 py-2.5 text-xs text-indigo-800 dark:text-indigo-300">
        <Info className="w-4 h-4 shrink-0" />
        <span>
          <strong>Thưởng/Phạt hiệu suất KPI tích hợp vào P3:</strong> Hệ số hạng S/A/B/C/D điều chỉnh trực tiếp lương dự án theo công thức{' '}
          <code className="font-mono">performanceBonus = round(projectSalary × (kpiMultiplier − 1))</code>.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cột trái: Các đầu vào thật của payrollEngine */}
        <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-4">
          {/* Giờ công vận hành / quản lý */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Giờ công Vận hành / Quản lý</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400">{managementHours} giờ</span>
            </div>
            <input
              type="range"
              min={0}
              max={800}
              step={10}
              value={managementHours}
              onChange={(e) => setManagementHours(Number(e.target.value))}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>

          {/* Giờ công dự án */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Giờ công Dự án</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400">{projectHours} giờ</span>
            </div>
            <input
              type="range"
              min={0}
              max={400}
              step={5}
              value={projectHours}
              onChange={(e) => setProjectHours(Number(e.target.value))}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>

          {/* Giờ công R&D */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Giờ công R&D / Sáng tạo (trần 500h)</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400">{rdHours} giờ</span>
            </div>
            <input
              type="range"
              min={0}
              max={600}
              step={10}
              value={rdHours}
              onChange={(e) => setRdHours(Number(e.target.value))}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>

          {/* Mức thâm niên */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Mức thâm niên {!selectedRecord.isManager ? '(chỉ cộng phụ cấp với Quản lý/Admin)' : ''}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {SENIORITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSeniorityLevel(opt.value)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                    seniorityLevel === opt.value
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label} ({opt.factorLabel})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Đơn giá chuẩn (VNĐ/giờ)</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={standardHourRate}
                  onChange={(event) => setStandardHourRate(Number(event.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Đơn giá dự án (VNĐ/giờ)</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={projectHourRate}
                  onChange={(event) => setProjectHourRate(Number(event.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
              {selectedRecord.isManager && (
                <label className="space-y-1 text-xs sm:col-span-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Hệ số quy mô (1,0–1,5)</span>
                  <input
                    type="number"
                    min={1}
                    max={1.5}
                    step={0.1}
                    value={projectScaleFactor}
                    onChange={(event) => setProjectScaleFactor(Number(event.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Thanh chọn Hạng KPI (S/A/B/C/D) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Hạng KPI (điều chỉnh P3)</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400">
                Hạng {kpiRank} (×{simMultiplier.toFixed(2)})
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {KPI_RANK_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setKpiRank(opt.value)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                    kpiRank === opt.value
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.value} ({opt.multLabel})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Cột phải: Kết quả Mô phỏng P1 / P2 / P3 & Tổng lương */}
        <div className="space-y-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-4">
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P1 (Vị trí / Vận hành)</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">{formatVnd(simP1)}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Hiện tại: {formatVnd(currentP1)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P2 (Thâm niên + R&amp;D)</p>
              <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mt-1">{formatVnd(simP2)}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Hiện tại: {formatVnd(currentP2)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P3 (Dự án &amp; KPI)</p>
              <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatVnd(simP3)}</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                KPI {kpiRank}: {simPerfBonus >= 0 ? '+' : ''}
                {formatVnd(simPerfBonus)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-4">
            <div>
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                <span>Tổng lương mô phỏng {calculating ? '(đang tính...)' : ''}</span>
              </p>
              <p className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{formatVnd(simTotal)}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Hiện tại: {formatVnd(currentTotal)}</p>
            </div>

            <div
              className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold ${
                deltaTotal >= 0
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
              }`}
            >
              {deltaTotal >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
              <span>
                {deltaTotal >= 0 ? '+' : ''}
                {formatVnd(deltaTotal)}
              </span>
            </div>
            {simulationError && (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                <span>{simulationError}</span>
                <button
                  type="button"
                  onClick={() => setRetryCount((count) => count + 1)}
                  className="shrink-0 rounded-lg border border-rose-300 px-2.5 py-1 font-bold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-900/50"
                >
                  Thử lại
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
