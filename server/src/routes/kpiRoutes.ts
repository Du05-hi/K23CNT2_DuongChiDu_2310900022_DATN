import express from 'express';
import {
  calculateKPI,
  getKpiDashboard,
  getUserKpiHistory,
  getLeaderboard,
  exportKpiExcel,
  getKpiReport,
  getKpiList,
  getMyKpi,
  updateKpiBonus,
  generateAiKpiReview,
  saveAiKpiFeedback,
  getEnterprisePayroll,
  calculateEnterprisePayrollSimulation,
  simulatePayrollWhatIf,
  confirmEnterprisePayroll,
  confirmAllEnterprisePayroll,
  lockPayrollPeriod,
  unlockPayrollPeriod,
  recalculateLockedPayroll,
  getEnterpriseWorkflow,
  updateEnterpriseWorkflowStep,
} from '../controllers/kpiController';
import { authenticateToken, authorizeRoles } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validate';
import {
  payrollPeriodSchema,
  payrollWhatIfSchema,
  recalculateLockedPayrollSchema,
} from '../validators/schemas';

const router = express.Router();

// Yêu cầu xác thực tài khoản cho toàn bộ phân hệ KPI
router.use(authenticateToken);

// Danh sách điểm KPI đầy đủ toàn bộ nhân sự (GET /api/kpi & GET /api/kpi/report)
// EMPLOYEE được phép gọi nhưng controller getKpiList bắt buộc lọc where.userId = req.user.id
router.get('/', authorizeRoles('ADMIN', 'MANAGER', 'EMPLOYEE'), getKpiList);
router.get('/report', authorizeRoles('ADMIN', 'MANAGER', 'EMPLOYEE'), getKpiList);

// KPI cá nhân của user đang đăng nhập
router.get('/my-kpi', getMyKpi);

// 1. Xem bảng xếp hạng thi đua (Mở cho cả ADMIN, MANAGER, EMPLOYEE)
router.get('/leaderboard', authorizeRoles('ADMIN', 'MANAGER', 'EMPLOYEE'), getLeaderboard);

// 2. Xem Dashboard KPI tổng quan
router.get('/dashboard', getKpiDashboard);

// 3. Xem lịch sử KPI của từng cá nhân
router.get('/user/:userId', getUserKpiHistory);

// 3.1. AI Nhận Xét Hiệu Suất Cá Nhân
// 3.1. AI Nhận Xét & Gợi Ý Cải Thiện KPI (Chỉ ADMIN & MANAGER)
router.post('/ai-review', authorizeRoles('ADMIN', 'MANAGER'), generateAiKpiReview);
router.put('/ai-feedback', authorizeRoles('ADMIN', 'MANAGER'), saveAiKpiFeedback);
router.patch('/ai-feedback', authorizeRoles('ADMIN', 'MANAGER'), saveAiKpiFeedback);
router.put('/:userId/ai-feedback', authorizeRoles('ADMIN', 'MANAGER'), saveAiKpiFeedback);
router.patch('/:userId/ai-feedback', authorizeRoles('ADMIN', 'MANAGER'), saveAiKpiFeedback);

// 4. Tính toán KPI chu kỳ (Chỉ dành cho ADMIN & MANAGER)
router.post('/calculate', authorizeRoles('ADMIN', 'MANAGER'), calculateKPI);

// 5. Cập nhật điểm thưởng Manager trực tiếp
router.patch('/bonus', authorizeRoles('ADMIN', 'MANAGER'), updateKpiBonus);
router.patch('/:userId/bonus', authorizeRoles('ADMIN', 'MANAGER'), updateKpiBonus);
router.put('/bonus', authorizeRoles('ADMIN', 'MANAGER'), updateKpiBonus);
router.put('/:userId/bonus', authorizeRoles('ADMIN', 'MANAGER'), updateKpiBonus);

// 6. Xuất báo cáo KPI ra tệp Excel (.xlsx) (Chỉ dành cho ADMIN & MANAGER)
router.get('/export', authorizeRoles('ADMIN', 'MANAGER'), exportKpiExcel);

// =========================================================================
// PHÂN HỆ QUẢN TRỊ ĐỊNH MỨC GIỜ CÔNG, LƯƠNG 3P & QUY TRÌNH DUYỆT KPI 7 BƯỚC
// =========================================================================
// Lấy báo cáo định mức giờ công và tính lương doanh nghiệp
router.get('/enterprise-payroll', getEnterprisePayroll);

// Mô phỏng tính lương thực tế với tham số tùy chỉnh
router.post('/enterprise-payroll/calculate', calculateEnterprisePayrollSimulation);

// Mô phỏng What-if lương 3P theo điểm/hạng KPI và giờ công (không ghi DB)
router.post('/payroll-what-if', validate({ body: payrollWhatIfSchema }), simulatePayrollWhatIf);

// Xác nhận và chốt lương cho từng nhân sự (Chỉ ADMIN & MANAGER)
router.post('/enterprise-payroll/confirm', authorizeRoles('ADMIN', 'MANAGER'), confirmEnterprisePayroll);

// Chốt/mở khóa toàn công ty (chỉ ADMIN)
router.post('/enterprise-payroll/confirm-all', authorizeRoles('ADMIN'), confirmAllEnterprisePayroll);
router.post('/enterprise-payroll/lock-period', authorizeRoles('ADMIN'), validate({ body: payrollPeriodSchema }), lockPayrollPeriod);
router.post('/payroll/lock-period', authorizeRoles('ADMIN'), validate({ body: payrollPeriodSchema }), lockPayrollPeriod);
router.post('/enterprise-payroll/unlock-period', authorizeRoles('ADMIN'), validate({ body: payrollPeriodSchema }), unlockPayrollPeriod);
router.post('/payroll/unlock-period', authorizeRoles('ADMIN'), validate({ body: payrollPeriodSchema }), unlockPayrollPeriod);
router.post('/enterprise-payroll/recalculate-locked', authorizeRoles('ADMIN'), validate({ body: recalculateLockedPayrollSchema }), recalculateLockedPayroll);
router.post('/payroll/recalculate-locked', authorizeRoles('ADMIN'), validate({ body: recalculateLockedPayrollSchema }), recalculateLockedPayroll);

// Lấy trạng thái quy trình phê duyệt 7 bước
router.get('/enterprise-workflow', getEnterpriseWorkflow);

// Cập nhật trạng thái từng bước phê duyệt (Chỉ ADMIN & MANAGER)
router.post('/enterprise-workflow/step', authorizeRoles('ADMIN', 'MANAGER'), updateEnterpriseWorkflowStep);

export default router;
