import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Cpu,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import aiService, { ProjectAiReportResponse, ReportPeriod } from '@/services/aiService';
import reportService from '@/services/reportService';

interface ProjectAiReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  projectName?: string;
}

const renderInlineMarkdown = (text: string) => {
  const pieces = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return pieces.map((piece, index) => {
    if (piece.startsWith('**') && piece.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-slate-900 dark:text-white">
          {piece.slice(2, -2)}
        </strong>
      );
    }
    if (piece.startsWith('`') && piece.endsWith('`')) {
      return (
        <code
          key={index}
          className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-xs text-indigo-700 dark:bg-slate-800 dark:text-indigo-300"
        >
          {piece.slice(1, -1)}
        </code>
      );
    }
    return piece;
  });
};

const renderMarkdown = (markdown: string) => {
  const lines = markdown.split(/\r?\n/);
  return (
    <div className="space-y-2 text-sm leading-6 text-slate-700 dark:text-slate-200">
      {lines.map((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) return <div key={index} className="h-1" />;

        const heading = line.match(/^#{1,3}\s+(.+)$/);
        if (heading) {
          return (
            <h4
              key={index}
              className="mt-3 border-b border-slate-200/80 pb-1 text-sm font-bold text-slate-900 first:mt-0 dark:border-slate-700/80 dark:text-white"
            >
              {renderInlineMarkdown(heading[1])}
            </h4>
          );
        }

        const listItem = line.match(/^(?:[-*]|\d+[.)])\s+(.+)$/);
        if (listItem) {
          return (
            <p key={index} className="flex items-start gap-2 pl-1">
              <span className="mt-0.5 font-bold text-indigo-500" aria-hidden="true">
                •
              </span>
              <span className="flex-1">{renderInlineMarkdown(listItem[1])}</span>
            </p>
          );
        }

        return <p key={index}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
};

const formatDateVi = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN');
};

const riskBadgeClass = (level: string): string => {
  switch (level) {
    case 'CRITICAL':
      return 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800';
    case 'HIGH':
      return 'bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800';
    case 'MEDIUM':
      return 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800';
    default:
      return 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800';
  }
};

const ProjectAiReportModal: React.FC<ProjectAiReportModalProps> = ({
  isOpen,
  onClose,
  projectId,
  projectName,
}) => {
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [isLoading, setIsLoading] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<ProjectAiReportResponse | null>(null);

  useEffect(() => {
    if (!isOpen) {
      document.body.classList.remove('printing-ai-report');
      return;
    }
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-ai-report');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-ai-report');
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGenerate = async (targetPeriod: ReportPeriod = period) => {
    if (!projectId) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const result = await aiService.generateProjectReport(projectId, targetPeriod);
      setReport(result);
    } catch (err: any) {
      const serverMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể tạo báo cáo AI lúc này. Vui lòng thử lại.';
      setErrorMsg(serverMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportExcel = async () => {
    if (!projectId) return;
    setIsExportingExcel(true);
    try {
      await reportService.downloadAiProjectReportExcel(projectId, period, projectName);
      toast.success('Đã xuất báo cáo Excel 4 sheet thành công!');
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Không thể xuất file Excel. Vui lòng thử lại.';
      toast.error(msg);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handlePrintPdf = () => {
    document.body.classList.add('printing-ai-report');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-ai-report');
    }, 500);
  };

  const data = report?.data;
  const isGemini = report?.meta?.source === 'gemini';
  const hasInsufficientProjectData =
    Boolean(data) && (data!.progress.totalTasks === 0 || data!.evm.insufficientData);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-project-report-title"
    >
      <div className="ai-report-printable flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-indigo-50 via-violet-50 to-white px-6 py-4 dark:border-slate-800 dark:from-indigo-950/50 dark:via-violet-950/40 dark:to-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="ai-project-report-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Báo cáo Dự án Tự động bằng AI
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {projectName || data?.project.name || 'Dự án'} • Tổng hợp tiến độ, EVM, rủi ro & nhân sự
              </p>
            </div>
          </div>

          <div className="no-print flex items-center gap-2">
            {report && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={isExportingExcel}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-pointer"
                >
                  {isExportingExcel ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4" />
                  )}
                  <span>Xuất Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  <span>In / Lưu PDF</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại báo cáo AI"
              className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Thanh điều khiển chọn kỳ & tạo báo cáo */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Kỳ báo cáo:
            </span>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPeriod('week')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  period === 'week'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Tuần (7 ngày)
              </button>
              <button
                type="button"
                onClick={() => setPeriod('month')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  period === 'month'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Tháng (30 ngày)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleGenerate(period)}
            disabled={isLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Đang tạo báo cáo...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>{report ? 'Tạo lại báo cáo' : 'Tạo báo cáo'}</span>
              </>
            )}
          </button>
        </div>

        {/* Nội dung chính */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Trạng thái đang tải */}
          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center rounded-2xl border border-indigo-100 bg-indigo-50/50 py-14 text-center dark:border-indigo-900/50 dark:bg-indigo-950/20"
            >
              <Loader2 className="h-9 w-9 animate-spin text-indigo-600" />
              <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
                Đang tổng hợp số liệu tiến độ, EVM, rủi ro và phân tích báo cáo...
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Hệ thống đảm bảo chỉ sử dụng số liệu thực tế từ cơ sở dữ liệu dự án.
              </p>
            </div>
          )}

          {/* Trạng thái lỗi thật */}
          {!isLoading && errorMsg && (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 sm:flex-row sm:items-center dark:border-rose-900/70 dark:bg-rose-950/40"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                <div>
                  <h3 className="text-sm font-bold text-rose-800 dark:text-rose-200">
                    Không thể tạo báo cáo dự án
                  </h3>
                  <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{errorMsg}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleGenerate(period)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-rose-700 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Thử lại</span>
              </button>
            </div>
          )}

          {/* Trạng thái chưa bấm tạo báo cáo */}
          {!isLoading && !errorMsg && !report && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 py-14 text-center dark:border-slate-700 dark:bg-slate-800/30">
              <Bot className="h-10 w-10 text-indigo-500" />
              <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
                Chọn kỳ báo cáo (Tuần hoặc Tháng) và nhấn &ldquo;Tạo báo cáo&rdquo;
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Báo cáo sẽ tổng hợp tiến độ, chỉ số EVM (SPI/CPI/EAC), trạng thái Burndown, Top 5 rủi ro, tải nhân sự, đơn chờ duyệt và hạn chót 7 ngày tới.
              </p>
            </div>
          )}

          {/* Kết quả báo cáo */}
          {!isLoading && !errorMsg && report && data && (
            <>
              {/* Thanh nguồn & thời gian tạo */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                      isGemini
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                    }`}
                  >
                    {isGemini ? <Sparkles className="h-3.5 w-3.5" /> : <Cpu className="h-3.5 w-3.5" />}
                    <span>{isGemini ? 'Phân tích bởi AI' : 'Bộ quy tắc nội bộ'}</span>
                    {isGemini && report.meta.model && (
                      <span className="font-normal opacity-80">({report.meta.model})</span>
                    )}
                  </span>

                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Kỳ: <strong>{data.periodLabel}</strong> ({formatDateVi(data.periodStart)} –{' '}
                    {formatDateVi(data.periodEnd)})
                  </span>
                </div>

                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Tạo lúc: {new Date(report.generatedAt).toLocaleString('vi-VN')}
                </span>
              </div>

              {/* Cảnh báo thiếu dữ liệu (khác với lỗi hệ thống) */}
              {hasInsufficientProjectData && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <strong>Lưu ý thiếu dữ liệu:</strong>{' '}
                    {data.progress.totalTasks === 0
                      ? 'Dự án chưa có công việc nào nên các chỉ số tiến độ và EVM đang ở mức trống.'
                      : data.evm.dataQualityWarnings[0] ||
                        'Một số công việc thiếu giờ ước lượng hoặc ngày kế hoạch nên chỉ số EVM/Burndown có thể chưa đầy đủ.'}
                  </div>
                </div>
              )}

              {/* Các thẻ số liệu */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Tiến độ hoàn thành</span>
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {data.progress.completionRate}%
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {data.progress.completedTotal}/{data.progress.totalTasks} việc • Trong kỳ:{' '}
                    <strong>{data.progress.completedInPeriod}</strong> • Quá hạn:{' '}
                    <strong className={data.progress.overdue > 0 ? 'text-rose-600' : ''}>
                      {data.progress.overdue}
                    </strong>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Chỉ số EVM (SPI / CPI)</span>
                    <ClipboardList className="h-4 w-4 text-indigo-500" />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {data.evm.SPI ?? 'N/A'} / {data.evm.CPI ?? 'N/A'}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Trạng thái: <strong>{data.evm.statusSummary}</strong>
                    {data.evm.EAC !== null && ` • EAC: ${Math.round(data.evm.EAC).toLocaleString('vi-VN')}đ`}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Burndown & Rủi ro</span>
                    <ShieldAlert className="h-4 w-4 text-rose-500" />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {data.burndown.currentRemainingHours}h còn lại
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Tốc độ đốt: <strong>{data.burndown.burnRate7Days}h/ngày</strong> • Top rủi ro:{' '}
                    <strong>{data.topRisks.length}</strong>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Cần xử lý & Hạn chót</span>
                    <CalendarClock className="h-4 w-4 text-amber-500" />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {data.upcomingDeadlines.count} sắp đến hạn
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Đơn chờ duyệt: <strong>{data.pendingApprovals.count}</strong> • Nhân sự quá tải:{' '}
                    <strong>{data.memberWorkloads.filter((m) => m.isOverloaded).length}</strong>
                  </p>
                </div>
              </div>

              {/* Diễn giải Markdown */}
              <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/40 via-white to-white p-5 dark:border-indigo-900/40 dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900">
                {renderMarkdown(report.narrative)}
              </div>

              {/* Chi tiết Top rủi ro & Nhân sự */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Top 5 rủi ro */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <ShieldAlert className="h-4 w-4 text-rose-500" />
                    <span>Top 5 công việc rủi ro cao</span>
                  </h4>
                  {data.topRisks.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Không có công việc mở nào có rủi ro đáng chú ý.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.topRisks.map((r) => (
                        <div
                          key={r.taskId}
                          className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-700/60 dark:bg-slate-900/50"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                              {r.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {r.assigneeName} • Hạn: {formatDateVi(r.dueDate)}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${riskBadgeClass(
                              r.level
                            )}`}
                          >
                            {r.score}đ ({r.level})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Tải nhân sự */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <Users className="h-4 w-4 text-indigo-500" />
                    <span>Tải công việc thành viên</span>
                  </h4>
                  {data.memberWorkloads.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Chưa có thành viên trong dự án.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.memberWorkloads.slice(0, 8).map((m) => (
                        <div
                          key={m.userId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-700/60 dark:bg-slate-900/50"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                              {m.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Log kỳ: {m.hoursLoggedInPeriod}h • Mở: {m.openTasksCount} việc • Còn:{' '}
                              {m.remainingHours}h
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              m.isOverloaded
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                            }`}
                          >
                            {m.isOverloaded ? 'Quá tải' : 'Ổn định'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProjectAiReportModal;
