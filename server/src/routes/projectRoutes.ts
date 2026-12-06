import express from 'express';
import {
  createProject,
  getAllProjects,
  getProjectById,
  updateProject,
  deleteProject,
  addMember,
  removeMember,
  getProjectStats,
} from '../controllers/projectController';
import { getProjectMilestones, createProjectMilestone } from '../controllers/taskController';
import {
  getProjectWorkload,
  getAiRebalanceRecommendations,
  applyWorkloadRebalance,
} from '../controllers/workloadController';
import { getProjectGantt } from '../controllers/ganttController';
import { getProjectRisks } from '../controllers/riskController';
import { authenticateToken, authorizeRoles } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validate';
import { createProjectSchema } from '../validators/schemas';
import { rejectPersonalProject } from '../middlewares/rejectPersonalProject';

const router = express.Router();

// Tất cả các routes của project đều yêu cầu người dùng đăng nhập
router.use(authenticateToken);

// 1. Quản lý danh sách & khởi tạo dự án
router.post('/', authorizeRoles('ADMIN', 'MANAGER'), validate({ body: createProjectSchema }), createProject);
router.get('/', getAllProjects);

router.use('/:id', rejectPersonalProject);

// 2. Thống kê dự án
router.get('/:id/stats', getProjectStats);
router.get('/:projectId/gantt', getProjectGantt);
router.get('/:projectId/risks', getProjectRisks);

// 3. Chi tiết, chỉnh sửa & lưu trữ (soft delete) dự án
router.get('/:id', getProjectById);
router.put('/:id', authorizeRoles('ADMIN', 'MANAGER'), updateProject);
router.delete('/:id', authorizeRoles('ADMIN', 'MANAGER'), deleteProject);

// 4. Mốc bàn giao dự án (Milestones)
router.get('/:id/milestones', getProjectMilestones);
router.post('/:id/milestones', authorizeRoles('ADMIN', 'MANAGER'), createProjectMilestone);

// 5. Quản lý thành viên tham gia dự án
router.post('/:id/members', authorizeRoles('ADMIN', 'MANAGER'), addMember);
router.delete('/:id/members/:userId', authorizeRoles('ADMIN', 'MANAGER'), removeMember);

// 6. Cân bằng tải nhân sự & AI Rebalancing
router.get('/:id/workload', getProjectWorkload);
router.post('/:id/workload/ai-rebalance', getAiRebalanceRecommendations);
router.post('/:id/workload/apply-rebalance', authorizeRoles('ADMIN', 'MANAGER'), applyWorkloadRebalance);

export default router;
