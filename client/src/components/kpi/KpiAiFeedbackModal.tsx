import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  X,
  CheckCircle2,
  AlertTriangle,
  ListChecks,
  Loader2,
  Save,
  ShieldCheck,
  Clock,
  Lock,
  Bot,
  Wand2,
  Copy,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  kpiService,
  type KpiAiFeedback,
  type KpiEmployeeRecord,
} from '../../services/kpiService';

export interface KpiAiFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  employee: KpiEmployeeRecord | null;
  period: string;
  canManage: boolean;
  currentUserId?: string;
  onSaved: (userId: string, feedback: KpiAiFeedback) => void;
}

const getRankStyle = (rank?: string) => {
  const code = (rank || 'C').charAt(0).toUpperCase();
  if (code === 'S') return 'bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-700';
  if (code === 'A') return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700';
  if (code === 'B') return 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-700';
  if (code === 'C') return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700';
  return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700';
};

export const KpiAiFeedbackModal: React.FC<KpiAiFeedbackModalProps> = ({
  isOpen,
  onClose,
  employee,
  period,
  canManage,
  currentUserId,
  onSaved,
}) => {
  const [strengths, setStrengths] = useState('');
  const [weaknesses, setWeaknesses] = useState('');
  const [actionPlan, setActionPlan] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [aiSourceInfo, setAiSourceInfo] = useState<{
    source: 'gemini' | 'fallback';
    modelUsed?: string | null;
  } | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Sync form state whenever modal opens or target employee/period changes
  useEffect(() => {
    if (!isOpen || !employee) return;
    const saved = employee.aiFeedback;
    setStrengths(saved?.strengths || '');
    setWeaknesses(saved?.weaknesses || '');
    setActionPlan(saved?.actionPlan || '');
    setAiSourceInfo(null);
    setIsCopied(false);
  }, [isOpen, employee, period]);

  // Escape key closes modal if not busy
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, isSaving, onClose]);

  if (!isOpen || !employee) return null;

  const isOwnRecord = Boolean(currentUserId && employee.userId === currentUserId);
  // Bảo vệ RBAC tầng UI: EMPLOYEE chỉ được xem bản ghi của chính mình
  const isForbiddenForViewer = !canManage && !isOwnRecord;

  const displayName = employee.userName || employee.name || 'Nhân sự';
  const displayAvatar = employee.userAvatar || employee.avatar;
  const displayDept = employee.departmentName || employee.department || 'Chưa phân bổ';
  const savedFeedback = employee.aiFeedback || null;

  const hasAnyDraft = Boolean(strengths.trim() || weaknesses.trim() || actionPlan.trim());

  const handleGenerateAi = async () => {
    if (!canManage || isGenerating || isSaving) return;
    setIsGenerating(true);
    try {
      const result = await kpiService.generateAiKpiFeedback(employee.userId, period);
      setStrengths(result.strengths || '');
      setWeaknesses(result.weaknesses || '');
      setActionPlan(result.actionPlan || '');
      const isFallback = Boolean(result.isFallback || result.source !== 'gemini');
      setAiSourceInfo({
        source: isFallback ? 'fallback' : 'gemini',
        modelUsed: result.modelUsed,
      });
      toast.success(
        !isFallback
          ? 'Gemini AI đã phân tích xong KPI & dữ liệu công việc! Bạn có thể chỉnh sửa trước khi lưu.'
          : 'Đã tạo nhận xét gợi ý từ chỉ số KPI thực tế! Bạn có thể tinh chỉnh trước khi lưu.'
      );
    } catch (error: any) {
      const msg =
        error?.response?.data?.message ||
        'Không thể gọi Gemini AI phân tích KPI lúc này. Vui lòng thử lại.';
      toast.error(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSaving || isGenerating) return;

    const cleanStrengths = strengths.trim();
    const cleanWeaknesses = weaknesses.trim();
    const cleanActionPlan = actionPlan.trim();

    if (!cleanStrengths || !cleanWeaknesses || !cleanActionPlan) {
      toast.error(
        'Vui lòng nhập đầy đủ cả 3 mục: Điểm mạnh, Hạn chế và Kế hoạch hành động trước khi lưu.'
      );
      return;
    }

    setIsSaving(true);
    try {
      const saved = await kpiService.saveAiKpiFeedback({
        userId: employee.userId,
        period,
        strengths: cleanStrengths,
        weaknesses: cleanWeaknesses,
        actionPlan: cleanActionPlan,
      });

      const persistedFeedback: KpiAiFeedback = saved?.aiFeedback || {
        strengths: cleanStrengths,
        weaknesses: cleanWeaknesses,
        actionPlan: cleanActionPlan,
        updatedAt: new Date().toISOString(),
      };

      onSaved(employee.userId, persistedFeedback);
      toast.success(`Đã lưu nhận xét & kế hoạch cải thiện KPI cho ${displayName}!`);
      onClose();
    } catch (error: any) {
      const msg =
        error?.response?.data?.message ||
        'Không thể lưu nhận xét KPI. Vui lòng kiểm tra quyền truy cập hoặc thử lại.';
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyAll = async () => {
    const content = [
      `ĐÁNH GIÁ & KẾ HOẠCH CẢI THIỆN KPI - KỲ ${period}`,
      `Nhân sự: ${displayName} (${displayDept})`,
      `Điểm KPI: ${employee.totalScore}/100đ - Hạng ${employee.rank}`,
      '',
      `1. ĐIỂM MẠNH (STRENGTHS):\n${strengths || savedFeedback?.strengths || ''}`,
      '',
      `2. HẠN CHẾ / ĐIỂM CẦN KHẮC PHỤC (WEAKNESSES):\n${weaknesses || savedFeedback?.weaknesses || ''}`,
      '',
      `3. KẾ HOẠCH HÀNH ĐỘNG (ACTION PLAN):\n${actionPlan || savedFeedback?.actionPlan || ''}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(content);
      setIsCopied(true);
      toast.success('Đã sao chép nhận xét & kế hoạch cải thiện KPI!');
      setTimeout(() => setIsCopied(false), 2500);
    } catch {
      toast.error('Không thể sao chép nội dung vào clipboard.');
    }
  };

  const formatTimestamp = (iso?: string) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm overflow-y-auto"
        onClick={() => {
          if (!isGenerating && !isSaving) onClose();
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-indigo-50/80 via-purple-50/60 to-white dark:from-indigo-950/40 dark:via-purple-950/20 dark:to-slate-900 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center font-bold text-sm shadow-md shrink-0 overflow-hidden">
                {displayAvatar ? (
                  <img src={displayAvatar} alt={displayName} className="h-full w-full object-cover" />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white truncate">
                    {canManage
                      ? 'AI Nhận Xét & Gợi Ý Cải Thiện KPI'
                      : 'Nhận Xét & Kế Hoạch Cải Thiện KPI'}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    Kỳ {period}
                  </span>
                  {!canManage && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <Lock className="w-3 h-3" />
                      Chỉ xem
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{displayName}</span>
                  {employee.userEmail ? ` • ${employee.userEmail}` : ''} • {displayDept}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isGenerating || isSaving}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50 shrink-0 cursor-pointer"
              title="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* KPI Quick Metrics Strip */}
          <div className="px-6 py-3 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="flex items-center justify-between sm:block px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">Tổng Điểm KPI</span>
              <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                {employee.totalScore}/100đ
              </span>
            </div>
            <div className="flex items-center justify-between sm:block px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">Xếp Loại</span>
              <span className={`inline-flex items-center px-2 py-0.5 mt-0.5 rounded-full text-[11px] font-extrabold border ${getRankStyle(employee.rank)}`}>
                Hạng {employee.rank}
              </span>
            </div>
            <div className="flex items-center justify-between sm:block px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">Hoàn Thành Task</span>
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {employee.completedTasksCount}/{employee.totalTasksCount} ({employee.completionRate}%)
              </span>
            </div>
            <div className="flex items-center justify-between sm:block px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">Đúng Hạn</span>
              <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
                {employee.onTimeRate}% (+{employee.bonusScore}đ)
              </span>
            </div>
          </div>

          {/* Body */}
          <div className="p-6 max-h-[70vh] overflow-y-auto space-y-5">
            {isForbiddenForViewer ? (
              <div className="p-6 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-center space-y-2">
                <Lock className="w-8 h-8 text-rose-500 mx-auto" />
                <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  Không có quyền truy cập nhận xét của nhân sự khác
                </p>
                <p className="text-xs text-rose-600/90 dark:text-rose-400">
                  Theo quy tắc phân quyền RBAC, tài khoản Nhân viên chỉ được xem nhận xét KPI của chính mình.
                </p>
              </div>
            ) : canManage ? (
              /* =======================================================
                 CHẾ ĐỘ ADMIN & MANAGER: GỌI GEMINI AI + CHỈNH SỬA + LƯU
                 ======================================================= */
              <form id="kpi-ai-feedback-form" onSubmit={handleSaveFeedback} className="space-y-4">
                {/* Action Banner to trigger Gemini API */}
                <div className="p-4 rounded-2xl border border-purple-200/80 dark:border-purple-800/60 bg-gradient-to-r from-indigo-50/70 via-purple-50/70 to-pink-50/50 dark:from-indigo-950/30 dark:via-purple-950/20 dark:to-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white shadow-sm shrink-0">
                      <Bot className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        Phân Tích Tự Động Bằng Gemini AI
                        {aiSourceInfo && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              aiSourceInfo.source === 'gemini'
                                ? 'bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/50 dark:text-purple-300 dark:border-purple-700'
                                : 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/50 dark:text-amber-300 dark:border-amber-700'
                            }`}
                          >
                            {aiSourceInfo.source === 'gemini'
                              ? `Gemini (${aiSourceInfo.modelUsed || 'Flash'})`
                              : 'Smart Fallback'}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        AI sẽ đọc điểm KPI, tỷ lệ đúng hạn và danh sách task kỳ {period} để đề xuất 3 mục nhận xét. Bạn có thể chỉnh sửa tự do trước khi lưu.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateAi}
                    disabled={isGenerating || isSaving}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 shadow-md shadow-purple-500/25 active:scale-95 transition cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>AI Đang Phân Tích...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4 text-amber-200" />
                        <span>
                          {hasAnyDraft ? '✨ Tạo Lại Nhận Xét AI' : '✨ Phân Tích Bằng Gemini AI'}
                        </span>
                      </>
                    )}
                  </button>
                </div>

                {/* 3 Editable Textareas */}
                <div className="space-y-4">
                  {/* 1. Strengths */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        1. Điểm Mạnh (Strengths) <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">{strengths.length}/5000</span>
                    </div>
                    <textarea
                      rows={3}
                      value={strengths}
                      onChange={(e) => setStrengths(e.target.value)}
                      maxLength={5000}
                      placeholder="Nhấn 'Phân Tích Bằng Gemini AI' hoặc nhập điểm mạnh nổi bật của nhân sự..."
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/30 dark:bg-slate-800/70 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 leading-relaxed resize-y"
                    />
                  </div>

                  {/* 2. Weaknesses */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        2. Hạn Chế / Điểm Cần Khắc Phục (Weaknesses) <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">{weaknesses.length}/5000</span>
                    </div>
                    <textarea
                      rows={3}
                      value={weaknesses}
                      onChange={(e) => setWeaknesses(e.target.value)}
                      maxLength={5000}
                      placeholder="Nhập các điểm hạn chế, công việc trễ hạn hoặc nút thắt cần cải thiện..."
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/30 dark:bg-slate-800/70 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 leading-relaxed resize-y"
                    />
                  </div>

                  {/* 3. Action Plan */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                        <ListChecks className="w-4 h-4" />
                        3. Kế Hoạch Hành Động (Action Plan) <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">{actionPlan.length}/5000</span>
                    </div>
                    <textarea
                      rows={4}
                      value={actionPlan}
                      onChange={(e) => setActionPlan(e.target.value)}
                      maxLength={5000}
                      placeholder="Nhập các bước hành động cụ thể, đo lường được cho kỳ đánh giá tiếp theo..."
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-slate-800/70 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed resize-y"
                    />
                  </div>
                </div>

                {/* Metadata info if previously saved */}
                {savedFeedback?.updatedAt && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      Đã lưu lần cuối vào{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        {formatTimestamp(savedFeedback.updatedAt)}
                      </strong>
                      {savedFeedback.updatedBy ? (
                        <>
                          {' '}
                          bởi <strong className="text-slate-700 dark:text-slate-300">{savedFeedback.updatedBy}</strong>
                        </>
                      ) : null}
                    </span>
                  </div>
                )}
              </form>
            ) : (
              /* =======================================================
                 CHẾ ĐỘ EMPLOYEE: CHỈ XEM (READ-ONLY) CHO CHÍNH MÌNH
                 ======================================================= */
              <div className="space-y-4">
                {!savedFeedback ? (
                  <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 text-center space-y-2">
                    <Sparkles className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      Chưa có nhận xét KPI chính thức cho kỳ {period}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Quản lý hoặc Quản trị viên chưa cập nhật nhận xét & kế hoạch cải thiện KPI cho bạn trong kỳ này.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-1.5">
                      <h4 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 uppercase tracking-wide">
                        <CheckCircle2 className="w-4 h-4" />
                        1. Điểm Mạnh (Strengths)
                      </h4>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {savedFeedback.strengths}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-1.5">
                      <h4 className="text-xs font-extrabold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 uppercase tracking-wide">
                        <AlertTriangle className="w-4 h-4" />
                        2. Hạn Chế / Điểm Cần Khắc Phục (Weaknesses)
                      </h4>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {savedFeedback.weaknesses}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-1.5">
                      <h4 className="text-xs font-extrabold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5 uppercase tracking-wide">
                        <ListChecks className="w-4 h-4" />
                        3. Kế Hoạch Hành Động (Action Plan)
                      </h4>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {savedFeedback.actionPlan}
                      </p>
                    </div>

                    {savedFeedback.updatedAt && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                          <span>
                            Đánh giá bởi{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {savedFeedback.updatedBy || 'Quản lý'}
                            </strong>{' '}
                            vào {formatTimestamp(savedFeedback.updatedAt)}
                          </span>
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(hasAnyDraft || savedFeedback) && !isForbiddenForViewer && (
                <button
                  type="button"
                  onClick={handleCopyAll}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">Đã sao chép</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      <span>Sao chép</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isGenerating || isSaving}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200/80 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
              >
                {canManage ? 'Hủy' : 'Đóng'}
              </button>

              {canManage && !isForbiddenForViewer && (
                <button
                  type="submit"
                  form="kpi-ai-feedback-form"
                  disabled={isSaving || isGenerating}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-md shadow-emerald-500/25 active:scale-95 transition cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang Lưu Đánh Giá...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Xác Nhận & Lưu Đánh Giá</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default KpiAiFeedbackModal;
