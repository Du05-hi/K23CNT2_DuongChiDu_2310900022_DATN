import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Download,
  LoaderCircle,
  LockKeyholeOpen,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import type { EnterprisePayrollRecord } from '@/services/kpiService';
import { EmployeePayslipCard } from './EmployeePayslipCard';
import { PayrollDetailDrawer } from './PayrollDetailDrawer';
import { PayrollRulesPanel } from './PayrollRulesPanel';
import { PayrollTable } from './PayrollTable';

interface PayrollTabProps {
  role: string;
  currentUserId?: string;
  departmentId?: string | null;
  departmentName?: string | null;
  period: string;
  monthValue: string;
  onMonthChange: (month: string) => void;
  records: EnterprisePayrollRecord[];
  isLoading: boolean;
  isError: boolean;
  isPeriodLocked: boolean;
  isCalculating: boolean;
  isConfirming: boolean;
  isConfirmingAll: boolean;
  isUnlocking: boolean;
  isExporting: boolean;
  onRetry: () => void;
  onRecalculate: () => void;
  onConfirm: (record: EnterprisePayrollRecord) => void;
  onConfirmAll: () => void;
  onUnlock: () => void;
  onExportExcel: () => void;
  onPrint: () => void;
  onOpenPayslip: (record: EnterprisePayrollRecord) => void;
}

function formatVnd(value: number): string {
  return `${Math.round(value || 0).toLocaleString('vi-VN')} đ`;
}

export const PayrollTab: React.FC<PayrollTabProps> = ({
  role,
  currentUserId,
  departmentId,
  departmentName,
  period,
  monthValue,
  onMonthChange,
  records,
  isLoading,
  isError,
  isPeriodLocked,
  isCalculating,
  isConfirming,
  isConfirmingAll,
  isUnlocking,
  isExporting,
  onRetry,
  onRecalculate,
  onConfirm,
  onConfirmAll,
  onUnlock,
  onExportExcel,
  onPrint,
  onOpenPayslip,
}) => {
  const [detailRecord, setDetailRecord] = useState<EnterprisePayrollRecord | null>(null);
  const isAdmin = role === 'ADMIN';
  const canManage = isAdmin || role === 'MANAGER';
  const visibleRecords = useMemo(
    () => {
      if (role === 'EMPLOYEE') return records.filter((record) => record.userId === currentUserId);
      if (role === 'MANAGER') {
        return records.filter(
          (record) =>
            record.userId === currentUserId ||
            (departmentId && record.departmentId === departmentId) ||
            (departmentName && record.departmentName === departmentName)
        );
      }
      return records;
    },
    [records, role, currentUserId, departmentId, departmentName]
  );
  const employeeRecord = visibleRecords.find((record) => record.userId === currentUserId) || null;
  const confirmedCount = isPeriodLocked
    ? visibleRecords.length
    : visibleRecords.filter((record) => record.status === 'CONFIRMED' || record.status === 'LOCKED').length;
  const pendingCount = Math.max(0, visibleRecords.length - confirmedCount);
  const payrollTotal = visibleRecords.reduce((sum, record) => sum + record.totalSalary, 0);

  useEffect(() => {
    setDetailRecord(null);
  }, [period]);

  return (
    <section className="space-y-4 pb-8" aria-labelledby="payroll-tab-title">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Kỳ lương
              </span>
              <input
                type="month"
                value={monthValue}
                onChange={(event) => onMonthChange(event.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                aria-label="Chọn kỳ lương"
              />
            </label>
            <span className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold ${isPeriodLocked ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
              {isPeriodLocked ? <ShieldCheck className="h-4 w-4" /> : <BadgeCheck className="h-4 w-4" />}
              {isPeriodLocked ? 'Đã chốt' : 'Đang tạm tính'}
            </span>
            <span className="pb-2 text-[11px] text-slate-400" aria-live="polite">
              Đang xem: {period}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {canManage && (
              <button
                type="button"
                onClick={onRecalculate}
                disabled={isCalculating || isPeriodLocked}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {isCalculating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Tính lại
              </button>
            )}
            {isAdmin && !isPeriodLocked && (
              <button
                type="button"
                onClick={onConfirmAll}
                disabled={isConfirmingAll || isLoading || visibleRecords.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isConfirmingAll ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                Chốt lương hàng loạt
              </button>
            )}
            {isAdmin && isPeriodLocked && (
              <button
                type="button"
                onClick={onUnlock}
                disabled={isUnlocking}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {isUnlocking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LockKeyholeOpen className="h-4 w-4" />}
                Mở khóa kỳ
              </button>
            )}
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={onExportExcel}
                  disabled={isExporting || isLoading || visibleRecords.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-950"
                >
                  {isExporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Xuất Excel
                </button>
                <button
                  type="button"
                  onClick={onPrint}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer className="h-4 w-4" /> In bảng
                </button>
              </>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800 sm:grid-cols-4">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <Users className="h-4 w-4 text-indigo-500" />
            <span>Nhân sự <strong className="text-slate-900 dark:text-white">{visibleRecords.length}</strong></span>
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            Đã chốt <strong className="text-emerald-700 dark:text-emerald-300">{confirmedCount}</strong>
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            Tạm tính <strong className="text-amber-700 dark:text-amber-300">{pendingCount}</strong>
          </div>
          <div className="text-slate-600 dark:text-slate-300 sm:text-right">
            Quỹ lương <strong className="text-indigo-700 dark:text-indigo-300">{formatVnd(payrollTotal)}</strong>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" role="status">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Đang tải dữ liệu lương...
          </span>
          <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 dark:border-rose-900 dark:bg-rose-950/30" role="alert">
          <p className="font-semibold text-rose-800 dark:text-rose-200">Không tải được dữ liệu lương kỳ này.</p>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Kiểm tra kết nối hoặc thử tải lại; chưa có thao tác nào được thực hiện.</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200"
          >
            Thử lại
          </button>
        </div>
      ) : role === 'EMPLOYEE' ? (
        <EmployeePayslipCard
          record={employeeRecord}
          period={period}
          isPeriodLocked={isPeriodLocked}
          currentUserId={currentUserId}
          onOpenPayslip={onOpenPayslip}
        />
      ) : visibleRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="font-semibold text-slate-800 dark:text-slate-100">Chưa có dữ liệu lương trong phạm vi của bạn</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Chọn kỳ khác hoặc thử tải lại dữ liệu.</p>
        </div>
      ) : (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 id="payroll-tab-title" className="text-base font-bold text-slate-900 dark:text-white">Bảng lương kỳ này</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {role === 'MANAGER' ? 'Chỉ nhân sự thuộc phòng ban của bạn.' : 'Phạm vi toàn công ty.'}
            </p>
          </div>
          <PayrollTable records={visibleRecords} isPeriodLocked={isPeriodLocked} onDetails={setDetailRecord} />
        </section>
      )}

      <PayrollRulesPanel />

      <PayrollDetailDrawer
        record={detailRecord}
        period={period}
        isPeriodLocked={isPeriodLocked}
        canConfirm={canManage}
        isConfirming={isConfirming}
        currentUserId={currentUserId}
        onClose={() => setDetailRecord(null)}
        onConfirm={onConfirm}
        onOpenPayslip={onOpenPayslip}
      />
    </section>
  );
};
