import express from 'express';
import { rejectPersonalProject } from '../middlewares/rejectPersonalProject';
import {
  breakdownTask,
  enterpriseTaskBreakdown,
  generateSummary,
  generateMyWorkInsights,
  detectRisks,
  searchTasksNL,
  chatWithLiveData,
  handleVoiceCommand,
} from '../controllers/aiController';
import { authenticateToken } from '../middlewares/authMiddleware';
import { aiRateLimiter } from '../middlewares/rateLimiter';
import { attachAiMeta } from '../middlewares/aiMeta';
import { validate } from '../middlewares/validate';
import { aiChatSchema, aiProjectReportSchema, aiVoiceSchema } from '../validators/schemas';
import { generateAiProjectReport } from '../controllers/projectReportController';

const router = express.Router();

// Tất cả các tiện ích AI đều yêu cầu xác thực và giới hạn tần suất theo người dùng
router.use(authenticateToken);
router.use(aiRateLimiter);
router.use(attachAiMeta);

// 1. Live Data-Aware Chat Assistant
router.post('/chat', validate({ body: aiChatSchema }), chatWithLiveData);
router.post('/query-data', validate({ body: aiChatSchema }), chatWithLiveData);

// 2. Phân tách tự động công việc thành sub-tasks
router.post('/breakdown', breakdownTask);
router.post('/task-breakdown', enterpriseTaskBreakdown);

// 3. Nhận xét và phân tích tiến độ dự án
router.post('/summary', rejectPersonalProject, generateSummary);

// Nhận xét công việc cá nhân dựa trên task của người dùng đang đăng nhập
router.post('/my-work', generateMyWorkInsights);

// 4. Dự đoán và phát hiện rủi ro dự án (hỗ trợ cả /risks và /department-risk)
router.post('/risks', detectRisks);
router.post('/department-risk', detectRisks);
router.get('/department-risk', detectRisks);

// 5. Tìm kiếm tác vụ thông minh bằng ngôn ngữ tự nhiên
router.post('/search', rejectPersonalProject, searchTasksNL);

// 6. Huấn luyện Gemini AI Voice đa ý định tiếng Việt tự nhiên
router.post('/voice-command', validate({ body: aiVoiceSchema }), handleVoiceCommand);

// 7. Báo cáo dự án tự động bằng AI (kèm Smart Fallback)
router.post('/project-report', rejectPersonalProject, validate({ body: aiProjectReportSchema }), generateAiProjectReport);

export default router;
