import React from 'react';
import { BadgeCheck, Clock3, FileText } from 'lucide-react';
import type { EnterprisePayrollRecord } from '@/services/kpiService';
import { PayrollWhatIfPanel } from '@/components/kpi/PayrollWhatIfPanel';
import { formatDateTime } from '@/utils/deadline';

interface EmployeePayslipCardProps {
  record: EnterprisePayrollRecord | null;
  period: string;
  isPeriodLocked: boolean;
  currentUserId?: string;
  onOpenPayslip: (record: EnterprisePayrollRecord) => void;
}

function formatVnd(value: number): string {
  return `${Math.round(value || 0).toLocaleString('vi-VN')} đ`;
}

export const EmployeePayslipCard: React.FC<EmployeePayslipCardProps> = ({
  record,
  period,
  isPeriodLocked,
  currentUserId,
  onOpenPayslip,
}) => {
  if (!record) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
        <p className="font-semibold text-slate-800 dark:text-slate-100">Chưa có phiếu lương cho kỳ này</p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Khi dữ liệu lương được tạo, phiếu lương và mô phỏng cá nhân sẽ xuất hiện tại đây.
        </p>
      </div>
    );
  }

  const confirmed = isPeriodLocked || record.status === 'CONFIRMED' || record.status === 'LOCKED';
  const p2 = record.seniorityAllowance + record.rdSalary;
  const p3 = record.projectSalary + (record.performanceBonus ?? 0);

  return (
    <div className="space-y-4">
      <article className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <header className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Phiếu lương cá nhân · {period}
            </p>
            <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{record.userName}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{record.role} · {record.departmentName}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${confirmed ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
              {confirmed ? <BadgeCheck className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
              {confirmed ? 'Đã chốt' : 'Đang tạm tính'}
            </span>
            <button
              type="button"
              onClick={() => onOpenPayslip(record)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900"
            >
              <FileText className="h-4 w-4" /> Phiếu lương / In
            </button>
          </div>
        </header>

        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30">
              <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">P1 · Vị trí / vận hành</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{formatVnd(record.managementSalary)}</p>
            </div>
            <div className="rounded-2xl border border-violet-100 bg-violet-50/70 p-4 dark:border-violet-900/50 dark:bg-violet-950/30">
              <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">P2 · Thâm niên + R&amp;D</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{formatVnd(p2)}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Phụ cấp {formatVnd(record.seniorityAllowance)} · R&amp;D {formatVnd(record.rdSalary)}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">P3 · Dự án + KPI</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{formatVnd(p3)}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Thưởng/phạt KPI {(record.performanceBonus ?? 0) > 0 ? '+' : ''}{formatVnd(record.performanceBonus ?? 0)}
              </p>
            </div>
          </div>

          <div className="grid gap-2 rounded-2xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60 sm:grid-cols-2 lg:grid-cols-4">
            <div><span className="text-slate-500 dark:text-slate-400">Vận hành (1:1): </span><strong>{record.managementHours}h thực tế</strong></div>
            <div><span className="text-slate-500 dark:text-slate-400">Dự án (1:3): </span><strong>{record.projectHours}h ({record.projectConvertedHours}h quy đổi)</strong></div>
            <div><span className="text-slate-500 dark:text-slate-400">R&amp;D (trần 500h): </span><strong>{record.rdHours}h ({record.rdCappedHours}h tính lương)</strong></div>
            <div><span className="text-slate-500 dark:text-slate-400">Tổng quy đổi: </span><strong>{record.totalConvertedHours}h ({record.totalPercent}% định mức)</strong></div>
          </div>

          <div className="flex flex-col gap-1 border-t border-slate-100 pt-4 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>Tổng lương (mô hình 3P · chưa tính thuế/BHXH)</span>
              {confirmed && (record.confirmedAt || record.confirmedBy) && (
                <p className="text-[11px]">
                  {record.confirmedBy ? `Người chốt: ${record.confirmedBy}` : ''}
                  {record.confirmedAt ? ` · ${formatDateTime(record.confirmedAt)}` : ''}
                </p>
              )}
            </div>
            <div className="text-2xl font-black tabular-nums text-indigo-700 dark:text-indigo-300">{formatVnd(record.totalSalary)}</div>
          </div>
        </div>
      </article>

      <PayrollWhatIfPanel
        records={[record]}
        isEmployee
        currentUserId={currentUserId}
      />
    </div>
  );
};
