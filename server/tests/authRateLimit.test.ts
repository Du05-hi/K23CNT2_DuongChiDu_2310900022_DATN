import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { authRateLimiter } from '../src/middlewares/rateLimiter';

describe('L9: giới hạn thử mật khẩu và OTP', () => {
  it('chặn yêu cầu xác thực thứ 11 trên cùng IP, kể cả khi đổi từ login sang OTP', async () => {
    const app = express();
    app.post('/login', authRateLimiter, (_req, res) => res.sendStatus(204));
    app.post('/verify-email', authRateLimiter, (_req, res) => res.sendStatus(204));

    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await request(app).post('/login');
      expect(response.status).toBe(204);
    }

    const blockedOtpAttempt = await request(app).post('/verify-email');
    expect(blockedOtpAttempt.status).toBe(429);
    expect(blockedOtpAttempt.body.success).toBe(false);
  });
});
