import React, { useEffect, useMemo, useState } from 'react';
import api from '@/services/apiClient';
import type { EnterprisePayrollRecord } from '@/services/kpiService';
import { Sliders, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';

interface PayrollWhatIfPanelProps {
  records: EnterprisePayrollRecord[];
  isEmployee: boolean;
  currentUserId?: string;
}

const KPI_RANKS: Array<{ rank: 'S' | 'A' | 'B' | 'C' | 'D'; minScore: number; defaultScore: number; p3Rate: number }> = [
  { rank: 'S', minScore: 90, defaultScore: 95, p3Rate: 0.15 },
  { rank: 'A', minScore: 80, defaultScore: 85, p3Rate: 0.10 },
  { rank: 'B', minScore: 70, defaultScore: 75, p3Rate: 0.05 },
  { rank: 'C', minScore: 55, defaultScore: 60, p3Rate: 0 },
  { rank: 'D', minScore: 0, defaultScore: 45, p3Rate: -0.05 },
];

function getRankByScore(score: number) {
  return KPI_RANKS.find((r) => score >= r.minScore) || KPI_RANKS[KPI_RANKS.length - 1];
}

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
    const own = records.filter((r) => r.userId === currentUserId);
    return own.length > 0 ? own : records.slice(0, 1);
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

  const [kpiScore, setKpiScore] = useState<number>(80);
  const [projectHours, setProjectHours] = useState<number>(200);
  const [rdHours, setRdHours] = useState<number>(500);
  const [simResult, setSimResult] = useState<{
    managementSalary: number;
    seniorityAllowance: number;
    projectSalary: number;
    rdSalary: number;
    totalSalary: number;
  } | null>(null);
  const [calculating, setCalculating] = useState(false);

  // Đồng bộ giá trị ban đầu khi đổi nhân viên
  useEffect(() => {
    if (!selectedRecord) return;
    const rankObj = KPI_RANKS.find((r) => r.rank === selectedRecord.kpiRank) || KPI_RANKS[1];
    setKpiScore(rankObj.defaultScore);
    setProjectHours(Math.round(selectedRecord.projectHours || 0));
    setRdHours(Math.round(selectedRecord.rdHours || selectedRecord.rdCappedHours || 0));
  }, [selectedRecord?.userId]);

  // Debounce 300ms gọi API mô phỏng (KHÔNG lưu DB)
  useEffect(() => {
    if (!selectedRecord) return;
    const timer = setTimeout(async () => {
      setCalculating(true);
      try {
        const res = await api.post<{
          success: boolean;
          data: {
            managementSalary: number;
            seniorityAllowance: number;
            projectSalary: number;
            rdSalary: number;
            totalSalary: number;
          };
        }>('/kpi/enterprise-payroll/calculate', {
          role: selectedRecord.role,
          managementHours: selectedRecord.managementHours,
          projectHours,
          rdHours,
          standardHourRate: selectedRecord.standardHourRate,
          projectHourRate: selectedRecord.projectHourRate,
          projectScaleFactor: selectedRecord.projectScaleFactor,
          seniorityLevel: selectedRecord.seniorityLevel,
        });
        if (res.data?.data) {
          setSimResult(res.data.data);
        }
      } catch {
        // Giữ kết quả trước đó nếu lỗi tạm thời
      } finally {
        setCalculating(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [selectedRecord, projectHours, rdHours]);

  if (!selectedRecord) {
    return null;
  }

  const currentRankInfo = KPI_RANKS.find((r) => r.rank === selectedRecord.kpiRank) || KPI_RANKS[2];
  const simRankInfo = getRankByScore(kpiScore);

  const currentP1 = (selectedRecord.managementSalary || 0) + (selectedRecord.seniorityAllowance || 0);
  const currentP2 = (selectedRecord.projectSalary || 0) + (selectedRecord.rdSalary || 0);
  const currentP3 = Math.round(currentP1 * currentRankInfo.p3Rate);
  const currentTotal = (selectedRecord.totalSalary || currentP1 + currentP2) + currentP3;

  const simP1 = simResult ? simResult.managementSalary + simResult.seniorityAllowance : currentP1;
  const simP2 = simResult ? simResult.projectSalary + simResult.rdSalary : currentP2;
  const simP3 = Math.round(simP1 * simRankInfo.p3Rate);
  const simTotal = (simResult ? simResult.totalSalary : currentP1 + currentP2) + simP3;
  const deltaTotal = simTotal - currentTotal;

  return (
    <div className="rounded-3xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-br from-white to-indigo-50/40 dark:from-slate-900 dark:to-indigo-950/20 p-6 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Mô phỏng What-if Lương 3P</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              Không lưu DB
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kéo thanh trượt KPI và giờ công để xem trước mức thay đổi thu nhập P1 / P2 / P3.
          </p>
        </div>

        {!isEmployee ? (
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cột trái: Các thanh trượt điều chỉnh */}
        <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-4">
          {/* Điểm KPI + Chọn nhanh hạng */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Điểm KPI dự kiến: <strong className="text-indigo-600 dark:text-indigo-400">{kpiScore}đ (Hạng {simRankInfo.rank})</strong>
              </span>
              <div className="flex items-center gap-1">
                {KPI_RANKS.map((r) => (
                  <button
                    key={r.rank}
                    type="button"
                    onClick={() => setKpiScore(r.defaultScore)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      simRankInfo.rank === r.rank
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {r.rank}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={kpiScore}
              onChange={(e) => setKpiScore(Number(e.target.value))}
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
              <span className="font-semibold text-slate-700 dark:text-slate-200">Giờ công R&D / Sáng tạo</span>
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
        </div>

        {/* Cột phải: Kết quả P1 / P2 / P3 & Tổng lương */}
        <div className="space-y-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-4">
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P1 (Vị trí & Quản lý)</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">{formatVnd(simP1)}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Hiện tại: {formatVnd(currentP1)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P2 (Dự án & R&D)</p>
              <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mt-1">{formatVnd(simP2)}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Hiện tại: {formatVnd(currentP2)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">P3 (Thưởng KPI {simRankInfo.rank})</p>
              <p className={`text-sm font-bold mt-1 ${simP3 >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                {formatVnd(simP3)}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">Hiện tại: {formatVnd(currentP3)}</p>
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
          </div>
        </div>
      </div>
    </div>
  );
};
