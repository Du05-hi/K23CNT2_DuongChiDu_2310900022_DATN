import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Download,
  LoaderCircle,
  LockKeyholeOpen,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import type { EnterprisePayrollRecord, RecalculatedLockedRow } from '@/services/kpiService';
import { formatDateTime } from '@/utils/deadline';
import { EmployeePayslipCard } from './EmployeePayslipCard';
import { PayrollDetailDrawer } from './PayrollDetailDrawer';
import { PayrollRulesPanel } from './PayrollRulesPanel';
import { PayrollTable } from './PayrollTable';

interface PayrollTabProps {
  role: string;
  currentUserId?: string;
  departmentId?: string | null;
  departmentName?: string | null;
  departments?: Array<{ id: string; name: string }>;
  period: string;
  monthValue: string;
  onMonthChange: (month: string) => void;
  records: EnterprisePayrollRecord[];
  isLoading: boolean;
  isError: boolean;
  isPeriodLocked: boolean;
  hasConfirmedRecords: boolean;
  lockedAt?: string | null;
  lockedBy?: string | null;
  isCalculating: boolean;
  isRecalculatingLocked?: boolean;
  isConfirming: boolean;
  isConfirmingAll: boolean;
  isUnlocking: boolean;
  isExporting: boolean;
  recalcLockedChanges?: RecalculatedLockedRow[] | null;
  onRetry: () => void;
  onRecalculate: () => void;
  onRecalculateLocked?: (reason: string) => Promise<boolean>;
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
  departments = [],
  period,
  monthValue,
  onMonthChange,
  records,
  isLoading,
  isError,
  isPeriodLocked,
  hasConfirmedRecords,
  lockedAt,
  lockedBy,
  isCalculating,
  isRecalculatingLocked = false,
  isConfirming,
  isConfirmingAll,
  isUnlocking,
  isExporting,
  recalcLockedChanges = null,
  onRetry,
  onRecalculate,
  onRecalculateLocked,
  onConfirm,
  onConfirmAll,
  onUnlock,
  onExportExcel,
  onPrint,
  onOpenPayslip,
}) => {
  const [detailRecord, setDetailRecord] = useState<EnterprisePayrollRecord | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('ALL');
  const [pendingBatchAction, setPendingBatchAction] = useState<'LOCK' | 'UNLOCK' | null>(null);
  const [isRecalcLockedModalOpen, setIsRecalcLockedModalOpen] = useState(false);
  const [recalcReason, setRecalcReason] = useState('');
  const [recalcReasonError, setRecalcReasonError] = useState('');
  const isAdmin = role === 'ADMIN';
  const canManage = isAdmin || role === 'MANAGER';
  const scopedRecords = useMemo(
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

  const visibleRecords = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return scopedRecords.filter((record) => {
      if (isAdmin && selectedDeptId !== 'ALL' && record.departmentId !== selectedDeptId) {
        return false;
      }
      if (!query) return true;
      return (
        record.userName.toLowerCase().includes(query) ||
        (record.userEmail || '').toLowerCase().includes(query) ||
        (record.departmentName || '').toLowerCase().includes(query)
      );
    });
  }, [scopedRecords, isAdmin, selectedDeptId, searchTerm]);

  const employeeRecord = scopedRecords.find((record) => record.userId === currentUserId) || null;
  const confirmedCount = isPeriodLocked
    ? visibleRecords.length
    : visibleRecords.filter((record) => record.status === 'CONFIRMED' || record.status === 'LOCKED').length;
  const pendingCount = Math.max(0, visibleRecords.length - confirmedCount);
  const payrollTotal = visibleRecords.reduce((sum, record) => sum + record.totalSalary, 0);
  const scopeLabel =
    role === 'EMPLOYEE'
      ? 'Cá nhân'
      : role === 'MANAGER'
        ? `Phòng ban${departmentName ? `: ${departmentName}` : ''}`
        : selectedDeptId === 'ALL'
          ? 'Toàn công ty'
          : `Phòng ban: ${departments.find((d) => d.id === selectedDeptId)?.name || 'Đã chọn'}`;

  useEffect(() => {
    setDetailRecord(null);
  }, [period]);

  useEffect(() => {
    if (!detailRecord) return;
    const latest = records.find((r) => r.userId === detailRecord.userId);
    if (latest && latest !== detailRecord) {
      setDetailRecord(latest);
    }
  }, [records, detailRecord]);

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
              {isPeriodLocked ? 'Đã khóa kỳ' : 'Đang tạm tính'}
            </span>
            <span className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300" aria-live="polite">
              Phạm vi: {scopeLabel}
            </span>
            {isPeriodLocked && (lockedAt || lockedBy) && (
              <span className="pb-1 text-[11px] text-slate-500 dark:text-slate-400">
                {lockedBy ? `Khóa bởi ${lockedBy}` : ''}
                {lockedAt ? ` · ${formatDateTime(lockedAt)}` : ''}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {canManage && (
              <button
                type="button"
                onClick={onRecalculate}
                disabled={isCalculating || isPeriodLocked}
                title={isPeriodLocked ? 'Kỳ đã khóa, hãy mở khóa trước khi tính lại' : 'Tính lại KPI và dữ liệu lương tạm tính'}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {isCalculating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Tính lại
              </button>
            )}
            {isAdmin && !isPeriodLocked && (
              <button
                type="button"
                onClick={() => setPendingBatchAction('LOCK')}
                disabled={isConfirmingAll || isLoading || scopedRecords.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isConfirmingAll ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                Chốt &amp; khóa kỳ lương
              </button>
            )}
            {isAdmin && (isPeriodLocked || hasConfirmedRecords) && (
              <button
                type="button"
                onClick={() => {
                  setRecalcReason('');
                  setRecalcReasonError('');
                  setIsRecalcLockedModalOpen(true);
                }}
                disabled={isRecalculatingLocked || isUnlocking}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950"
              >
                {isRecalculatingLocked ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Tính lại sau chốt
              </button>
            )}
            {isAdmin && isPeriodLocked && (
              <button
                type="button"
                onClick={() => setPendingBatchAction('UNLOCK')}
                disabled={isUnlocking || isRecalculatingLocked}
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="payroll-tab-title" className="text-base font-bold text-slate-900 dark:text-white">
                Bảng lương 3P kỳ {period}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {scopeLabel} · Nhấn Chi tiết để xem cấu phần P1/P2/P3 và mô phỏng What-if.
              </p>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Tìm nhân sự..."
                    aria-label="Tìm kiếm nhân sự trong bảng lương"
                    className="w-48 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {isAdmin && departments.length > 0 && (
                  <select
                    value={selectedDeptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    aria-label="Lọc theo phòng ban"
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="ALL">Tất cả phòng ban</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
          <PayrollTable records={visibleRecords} isPeriodLocked={isPeriodLocked} onDetails={setDetailRecord} />
        </section>
      )}

      {isAdmin && recalcLockedChanges && recalcLockedChanges.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900 dark:bg-indigo-950/20">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Thay đổi sau khi tính lại (Kỳ {period})
            </h3>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200">
              {recalcLockedChanges.length} nhân sự
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-indigo-200 text-[11px] uppercase text-slate-500 dark:border-indigo-900 dark:text-slate-400">
                  <th className="py-2 pr-3 font-bold">Tên nhân sự</th>
                  <th className="py-2 px-3 text-right font-bold">Lương cũ</th>
                  <th className="py-2 px-3 text-right font-bold">Lương mới</th>
                  <th className="py-2 pl-3 text-right font-bold">Chênh lệch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-indigo-100 dark:divide-indigo-900/50">
                {recalcLockedChanges.map((row) => (
                  <tr key={row.userId}>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {row.userName}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                      {formatVnd(row.oldSalary)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                      {formatVnd(row.newSalary)}
                    </td>
                    <td
                      className={`py-2 pl-3 text-right font-mono font-bold ${
                        row.diff > 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : row.diff < 0
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-slate-500'
                      }`}
                    >
                      {row.diff > 0 ? `+${formatVnd(row.diff)}` : formatVnd(row.diff)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

      {isRecalcLockedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900 dark:bg-slate-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Tính lại bảng lương sau chốt
                </h3>
                <p className="mt-1 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  Thao tác này ghi đè bảng lương đã chốt kỳ {period}
                </p>
              </div>
            </div>
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Hệ thống sẽ lưu bản chụp lịch sử trước khi ghi đè, giữ nguyên trạng thái đã chốt/khóa và gửi thông báo tới các nhân sự có lương thay đổi.
              </p>
              {!isPeriodLocked && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  Chỉ tính lại các bản ghi đã chốt. Các bản ghi chưa chốt vẫn là tạm tính.
                </p>
              )}
              <label className="block space-y-1 pt-1">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  Lý do điều chỉnh <span className="text-rose-600">*</span>
                </span>
                <textarea
                  rows={3}
                  value={recalcReason}
                  onChange={(e) => {
                    setRecalcReason(e.target.value);
                    if (recalcReasonError) setRecalcReasonError('');
                  }}
                  placeholder="Nhập lý do chi tiết (tối thiểu 10 ký tự)..."
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {recalcReasonError && (
                  <span className="block text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    {recalcReasonError}
                  </span>
                )}
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isRecalculatingLocked}
                onClick={() => setIsRecalcLockedModalOpen(false)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isRecalculatingLocked}
                onClick={async () => {
                  const trimmed = recalcReason.trim();
                  if (trimmed.length < 10) {
                    setRecalcReasonError('Vui lòng nhập lý do tối thiểu 10 ký tự.');
                    return;
                  }
                  if (!onRecalculateLocked) return;
                  const ok = await onRecalculateLocked(trimmed);
                  if (ok) {
                    setIsRecalcLockedModalOpen(false);
                    setRecalcReason('');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isRecalculatingLocked && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingBatchAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {pendingBatchAction === 'LOCK'
                ? 'Xác nhận chốt & khóa kỳ lương'
                : 'Xác nhận mở khóa kỳ lương'}
            </h3>
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Kỳ lương: <strong className="text-slate-900 dark:text-white">{period}</strong>
              </p>
              <p>
                Phạm vi tác động: <strong className="text-slate-900 dark:text-white">Toàn công ty</strong> (
                {scopedRecords.length} nhân sự)
              </p>
              {pendingBatchAction === 'LOCK' ? (
                <p className="pt-1 text-slate-500 dark:text-slate-400">
                  Thao tác này sẽ chốt toàn bộ bảng lương chưa xác nhận và khóa kỳ lương để không thể chỉnh sửa.
                </p>
              ) : (
                <p className="pt-1 text-amber-700 dark:text-amber-300">
                  Thao tác này sẽ mở khóa kỳ lương và đưa các bản ghi về trạng thái Tạm tính để điều chỉnh hoặc tính lại KPI.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingBatchAction(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingBatchAction;
                  setPendingBatchAction(null);
                  if (action === 'LOCK') onConfirmAll();
                  else onUnlock();
                }}
                className={`rounded-xl px-4 py-2 text-xs font-bold text-white ${
                  pendingBatchAction === 'LOCK'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {pendingBatchAction === 'LOCK' ? 'Xác nhận chốt & khóa kỳ' : 'Xác nhận mở khóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
