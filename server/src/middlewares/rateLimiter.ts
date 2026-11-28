import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';

/**
 * Giới hạn chặt cho các endpoint xác thực nhạy cảm (đăng nhập, OTP, đăng ký, quên mật khẩu)
 * Tối đa 10 lần / 15 phút / IP
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Bạn đã thực hiện quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 15 phút.',
  },
});

/**
 * Giới hạn vừa cho các endpoint AI: 30 lần / phút / người dùng (hoặc IP)
 */
export const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req as AuthenticatedRequest;
    if (authReq.user?.id) {
      return `user:${authReq.user.id}`;
    }
    return ipKeyGenerator(req.ip || 'unknown');
  },
  message: {
    success: false,
    message: 'Bạn đã gửi quá nhiều yêu cầu tới trợ lý AI. Vui lòng chờ 1 phút rồi thử lại.',
  },
});

/**
 * Giới hạn chung cho toàn bộ API: 300 lần / phút / IP
 */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Hệ thống đang nhận quá nhiều yêu cầu từ địa chỉ của bạn. Vui lòng thử lại sau ít phút.',
  },
});
