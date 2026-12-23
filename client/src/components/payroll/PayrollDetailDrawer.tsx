import React, { useEffect } from 'react';
import { CheckCircle2, Clock3, FileText, X } from 'lucide-react';
import type { EnterprisePayrollRecord } from '@/services/kpiService';
import { PayrollWhatIfPanel } from '@/components/kpi/PayrollWhatIfPanel';
import { formatDateTime } from '@/utils/deadline';

interface PayrollDetailDrawerProps {
  record: EnterprisePayrollRecord | null;
  period: string;
  isPeriodLocked: boolean;
  canConfirm: boolean;
  isConfirming: boolean;
  currentUserId?: string;
  onClose: () => void;
  onConfirm: (record: EnterprisePayrollRecord) => void;
  onOpenPayslip: (record: EnterprisePayrollRecord) => void;
}

function formatVnd(value: number): string {
  return `${Math.round(value || 0).toLocaleString('vi-VN')} đ`;
}

export const PayrollDetailDrawer: React.FC<PayrollDetailDrawerProps> = ({
  record,
  period,
  isPeriodLocked,
  canConfirm,
  isConfirming,
  currentUserId,
  onClose,
  onConfirm,
  onOpenPayslip,
}) => {
  useEffect(() => {
    if (!record) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [record, onClose]);

  if (!record) return null;

  const confirmed = isPeriodLocked || record.status === 'CONFIRMED' || record.status === 'LOCKED';

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="payroll-detail-title"
        className="flex h-full w-full max-w-2xl flex-col overflow-y-auto bg-slate-50 shadow-2xl dark:bg-slate-950"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Chi tiết quyết toán · {period}
            </p>
            <h2 id="payroll-detail-title" className="mt-1 truncate text-lg font-bold text-slate-900 dark:text-white">
              {record.userName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{record.role} · {record.departmentName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết lương"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-indigo-200 bg-white p-4 dark:border-indigo-900/60 dark:bg-slate-900">
              <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">P1 · Vị trí / vận hành</p>
              <p className="mt-2 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{formatVnd(record.managementSalary)}</p>
            </div>
            <div className="rounded-2xl border border-violet-200 bg-white p-4 dark:border-violet-900/60 dark:bg-slate-900">
              <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">P2 · Thâm niên + R&amp;D</p>
              <p className="mt-2 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatVnd(record.seniorityAllowance + record.rdSalary)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Phụ cấp {formatVnd(record.seniorityAllowance)} · R&amp;D {formatVnd(record.rdSalary)}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 dark:border-emerald-900/60 dark:bg-slate-900">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">P3 · Dự án + KPI</p>
              <p className="mt-2 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatVnd(record.projectSalary + (record.performanceBonus ?? 0))}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Dự án {formatVnd(record.projectSalary)} · KPI {(record.performanceBonus ?? 0) > 0 ? '+' : ''}
                {formatVnd(record.performanceBonus ?? 0)}
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Giờ công trong kỳ &amp; KPI</h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Định mức chuẩn kỳ cấu hình: 1.760 giờ quy đổi (660h vận hành + 600h dự án quy đổi + 500h R&amp;D)
            </p>
            <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="text-slate-500 dark:text-slate-400">Vận hành &amp; quản trị (1:1)</span>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  Thực tế: {record.managementHours}h · Đạt {record.managementPercent}% định mức
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="text-slate-500 dark:text-slate-400">Dự án cốt lõi (1:3)</span>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  Thực tế: {record.projectHours}h · Quy đổi: {record.projectConvertedHours}h
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="text-slate-500 dark:text-slate-400">R&amp;D &amp; sáng kiến (trần 500h)</span>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  Thực tế: {record.rdHours}h · Tính lương: {record.rdCappedHours}h
                </p>
              </div>
              <div className="rounded-xl bg-indigo-50 p-3 dark:bg-indigo-950/40">
                <span className="text-indigo-700 dark:text-indigo-300">Tổng giờ quy đổi &amp; KPI</span>
                <p className="mt-1 font-bold text-indigo-800 dark:text-indigo-200">
                  {record.totalConvertedHours}h quy đổi · {record.totalPercent}% định mức
                </p>
                <p className="mt-0.5 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                  {record.kpiRank
                    ? `KPI: Hạng ${record.kpiRank} (${record.kpiScore ?? 0}đ · hệ số ×${record.kpiMultiplier ?? 1})`
                    : 'KPI: Chưa có dữ liệu'}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="space-y-1">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${confirmed ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
                  <Clock3 className="h-4 w-4" /> {confirmed ? 'Đã chốt' : 'Đang tạm tính'}
                </span>
                {confirmed && (record.confirmedAt || record.confirmedBy) && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {record.confirmedBy ? `Người chốt: ${record.confirmedBy}` : ''}
                    {record.confirmedAt ? ` · ${formatDateTime(record.confirmedAt)}` : ''}
                  </p>
                )}
              </div>
              <div className="text-right">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Tổng lương (mô hình 3P)</span>
                <span className="text-xl font-black tabular-nums text-slate-900 dark:text-white">{formatVnd(record.totalSalary)}</span>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
              Số liệu tính theo mô hình lương 3P của hệ thống (chưa bao gồm thuế TNCN, BHXH hoặc các khoản khấu trừ ngoài hệ thống).
            </p>
          </section>

          <PayrollWhatIfPanel records={[record]} isEmployee={false} currentUserId={currentUserId} />

          <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50/95 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
            <button
              type="button"
              onClick={() => onOpenPayslip(record)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileText className="h-4 w-4" /> Phiếu lương
            </button>
            {canConfirm && !confirmed && (
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      `Xác nhận chốt lương cá nhân kỳ ${period} cho ${record.userName} với tổng lương ${formatVnd(record.totalSalary)}?`
                    )
                  ) {
                    onConfirm(record);
                  }
                }}
                disabled={isConfirming}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {isConfirming ? 'Đang chốt...' : `Chốt cá nhân (${record.userName})`}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
