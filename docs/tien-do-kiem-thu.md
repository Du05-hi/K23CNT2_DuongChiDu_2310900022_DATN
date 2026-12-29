# Tiến độ kiểm thử

- Nhánh: kiem-thu-toan-bo
- A. Cấu hình test: hoàn tất
- B. Dữ liệu seed test: hoàn tất
- C. Kiểm kê: hoàn tất
- D. Kiểm thử 9 cấp: đã chạy phạm vi an toàn được chuẩn bị; L3 ma trận source, L2 có 50 test biên schema/middleware; còn nhiều probe runtime/UI
- E. Quét chưa hoàn thiện: kiểm kê tĩnh đã có; runtime scan còn thiếu
- F. Báo cáo và sửa lỗi: đang cập nhật theo bằng chứng từng mục

## Tiếp tục kiểm thử 2026-12-20

1. **L3 — Làm dở một phần:** `npm run test:rbac-http` chạy Supertest trên app Express thật và DB seed đã Pass 4/4 test. Probe 163/163 endpoint được bảo vệ với không token/token sai (401), 66/66 GET được bảo vệ bằng đủ 5 vai trò, và 27/173 endpoint có đủ sáu danh tính + expected policy. Không có mismatch còn lại trong các ô đã so; public handlers và mutation cells chưa chạy được giữ `NOT RUN`/`CHƯA ĐỦ`. Phát hiện rồi sửa lỗi scope milestones/checklist/dependencies, quyền xem task cá nhân của chủ, và lọc dự án báo cáo cho employee được giao.
2. **L2 — Làm dở một phần:** `validationBoundaries.test.ts` chạy thật: 50/50 Pass, không truy cập DB. Đã chạy dữ liệu hợp lệ/sai qua middleware cho 18 schema xuất khẩu, và kiểm tra Task/ApprovalRequest 191/192 ký tự, độ dài tối đa hiện tại, chuỗi rỗng, tiếng Việt/emoji, khoảng trắng, XSS/SQLi literal, ngày sai/đảo ngược và số âm. Chưa quét mọi form UI hoặc từng route/controller thật.
3. **L7 — Làm dở:** Chromium smoke chạy thật 4/4 Pass (desktop/mobile: login admin và hiển thị trang). Lần đầu 2 timeout do `page.goto` chờ `load`; đổi sang `domcontentloaded` rồi chạy lại thành công. Chưa thực hiện 7 luồng nghiệp vụ.
4. **L8 — Làm dở một phần:** test Socket.IO với 3 client ADMIN/MANAGER/EMPLOYEE và event task chạy; test khóa tài khoản ban đầu phát hiện session socket không bị ngắt. Đã thêm ngắt mọi socket trong room `user:<id>` khi admin khóa user; test regression và realtime chạy lại 3/3 Pass. Chưa thử mất/kết nối lại, event duyệt đơn hoặc đồng nhất 5 trang trong browser.
5. **L5/L6 — Làm dở một phần:** smoke Chromium đã mở trang login/home tại mobile 375px và desktop; chưa quét tất cả role/page, 768/1440px, dark mode, trạng thái loading/empty/error, confirm dialog hoặc handler từng nút.
6. **L4/L9 — Làm dở một phần:** Gemini timeout, 429 và JSON sai được test bằng mock SDK (10 test suite Pass); auth rate limit login→OTP 10+1 được test (1 Pass). `npm audit --omit=dev` chỉ báo cáo: server 16 lỗ hổng (7 high/9 moderate), client 6 (4 high/2 moderate), không sửa dependency. Docker CLI không có nên compose build/run bỏ qua.
7. Môi trường: `.env.test` xác minh tới `127.0.0.1:3306/taskflow_test`; `.env` trỏ `chat_ai_kpi_db` và không được dùng. Playwright server startup dùng `.env.test`; smoke đăng nhập tạo request trên DB test.
8. **Kiểm thử cuối:** `npm run test:all` hoàn tất exit 0. Server 134/134 (18 files, coverage statements 96.56%, branches 84.87%, functions 100%, lines 96.97%); client 7/7; Playwright Chromium 4/4; server/client `tsc` và production build Pass. Setup chỉ dùng `taskflow_test`; probe RBAC final 4/4 xanh.

Biên: chỉ CSDL `taskflow_test` mới được phép ghi; không dùng `server/.env`, không migrate/reset/drop/truncate.
