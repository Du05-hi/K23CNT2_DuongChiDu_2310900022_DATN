import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_URL: z.string().min(1, 'CLIENT_URL không được để trống').default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL là bắt buộc'),
  JWT_ACCESS_SECRET: z
    .string('JWT_ACCESS_SECRET là bắt buộc')
    .min(32, 'JWT_ACCESS_SECRET phải có tối thiểu 32 ký tự'),
  JWT_REFRESH_SECRET: z
    .string('JWT_REFRESH_SECRET là bắt buộc')
    .min(32, 'JWT_REFRESH_SECRET phải có tối thiểu 32 ký tự'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODELS: z.string().optional().default(''),
  GEMINI_DEFAULT_MODEL: z.string().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_CALLBACK_URL: z
    .string()
    .optional()
    .default('http://localhost:5000/api/auth/google/callback'),
  SMTP_HOST: z.string().optional().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().optional().default(465),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default(''),
  DEBUG_PRISMA: z.string().optional().default('false'),
  ENABLE_CRON: z.string().optional().default('true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Lỗi cấu hình biến môi trường (server/.env):');
  for (const issue of parsed.error.issues) {
    const key = issue.path.join('.') || 'ENV';
    console.error(`   - ${key}: ${issue.message}`);
  }
  console.error('Vui lòng kiểm tra lại file server/.env trước khi khởi động máy chủ.');
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production') {
  const isPlaceholder = (s: string) => s.includes('replace_with') || s.includes('your_');
  if (isPlaceholder(env.JWT_ACCESS_SECRET) || isPlaceholder(env.JWT_REFRESH_SECRET)) {
    console.error('❌ Lỗi bảo mật: JWT_ACCESS_SECRET / JWT_REFRESH_SECRET vẫn đang dùng giá trị mẫu trong môi trường production!');
    process.exit(1);
  }
}

// Cảnh báo các biến tùy chọn có fallback
if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.includes('your_gemini_api_key')) {
  console.warn('⚠️  [Cảnh báo] GEMINI_API_KEY chưa được cấu hình. Hệ thống AI sẽ dùng bộ quy tắc nội bộ (Smart Fallback).');
}
if (!env.SMTP_USER || !env.SMTP_PASS || env.SMTP_USER.includes('your_gmail_address')) {
  console.warn('⚠️  [Cảnh báo] SMTP_USER / SMTP_PASS chưa được cấu hình. Chức năng gửi email OTP sẽ dùng fallback log.');
}
if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || env.GOOGLE_CLIENT_ID.includes('your_google_client_id')) {
  console.warn('⚠️  [Cảnh báo] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET chưa được cấu hình. Đăng nhập Google OAuth sẽ tạm ẩn.');
}

const clientUrls = env.CLIENT_URL.split(',')
  .map((u) => u.trim())
  .filter(Boolean);

export const allowedOrigins: string[] = Array.from(
  new Set([
    ...clientUrls,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ])
);

export const geminiModels: string[] = Array.from(
  new Set(
    [
      env.GEMINI_DEFAULT_MODEL,
      ...env.GEMINI_MODELS.split(',').map((m) => m.trim()),
    ].filter(Boolean)
  )
);
