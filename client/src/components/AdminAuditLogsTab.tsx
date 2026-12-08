import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  activityService,
  AdminAuditLogItem,
  AdminAuditSummary,
} from '../services/activityService';
import { reportService } from '../services/reportService';
import { User } from '../types';
import { activityActionLabel, activityEntityLabel } from '@/utils/activityLabels';
import EmptyState from '@/components/ui/EmptyState';

interface AdminAuditLogsTabProps {
  users: User[];
}

const SENSITIVE_ACTION_KEYWORDS = [
  'PAYROLL',
  'LOCK',
  'UNLOCK',
  'ROLE',
  'SUSPEND',
  'ACTIVATED',
  'PASSWORD',
  'LOGIN_FAILED',
  'DELETE',
  'DELETED',
  'SETTING',
  'APPROVAL',
];

function isSensitiveAction(action: string): boolean {
  const upper = action.toUpperCase();
  return SENSITIVE_ACTION_KEYWORDS.some((kw) => upper.includes(kw));
}

function getActionBadgeClass(action: string): string {
  const upper = action.toUpperCase();
  if (upper.includes('DELETE') || upper.includes('SUSPEND') || upper.includes('LOGIN_FAILED') || upper.includes('REJECT')) {
    return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30';
  }
  if (upper.includes('PAYROLL') || upper.includes('LOCK') || upper.includes('ROLE') || upper.includes('PASSWORD') || upper.includes('SETTING')) {
    return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30';
  }
  if (upper.includes('CREATED') || upper.includes('APPROVED') || upper.includes('ACTIVATED') || upper.includes('CONFIRM')) {
    return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30';
  }
  return 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30';
}

const ENTITY_TYPES = [
  'ALL',
  'USER',
  'PAYROLL',
  'APPROVAL',
  'PROJECT',
  'TASK',
  'SETTING',
  'DEPARTMENT',
  'KPI',
];

export const AdminAuditLogsTab: React.FC<AdminAuditLogsTabProps> = ({ users }) => {
  const [items, setItems] = useState<AdminAuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<AdminAuditSummary>({
    totalLast7Days: 0,
    byAction: [],
    topUsers: [],
  });

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [userId, setUserId] = useState('ALL');
  const [action, setAction] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Pagination & UI states
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Debounce keyword input
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await activityService.getAuditLogs({
        q,
        userId,
        action,
        entityType,
        from,
        to,
        page,
        pageSize,
      });
      setItems(Array.isArray(data?.items) ? data.items : []);
      setTotal(typeof data?.total === 'number' ? data.total : 0);
      if (data?.summary) {
        setSummary(data.summary);
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể tải nhật ký hoạt động.';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  }, [q, userId, action, entityType, from, to, page, pageSize]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const actionOptions = useMemo(() => {
    const set = new Set<string>([
      'USER_ROLE_CHANGED',
      'USER_ACTIVATED',
      'USER_SUSPENDED',
      'USER_PASSWORD_RESET',
      'USER_CREATED',
      'LOGIN_FAILED',
      'PAYROLL_CONFIRMED',
      'PAYROLL_PERIOD_LOCKED',
      'PAYROLL_PERIOD_UNLOCKED',
      'APPROVAL_APPROVED',
      'APPROVAL_REJECTED',
      'UPDATE_APPROVAL',
      'BATCH_REVIEW_APPROVALS',
      'PROJECT_DELETED',
      'TASK_DELETED',
      'UPDATE_SYSTEM_SETTING',
      'BATCH_UPDATE_SYSTEM_SETTINGS',
    ]);
    summary.byAction.forEach((a) => set.add(a.action));
    items.forEach((i) => set.add(i.action));
    return ['ALL', ...Array.from(set).sort()];
  }, [summary.byAction, items]);

  const handleResetFilters = () => {
    setSearchInput('');
    setQ('');
    setUserId('ALL');
    setAction('ALL');
    setEntityType('ALL');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      await reportService.downloadAuditLogsExcel({
        q,
        userId,
        action,
        entityType,
        from,
        to,
      });
      toast.success('Đã xuất file Excel nhật ký hoạt động.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Lỗi khi xuất Excel nhật ký hoạt động.');
    } finally {
      setIsExporting(false);
    }
  };

  const toggleMetadata = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      {/* 1. Thẻ thống kê 7 ngày gần nhất */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Hoạt động 7 ngày qua
              </p>
              <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">
                {summary.totalLast7Days.toLocaleString('vi-VN')}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Tổng bản ghi khớp bộ lọc hiện tại: <strong>{total.toLocaleString('vi-VN')}</strong>
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Activity className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Top hành động (7 ngày)
            </p>
            <Filter className="w-4 h-4 text-slate-400" />
          </div>
          {summary.byAction.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Chưa có dữ liệu 7 ngày qua.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {summary.byAction.slice(0, 6).map((stat) => (
                <button
                  key={stat.action}
                  type="button"
                  onClick={() => {
                    setAction(stat.action);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition hover:opacity-85 cursor-pointer ${getActionBadgeClass(
                    stat.action
                  )}`}
                  title="Nhấn để lọc theo hành động này"
                >
                  <span>{activityActionLabel(stat.action)}</span>
                  <span className="px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10 font-bold">
                    {stat.count}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Người dùng hoạt động nhiều nhất (7 ngày)
            </p>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          {summary.topUsers.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Chưa có dữ liệu người dùng.</p>
          ) : (
            <div className="space-y-1.5">
              {summary.topUsers.slice(0, 3).map((u) => (
                <button
                  key={u.userId}
                  type="button"
                  onClick={() => {
                    setUserId(u.userId);
                    setPage(1);
                  }}
                  className="w-full flex items-center justify-between text-left px-2.5 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {u.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {u.role} {u.email ? `• ${u.email}` : ''}
                    </p>
                  </div>
                  <span className="ml-2 shrink-0 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    {u.count} lượt
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. Bộ lọc & nút xuất Excel */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm trong mô tả nhật ký..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo người dùng"
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Tất cả người dùng</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>

          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo hành động"
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {actionOptions.map((act) => (
              <option key={act} value={act}>
                {act === 'ALL' ? 'Tất cả hành động' : activityActionLabel(act)}
              </option>
            ))}
          </select>

          <select
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo loại đối tượng"
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {ENTITY_TYPES.map((ent) => (
              <option key={ent} value={ent}>
                {ent === 'ALL' ? 'Tất cả đối tượng' : activityEntityLabel(ent)}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Đặt lại
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExporting}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-60 cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Xuất Excel
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="audit-from" className="text-slate-500 dark:text-slate-400 font-medium">
              Từ ngày:
            </label>
            <input
              id="audit-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="audit-to" className="text-slate-500 dark:text-slate-400 font-medium">
              Đến ngày:
            </label>
            <input
              id="audit-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            />
          </div>
          <div className="ml-auto flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
            <span>Hành động nhạy cảm (lương, phân quyền, xóa, cấu hình) được đánh dấu nổi bật.</span>
          </div>
        </div>
      </div>

      {/* 3. Bảng dữ liệu + Trạng thái tải / lỗi / rỗng */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-500 mb-3" />
            <p className="text-sm font-medium">Đang tải nhật ký hoạt động...</p>
          </div>
        ) : errorMsg ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <AlertTriangle className="w-9 h-9 text-rose-500 mb-3" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">
              Đã xảy ra lỗi khi tải dữ liệu
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 max-w-md">{errorMsg}</p>
            <button
              type="button"
              onClick={fetchLogs}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử lại
            </button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="Chưa có nhật ký phù hợp"
            description="Thử thay đổi điều kiện lọc hoặc đặt lại để xem toàn bộ hoạt động."
            action={
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Đặt lại bộ lọc
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Người thực hiện</th>
                  <th className="py-3 px-4">Hành động</th>
                  <th className="py-3 px-4">Đối tượng</th>
                  <th className="py-3 px-4">Mô tả chi tiết</th>
                  <th className="py-3 px-4 text-right">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {items.map((log) => {
                  const sensitive = isSensitiveAction(log.action);
                  const hasMetadata =
                    log.metadata && typeof log.metadata === 'object' && Object.keys(log.metadata).length > 0;
                  const isExpanded = Boolean(expandedIds[log.id]);

                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        className={`transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                          sensitive ? 'border-l-4 border-l-amber-500 bg-amber-50/30 dark:bg-amber-950/10' : ''
                        }`}
                      >
                        <td className="py-3 px-4 whitespace-nowrap text-slate-500 dark:text-slate-400">
                          {new Date(log.createdAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {log.user?.name || 'Hệ thống'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {log.user?.role || 'SYSTEM'} {log.user?.email ? `• ${log.user.email}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${getActionBadgeClass(
                                log.action
                              )}`}
                            >
                              {activityActionLabel(log.action)}
                            </span>
                            {sensitive && (
                              <span
                                title="Hành động nhạy cảm"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold"
                              >
                                <ShieldAlert className="w-3 h-3" />
                                Nhạy cảm
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium">
                            {activityEntityLabel(log.entityType)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-md">
                          {log.description}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {hasMetadata ? (
                            <button
                              type="button"
                              onClick={() => toggleMetadata(log.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {isExpanded ? (
                                <>
                                  Ẩn <ChevronUp className="w-3 h-3" />
                                </>
                              ) : (
                                <>
                                  Chi tiết <ChevronDown className="w-3 h-3" />
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && hasMetadata && (
                        <tr className="bg-slate-50 dark:bg-slate-950/70">
                          <td colSpan={6} className="px-4 py-3">
                            <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                              {JSON.stringify(log.metadata, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 4. Phân trang */}
        {!isLoading && !errorMsg && total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-xs">
            <div className="text-slate-600 dark:text-slate-400">
              Trang <strong>{page}</strong> / <strong>{totalPages}</strong> (Tổng{' '}
              <strong>{total.toLocaleString('vi-VN')}</strong> bản ghi)
            </div>

            <div className="flex items-center gap-3">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Số bản ghi mỗi trang"
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
              >
                <option value={10}>10 / trang</option>
                <option value={20}>20 / trang</option>
                <option value={50}>50 / trang</option>
              </select>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Trang trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Trang sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
