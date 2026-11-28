import express, { Response } from 'express';
import { authenticateToken, authorizeRoles, AuthenticatedRequest } from '../middlewares/authMiddleware';
import { runDeadlineReminderJob } from '../jobs/deadlineReminderJob';

const router = express.Router();

router.use(authenticateToken);

/**
 * POST /api/admin/jobs/deadline-reminder/run
 * Cho phép ADMIN kích hoạt thủ công job nhắc deadline khi demo hoặc kiểm thử.
 */
router.post('/deadline-reminder/run', authorizeRoles('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const io = req.app.get('io');
    const summary = await runDeadlineReminderJob(io);
    res.status(200).json({
      success: true,
      message: 'Đã chạy kiểm tra và nhắc deadline thành công.',
      data: summary,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Lỗi khi chạy job nhắc deadline.',
      error: error.message,
    });
  }
});

export default router;
