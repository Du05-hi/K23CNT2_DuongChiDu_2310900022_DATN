# Tài liệu Bảo mật Hệ thống TaskFlow AI

## 1. Kiến trúc Kiểm soát Truy cập (RBAC & Scope)

Hệ thống áp dụng phân quyền 2 lớp:
- **Lớp 1 — Vai trò toàn hệ thống (`Role`)**: `ADMIN`, `MANAGER`, `EMPLOYEE`, kiểm tra bởi `authorizeRoles(...)`.
- **Lớp 2 — Phạm vi sở hữu & dự án (`ProjectMember`, `assigneeId`, `creatorId`, `userId`)**:
  - `ADMIN`: Toàn quyền quản trị, chạy cron job thủ công, xuất audit log.
  - `MANAGER`: Chỉ thao tác trên các dự án mình tạo hoặc tham gia (`ProjectMember`), duyệt đề xuất thuộc phạm vi quản lý, chấm KPI và tính lương.
  - `EMPLOYEE`: Chỉ xem/cập nhật công việc thuộc dự án mình tham gia hoặc được giao; chỉ xem `KpiLog` và `PayrollRecord` của chính mình (`where.userId = req.user.id`).

## 2. Xác thực & Quản lý Phiên (JWT + Refresh Token Rotation)

- **Access Token**: JWT thời hạn ngắn (`15m`), ký bằng `JWT_ACCESS_SECRET`.
- **Refresh Token Rotation**:
  - Lưu hash/token trong bảng `RefreshToken` (`expiresAt`, `revokedAt`).
  - Mỗi lần gọi `POST /api/auth/refresh-token`, token cũ bị thu hồi (`revokedAt = now`) và cấp cặp token mới; nếu phát hiện dùng lại token đã thu hồi, hệ thống từ chối `401`.
  - Khi `logout` hoặc `changePassword`, toàn bộ `RefreshToken` đang hoạt động của user bị thu hồi.
- **Mật khẩu & OTP**: Băm mật khẩu bằng `bcryptjs`; xác thực email/quên mật khẩu dùng `OneTimeCode` có thời hạn và giới hạn thử lại.

## 3. Bảo vệ Tầng Mạng & Dữ liệu Đầu vào

- **Helmet**: Thiết lập các HTTP security headers chuẩn (`X-Content-Type-Options`, `X-Frame-Options`, `Cross-Origin-Resource-Policy`).
- **CORS Allowlist**: Chỉ cho phép các origin nằm trong `allowedOrigins` (`CLIENT_URL`, localhost dev), từ chối origin lạ.
- **Rate Limiting (`express-rate-limit`)**:
  - `apiRateLimiter`: Giới hạn chung cho toàn bộ `/api`.
  - `authRateLimiter`: Giới hạn chặt cho `/api/auth/login`, `/register`, `/verify-email`, `/forgot-password` chống brute-force.
  - `aiRateLimiter`: Giới hạn theo user cho `/api/ai/*` tránh lạm dụng quota Gemini.
- **Input Validation (Zod)**: Middleware `validate({ body })` kiểm tra kiểu dữ liệu, độ dài, khoảng giá trị và ràng buộc ngày (`startDate <= dueDate`) trước khi vào controller.
- **File Upload an toàn**: Giới hạn dung lượng & định dạng qua `multer`, kiểm tra quyền truy cập tệp qua `authorizeTaskAttachmentAccess` trước khi phục vụ nội dung (không mở public static trực tiếp).
- **Audit Log (`ActivityLog`) & Che dữ liệu nhạy cảm (`maskSensitive`)**:
  - Ghi nhận đầy đủ các hành động nhạy cảm: thay đổi vai trò/khóa-mở khóa tài khoản/đặt lại mật khẩu, đăng nhập thất bại (`LOGIN_FAILED` khi sai mật khẩu hoặc tài khoản bị khóa), xác nhận/khóa/mở khóa kỳ lương, duyệt/từ chối đơn phê duyệt (đơn lẻ & hàng loạt), xóa dự án/công việc, thay đổi `SystemSetting`.
  - Hàm thuần `maskSensitive(obj)` tự động che đệ quy các khóa chứa `password`, `token`, `secret`, `apiKey`/`api_key`, `authorization` (không phân biệt hoa thường) thành `"***"` cả khi ghi `metadata` vào DB lẫn khi trả về qua API (`/api/activity/audit`, `/api/users/audit-logs`, `/api/activity`).
  - Endpoint `GET /api/activity/audit` và `GET /api/reports/audit-logs-export` chỉ cho phép `ADMIN`, kiểm tra tham số lọc bằng Zod và hỗ trợ xuất Excel theo bộ lọc.

## 4. Các lỗ hổng đã phát hiện và khắc phục trong quá trình phát triển

1. **Rò rỉ phạm vi dữ liệu giữa các nhân viên/dự án (IDOR)**:
   - *Vấn đề cũ*: Một số endpoint (`GET /api/kpi`, `GET /api/tasks/:id`, attachment download) chưa kiểm tra chặt `ProjectMember` hoặc `userId` khi `EMPLOYEE` truy vấn.
   - *Khắc phục*: Bổ sung kiểm tra phạm vi dự án và ép lọc `where.userId = req.user.id` với `EMPLOYEE`; kiểm tra qua bộ test tích hợp `rbac.integration.test.ts`.
2. **Sập dịch vụ hoặc rò rỉ stack trace khi Gemini API lỗi**:
   - *Vấn đề cũ*: Gọi trực tiếp model Gemini có thể gặp 404/429/503 hoặc timeout làm lỗi cả request nghiệp vụ.
   - *Khắc phục*: Bổ sung cơ chế Retry + Multi-model Fallback + Local Fallback + header `X-AI-Source`, cùng bộ test `geminiFallback.test.ts`.
3. **Seed demo vô tình chạy trên DB production**:
   - *Khắc phục*: Bắt buộc cờ `CONFIRM_SEED_DEMO=true` hoặc `--confirm` và kiểm tra mật khẩu tối thiểu ở `seed-demo.ts`.

## 5. Rủi ro còn lại & Hướng cải thiện

- **JWT Secret & `.env`**: Nếu triển khai thực tế mà dùng secret mặc định trong `.env.example`, token có thể bị giả mạo; cần sinh secret ngẫu nhiên tối thiểu 32 ký tự khi deploy.
- **Upload lưu cục bộ**: Tệp đính kèm hiện lưu trên đĩa cục bộ (`/uploads`); khi scale nhiều instance cần chuyển sang Object Storage (S3/MinIO) kèm quét virus.
- **Thiếu CSRF token cho cookie (nếu chuyển sang cookie)**: Hiện client gửi Bearer Token qua header `Authorization`, nên miễn nhiễm CSRF truyền thống nhưng cần bảo vệ XSS ở phía frontend.
