import React from 'react';
import { ChevronRight, UserRound } from 'lucide-react';
import type { EnterprisePayrollRecord } from '@/services/kpiService';

interface PayrollTableProps {
  records: EnterprisePayrollRecord[];
  isPeriodLocked: boolean;
  onDetails: (record: EnterprisePayrollRecord) => void;
}

function formatVnd(value: number): string {
  return `${Math.round(value || 0).toLocaleString('vi-VN')} đ`;
}

export const PayrollTable: React.FC<PayrollTableProps> = ({
  records,
  isPeriodLocked,
  onDetails,
}) => (
  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
    <table className="min-w-[850px] w-full text-left text-xs">
      <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
        <tr>
          <th className="px-4 py-3">Nhân sự / Phòng ban</th>
          <th
            className="px-3 py-3 text-right"
            title="Tổng giờ quy đổi = Vận hành (1:1) + Dự án (1:3) + R&D (tối đa 500h)"
          >
            Giờ quy đổi
          </th>
          <th
            className="px-3 py-3 text-center"
            title="Tỷ lệ đạt định mức giờ = Tổng giờ quy đổi / 1.760 giờ định mức kỳ cấu hình (độc lập với Hạng KPI)"
          >
            Tỷ lệ đạt định mức giờ
          </th>
          <th
            className="px-3 py-3 text-center"
            title="Xếp hạng KPI từ điểm công việc (40% hoàn thành + 40% đúng hạn + 20% thưởng), quyết định hệ số thưởng/phạt lương dự án"
          >
            Hạng KPI
          </th>
          <th className="px-3 py-3 text-right">Điều chỉnh KPI</th>
          <th className="px-3 py-3 text-right">Tổng lương (3P)</th>
          <th className="px-3 py-3 text-center">Trạng thái</th>
          <th className="px-4 py-3 text-right">Thao tác</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {records.map((record) => {
          const confirmed = isPeriodLocked || record.status === 'CONFIRMED' || record.status === 'LOCKED';
          return (
            <tr key={record.userId} className="bg-white transition hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/60">
              <td className="px-4 py-3">
                <div className="flex min-w-48 items-center gap-3">
                  {record.userAvatar ? (
                    <img
                      src={record.userAvatar}
                      alt=""
                      className="h-9 w-9 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {record.userName?.charAt(0)?.toUpperCase() || <UserRound className="h-4 w-4" />}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-bold text-slate-900 dark:text-white">{record.userName}</span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {record.role} · {record.departmentName}
                    </span>
                  </span>
                </div>
              </td>
              <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {record.totalConvertedHours.toLocaleString('vi-VN')}h
              </td>
              <td className="px-3 py-3 text-center font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {record.totalPercent}%
              </td>
              <td className="px-3 py-3 text-center">
                <span className="rounded-full bg-indigo-50 px-2 py-1 font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {record.kpiRank ? `Hạng ${record.kpiRank}` : 'Chưa có'}
                </span>
              </td>
              <td className={`px-3 py-3 text-right font-semibold tabular-nums ${(record.performanceBonus ?? 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {(record.performanceBonus ?? 0) > 0 ? '+' : ''}
                {formatVnd(record.performanceBonus ?? 0)}
              </td>
              <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                {formatVnd(record.totalSalary)}
              </td>
              <td className="px-3 py-3 text-center">
                <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${confirmed ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
                  {confirmed ? 'Đã chốt' : 'Tạm tính'}
                </span>
              </td>
              <td className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => onDetails(record)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                  aria-label={`Chi tiết lương ${record.userName}`}
                >
                  Chi tiết <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
