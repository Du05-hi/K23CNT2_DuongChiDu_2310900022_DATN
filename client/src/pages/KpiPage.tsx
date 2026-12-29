import React, { useState, useMemo, useEffect, useRef } from 'react';
import { PayrollTab } from '@/components/payroll/PayrollTab';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  TrendingUp,
  Download,
  Calculator,
  Users,
  Target,
  Sparkles,
  Calendar,
  Building,
  CheckCircle2,
  Printer,
  ChevronDown,
  ArrowUpRight,
  Loader2,
  Flame,
  Crown,
  Medal,
  Star,
  CheckSquare,
  FileSpreadsheet,
  Edit3,
  Check,
  X,
  Eye,
  History,
  Clock,
  AlertCircle,
  HelpCircle,
  Copy,
  Mic,
  MicOff,
  Volume2,
  ArrowRight,
  Play,
  RotateCcw,
  FileText,
  CheckCircle,
  Sliders,
  ShieldCheck,
  BarChart3,
  AlertTriangle,
  Layers,
  ArrowDownRight,
  UserCheck,
  Zap,
  LockOpen,
  ListChecks,
  Lock,
} from 'lucide-react';
import axios from 'axios';
import toast from 'react-hot-toast';
import confetti from 'canvas-confetti';
import { apiClient } from '@/services/apiClient';
import { reportService } from '@/services/reportService';
import { useAuth } from '../hooks/useAuth';
import {
  KpiEmployeeRecord,
  kpiService,
  EnterprisePayrollRecord,
  RecalculatedLockedRow,
  WorkflowStepItem,
  KpiAiFeedback,
} from '../services/kpiService';
import KpiCertificateModal, { type CertificateData } from '@/components/kpi/KpiCertificateModal';
import EnterprisePayslipModal from '../components/kpi/EnterprisePayslipModal';
import KpiAiFeedbackModal from '../components/kpi/KpiAiFeedbackModal';

export const KpiPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // RBAC Roles
  const isAdmin = user?.role === 'ADMIN';
  const isManager = user?.role === 'MANAGER';
  const isEmployee = user?.role === 'EMPLOYEE';
  const canManage = isAdmin || isManager;

  // Navigation tab state
  const [activeTab, setActiveTab] = useState<'scores' | 'workflow' | 'payroll' | 'analytics'>('scores');

  // Period state
  const [periodType, setPeriodType] = useState<'month' | 'quarter' | 'year'>('month');
  const [selectedYear, setSelectedYear] = useState('2026');
  const [selectedQuarter, setSelectedQuarter] = useState('Q4');
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [payrollPeriod, setPayrollPeriod] = useState(selectedMonth);
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [isCalculating, setIsCalculating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Primary state for KPI list
  const [kpiList, setKpiList] = useState<KpiEmployeeRecord[]>([]);

  // Editing bonus state
  const [editingBonusUserId, setEditingBonusUserId] = useState<string | null>(null);
  const [bonusInputVal, setBonusInputVal] = useState<number>(0);
  const [isSavingBonus, setIsSavingBonus] = useState(false);

  // Detail & History modal
  const [selectedUserDetail, setSelectedUserDetail] = useState<KpiEmployeeRecord | null>(null);
  const [selectedCertificate, setSelectedCertificate] = useState<CertificateData | null>(null);
  const [userHistoryLogs, setUserHistoryLogs] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [selectedPayslipPeriod, setSelectedPayslipPeriod] = useState('');

  // AI KPI Review state
  const [aiReviewText, setAiReviewText] = useState<string | null>(null);
  const [isLoadingAiReview, setIsLoadingAiReview] = useState(false);
  const [isCopiedReview, setIsCopiedReview] = useState(false);
  const [aiFeedbackTarget, setAiFeedbackTarget] = useState<KpiEmployeeRecord | null>(null);

  // Voice AI speech state
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Enterprise Payslip Modal state
  const [selectedPayslipRecord, setSelectedPayslipRecord] = useState<EnterprisePayrollRecord | null>(null);

  // Enterprise Workflow interaction state
  const [isUpdatingStep, setIsUpdatingStep] = useState(false);

  // Active computed period string
  const activePeriod = useMemo(() => {
    if (periodType === 'quarter') return `${selectedYear}-${selectedQuarter}`;
    if (periodType === 'year') return selectedYear;
    return selectedMonth;
  }, [periodType, selectedYear, selectedQuarter, selectedMonth]);

  const openPayrollPayslip = (record: EnterprisePayrollRecord) => {
    setSelectedPayslipRecord(record);
    setSelectedPayslipPeriod(payrollPeriod);
  };

  // Fetch KPI data
  const { data: fetchedEmployees, isLoading } = useQuery({
    queryKey: ['kpiEmployees', user?.id, user?.role, user?.departmentId, activePeriod, selectedDept],
    queryFn: async () => {
      const res = await apiClient.get<any>('/kpi', {
        params: { period: activePeriod, departmentId: selectedDept },
      });
      const raw = res.data;
      if (Array.isArray(raw)) return raw as KpiEmployeeRecord[];
      if (raw && Array.isArray(raw.data)) return raw.data as KpiEmployeeRecord[];
      return [] as KpiEmployeeRecord[];
    },
  });

  // Sync fetched data with local kpiList
  useEffect(() => {
    if (fetchedEmployees && Array.isArray(fetchedEmployees)) {
      setKpiList(fetchedEmployees);
    }
  }, [fetchedEmployees]);

  // Fetch Departments
  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: async () => {
      const response = await apiClient.get<Array<{ id: string; name: string }>>('/users/departments');
      return Array.isArray(response.data) ? response.data : [];
    },
  });

  const payrollQueryPeriod = activeTab === 'payroll' ? payrollPeriod : activePeriod;
  const payrollQueryDepartment = activeTab === 'payroll' ? 'ALL' : selectedDept;

  // Fetch Enterprise Payroll Data
  const {
    data: payrollData,
    isLoading: isLoadingPayroll,
    isError: isPayrollError,
    refetch: refetchPayroll,
  } = useQuery({
    queryKey: [
      'enterprisePayroll',
      user?.id,
      user?.role,
      user?.departmentId,
      payrollQueryPeriod,
      payrollQueryDepartment,
    ],
    queryFn: () => kpiService.getEnterprisePayroll({ period: payrollQueryPeriod, departmentId: payrollQueryDepartment }),
  });

  // Fetch Enterprise 7-Step Workflow
  const {
    data: workflowData,
    isLoading: isLoadingWorkflow,
    refetch: refetchWorkflow,
  } = useQuery({
    queryKey: ['enterpriseWorkflow', activePeriod],
    queryFn: () => kpiService.getEnterpriseWorkflow(activePeriod),
  });

  // Enterprise Payroll Records State (single source of truth for Tab 3 & Tab 4)
  const [payrollRecords, setPayrollRecords] = useState<EnterprisePayrollRecord[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isConfirmingAll, setIsConfirmingAll] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isRecalculatingLocked, setIsRecalculatingLocked] = useState(false);
  const [recalcLockedChanges, setRecalcLockedChanges] = useState<RecalculatedLockedRow[] | null>(null);
  const [isExportingPayroll, setIsExportingPayroll] = useState(false);

  useEffect(() => {
    setRecalcLockedChanges(null);
  }, [payrollPeriod]);

  // Salary rows come only from the role-scoped payroll API.
  useEffect(() => {
    const list = Array.isArray(payrollData) ? payrollData : payrollData?.data;
    setPayrollRecords(Array.isArray(list) ? list : []);
  }, [payrollData]);
  // Recalculate KPI handler
  const handleRecalculateKpi = async (
    targetPeriod = activePeriod,
    targetDepartment = selectedDept
  ) => {
    setIsCalculating(true);
    try {
      const res = await apiClient.post('/kpi/calculate', {
        period: targetPeriod,
        departmentId: targetDepartment,
      });
      const raw = res.data;
      const items: KpiEmployeeRecord[] = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.data)
        ? raw.data
        : [];
      setKpiList(items);
      queryClient.setQueryData(['kpiEmployees', targetPeriod, targetDepartment], items);
      const allZero = items.length > 0 && items.every((item) => (Number(item.totalScore) || 0) === 0);
      if (allZero) {
        toast('Chưa có công việc hoàn thành trong kỳ này nên điểm KPI là 0', {
          icon: '⚠️',
          style: {
            background: '#FEF3C7',
            color: '#92400E',
            border: '1px solid #F59E0B',
          },
        });
      } else {
        toast.success(raw?.message || 'Đã tính toán lại điểm KPI toàn diện cho đội ngũ.');
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kpiEmployees'] }),
        queryClient.invalidateQueries({ queryKey: ['enterprisePayroll'] }),
        queryClient.invalidateQueries({ queryKey: ['kpiTrends'] }),
      ]);
      await refetchPayroll();
    } catch (error: unknown) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      toast.error(message || 'Không thể tính KPI. Vui lòng thử lại sau.');
    } finally {
      setIsCalculating(false);
    }
  };

  // Save Bonus Score
  const handleSaveBonus = async (userId: string) => {
    if (!canManage) return;
    setIsSavingBonus(true);
    try {
      const score = Math.max(0, Math.min(20, Number(bonusInputVal) || 0));
      const res = await apiClient.patch('/kpi/bonus', {
        userId,
        period: activePeriod,
        bonusScore: score,
      });

      const updatedRecord: KpiEmployeeRecord = res.data?.data || res.data;
      if (updatedRecord) {
        setKpiList((prev) =>
          prev.map((item) => (item.userId === userId || item.id === updatedRecord.id ? { ...item, ...updatedRecord } : item))
        );
      }
      toast.success(res.data?.message || 'Đã cập nhật điểm thưởng Manager thành công!');
      setEditingBonusUserId(null);
      await queryClient.invalidateQueries({ queryKey: ['kpiEmployees'] });
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Không thể cập nhật điểm thưởng.');
    } finally {
      setIsSavingBonus(false);
    }
  };

  // Open User Detail & History Modal
  const handleViewDetail = async (emp: KpiEmployeeRecord) => {
    setSelectedUserDetail(emp);
    setAiReviewText(null);
    setIsCopiedReview(false);
    setIsLoadingHistory(true);
    try {
      const res = await apiClient.get(`/kpi/user/${emp.userId}`);
      const history = res.data?.data?.history || res.data?.history || [];
      setUserHistoryLogs(history);
    } catch (err) {
      setUserHistoryLogs([]);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // AI KPI Performance Review Handler
  const handleGenerateAiReview = async () => {
    if (!selectedUserDetail || !canManage) return;
    setIsLoadingAiReview(true);
    try {
      const res = await apiClient.post<any>('/kpi/ai-review', {
        userId: selectedUserDetail.userId,
        period: activePeriod,
      });
      const review = res.data?.data?.review || res.data?.review;
      if (review) {
        setAiReviewText(review);
        toast.success('Đã hoàn tất bản nhận xét hiệu suất AI!');
      } else {
        toast.error('Không nhận được nội dung nhận xét từ AI.');
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Không thể tạo nhận xét AI lúc này. Vui lòng thử lại.');
    } finally {
      setIsLoadingAiReview(false);
    }
  };

  // Copy AI Review to clipboard
  const handleCopyAiReview = async () => {
    if (!aiReviewText) return;
    try {
      await navigator.clipboard.writeText(aiReviewText);
      setIsCopiedReview(true);
      toast.success('Đã sao chép nhận xét AI vào bộ nhớ tạm!');
      setTimeout(() => setIsCopiedReview(false), 2500);
    } catch {
      toast.error('Không thể sao chép văn bản vào clipboard.');
    }
  };

  // Filtered list cho bảng điểm chi tiết theo RBAC
  const filteredEmployees = useMemo(() => {
    return kpiList.filter((e) => {
      const name = (e.userName || e.name || '').toLowerCase();
      const email = (e.userEmail || '').toLowerCase();
      const dept = (e.departmentName || e.department || '').toLowerCase();
      const q = searchQuery.toLowerCase();
      const matchSearch = name.includes(q) || email.includes(q) || dept.includes(q);
      if (!matchSearch) return false;

      // Phân quyền RBAC:
      // EMPLOYEE: Chỉ xem kết quả KPI của bản thân
      if (isEmployee) {
        return e.userId === user?.id;
      }
      // MANAGER: Xem nhân sự thuộc cùng phòng ban với Quản lý (bao gồm cả chính mình)
      if (isManager) {
        if (e.userId === user?.id) return true;
        if (user?.departmentId) {
          const mgrDeptName = user.department?.name?.toLowerCase();
          return (
            (e as any).departmentId === user.departmentId ||
            (mgrDeptName && dept.includes(mgrDeptName))
          );
        }
      }
      return true;
    });
  }, [kpiList, searchQuery, isEmployee, isManager, user]);

  // Bản ghi KPI của chính nhân viên đang đăng nhập (strict match user.id)
  const myKpiRecord = useMemo(() => {
    if (!user?.id) return null;
    return kpiList.find((e) => e.userId === user.id) || null;
  }, [kpiList, user?.id]);

  // Đồng bộ state ngay khi lưu AI Nhận Xét KPI thành công
  const handleAiFeedbackSaved = async (targetUserId: string, feedback: KpiAiFeedback) => {
    setKpiList((prev) =>
      prev.map((item) =>
        item.userId === targetUserId ? { ...item, aiFeedback: feedback } : item
      )
    );
    setSelectedUserDetail((prev) =>
      prev && prev.userId === targetUserId ? { ...prev, aiFeedback: feedback } : prev
    );
    await queryClient.invalidateQueries({ queryKey: ['kpiEmployees'] });
    await queryClient.invalidateQueries({ queryKey: ['kpiUserHistory', targetUserId] });
  };

  // Top 3 Leaderboard: Lấy từ API /api/kpi/leaderboard (để EMPLOYEE vẫn xem được Top 3 toàn công ty)
  const { data: fetchedLeaderboard = [] } = useQuery({
    queryKey: ['kpiLeaderboard', user?.id, user?.role, user?.departmentId, activePeriod],
    queryFn: async () => {
      const res = await apiClient.get<any>('/kpi/leaderboard', {
        params: { period: activePeriod },
      });
      const raw = res.data;
      if (Array.isArray(raw)) return raw as KpiEmployeeRecord[];
      if (raw && Array.isArray(raw.data)) return raw.data as KpiEmployeeRecord[];
      return [] as KpiEmployeeRecord[];
    },
  });

  const leaderboard = useMemo(() => {
    return [...fetchedLeaderboard]
      .sort((a, b) => {
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        return (b.completionRate || 0) - (a.completionRate || 0);
      })
      .slice(0, 3);
  }, [fetchedLeaderboard]);

  // Aggregate stats
  const scores = filteredEmployees.map((e) => e.totalScore);
  const avgScore = scores.length
    ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
    : '0';
  const targetAchievedCount = filteredEmployees.filter((e) => e.totalScore >= 80).length;

  // Danh sách lương đã phân quyền RBAC (dùng cho What-If Simulator để không bị mất lựa chọn khi gõ search)
  const filteredPayrolls = useMemo(() => {
    return payrollRecords.filter((p) => {
      const name = (p.userName || '').toLowerCase();
      const email = (p.userEmail || '').toLowerCase();
      const dept = (p.departmentName || '').toLowerCase();
      const q = searchQuery.toLowerCase();
      const matchSearch = name.includes(q) || email.includes(q) || dept.includes(q);
      if (!matchSearch) return false;

      // Phân quyền RBAC:
      // EMPLOYEE: Bảo mật lương - chỉ xem dòng của chính mình
      if (isEmployee) {
        return p.userId === user?.id;
      }
      // MANAGER: Chỉ xem bảng lương các nhân sự trong phòng ban của mình
      if (isManager && user?.departmentId) {
        const mgrDeptName = user.department?.name?.toLowerCase();
        return (
          (p as any).departmentId === user.departmentId ||
          (mgrDeptName && dept.includes(mgrDeptName))
        );
      }
      return true;
    });
  }, [payrollRecords, searchQuery, isEmployee, isManager, user]);

  // Kiểm tra có ít nhất một bản ghi đã chốt/khóa (kể cả khi kỳ chưa khóa)
  const hasConfirmedRecords = useMemo(
    () => payrollRecords.some((record) => record.status === 'CONFIRMED' || record.status === 'LOCKED'),
    [payrollRecords]
  );

  // Nhân sự hiện tại đang được chọn tính lương
  const isPeriodLocked = useMemo(() => {
    if (payrollData && !Array.isArray(payrollData)) {
      if (payrollData.isLocked || payrollData.status === 'LOCKED') return true;
    }
    if (Array.isArray(payrollData) && payrollData.length > 0) {
      return payrollData.every((record) => record.status === 'CONFIRMED' || record.status === 'LOCKED');
    }
    return false;
  }, [payrollData]);

  // Thống kê số lượng chốt lương & quỹ lương thực tế
  const tab4Stats = useMemo(() => {
    const totalStaff = Math.max(1, filteredPayrolls.length);
    const totalMgmt = filteredPayrolls.reduce((acc, curr) => acc + curr.managementHours, 0);
    const totalProjConv = filteredPayrolls.reduce((acc, curr) => acc + curr.projectConvertedHours, 0);
    const totalRd = filteredPayrolls.reduce((acc, curr) => acc + curr.rdCappedHours, 0);

    const avgMgmtHours = Math.round(totalMgmt / totalStaff);
    const avgMgmtPercent = Math.round(((avgMgmtHours / 660) * 100) * 10) / 10;

    const avgProjConvHours = Math.round(totalProjConv / totalStaff);
    const avgProjPercent = Math.round(((avgProjConvHours / 600) * 100) * 10) / 10;

    const avgRdHours = Math.round(totalRd / totalStaff);
    const avgRdPercent = Math.round(((avgRdHours / 500) * 100) * 10) / 10;

    return {
      avgMgmtHours,
      avgMgmtPercent,
      avgProjConvHours,
      avgProjPercent,
      avgRdHours,
      avgRdPercent,
    };
  }, [filteredPayrolls]);

  // Payroll confirmations use the server-calculated row, not what-if inputs.
  const handleConfirmPayroll = async (targetRecord: EnterprisePayrollRecord) => {
    if (isPeriodLocked || targetRecord.status === 'CONFIRMED' || targetRecord.status === 'LOCKED') return;
    setIsConfirming(true);
    try {
      const res = await kpiService.confirmEnterprisePayroll({
        period: payrollPeriod,
        userId: targetRecord.userId,
        managementHours: targetRecord.managementHours,
        projectHours: targetRecord.projectHours,
        rdHours: targetRecord.rdHours,
        standardHourRate: targetRecord.standardHourRate,
        projectHourRate: targetRecord.projectHourRate,
        projectScaleFactor: targetRecord.projectScaleFactor,
        seniorityLevel: targetRecord.seniorityLevel,
        totalSalary: targetRecord.totalSalary,
        confirmedBy: user?.name || user?.email || undefined,
      });

      // Cập nhật ngay State payrollRecords tại Frontend
      setPayrollRecords((prev) =>
        prev.map((rec) =>
          rec.userId === targetRecord.userId
            ? {
                ...rec,
                ...res.data,
              }
            : rec
        )
      );

      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.7 },
      });

      toast.success(
        res.message ||
          `Đã xác nhận chốt lương kỳ này cho ${targetRecord.userName}: ${targetRecord.totalSalary.toLocaleString('vi-VN')} VNĐ.`
      );

      await queryClient.invalidateQueries({ queryKey: ['enterprisePayroll'] });
      await refetchPayroll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Có lỗi khi xác nhận bảng lương.');
    } finally {
      setIsConfirming(false);
    }
  };

  // Xác nhận và chốt lương hàng loạt toàn công ty (Lưu vĩnh viễn vào DB)
  const handleConfirmAllPayroll = async () => {
    setIsConfirmingAll(true);
    try {
      const res = await kpiService.confirmAllEnterprisePayroll({
        period: payrollPeriod,
        confirmedBy: user?.name || user?.email || undefined,
      });

      const savedRecords = new Map(res.data.map((record) => [record.userId, record]));
      setPayrollRecords((prev) =>
        prev.map((rec) => {
          const saved = savedRecords.get(rec.userId);
          return saved ? { ...rec, ...saved } : rec;
        })
      );

      // Đợi invalidation và refetch hoàn tất từ backend
      await queryClient.invalidateQueries({ queryKey: ['enterprisePayroll'] });
      await refetchPayroll();

      confetti({
        particleCount: 120,
        spread: 90,
        origin: { y: 0.6 },
      });

      toast.success(
        res.message ||
          `🎉 Đã phê duyệt và chốt lương hàng loạt thành công cho toàn bộ ${payrollRecords.length} nhân sự công ty!`
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Có lỗi khi chốt lương hàng loạt.');
    } finally {
      setIsConfirmingAll(false);
    }
  };

  // Tính lại bảng lương sau khi đã chốt/khóa (chỉ ADMIN)
  const handleRecalculateLockedPayroll = async (reason: string): Promise<boolean> => {
    setIsRecalculatingLocked(true);
    try {
      const res = await kpiService.recalculateLockedPayroll({
        period: payrollPeriod,
        reason,
      });
      setRecalcLockedChanges(Array.isArray(res.data) ? res.data : []);
      toast.success(
        res.message || `Đã tính lại bảng lương đã chốt kỳ ${payrollPeriod}.`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['enterprisePayroll'] }),
        queryClient.invalidateQueries({ queryKey: ['kpiEmployees'] }),
        queryClient.invalidateQueries({ queryKey: ['kpiTrends'] }),
      ]);
      await refetchPayroll();
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể tính lại bảng lương đã chốt.');
      return false;
    } finally {
      setIsRecalculatingLocked(false);
    }
  };

  // Mở khóa kỳ lương để cho phép điều chỉnh số giờ và tính lại KPI (POST /api/payroll/unlock-period)
  const handleUnlockPayrollPeriod = async () => {
    setIsUnlocking(true);
    try {
      const res = await kpiService.unlockPayrollPeriod(payrollPeriod);

      // Cập nhật trạng thái các bản ghi sang PENDING để kích hoạt lại điều chỉnh
      setPayrollRecords((prev) =>
        prev.map((rec) => ({
          ...rec,
          status: 'PENDING',
          confirmedAt: null,
          confirmedBy: null,
        }))
      );

      // Invalidate queries và refetch hoàn tất
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['enterprisePayroll'] }),
        queryClient.invalidateQueries({ queryKey: ['kpiEmployees'] }),
        queryClient.invalidateQueries({ queryKey: ['enterpriseWorkflow'] }),
      ]);
      await refetchPayroll();

      toast.success(
        res.message ||
          `Đã mở khóa kỳ lương ${payrollPeriod} thành công.`
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Có lỗi khi mở khóa kỳ lương.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleExportPayrollExcel = async () => {
    setIsExportingPayroll(true);
    try {
      await reportService.downloadCompanyPayrollExcel(payrollPeriod);
      toast.success('Đã xuất bảng lương kỳ này.');
    } catch (error: unknown) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      toast.error(message || 'Không thể xuất Excel bảng lương. Vui lòng thử lại.');
    } finally {
      setIsExportingPayroll(false);
    }
  };

  // Voice AI speech synthesis handler
  const handleSpeakReport = () => {
    if (!('speechSynthesis' in window)) {
      toast.error('Trình duyệt của bạn không hỗ trợ Web Speech API.');
      return;
    }

    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      toast('Đã dừng đọc báo cáo AI.');
      return;
    }

    window.speechSynthesis.cancel();

    const topPerformer = leaderboard[0];
    const topPerformerName = topPerformer?.userName || topPerformer?.name || 'nhân sự xuất sắc';
    const totalStaff = payrollData?.data?.length || filteredEmployees.length || 0;
    const avgCompletion = payrollData?.summary?.avgCompletionPercent || 94;
    const totalPayroll = payrollData?.summary?.totalCompanyPayroll
      ? payrollData.summary.totalCompanyPayroll.toLocaleString('vi-VN')
      : '350.000.000';

    const speechText =
      `Kính chào Ban Giám Đốc và Quý Nhân Sự TaskFlow AI. ` +
      `Sau đây là bản tóm tắt quyết toán định mức giờ công, tỷ lệ hoàn thành KPI và lương doanh nghiệp kỳ ${activePeriod}. ` +
      `Toàn công ty hiện ghi nhận ${totalStaff} nhân sự đã hoàn thành đánh giá, đạt tỷ lệ hoàn thành định mức giờ công trung bình ${avgCompletion} phần trăm. ` +
      `Trong đó, khối thực thi dự án trọng điểm đạt hiệu suất cao với hệ số quy đổi một giờ dự án bằng ba giờ chuẩn hành chính. ` +
      `Khối nghiên cứu phát triển R&D được ghi nhận tích cực với định mức tối đa năm trăm giờ nhận thưởng. ` +
      `Tổng quỹ lương chính thức và thưởng hiệu suất quyết toán trong kỳ đạt ${totalPayroll} đồng. ` +
      `Nhân sự dẫn đầu là ${topPerformerName} với điểm số xuất sắc đạt hạng S. ` +
      `Quy trình duyệt KPI hiện đang ở Bước 6: Phê duyệt quyết định xếp hạng và ký số bởi Tổng Giám Đốc Dương Chí Du. Trân trọng cảm ơn!`;

    const utterance = new SpeechSynthesisUtterance(speechText);
    utterance.lang = 'vi-VN';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const vietnameseVoice = voices.find(
      (v) => v.lang.includes('vi') || v.lang.includes('VN') || v.name.toLowerCase().includes('vietnam')
    );
    if (vietnameseVoice) {
      utterance.voice = vietnameseVoice;
    }

    utterance.onstart = () => {
      setIsSpeaking(true);
      toast.success('🎙️ AI đang đọc báo cáo lương & KPI doanh nghiệp...');
    };

    utterance.onend = () => {
      setIsSpeaking(false);
    };

    utterance.onerror = () => {
      setIsSpeaking(false);
      toast.error('Không thể hoàn tất phát âm thanh AI.');
    };

    window.speechSynthesis.speak(utterance);
  };

  // Workflow step action handler
  const handleWorkflowAction = async (
    stepNumber: number,
    action: 'APPROVE' | 'COMPLETE' | 'RESET' | 'SET_ACTIVE'
  ) => {
    setIsUpdatingStep(true);
    try {
      const res = await kpiService.updateEnterpriseWorkflowStep({
        period: activePeriod,
        stepNumber,
        action,
        assignedTo: stepNumber === 6 ? 'Tổng Giám Đốc Dương Chí Du' : undefined,
        notes:
          action === 'APPROVE'
            ? `Đã phê duyệt nghiệm thu Bước ${stepNumber} thành công vào ${new Date().toLocaleTimeString('vi-VN')}`
            : undefined,
      });
      toast.success(res.message || 'Cập nhật tiến trình quy trình 7 bước thành công!');
      await queryClient.invalidateQueries({ queryKey: ['enterpriseWorkflow'] });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể cập nhật tiến trình quy trình.');
    } finally {
      setIsUpdatingStep(false);
    }
  };

  // Export CSV Handler
  const handleExportCSV = () => {
    if (activeTab === 'payroll' || activeTab === 'analytics') {
      const headers = [
        'Họ và tên,Email,Phòng ban,Vai trò,Cấp bậc,Giờ Quản trị (660h),Giờ Dự án cốt lõi (200h),Giờ Dự án quy đổi (600h),Giờ R&D (500h),Tổng giờ chuẩn (1760h),% Hoàn thành,Lương Quản lý,Phụ cấp thu hút,Lương Dự án,Thưởng/Phạt KPI,Lương R&D,Tổng Lương Tháng,Xếp loại KPI,Trạng thái chốt lương,Người phê duyệt',
      ];
      const rows = payrollRecords.map((e) => {
        const statusLabel = e.status === 'CONFIRMED' ? 'Đã chốt lương' : 'Đang tạm tính';
        const approver = e.confirmedBy || '';
        return `"${e.userName}","${e.userEmail}","${e.departmentName}","${e.role}","${e.seniorityLevel}",${e.managementHours},${e.projectHours},${e.projectConvertedHours},${e.rdCappedHours},${e.totalConvertedHours},${e.totalPercent}%,${e.managementSalary},${e.seniorityAllowance},${e.projectSalary},${e.performanceBonus ?? 0},${e.rdSalary},${e.totalSalary},"${e.kpiRank || 'Chưa có'}","${statusLabel}","${approver}"`;
      });
      const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `Bao_Cao_Dinh_Muc_Luong_${activePeriod}_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success('Đã xuất file quyết toán định mức giờ công & bảng lương (.CSV) thành công!');
    } else {
      const headers = [
        'Họ và tên,Email,Phòng ban,Tasks hoàn thành,Tổng tasks,Tỷ lệ hoàn thành %,Đúng hạn,Tỷ lệ đúng hạn %,Điểm Task (40đ),Điểm Đúng Hạn (40đ),Điểm Thưởng (20đ),Tổng Điểm,Xếp Loại',
      ];
      const rows = filteredEmployees.map((e) => {
        const name = e.userName || e.name || 'N/A';
        const email = e.userEmail || '';
        const dept = e.departmentName || e.department || 'N/A';
        return `"${name}","${email}","${dept}",${e.completedTasksCount},${e.totalTasksCount},${e.completionRate}%,${e.onTimeTasksCount},${e.onTimeRate}%,${e.taskCompletionScore},${e.onTimeScore},${e.bonusScore},${e.totalScore},"${e.rank}"`;
      });
      const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `Bao_Cao_KPI_${activePeriod}_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success('Đã xuất file báo cáo KPI (.CSV) thành công!');
    }
  };

  const handlePrintReport = () => {
    toast.success('Đang chuẩn bị trang in báo cáo KPI & Quyết toán doanh nghiệp...');
    window.print();
  };

  // Rank badge styling: S - Tím, A - Xanh lá, B - Xanh dương, C - Vàng, D - Đỏ
  const getRankBadgeClass = (rank: string) => {
    const upper = (rank || 'D').toUpperCase().charAt(0);
    switch (upper) {
      case 'S':
        return 'bg-purple-100 text-purple-700 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800 font-black shadow-xs';
      case 'A':
        return 'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 font-black shadow-xs';
      case 'B':
        return 'bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 font-bold shadow-xs';
      case 'C':
        return 'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 font-bold shadow-xs';
      default:
        return 'bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 font-bold shadow-xs';
    }
  };

  return (
    <div className="min-h-screen w-full min-w-0 max-w-full bg-slate-50/60 p-2 sm:p-4 transition-colors duration-200 dark:bg-slate-950 space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 print:hidden">
        <div>
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/30 inline-flex items-center gap-1.5 shadow-sm">
              <Award className="w-4 h-4 text-indigo-500" />
              Đánh Giá Hiệu Suất & Quyết Toán Lương 3P
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Enterprise Hours Norms • 7-Step Workflow • Payroll Calculator
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Quản Trị Định Mức Giờ Công & Tính Lương Doanh Nghiệp
          </h1>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Quy đổi giờ chuẩn (660h - 600h - 500h), quy trình phê duyệt khép kín 7 bước & tính lương 3P tự động.
          </p>
        </div>

        {/* Action Buttons */}
        <div className={`flex flex-wrap items-center gap-3 self-start md:self-center ${activeTab === 'payroll' ? 'hidden' : ''}`}>
          {/* AI VOICE READER BUTTON */}
          <button
            type="button"
            onClick={handleSpeakReport}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-2xl shadow-md transition active:scale-95 cursor-pointer ${
              isSpeaking
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-500/25 ring-4 ring-rose-400/20 animate-pulse'
                : 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-purple-500/25'
            }`}
            title="Nghe tóm tắt báo cáo lương & KPI bằng giọng nói AI"
          >
            {isSpeaking ? (
              <>
                <MicOff className="w-4 h-4 animate-spin" />
                <span>⏹️ Dừng Đọc AI</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4" />
                <span>🎙️ AI Đọc Báo Cáo Lương & Chỉ Tiêu</span>
              </>
            )}
          </button>

          {canManage && (
            <div className="flex items-center gap-2">
              {isPeriodLocked && (
                <>
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Đã chốt lương</span>
                  </span>
                  {(isAdmin || isManager) && (
                    <button
                      type="button"
                      onClick={handleUnlockPayrollPeriod}
                      disabled={isUnlocking}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-sm transition active:scale-95 cursor-pointer disabled:opacity-50"
                      title="Mở khóa kỳ lương để chỉnh sửa số giờ và tính lại KPI"
                    >
                      {isUnlocking ? <Loader2 className="w-3.5 h-3.5 animate-spin text-white" /> : <LockOpen className="w-3.5 h-3.5" />}
                      <span>Mở khóa kỳ</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => { void handleRecalculateKpi(); }}
                disabled={isCalculating || isPeriodLocked}
                className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-indigo-600 to-blue-600 rounded-2xl shadow-md shadow-indigo-500/20 transition hover:from-indigo-500 hover:to-blue-500 active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title={isPeriodLocked ? "Kỳ này đã chốt lương, không thể tính lại để tránh làm sai lệch dữ liệu" : undefined}
              >
                {isCalculating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tính toán lại...</span>
                  </>
                ) : (
                  <>
                    <Calculator className="w-4 h-4" />
                    <span>Tính Lại KPI</span>
                  </>
                )}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handlePrintReport}
            className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-2xl border border-slate-200 bg-white/90 text-slate-700 shadow-sm transition hover:bg-slate-100 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            title="In hoặc Lưu PDF báo cáo doanh nghiệp"
          >
            <Printer className="w-4 h-4 text-indigo-500" />
            <span>In Báo Cáo</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-2xl border border-slate-200 bg-white/90 text-slate-700 shadow-sm transition hover:bg-slate-100 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            title="Xuất dữ liệu Excel CSV"
          >
            <Download className="w-4 h-4 text-emerald-500" />
            <span>Xuất CSV</span>
          </button>
        </div>
      </header>

      {/* Printable Report Header */}
      <div className="hidden print:block text-center border-b pb-4 mb-6">
        <h2 className="text-xl font-bold uppercase">BÁO CÁO ĐỊNH MỨC GIỜ CÔNG & QUYẾT TOÁN LƯƠNG DOANH NGHIỆP</h2>
        <p className="text-sm text-slate-600 mt-1">Kỳ đánh giá: {activeTab === 'payroll' ? payrollPeriod : activePeriod} • Hệ thống Quản trị Doanh nghiệp TaskFlow Enterprise</p>
      </div>

      {/* Filter & Period Toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-4 p-5 rounded-3xl border border-slate-200 bg-white/90 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 backdrop-blur-xl print:hidden ${activeTab === 'payroll' ? 'hidden' : ''}`}>
        <div className="flex flex-wrap items-center gap-3">
          {/* Period Type Switcher */}
          <div className="flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setPeriodType('month')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                periodType === 'month'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              Theo Tháng
            </button>
            <button
              type="button"
              onClick={() => setPeriodType('quarter')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                periodType === 'quarter'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              Theo Quý
            </button>
            <button
              type="button"
              onClick={() => setPeriodType('year')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                periodType === 'year'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              Theo Năm
            </button>
          </div>

          {/* Dynamic Period Input */}
          {periodType === 'month' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            />
          )}

          {periodType === 'quarter' && (
            <div className="flex items-center gap-2">
              <select
                value={selectedQuarter}
                onChange={(e) => setSelectedQuarter(e.target.value)}
                className="text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
              >
                <option value="Q1">Quý 1 (Q1)</option>
                <option value="Q2">Quý 2 (Q2)</option>
                <option value="Q3">Quý 3 (Q3)</option>
                <option value="Q4">Quý 4 (Q4)</option>
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
              >
                <option value="2026">2026</option>
                <option value="2025">2025</option>
              </select>
            </div>
          )}

          {periodType === 'year' && (
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="2026">Năm 2026</option>
              <option value="2025">Năm 2025</option>
            </select>
          )}

          {/* Department Filter (Phân quyền theo Role) */}
          {isAdmin ? (
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[200px] truncate font-medium"
            >
              <option value="ALL">Toàn Bộ Phòng Ban</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : isManager ? (
            <div className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold">
              <Building className="w-3.5 h-3.5 text-indigo-600" />
              <span>
                {departments.find((d) => d.id === user?.departmentId)?.name ||
                  (user as any)?.department?.name ||
                  'Phòng Ban Quản Lý'}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-medium">
              <Building className="w-3.5 h-3.5 text-indigo-500" />
              <span>
                {departments.find((d) => d.id === user?.departmentId)?.name ||
                  (user as any)?.department?.name ||
                  'Phòng Ban Của Bạn'}
              </span>
            </div>
          )}
        </div>

        {/* Search */}
        <div className="relative min-w-[220px]">
          <input
            type="text"
            placeholder="Tìm theo tên, email, phòng..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-3.5 pr-3 py-2 text-xs rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {/* MAIN 4-TAB NAVIGATION BAR */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2 overflow-x-auto pb-1 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('scores')}
          className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap ${
            activeTab === 'scores'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>1. Đánh Giá & Bóc Tách KPI</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('workflow')}
          className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap ${
            activeTab === 'workflow'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>2. Quy Trình Duyệt KPI 7 Bước</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payroll')}
          className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap ${
            activeTab === 'payroll'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <Calculator className="w-4 h-4" />
          <span>{isEmployee ? '3. Phiếu Lương Cá Nhân Của Bạn' : '3. Định Mức Giờ & Tính Lương 3P'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap ${
            activeTab === 'analytics'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>4. Thống Kê Theo Chỉ Tiêu</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: BẢNG ĐÁNH GIÁ & BÓC TÁCH KPI (SCORE BREAKDOWN & LEADERBOARD)        */}
      {/* ========================================================================= */}
      {activeTab === 'scores' && (
        <div className="w-full min-w-0 space-y-8 animate-in fade-in duration-200">
          {/* TOP 3 HONORS LEADERBOARD */}
          {leaderboard.length > 0 && (
            <section className="space-y-4 print:hidden">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-500" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Bảng Vinh Danh Top 3 Nhân Sự Xuất Sắc Kỳ {activePeriod}
                </h2>
              </div>

              <div className="grid gap-6 md:grid-cols-3">
                {leaderboard.map((emp, index) => {
                  const medalConfig =
                    index === 0
                      ? {
                          title: 'Quán Quân KPI',
                          medal: '🥇',
                          badgeColor: 'from-amber-400 to-amber-600 text-white shadow-amber-500/30',
                          border:
                            'border-amber-300 dark:border-amber-500/50 bg-gradient-to-b from-amber-50/50 to-white dark:from-amber-950/20 dark:to-slate-900',
                        }
                      : index === 1
                      ? {
                          title: 'Á Quân KPI',
                          medal: '🥈',
                          badgeColor: 'from-slate-300 to-slate-500 text-white shadow-slate-400/30',
                          border:
                            'border-slate-300 dark:border-slate-600/50 bg-gradient-to-b from-slate-50/50 to-white dark:from-slate-800/20 dark:to-slate-900',
                        }
                      : {
                          title: 'Hạng Ba Xuất Sắc',
                          medal: '🥉',
                          badgeColor: 'from-amber-700 to-amber-900 text-white shadow-amber-800/30',
                          border:
                            'border-amber-700/30 dark:border-amber-800/40 bg-gradient-to-b from-amber-100/20 to-white dark:from-amber-950/10 dark:to-slate-900',
                        };

                  const displayName = emp.userName || emp.name || 'Nhân sự';
                  const displayAvatar = emp.userAvatar || emp.avatar;
                  const displayDept = emp.departmentName || emp.department || 'Chưa phân bổ';

                  return (
                    <div
                      key={emp.id || emp.userId}
                      className={`relative rounded-3xl border p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg ${medalConfig.border}`}
                    >
                      <div className="flex items-center justify-between mb-4">
                        <span
                          className={`px-3 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r shadow-md ${medalConfig.badgeColor}`}
                        >
                          {medalConfig.medal} {medalConfig.title}
                        </span>
                        <span className="text-2xl font-black text-amber-500">#{index + 1}</span>
                      </div>

                      <div className="flex items-center gap-3.5 mb-4">
                        <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white flex items-center justify-center font-bold text-sm shadow-md overflow-hidden shrink-0">
                          {displayAvatar ? (
                            <img src={displayAvatar} alt={displayName} className="h-full w-full object-cover" />
                          ) : (
                            displayName.charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-extrabold text-base text-slate-900 dark:text-white truncate">
                            {displayName}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{displayDept}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-semibold">Điểm KPI Tổng</span>
                          <p className="text-xl font-black text-indigo-600 dark:text-indigo-400">{emp.totalScore}đ</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-semibold">Tỷ Lệ Hoàn Thành</span>
                          {emp.totalTasksCount > 0 ? (
                            <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                              {emp.completedTasksCount}/{emp.totalTasksCount} ({emp.completionRate}%)
                            </p>
                          ) : (
                            <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 pt-1">
                              Chưa có task
                            </p>
                          )}
                        </div>
                      </div>

                      {canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedCertificate({
                              recipientName: displayName,
                              recipientAvatar: displayAvatar,
                              departmentName: displayDept,
                              totalScore: emp.totalScore,
                              rankTitle: medalConfig.title,
                              rankNumber: index + 1,
                              completionRate: emp.completionRate,
                              completedTasksCount: emp.completedTasksCount,
                              totalTasksCount: emp.totalTasksCount,
                              period: activePeriod,
                            })
                          }
                          className="w-full mt-3.5 flex items-center justify-center gap-1.5 py-2 px-3 rounded-2xl text-xs font-bold bg-gradient-to-r from-amber-500 via-amber-600 to-yellow-600 hover:from-amber-600 hover:to-yellow-700 text-white shadow-sm shadow-amber-500/25 transition active:scale-95 cursor-pointer"
                          title="Mở Bằng Khen vinh danh điện tử chuẩn doanh nghiệp"
                        >
                          <span>🎖️</span>
                          <span>Cấp Bằng Khen</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* KPI BREAKDOWN TABLE (ALL EMPLOYEES) */}
          <section className="w-full min-w-0 rounded-3xl border border-slate-200 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/95 backdrop-blur-xl overflow-hidden p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <CheckSquare className="w-5 h-5 text-indigo-500 shrink-0" />
                  <span>
                    {isEmployee
                      ? 'Kết Quả Đánh Giá KPI Cá Nhân Của Bạn'
                      : isManager
                      ? 'Bảng Phân Tích Bóc Tách Điểm KPI Chi Tiết (Phòng Ban)'
                      : 'Bảng Phân Tích Bóc Tách Điểm KPI Chi Tiết Toàn Công Ty'}
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEmployee
                    ? 'Xem chi tiết kết quả đánh giá KPI, tỷ lệ hoàn thành công việc và xếp loại cá nhân.'
                    : 'Bóc tách gọn theo điểm Task (40đ), Đúng hạn (40đ) và Thưởng Manager (20đ).'}
                </p>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                Điểm trung bình toàn phòng: <strong className="text-indigo-600 dark:text-indigo-400">{avgScore}</strong> • Đạt chuẩn (≥80đ): <strong>{targetAchievedCount}</strong> nhân sự
              </div>
            </div>

            <div className="overflow-x-auto w-full rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full min-w-full table-auto text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100/90 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-300 uppercase tracking-wider">
                    <th className="px-3.5 py-2.5 min-w-[200px] sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 shadow-[1px_0_0_0_rgba(226,232,240,0.9)] dark:shadow-[1px_0_0_0_rgba(30,41,59,0.9)]">
                      Nhân sự
                    </th>
                    <th className="px-2 py-2.5 text-center whitespace-nowrap">Hoàn Thành</th>
                    <th className="px-2 py-2.5 text-center whitespace-nowrap">Đúng Hạn</th>
                    <th
                      className="px-2 py-2.5 text-center whitespace-nowrap"
                      title="Điểm Hoàn Thành Task (tối đa 40đ) | Điểm Đúng Hạn (tối đa 40đ) | Điểm Thưởng Manager (tối đa 20đ)"
                    >
                      Bóc Tách Điểm (Task / Hạn / Thưởng)
                    </th>
                    <th className="px-2 py-2.5 text-center whitespace-nowrap">Tổng Điểm</th>
                    <th className="px-2 py-2.5 text-center whitespace-nowrap">Xếp Loại</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400 bg-slate-50/50 dark:bg-slate-900/30">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <HelpCircle className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                          <p className="font-semibold text-slate-600 dark:text-slate-300">
                            Chưa có dữ liệu đánh giá KPI cho kỳ này.
                          </p>
                          <p className="text-xs text-slate-400">
                            Vui lòng bấm nút "Tính Lại KPI" ở phía trên để hệ thống tự động bóc tách và xếp hạng đội ngũ.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp) => {
                      const displayName = emp.userName || emp.name || 'Nhân sự';
                      const displayAvatar = emp.userAvatar || emp.avatar;
                      const displayEmail = emp.userEmail || '';
                      const displayDept = emp.departmentName || emp.department || 'Chưa phân bổ';

                      const isEditingBonus = editingBonusUserId === emp.userId;

                      return (
                        <tr
                          key={emp.id || emp.userId}
                          className="group/row bg-white transition hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/80"
                        >
                          <td className="px-3.5 py-2.5 min-w-[200px] sticky left-0 z-10 bg-white dark:bg-slate-900 group-hover/row:bg-slate-50 dark:group-hover/row:bg-slate-800/80 transition-colors shadow-[1px_0_0_0_rgba(226,232,240,0.8)] dark:shadow-[1px_0_0_0_rgba(30,41,59,0.9)]">
                            <div
                              className="flex items-center gap-2.5 min-w-0"
                              title={`${displayName}${displayEmail ? ` (${displayEmail})` : ''} • ${displayDept}`}
                            >
                              <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-600 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-sm overflow-hidden">
                                {displayAvatar ? (
                                  <img src={displayAvatar} alt={displayName} className="h-full w-full object-cover" />
                                ) : (
                                  displayName.charAt(0).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 dark:text-white block text-xs whitespace-nowrap">
                                  {displayName}
                                </span>
                                <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium block whitespace-nowrap">
                                  {displayDept}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            {emp.totalTasksCount > 0 ? (
                              <div className="leading-tight">
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {emp.completedTasksCount}/{emp.totalTasksCount}
                                </span>
                                <span className="block text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                  ({emp.completionRate}%)
                                </span>
                              </div>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-400">
                                Chưa có task
                              </span>
                            )}
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            {emp.completedTasksCount > 0 ? (
                              <div className="leading-tight">
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {emp.onTimeTasksCount}/{emp.completedTasksCount}
                                </span>
                                <span className="block text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                  ({emp.onTimeRate}%)
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-400">
                                {emp.totalTasksCount > 0 ? '0/0 (0%)' : '—'}
                              </span>
                            )}
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            {isEditingBonus ? (
                              <div className="inline-flex items-center justify-center gap-1">
                                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                  {emp.taskCompletionScore}đ
                                </span>
                                <span className="text-slate-300">|</span>
                                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                                  {emp.onTimeScore}đ
                                </span>
                                <span className="text-slate-300">|</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="20"
                                  step="0.5"
                                  value={bonusInputVal}
                                  onChange={(e) => setBonusInputVal(Number(e.target.value))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveBonus(emp.userId);
                                    if (e.key === 'Escape') setEditingBonusUserId(null);
                                  }}
                                  className="w-12 px-1.5 py-0.5 text-xs rounded-md border border-indigo-400 bg-white dark:bg-slate-800 text-center font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveBonus(emp.userId)}
                                  disabled={isSavingBonus}
                                  className="p-1 rounded-md bg-emerald-500 text-white hover:bg-emerald-600 transition cursor-pointer"
                                  title="Lưu điểm thưởng"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingBonusUserId(null)}
                                  className="p-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-600 hover:bg-slate-300 transition cursor-pointer"
                                  title="Hủy"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div
                                className="inline-flex items-center justify-center gap-1 group/bonus"
                                title={`Điểm Hoàn Thành Task: ${emp.taskCompletionScore}/40đ | Điểm Đúng Hạn: ${emp.onTimeScore}/40đ | Điểm Thưởng Manager: +${emp.bonusScore}/20đ`}
                              >
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px]">
                                  {emp.taskCompletionScore}đ
                                </span>
                                <span className="text-slate-300 dark:text-slate-600 text-[11px]">|</span>
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold text-[11px]">
                                  {emp.onTimeScore}đ
                                </span>
                                <span className="text-slate-300 dark:text-slate-600 text-[11px]">|</span>
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold text-[11px]">
                                  +{emp.bonusScore}đ
                                </span>
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBonusUserId(emp.userId);
                                      setBonusInputVal(emp.bonusScore);
                                    }}
                                    className="opacity-60 group-hover/bonus:opacity-100 p-0.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition cursor-pointer"
                                    title="Chỉnh sửa điểm thưởng Manager (0-20đ)"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            <span className="text-sm font-black text-slate-900 dark:text-white">
                              {emp.totalScore}đ
                            </span>
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            <span
                              className={`whitespace-nowrap inline-flex items-center justify-center px-2 py-0.5 text-[11px] font-bold leading-none rounded-full border ${getRankBadgeClass(
                                emp.rank
                              )}`}
                            >
                              Hạng {emp.rank}
                            </span>
                          </td>

                          <td className="px-2.5 py-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                              {canManage ? (
                                <button
                                  type="button"
                                  onClick={() => setAiFeedbackTarget(emp)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition cursor-pointer shadow-2xs ${
                                    emp.aiFeedback
                                      ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                                      : 'border-purple-300 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-purple-500/20'
                                  }`}
                                  title={
                                    emp.aiFeedback
                                      ? 'Xem hoặc chỉnh sửa nhận xét & kế hoạch cải thiện KPI'
                                      : 'Mở AI phân tích & tạo nhận xét KPI cho nhân sự này'
                                  }
                                >
                                  <Sparkles
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      emp.aiFeedback
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-amber-300'
                                    }`}
                                  />
                                  <span>{emp.aiFeedback ? 'Xem/Sửa Nhận Xét' : '✨ AI Nhận Xét'}</span>
                                </button>
                              ) : isEmployee && emp.userId === user?.id ? (
                                <button
                                  type="button"
                                  onClick={() => setAiFeedbackTarget(emp)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 transition cursor-pointer shadow-2xs"
                                  title="Xem nhận xét & kế hoạch cải thiện KPI của bạn (Chỉ xem)"
                                >
                                  <ListChecks className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                                  <span>Xem Nhận Xét & Kế Hoạch Cải Thiện</span>
                                </button>
                              ) : null}

                              <button
                                type="button"
                                onClick={() => handleViewDetail(emp)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer shadow-2xs"
                                title="Xem phân tích chi tiết & lịch sử đánh giá"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                                <span>Chi tiết</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* EMPLOYEE READ-ONLY FEEDBACK CARD (CHỈ HIỂN THỊ CHO CHÍNH BẢN GHI CỦA USER ĐANG ĐĂNG NHẬP) */}
          {isEmployee && myKpiRecord && myKpiRecord.userId === user?.id && (
            <section className="rounded-3xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-br from-white via-indigo-50/30 to-purple-50/30 dark:from-slate-900 dark:via-indigo-950/20 dark:to-slate-900 shadow-sm p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <ListChecks className="w-5 h-5 text-indigo-500" />
                      <span>Xem Nhận Xét & Kế Hoạch Cải Thiện</span>
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <Lock className="w-3 h-3" />
                      Chỉ xem • Kỳ {activePeriod}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Nhận xét đánh giá KPI chính thức từ Quản lý dành riêng cho hồ sơ của bạn ({myKpiRecord.userName || user?.name}).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setAiFeedbackTarget(myKpiRecord)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-slate-700 transition cursor-pointer shadow-xs shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Xem Nhận Xét & Kế Hoạch Cải Thiện</span>
                </button>
              </div>

              {myKpiRecord.aiFeedback ? (
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-1.5">
                    <h4 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 uppercase tracking-wide">
                      <CheckCircle2 className="w-4 h-4" />
                      Điểm Mạnh (Strengths)
                    </h4>
                    <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {myKpiRecord.aiFeedback.strengths}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-1.5">
                    <h4 className="text-xs font-extrabold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 uppercase tracking-wide">
                      <AlertTriangle className="w-4 h-4" />
                      Hạn Chế Cần Khắc Phục
                    </h4>
                    <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {myKpiRecord.aiFeedback.weaknesses}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-1.5">
                    <h4 className="text-xs font-extrabold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5 uppercase tracking-wide">
                      <ListChecks className="w-4 h-4" />
                      Kế Hoạch Hành Động
                    </h4>
                    <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {myKpiRecord.aiFeedback.actionPlan}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 text-center text-xs text-slate-500 dark:text-slate-400">
                  Quản lý chưa cập nhật nhận xét & kế hoạch cải thiện KPI cho bạn trong kỳ {activePeriod}.
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: LƯU ĐỒ QUY TRÌNH DUYỆT KPI 7 BƯỚC (ENTERPRISE 7-STEP WORKFLOW)        */}
      {/* ========================================================================= */}
      {activeTab === 'workflow' && (
        <section className="space-y-6 animate-in fade-in duration-200">
          {/* Workflow Header Banner */}
          <div className="p-6 rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="px-3 py-1 rounded-full text-xs font-black bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                  ENTERPRISE 7-STEP WORKFLOW
                </span>
                <span className="text-xs text-indigo-200">Chuẩn Quản Trị Khép Kín Doanh Nghiệp</span>
              </div>
              <h2 className="text-xl md:text-2xl font-black tracking-tight">
                Lưu Đồ Quy Trình Đánh Giá KPI & Quyết Toán Lương 7 Bước
              </h2>
              <p className="text-xs text-indigo-200/90 mt-1 max-w-2xl">
                Quy trình tự động hóa luồng phê duyệt từ: Nhân viên đăng ký -&gt; PM phân bổ định mức -&gt; Nghiệm thu Task -&gt; Đánh giá KPI -&gt; HR tổng hợp -&gt; Tổng Giám Đốc Dương Chí Du phê duyệt -&gt; Kế toán chi trả.
              </p>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleWorkflowAction(1, 'RESET')}
                  disabled={isUpdatingStep}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/20 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>🔄 Đặt Lại Từ Đầu (Về Bước 1)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const currentActive = workflowData?.steps?.find((s) => s.status === 'IN_PROGRESS');
                    if (currentActive) {
                      handleWorkflowAction(currentActive.stepNumber, 'APPROVE');
                    } else {
                      toast.success('Tất cả 7 bước quy trình đã hoàn thành xuất sắc!');
                    }
                  }}
                  disabled={isUpdatingStep}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-black rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white shadow-md shadow-emerald-500/30 transition cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>Duyệt & Chuyển Bước Kế Tiếp</span>
                </button>
              </div>
            )}
          </div>

          {/* Sơ đồ Stepper 7 Bước Tương Tác */}
          <div className="grid grid-cols-1 gap-4">
            {(workflowData?.steps || []).map((step, idx) => {
              const isCompleted = step.status === 'COMPLETED';
              const isInProgress = step.status === 'IN_PROGRESS';
              const isPending = step.status === 'PENDING';

              return (
                <div
                  key={step.stepNumber}
                  onClick={() => {
                    if (canManage && !isUpdatingStep) {
                      handleWorkflowAction(step.stepNumber, 'SET_ACTIVE');
                    }
                  }}
                  className={`p-5 rounded-3xl border transition shadow-sm ${
                    canManage ? 'cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-500' : 'cursor-default'
                  } ${
                    isCompleted
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                      : isInProgress
                      ? 'bg-white dark:bg-slate-900 border-indigo-400 dark:border-indigo-600 ring-2 ring-indigo-500/20 shadow-md'
                      : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-80'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-4">
                      {/* Step Number Circle */}
                      <div
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 shadow-sm ${
                          isCompleted
                            ? 'bg-emerald-600 text-white'
                            : isInProgress
                            ? 'bg-indigo-600 text-white animate-pulse'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {isCompleted ? <Check className="w-5 h-5" /> : step.stepNumber}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                            BƯỚC {step.stepNumber}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                              isCompleted
                                ? 'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300'
                                : isInProgress
                                ? 'bg-indigo-100 text-indigo-700 border-indigo-300 dark:bg-indigo-950 dark:text-indigo-300'
                                : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {isCompleted ? '✓ ĐÃ HOÀN THÀNH' : isInProgress ? '● ĐANG THỰC HIỆN' : '○ CHỜ PHÊ DUYỆT'}
                          </span>
                        </div>

                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                          {step.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            Đơn vị thực hiện: <strong className="text-slate-700 dark:text-slate-200">{step.department}</strong>
                          </span>
                          <span>•</span>
                          <span>
                            Hạn chót: <strong className="text-indigo-600 dark:text-indigo-400">{step.deadline}</strong>
                          </span>
                          {step.approvedAt && (
                            <>
                              <span>•</span>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                Nghiệm thu: {new Date(step.approvedAt).toLocaleDateString('vi-VN')}
                              </span>
                            </>
                          )}
                        </div>

                        {step.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 italic pt-1">
                            "{step.notes}"
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Step Action Button */}
                    <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                      {isCompleted ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWorkflowAction(step.stepNumber, 'SET_ACTIVE');
                          }}
                          disabled={isUpdatingStep}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 transition cursor-pointer"
                        >
                          Mở lại bước này
                        </button>
                      ) : isInProgress ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWorkflowAction(step.stepNumber, 'APPROVE');
                          }}
                          disabled={isUpdatingStep}
                          className="px-4 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 text-white shadow-md shadow-emerald-500/20 transition cursor-pointer active:scale-95 flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Duyệt Hoàn Tất Bước {step.stepNumber}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWorkflowAction(step.stepNumber, 'SET_ACTIVE');
                          }}
                          disabled={isUpdatingStep}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 transition cursor-pointer"
                        >
                          Kích hoạt bước này
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Workflow Sign-off Footer Card */}
          <div className="p-6 rounded-3xl border border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              <h3 className="text-sm font-black uppercase text-slate-900 dark:text-white">
                Luồng Phê Duyệt Khép Kín Doanh Nghiệp (Sign-Off Chain)
              </h3>
            </div>

            {(() => {
              const activeStep = workflowData?.steps?.find((s) => s.status === 'IN_PROGRESS')?.stepNumber || 6;
              const allDone = workflowData?.steps?.every((s) => s.status === 'COMPLETED');

              return (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs">
                  <div className={`p-3 rounded-2xl border ${activeStep === 1 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800' : activeStep > 1 || allDone ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}>
                    <span className="text-[10px] text-slate-400 block font-bold">1. Nhân viên</span>
                    <strong className="text-slate-800 dark:text-slate-200 block mt-1">Đăng ký & Báo cáo</strong>
                    {activeStep === 1 ? (
                      <span className="text-[10px] text-indigo-600 font-black block mt-1 animate-pulse">● Đang thực hiện</span>
                    ) : activeStep > 1 || allDone ? (
                      <span className="text-[10px] text-emerald-600 font-bold block mt-1">✓ Hoàn tất</span>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">○ Chờ duyệt</span>
                    )}
                  </div>

                  <div className={`p-3 rounded-2xl border ${activeStep >= 2 && activeStep <= 4 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800' : activeStep > 4 || allDone ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}>
                    <span className="text-[10px] text-slate-400 block font-bold">2. Quản lý PM</span>
                    <strong className="text-slate-800 dark:text-slate-200 block mt-1">Giao định mức & Chấm điểm</strong>
                    {activeStep >= 2 && activeStep <= 4 ? (
                      <span className="text-[10px] text-indigo-600 font-black block mt-1 animate-pulse">● Đang thực hiện</span>
                    ) : activeStep > 4 || allDone ? (
                      <span className="text-[10px] text-emerald-600 font-bold block mt-1">✓ Đã duyệt</span>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">○ Chờ duyệt</span>
                    )}
                  </div>

                  <div className={`p-3 rounded-2xl border ${activeStep === 5 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800' : activeStep > 5 || allDone ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}>
                    <span className="text-[10px] text-slate-400 block font-bold">3. Phòng HR & PMO</span>
                    <strong className="text-slate-800 dark:text-slate-200 block mt-1">Tổng hợp tỷ lệ đạt chỉ tiêu</strong>
                    {activeStep === 5 ? (
                      <span className="text-[10px] text-indigo-600 font-black block mt-1 animate-pulse">● Đang tổng hợp</span>
                    ) : activeStep > 5 || allDone ? (
                      <span className="text-[10px] text-emerald-600 font-bold block mt-1">✓ Đã chốt</span>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">○ Chờ duyệt</span>
                    )}
                  </div>

                  <div className={`p-3 rounded-2xl border ${activeStep === 6 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800 ring-2 ring-indigo-500/20' : activeStep > 6 || allDone ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 block font-black">4. Tổng Giám Đốc</span>
                    <strong className="text-indigo-900 dark:text-white block mt-1">Dương Chí Du</strong>
                    {activeStep === 6 ? (
                      <span className="text-[10px] text-indigo-600 font-black block mt-1 animate-pulse">● Đang ký số</span>
                    ) : activeStep > 6 || allDone ? (
                      <span className="text-[10px] text-emerald-600 font-bold block mt-1">✓ Đã ký duyệt</span>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">○ Chờ phê duyệt</span>
                    )}
                  </div>

                  <div className={`p-3 rounded-2xl border ${activeStep === 7 ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800' : allDone ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}>
                    <span className="text-[10px] text-slate-400 block font-bold">5. Kế toán</span>
                    <strong className="text-slate-800 dark:text-slate-200 block mt-1">Chi trả lương 3P</strong>
                    {allDone ? (
                      <span className="text-[10px] text-emerald-600 font-bold block mt-1">✓ Đã chuyển khoản</span>
                    ) : activeStep === 7 ? (
                      <span className="text-[10px] text-indigo-600 font-black block mt-1 animate-pulse">● Đang chi trả</span>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">○ Chờ chuyển khoản</span>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {activeTab === 'payroll' && (
        <PayrollTab
          role={user?.role || ''}
          currentUserId={user?.id}
          departmentId={user?.departmentId}
          departmentName={user?.department?.name}
          departments={departments}
          period={payrollPeriod}
          monthValue={payrollPeriod}
          onMonthChange={setPayrollPeriod}
          records={payrollRecords}
          isLoading={isLoadingPayroll}
          isError={isPayrollError}
          isPeriodLocked={isPeriodLocked}
          hasConfirmedRecords={hasConfirmedRecords}
          lockedAt={!Array.isArray(payrollData) ? payrollData?.lockedAt ?? null : null}
          lockedBy={!Array.isArray(payrollData) ? payrollData?.lockedBy ?? null : null}
          isCalculating={isCalculating}
          isRecalculatingLocked={isRecalculatingLocked}
          isConfirming={isConfirming}
          isConfirmingAll={isConfirmingAll}
          isUnlocking={isUnlocking}
          isExporting={isExportingPayroll}
          recalcLockedChanges={recalcLockedChanges}
          onRetry={() => { void refetchPayroll(); }}
          onRecalculate={() => { void handleRecalculateKpi(payrollPeriod, isManager && user?.departmentId ? user.departmentId : 'ALL'); }}
          onRecalculateLocked={handleRecalculateLockedPayroll}
          onConfirm={(record) => { void handleConfirmPayroll(record); }}
          onConfirmAll={() => { void handleConfirmAllPayroll(); }}
          onUnlock={() => { void handleUnlockPayrollPeriod(); }}
          onExportExcel={() => { void handleExportPayrollExcel(); }}
          onPrint={handlePrintReport}
          onOpenPayslip={openPayrollPayslip}
        />
      )}
      {/* ========================================================================= */}
      {/* TAB 4: THỐNG KÊ BÁO CÁO THEO CHỈ TIÊU (TARGET VS ACTUAL ANALYTICS)        */}
      {/* ========================================================================= */}
      {activeTab === 'analytics' && (
        <section className="space-y-6 animate-in fade-in duration-200">
          {/* Target vs Actual Overview Cards (Đồng bộ trực tiếp theo thời gian thực) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* 1. Chỉ tiêu Quản trị */}
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase">Chỉ Tiêu Quản Trị & Vận Hành</span>
                <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">Chuẩn 660h</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {tab4Stats.avgMgmtHours}h
                </span>
                <span className="text-xs text-slate-500 font-medium">trung bình / nhân sự</span>
              </div>
              {/* Dual Bar Visual */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-500">Mục tiêu giao: 660h</span>
                  <span className="font-bold text-indigo-600">100%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-slate-400 dark:bg-slate-600 w-full" />
                </div>
                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-slate-500">Thực tế đạt được</span>
                  <span className="font-bold text-emerald-600">
                    {tab4Stats.avgMgmtHours}h / 660h ({tab4Stats.avgMgmtPercent}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, tab4Stats.avgMgmtPercent)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Chỉ tiêu Thực thi Dự án */}
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase">Chỉ Tiêu Dự Án Trọng Điểm</span>
                <span className="text-xs font-black text-purple-600 dark:text-purple-400">Chuẩn 600h (200h × 3)</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {tab4Stats.avgProjConvHours}h
                </span>
                <span className="text-xs text-slate-500 font-medium">quy đổi chuẩn / nhân sự</span>
              </div>
              {/* Dual Bar Visual */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-500">Mục tiêu giao: 600h chuẩn</span>
                  <span className="font-bold text-purple-600">100%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-slate-400 dark:bg-slate-600 w-full" />
                </div>
                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-slate-500">Thực tế đạt được</span>
                  <span className="font-bold text-purple-500">
                    {tab4Stats.avgProjConvHours}h / 600h ({tab4Stats.avgProjPercent}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-purple-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, tab4Stats.avgProjPercent)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 3. Chỉ tiêu Nghiên cứu R&D */}
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase">Chỉ Tiêu R&D & Sáng Kiến</span>
                <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">Trần 500h</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {tab4Stats.avgRdHours}h
                </span>
                <span className="text-xs text-slate-500 font-medium">trung bình nhận thưởng</span>
              </div>
              {/* Dual Bar Visual */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-500">Mục tiêu giao: 500h trần</span>
                  <span className="font-bold text-emerald-600">100%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-slate-400 dark:bg-slate-600 w-full" />
                </div>
                <div className="flex justify-between text-[11px] pt-1">
                  <span className="text-slate-500">Thực tế đạt được</span>
                  <span className="font-bold text-emerald-500">
                    {tab4Stats.avgRdHours}h / 500h ({tab4Stats.avgRdPercent}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (tab4Stats.avgRdHours / 500) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Target vs Actual Comparison Ranking Table */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-indigo-600" />
                  Bảng Xếp Hạng Tỷ Lệ Đạt Chỉ Tiêu Định Mức & Lương Thưởng Quy Đổi
                </h3>
                <p className="text-xs text-slate-500">
                  Đối sánh chi tiết: [Chỉ Tiêu Giao (660h - 600h - 500h)] vs [Thực Tế Đạt Được] của từng nhân viên (Cập nhật thời gian thực).
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất Báo Cáo Quyết Toán (CSV)</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="min-w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold uppercase border-b border-slate-200 dark:border-slate-700">
                    <th className="py-3 px-3 text-center w-12">Hạng</th>
                    <th className="py-3 px-4">Nhân Sự & Đơn Vị</th>
                    <th className="py-3 px-3 text-center">Đạt Chỉ Tiêu Dự Án (%)</th>
                    <th className="py-3 px-3 text-center">Đạt Chỉ Tiêu R&D (%)</th>
                    <th className="py-3 px-3 text-center">Đạt Định Mức Toàn Diện (%)</th>
                    <th className="py-3 px-3 text-center">Xếp Loại KPI</th>
                    <th className="py-3 px-4 text-right">Lương Thưởng Quy Đổi</th>
                    <th className="py-3 px-3 text-center">Trạng Thái</th>
                    <th className="py-3 px-3 text-center">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {filteredPayrolls
                    .sort((a, b) => b.totalPercent - a.totalPercent)
                    .map((item, idx) => (
                      <tr
                        key={item.userId}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition bg-white/40 dark:bg-slate-900/40"
                      >
                        <td className="py-3 px-3 text-center font-black text-indigo-600 dark:text-indigo-400">
                          {idx === 0 ? '🥇 #1' : idx === 1 ? '🥈 #2' : idx === 2 ? '🥉 #3' : `#${idx + 1}`}
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="h-7 w-7 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0 overflow-hidden">
                              {item.userAvatar ? (
                                <img src={item.userAvatar} alt={item.userName} className="h-full w-full object-cover" />
                              ) : (
                                item.userName.charAt(0)
                              )}
                            </div>
                            <div>
                              <strong className="text-slate-900 dark:text-white block">{item.userName}</strong>
                              <span className="text-[11px] text-slate-400 block">{item.departmentName}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 text-center">
                          <span className="font-bold text-purple-600 dark:text-purple-400">
                            {item.projectConvertedHours}/600h ({item.projectPercent}%)
                          </span>
                        </td>

                        <td className="py-3 px-3 text-center">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {item.rdCappedHours}/500h ({item.rdPercent}%)
                          </span>
                        </td>

                        <td className="py-3 px-3 text-center">
                          <span
                            className={`font-black text-sm ${
                              item.totalPercent >= 100
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : item.totalPercent >= 80
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {item.totalPercent}%
                          </span>
                          <span className="block text-[10px] text-slate-400">({item.totalConvertedHours}/1,760h)</span>
                        </td>

                        <td className="py-3 px-3 text-center">
                          <span
                            className={`whitespace-nowrap inline-flex items-center justify-center min-w-[70px] px-2 py-0.5 rounded-full text-[11px] font-bold border ${getRankBadgeClass(
                              item.kpiRank || 'C'
                            )}`}
                          >
                            {item.kpiRank ? `Hạng ${item.kpiRank}` : 'Chưa có'}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right font-bold tabular-nums text-indigo-600 dark:text-indigo-400 text-sm">
                          {item.totalSalary.toLocaleString('vi-VN')} đ
                        </td>

                        <td className="py-3 px-3 text-center">
                          {item.status === 'CONFIRMED' || isPeriodLocked ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300">
                              ✅ Đã chốt
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300">
                              ⏳ Tạm tính
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => setSelectedPayslipRecord(item)}
                            className="px-2.5 py-1 text-xs font-bold rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 transition cursor-pointer"
                          >
                            📄 Phiếu lương
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* DETAIL & HISTORY MODAL */}
      <AnimatePresence>
        {selectedUserDetail && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-6 max-h-[90vh] overflow-y-auto"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 text-white flex items-center justify-center font-bold text-base shadow-md overflow-hidden">
                    {selectedUserDetail.userAvatar || selectedUserDetail.avatar ? (
                      <img
                        src={(selectedUserDetail.userAvatar || selectedUserDetail.avatar)!}
                        alt="Avatar"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (selectedUserDetail.userName || selectedUserDetail.name || 'U').charAt(0).toUpperCase()
                    )}
                  </div>
                  <div>
                    <h3 className="font-extrabold text-lg text-slate-900 dark:text-white">
                      {selectedUserDetail.userName || selectedUserDetail.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedUserDetail.userEmail || ''} • {selectedUserDetail.departmentName || selectedUserDetail.department}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* KPI Period Score Breakdown */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Bóc Tách Điểm Kỳ {activePeriod}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-900/40">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Task Hoàn Thành (40%)</span>
                    <strong className="text-base font-extrabold text-indigo-600 dark:text-indigo-400">
                      {selectedUserDetail.taskCompletionScore} / 40đ
                    </strong>
                    <span className="block text-[10px] text-slate-400 mt-0.5">
                      {selectedUserDetail.completedTasksCount}/{selectedUserDetail.totalTasksCount} tasks ({selectedUserDetail.completionRate}%)
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Đúng Hạn (40%)</span>
                    <strong className="text-base font-extrabold text-blue-600 dark:text-blue-400">
                      {selectedUserDetail.onTimeScore} / 40đ
                    </strong>
                    <span className="block text-[10px] text-slate-400 mt-0.5">
                      {selectedUserDetail.onTimeTasksCount} on-time ({selectedUserDetail.onTimeRate}%)
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Thưởng Manager (20%)</span>
                    <strong className="text-base font-extrabold text-amber-600 dark:text-amber-400">
                      +{selectedUserDetail.bonusScore} / 20đ
                    </strong>
                    <span className="block text-[10px] text-slate-400 mt-0.5">Điểm cộng chuyên cần</span>
                  </div>

                  <div className="p-3 rounded-2xl bg-purple-50/60 dark:bg-purple-950/30 border border-purple-200/60 dark:border-purple-900/40">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Tổng Điểm & Hạng</span>
                    <strong className="text-base font-black text-purple-600 dark:text-purple-400">
                      {selectedUserDetail.totalScore}đ
                    </strong>
                    <span className={`whitespace-nowrap inline-flex items-center justify-center min-w-[76px] mt-1 px-2.5 py-1 rounded-full text-xs font-bold leading-none border ${getRankBadgeClass(selectedUserDetail.rank)}`}>
                      Hạng {selectedUserDetail.rank}
                    </span>
                  </div>
                </div>
              </div>

              {/* AI Performance Review & Structured Feedback Section (Strict RBAC) */}
              {(canManage || (isEmployee && selectedUserDetail.userId === user?.id)) && (
              <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-purple-500 animate-pulse" />
                      {canManage ? 'Cố Vấn & Đánh Giá Hiệu Suất AI' : 'Nhận Xét & Kế Hoạch Cải Thiện KPI'}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {canManage
                        ? 'Phân tích chuyên sâu điểm mạnh, hạn chế & kế hoạch hành động cho nhân sự'
                        : 'Thông tin nhận xét & kế hoạch cải thiện chính thức từ Quản lý (Chỉ xem)'}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAiFeedbackTarget(selectedUserDetail)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 shadow-md shadow-purple-500/25 active:scale-95 transition cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>{selectedUserDetail.aiFeedback ? 'Xem/Sửa Nhận Xét' : '✨ AI Nhận Xét'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleGenerateAiReview}
                        disabled={isLoadingAiReview}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold border border-purple-200 dark:border-purple-800 bg-purple-50 hover:bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 transition cursor-pointer disabled:opacity-60"
                      >
                        {isLoadingAiReview ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Đang tạo...</span>
                          </>
                        ) : (
                          <span>Xem nhanh AI</span>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Persisted Structured AI Feedback Card */}
                {selectedUserDetail.aiFeedback ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 space-y-1">
                      <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 uppercase block">
                        Điểm Mạnh
                      </span>
                      <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {selectedUserDetail.aiFeedback.strengths}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 space-y-1">
                      <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-400 uppercase block">
                        Hạn Chế
                      </span>
                      <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {selectedUserDetail.aiFeedback.weaknesses}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-1">
                      <span className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-400 uppercase block">
                        Kế Hoạch Hành Động
                      </span>
                      <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {selectedUserDetail.aiFeedback.actionPlan}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">
                    Chưa có nhận xét chính thức được lưu cho kỳ {activePeriod}.
                  </p>
                )}

                {/* AI Review Content Frame with Glowing Icon & Copy Button (Admin/Manager quick preview) */}
                {canManage && aiReviewText && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-3xl bg-gradient-to-br from-indigo-50/80 via-purple-50/60 to-pink-50/40 dark:from-indigo-950/40 dark:via-purple-950/30 dark:to-slate-900 border border-purple-200/80 dark:border-purple-800/60 shadow-inner space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white shadow-md shadow-purple-500/40 ring-4 ring-purple-400/20 animate-pulse">
                          <Sparkles className="w-4 h-4 text-amber-300" />
                        </div>
                        <div>
                          <h5 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                            Bản Nhận Xét Chuẩn Nhân Sự (HR AI)
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              Gemini AI
                            </span>
                          </h5>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Đánh giá dựa trên chỉ số thực tế kỳ {activePeriod} của {selectedUserDetail.userName || selectedUserDetail.name}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyAiReview}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 shadow-xs active:scale-95 transition cursor-pointer shrink-0"
                      >
                        {isCopiedReview ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-600 font-bold">Đã sao chép</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                            <span>Sao chép nhận xét</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-purple-100 dark:border-purple-900/50 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed font-medium shadow-xs">
                      {aiReviewText}
                    </div>
                  </motion.div>
                )}
              </div>
              )}

              {/* History Table */}
              <div className="space-y-3 pt-1">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <History className="w-4 h-4 text-indigo-500" />
                  Lịch Sử Đánh Giá Các Kỳ Gần Nhất
                </h4>

                {isLoadingHistory ? (
                  <div className="flex items-center justify-center p-8">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                  </div>
                ) : userHistoryLogs.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4 border border-dashed rounded-2xl border-slate-200 dark:border-slate-800">
                    Chưa có lịch sử các kỳ trước đó cho nhân sự này.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                    <table className="min-w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-bold uppercase">
                        <tr>
                          <th className="py-2.5 px-3">Kỳ Đánh Giá</th>
                          <th className="py-2.5 px-3 text-center">Hoàn Thành</th>
                          <th className="py-2.5 px-3 text-center">Đúng Hạn</th>
                          <th className="py-2.5 px-3 text-center">Tổng Điểm</th>
                          <th className="py-2.5 px-3 text-center min-w-[90px] whitespace-nowrap">Xếp Loại</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {userHistoryLogs.map((log: any) => (
                          <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                            <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">{log.period}</td>
                            <td className="py-2 px-3 text-center">{log.tasksCompleted}</td>
                            <td className="py-2 px-3 text-center">{log.tasksOnTime}</td>
                            <td className="py-2 px-3 text-center font-bold text-indigo-600 dark:text-indigo-400">{log.totalScore}đ</td>
                            <td className="py-2 px-3 text-center min-w-[90px] whitespace-nowrap">
                              <span className={`whitespace-nowrap inline-flex items-center justify-center min-w-[76px] px-2 py-0.5 rounded-full text-xs font-bold leading-none border ${getRankBadgeClass(log.rank)}`}>
                                Hạng {log.rank}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 transition"
                >
                  Đóng
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Printable Report Signatures */}
      <div className="hidden print:grid grid-cols-3 gap-6 text-center pt-8 text-xs">
        <div>
          <p className="font-bold uppercase">Người Lập Biểu</p>
          <p className="text-slate-400 mt-12">(Ký và ghi rõ họ tên)</p>
        </div>
        <div>
          <p className="font-bold uppercase">Trưởng Phòng Ban</p>
          <p className="text-slate-400 mt-12">(Ký và ghi rõ họ tên)</p>
        </div>
        <div>
          <p className="font-bold uppercase">Giám Đốc Phê Duyệt</p>
          <p className="text-slate-400 mt-12">(Ký và đóng dấu)</p>
        </div>
      </div>

      {/* MODAL CẤP BẰNG KHEN VINH DANH ĐIỆN TỬ */}
      <KpiCertificateModal
        isOpen={Boolean(selectedCertificate)}
        onClose={() => setSelectedCertificate(null)}
        data={selectedCertificate}
      />

      {/* MODAL AI NHẬN XÉT & GỢI Ý CẢI THIỆN KPI (RBAC 3 ROLE) */}
      <KpiAiFeedbackModal
        isOpen={Boolean(aiFeedbackTarget)}
        onClose={() => setAiFeedbackTarget(null)}
        employee={aiFeedbackTarget}
        period={activePeriod}
        canManage={canManage}
        currentUserId={user?.id}
        onSaved={handleAiFeedbackSaved}
      />

      {/* MODAL XUẤT PHIẾU LƯƠNG ĐIỆN TỬ DOANH NGHIỆP */}
      <EnterprisePayslipModal
        isOpen={Boolean(selectedPayslipRecord)}
        onClose={() => setSelectedPayslipRecord(null)}
        record={selectedPayslipRecord}
        period={selectedPayslipPeriod}
      />
    </div>
  );
};

export default KpiPage;
