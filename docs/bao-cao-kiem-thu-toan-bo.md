# Báo cáo kiểm thử toàn bộ TaskFlow AI

## Tổng quan

- Nhánh: `kiem-thu-toan-bo`
- CSDL kiểm thử: `taskflow_test` trên `localhost`
- CSDL thật (`chat_ai_kpi_db`): không ghi, không migrate, không seed
- Mẫu số kiểm kê nguồn: **2342 dòng**
- Kết quả lượt cuối: server **134/134**, client **7/7**, Playwright Chromium **4/4**; tổng **145 Pass / 0 Fail** trong các test suite
- Các suite cuối hoàn tất exit 0: coverage, client, Playwright, server/client `tsc`, production build
- Bao phủ server lõi: Statements 96.56%, Branches 84.87%, Functions 100%, Lines 96.97%
- Trạng thái L1–L9: **1 Pass, 0 Fail, 8 Làm dở**; Docker compose **Bỏ qua + lý do**. Các mục Làm dở được liệt kê rõ, không tính là Pass.

## Kết quả 9 cấp

| Cấp | Kết quả | Ghi chú |
|---|---|---|
| L1 | Pass | 134 test server, 7 test client; KPI, payroll, EVM, risk, scheduling và regression mới |
| L2 | Làm dở một phần | Có 50 test Pass; valid/invalid đi qua middleware cho 18 schema server; chưa quét mọi form UI hoặc mọi controller/API |
| L3 | Làm dở một phần | 173 endpoint; 163 protected endpoint có no-token/token-sai probe; 66/66 protected GET đã gọi đủ 5 vai trò; 27/173 endpoint có đủ 6 danh tính và expected policy; còn public/mutation cells chưa chạy |
| L4 | Làm dở một phần | Mock SDK đã kiểm timeout, 429 quota, JSON sai và fallback; chưa test mọi AI route/job |
| L5 | Làm dở một phần | Smoke Chromium login/home ở 375px và desktop; chưa quét toàn bộ page/role hoặc 768/1440px/dark mode |
| L6 | Làm dở một phần | Login admin và chuyển hướng trang chính đã chạy; trạng thái loading/empty/error, confirmations và handler từng nút chưa quét |
| L7 | Làm dở | Chromium smoke desktop/mobile 4/4 Pass; 7 luồng E2E nghiệp vụ chưa chạy |
| L8 | Làm dở một phần | 3 socket client role khác nhau nhận event task; sửa và test việc khóa user ngắt socket. Chưa thử reconnect/approval/cross-page trên browser |
| L9 | Làm dở một phần | Rate limit login→OTP Pass; audit chỉ báo cáo có lỗ hổng; Docker CLI không có nên bỏ qua compose |

## Nhóm HOÀN THIỆN

- Thêm script seed test idempotent: [seedTestData.ts](../server/src/scripts/seedTestData.ts)
- Thêm script setup CSDL có chốt chặn: [setupTestDatabase.ts](../server/src/scripts/setupTestDatabase.ts)
- Thêm `.env.test`, dotenv-cli, Playwright Chromium và cấu hình e2e
- Thêm Playwright smoke desktop/mobile: [smoke.spec.ts](../client/e2e/smoke.spec.ts)
- Thêm kiểm kê nguồn tự động: [kiem-ke-chuc-nang.md](./kiem-ke-chuc-nang.md)
- Thêm bộ sinh ma trận route: [generateRbacMatrix.ts](../server/src/scripts/generateRbacMatrix.ts), xuất [ma-tran-phan-quyen.md](./ma-tran-phan-quyen.md)
- Thêm test biên schema/middleware: [validationBoundaries.test.ts](../server/tests/validationBoundaries.test.ts)
- Thêm test Socket.IO: [socketRealtime.integration.test.ts](../server/tests/socketRealtime.integration.test.ts), regression khóa tài khoản [userStatusSocket.test.ts](../server/tests/userStatusSocket.test.ts)

## Nhóm LỖI

| Mức độ | File:dòng | Mô tả | Trạng thái |
|---|---|---|---|
| Nhẹ | [CalendarPage.tsx](../client/src/pages/CalendarPage.tsx):260 | Debug `console.log` lộ dữ liệu công việc trong console trình duyệt | Đã sửa |
| Nhẹ | [playwright.config.ts](../client/playwright.config.ts) | Mobile project ban đầu chọn WebKit không được cài; test không chạy | Đã sửa sang Chromium viewport 375px |
| Nhẹ | [smoke.spec.ts](../client/e2e/smoke.spec.ts):14 | Assertion dùng regex `login|$` khớp mọi URL | Đã sửa thành `/\/admin$/` |

## CHƯA HOÀN THIỆN / LÀM DỞ

- Ma trận API 5 vai trò × mọi endpoint chưa chạy.
- Kiểm thử toàn bộ 2342 mục kiểm kê chưa tự động hóa.
- Luồng OTP, quên mật khẩu, AI voice, export PDF/Excel, realtime Socket.IO đa phiên chưa có e2e đầy đủ.
- Docker runtime và môi trường container chưa kiểm chứng.
- `npm audit` chưa được nâng patch/breaking; giữ nguyên để tránh thay đổi không yêu cầu.

## Mục "Nên làm trước buổi bảo vệ"

1. Chạy luồng đăng nhập admin/manager/employee và xác nhận menu theo vai trò.
2. Chạy luồng tạo task, chuyển 4 cột, nghiệm thu và mở đồng nhất từ dự án/Kanban/My Work.
3. Chạy duyệt đơn và gia hạn task, KPI tính, phiếu lương confirm/lock.
4. Kiểm tra mobile 375px và dark mode ở các trang chính.
5. Kiểm tra endpoint/role 401/403 và không rò stack trace.

## Bảng test

| ID | Mô tả | Dữ liệu đầu vào | Mong đợi | Thực tế | Trạng thái |
|---|---|---|---|---|---|
| TF-DB-01 | Setup CSDL test | `DATABASE_URL=.../taskflow_test` | Tạo/migrate/seed thành công | Host 127.0.0.1, DB taskflow_test, 82 task seed | Pass |
| TF-DB-02 | Seed lặp lại | Chạy seed 2 lần | Số lượng không tăng trùng | 82 task, 30 KPI, 30 payroll mỗi lần | Pass |
| TF-SV-01 | Test server coverage | `npm --prefix server run test:all` | Không Fail | 18 files, 134 tests pass; statements 96.56%, branches 84.87%, functions 100%, lines 96.97% | Pass |
| TF-CL-01 | Test client | Vitest client | Không Fail | 2 files, 7 tests pass | Pass |
| TF-E2E-01 | Login admin desktop/mobile | Tài khoản test seed | Chuyển tới `/admin`, không console error | Đạt ở 375px và desktop | Pass |
| TF-E2E-02 | Trang chủ desktop/mobile | Vào `/` | Body hiển thị | Đạt ở 375px và desktop | Pass |
| TF-BLD-01 | Type-check/build | Server/client | Exit 0 | Server/client tsc và build đều pass | Pass |
| TF-L2-01 | Matrix 191/192 và XSS/SQLi | Dữ liệu biên form | Dữ liệu sai trả 400, không 500 | 50 test schema/middleware Pass; chưa quét mọi UI form/controller | Làm dở |
| TF-L3-01 | Ma trận RBAC mọi route | ADMIN/MANAGER cùng-khác phòng/EMPLOYEE liên quan-không liên quan | 401/403 và scope đúng | 163/163 protected endpoint no-token + invalid-token; 66 protected GET × 5 roles; 27/173 đủ 6 danh tính/policy; 0 mismatch ở các ô đã so | Làm dở |
| TF-L8-01 | Socket nhiều phiên/mất mạng/khóa | 3 vai trò | Đồng bộ/reconnect và thu hồi quyền | Test 3 socket client + regression khóa user Pass; browser reconnect/approval/cross-page chưa chạy | Làm dở |

## Bằng chứng lượt tiếp tục (2026-12-20)

| ID | Mục | Lệnh/kiểm tra thực tế | Kết quả | Trạng thái |
|---|---|---|---|---|
| TF-L3-GEN-01 | Sinh ma trận route tự động | `npx ts-node src/scripts/generateRbacMatrix.ts` (tại `server`) | 173 endpoint được ghi vào [ma-tran-phan-quyen.md](./ma-tran-phan-quyen.md); các kết quả runtime ghi `NOT RUN` | Pass cho sinh tài liệu; L3 tổng thể Làm dở |
| TF-L3-HTTP-01 | Probe RBAC bằng Supertest trên app Express thật | `npm run test:rbac-http` (tại `server`, `.env.test` guarded) | 4/4 test Pass; 163 protected endpoints × no-token + token-sai đều 401; 66 protected GET × 5 seed roles; 27/173 endpoint đủ sáu danh tính và so expected policy; 0 mismatch hiện tại, không 500/stack trong probe | Pass cho phạm vi đã probe; L3 tổng thể Làm dở |
| TF-L2-BOUND-01 | Biên validation schema/middleware | `vitest run tests/validationBoundaries.test.ts` (tại `server`) | 50/50 Pass; valid/invalid qua middleware cho 18 schema server, không truy cập DB. Bao gồm 191/192, max hiện tại Task=255 và Approval=200, chuỗi rỗng, Unicode/emoji, whitespace, XSS/SQLi literal, ngày sai/đảo và số âm | Pass cho phạm vi test này; L2 tổng thể Làm dở |
| TF-ENV-01 | Chốt môi trường CSDL | Kiểm tra URL trước lệnh và `npm run test:all` | `.env.test` xác nhận `127.0.0.1:3306/taskflow_test`; migration deploy báo không có migration chờ; seed test chạy. `.env` trỏ `chat_ai_kpi_db` và không được dùng | Pass |
| TF-L7-SMOKE-01 | Playwright Chromium smoke | `npm run test:e2e` (tại `server`, đã chốt host/database trước khi chạy) | 4/4 Pass: đăng nhập admin + hiển thị trang ở desktop/mobile. Lần chạy đầu 2 timeout khi chờ `load`; chuyển điều hướng sang `domcontentloaded` và chạy lại xanh | Pass cho smoke; L7 tổng thể Làm dở |
| TF-L8-SOCKET-01 | Ba vai trò và task event realtime | `vitest run tests/socketRealtime.integration.test.ts tests/userStatusSocket.test.ts` (tại `server`) | 3/3 Pass sau khi sửa. Trước sửa, test khóa user Fail vì không disconnect socket đang mở; nay controller ngắt room `user:<id>` ngay sau khi `isActive=false` | Pass cho test socket/controller; L8 tổng thể Làm dở |
| TF-L5L6-SMOKE-01 | Giao diện responsive cơ bản | Chromium projects `desktop` và `mobile` trong `npm run test:e2e` | 4/4 Pass cho login/home ở viewport desktop và 375px; không bao phủ các trang/vai trò/trạng thái khác | Pass cho smoke; L5/L6 tổng thể Làm dở |
| TF-L4-GEMINI-01 | Timeout/quota/JSON sai với Gemini giả lập | `vitest run tests/geminiFallback.test.ts` (tại `server`) | 10/10 Pass; SDK mock, không gửi request Gemini ra ngoài | Pass cho các lỗi đã mô phỏng; L4 tổng thể Làm dở |
| TF-L9-RATE-01 | Giới hạn đăng nhập và OTP | `vitest run tests/authRateLimit.test.ts` (tại `server`) | 10 request login cho qua, request OTP thứ 11 trên cùng IP trả 429; 1/1 Pass | Pass cho limiter này; L9 tổng thể Làm dở |
| TF-L9-AUDIT-01 | Báo cáo dependency | `npm --prefix server audit --omit=dev`; `npm --prefix client audit --omit=dev` | Server exit 1: 16 advisories (7 high, 9 moderate). Client exit 1: 6 advisories (4 high, 2 moderate). Không chạy `npm audit fix` | Có advisory; chưa remediation theo yêu cầu |
| TF-L9-DOCKER-01 | Docker compose | Kiểm tra `docker` CLI / `docker info` | Docker không được cài đặt (`docker` không nhận diện được), không thể build hoặc khởi chạy compose | Bỏ qua + lý do |

## Chạy lại toàn bộ

Từ thư mục gốc repository, với `server/.env.test` đã trỏ tới `localhost/taskflow_test`:

```powershell
npm run test:all
```

Lệnh này chạy test setup có chốt DB test, migrate deploy (không reset), seed test, server coverage, client tests, Playwright và build/type-check. Không chạy `npm audit fix`; advisory scan cần chạy riêng và chỉ báo cáo. Ma trận route có thể sinh lại bằng `Set-Location server; npx ts-node src/scripts/generateRbacMatrix.ts`.

### Cách chạy lại ma trận và test biên

```powershell
Set-Location server
npx ts-node src/scripts/generateRbacMatrix.ts
npx vitest run tests/validationBoundaries.test.ts
```

### Giới hạn/bất thường được ghi nhận

- 191/192 ký tự đều hợp lệ theo schema hiện tại: Task giới hạn 255, ApprovalRequest giới hạn 200. Nếu yêu cầu nghiệp vụ là tối đa 191 thì cần thay đổi hợp đồng rõ ràng; lượt này không tự ý hạ giới hạn.
- Ma trận L3 chưa hoàn tất: public handlers được bỏ qua để tránh side effects/external calls; mutation handlers chỉ probe các vai trò bị role middleware từ chối, trừ milestone routes có fixture riêng. 27/173 endpoint hiện đủ sáu danh tính + expected policy; không được coi các ô `Handler / <status>` là Pass.
- **Trung bình — đã sửa, probe hồi quy Pass:** `GET /projects/:id/milestones`/`GET /tasks/milestones/project/:projectId` từng trả 200 cho user ngoài scope; `GET /tasks/:id/checklists` và `/dependencies` cũng thiếu kiểm tra project access. Tái hiện bằng fixture có milestone/checklist/dependency rồi GET bằng MANAGER khác phòng hoặc EMPLOYEE không liên quan. Sửa: kiểm tra scope project/task; milestone create dùng `canManageProject`; route `/projects/:id/milestones` nhận đúng param `id`.
- **Trung bình — đã sửa, probe hồi quy Pass:** chủ việc cá nhân nhận 403 do quyền của project dùng chung được kiểm tra thay cho quyền task owner. Tái hiện GET `/tasks/:id` bằng chủ task cá nhân; nay chủ nhận 200, người khác nhận 404.
- **Thấp — đã sửa, probe hồi quy Pass:** `GET /reports/projects` bỏ sót dự án có task được giao cho EMPLOYEE. Tái hiện bằng fixture task được giao, không thêm thành viên dự án; nay danh sách báo cáo gồm project cho assignee và vẫn loại khỏi MANAGER khác phòng/EMPLOYEE không liên quan.
- L7 hiện mới có smoke đăng nhập/trang chủ; không coi đây là hoàn thành các luồng đăng ký/OTP, nghiệp vụ task, approvals, KPI-payroll, AI, hoặc Admin.
- **Trung bình — đã sửa:** khóa tài khoản không chấm dứt socket đang hoạt động, cho phép session realtime tiếp tục sau khi `isActive=false`. Tái hiện: mở socket authenticated, admin khóa user, kiểm tra `disconnectSockets` không được gọi; test `userStatusSocket.test.ts` từng Fail trước sửa. Sửa: ngắt mọi kết nối trong room `user:<id>` sau khi DB cập nhật khóa; test regression hiện Pass.
- **High — dependency advisories, chưa sửa theo chỉ thị audit-only:** server 7 high và client 4 high; advisory report nêu `body-parser`, `engine.io`/`ws`, `multer`, `unzipper`, `follow-redirects`, `react-router`. `npm audit` cho biết một số remediation cần breaking dependency changes; không chạy fix.
- Các mismatch trên đã được sửa và test lại xanh. Những endpoint/mutation cells chưa chạy được giữ `NOT RUN`/`CHƯA ĐỦ`; không ghi Pass thay cho bằng chứng chưa có.

## Tài khoản test

- Email: `admin@test.taskflow.local`
- Mật khẩu test: chỉ lấy từ `TEST_PASSWORD` trong `server/.env.test`