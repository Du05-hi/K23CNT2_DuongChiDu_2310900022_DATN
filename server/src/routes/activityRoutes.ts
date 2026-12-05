import express from 'express';
import { getRecentActivities, getAdminAuditLogs } from '../controllers/activityController';
import { authenticateToken, authorizeRoles } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validate';
import { auditLogQuerySchema } from '../validators/schemas';

const router = express.Router();

router.use(authenticateToken);
router.get('/', getRecentActivities);
router.get('/audit', authorizeRoles('ADMIN'), validate({ query: auditLogQuerySchema }), getAdminAuditLogs);

export default router;
