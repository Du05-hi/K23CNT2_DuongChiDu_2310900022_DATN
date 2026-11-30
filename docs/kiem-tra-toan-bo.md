# Báo cáo Kiểm tra Toàn diện Dự án TaskFlow AI

- **Ngày kiểm tra**: 2026-11-30
- **Nhánh thực hiện**: `kiem-tra-toan-bo` (tách từ `main`)
- **Nguyên tắc an toàn**: Mọi kiểm thử DB thực hiện trên DB tạm (`taskflow_qa_temp`, `taskflow_smoke_temp`, `taskflow_eval_temp`) tại `localhost:3306` và đã xóa sạch sau khi chạy; không chạm dữ liệu DB thật, không in bí mật `.env`.

---

## 1. Bảng tổng hợp các hạng mục kiểm tra (A1..D16)

| Mã | Hạng mục | Trạng thái | Bằng chứng & Ghi chú |
|---|---|---|---|
| **A1** | `npm ci` (server, client), `prisma validate`, `prisma generate` | **ĐẠT** | `server`: 452 packages, schema valid, Prisma Client v5.22.0 generated; `client`: 399 packages (`exit 0`). |
| **A2** | `tsc --noEmit`, `npm run build`, `npm run lint` | **LỖI ĐÃ SỬA** (Build) / **LỖI CHƯA SỬA** (Lint warn) | Phát hiện `client/src/utils/pdfGenerator.ts` import `jspdf` nhưng thiếu trong `client/package.json` → đã cài `jspdf` và xác nhận `tsc` + `vite build` đạt (`exit 0`). `npm run lint` ở client: 0 errors, **15 warnings** (`react-hooks/exhaustive-deps`, `react-refresh/only-export-components`) do `--max-warnings 0` nên exit 1 (giữ nguyên để tránh đổi hành vi `useEffect`). |
| **A3** | `npm audit --omit=dev` | **LỖI CHƯA SỬA** (Cảnh báo phụ thuộc) | `server`: 6 lỗ hổng (4 moderate, **2 high**: `body-parser <1.20.9`, `multer 2.0.0-2.4.0`; `exceljs` kéo `uuid <11.1.1` cần `--force`/breaking). `client`: 4 lỗ hổng (3 moderate, **1 high**: `follow-redirects 1.16.0-1.16.1`; `react-router-dom` kéo `react-router` cần `--force`/breaking). Không tự nâng phiên bản lớn. |
| **A4** | Quét bí mật & `git ls-files` | **ĐẠT** | Không phát hiện khóa (`AIza...`, `GOCSPX...`, `PRIVATE KEY`, JWT thật) trong cây làm việc và toàn bộ lịch sử git; `.env`, `snapshots/`, `coverage/`, file dump SQL không bị track. |
| **B5** | `npm test` & `npm run test:coverage` | **ĐẠT** | **8/8 suites, 48/48 tests passed**. Độ phủ (chỉ tính 5 module logic lõi): `94.75%` Stmts, `78.66%` Branch, `100%` Funcs, `95.16%` Lines (`evmService.ts`, `kpiEngine.ts`, `payrollEngine.ts`, `riskScoreService.ts`, `schedulingService.ts`). |
| **B6** | Mô phỏng CI không có `.env` | **LỖI ĐÃ SỬA** | Ban đầu 2/8 suite (`geminiFallback.test.ts`, `rbac.integration.test.ts`) lỗi `DATABASE_URL undefined` và `ci.yml` khóa cứng nhánh `[main, cuoi-2]`. Đã sửa `.github/workflows/ci.yml` (thêm `DATABASE_URL` giả, `CLIENT_URL`, bỏ tên nhánh cứng ở `push`) và xác nhận lại 8/8 suites (48/48 tests) passed. |
| **B7** | Migration trên DB trống & `seed-demo` | **ĐẠT** | Tạo `taskflow_qa_temp`, chạy `prisma migrate deploy` (2 migrations), `prisma migrate diff --exit-code` trả về `No difference detected`, `db:seed:demo` nạp thành công (3 phòng ban, 30 nhân sự, 6 dự án, 185 tasks, 399 worklogs, 12 đơn, 3 kỳ KPI/Lương), đã xóa DB tạm. |
| **B8** | `smoke`, `eval:risk`, `eval:api`, `eval:nlu` | **ĐẠT** | Tất cả exit 0: `smoke` PASS; `eval:risk` Accuracy `84.00%`, Precision `100.00%`, Recall `68.00%`, F1 `80.95%`; `eval:api` 7 nhóm API 25/25 HTTP 200 (`p50` 10.59–35.80ms, `p95` 11.40–42.17ms); `eval:nlu` Dev Regex `90.0%` Strict / `98.0%` Soft, Held-out Regex `63.3%` Strict / `86.7%` Soft, Held-out Gemini `80.0%` Strict / `93.3%` Soft. |
| **C9** | Kiểm thử API thật 3 vai trò (ADMIN, MANAGER, EMPLOYEE) | **LỖI ĐÃ SỬA** | Sửa 3 lỗi backend phát hiện khi chạy thật: (1) `optionalDateString` thiếu `.optional()` trong Zod v4 khiến `POST /tasks` không có `startDate` bị 400; (2) `generateRefreshToken` thiếu `jwtid` gây trùng `tokenHash` khi refresh trong cùng 1 giây; (3) `confirmEnterprisePayroll` chưa chặn khi `PayrollPeriod` đã `LOCKED`. Sau khi sửa: 21/21 kịch bản API đạt (bao gồm `EXTEND_DEADLINE` tự cập nhật `dueDate`, `my-payroll-pdf` khớp `enterprise-payroll`, Excel `.xlsx` hợp lệ, `voice-command` ra đúng ngày mai theo `Asia/Ho_Chi_Minh`). |
| **C10** | Phân quyền (RBAC) phủ định | **ĐẠT** | EMPLOYEE bị chặn 403 ở API quản trị/KPI/lương người khác & bị chặn khi hỏi lương/KPI người khác qua `/ai/chat`; outsider bị chặn 403 ở Gantt/Risks/Burndown/EVM/Tasks và đoán ID. |
| **C11** | Chịu lỗi (Fallback AI, Rate limit, Body > 1MB, CORS) | **ĐẠT** | Khi `GEMINI_API_KEY` rỗng: `/ai/chat`, `/ai/voice-command`, `/ai/risks` trả 200 với `meta.source = "fallback"`; login > 10 lần/15p trả 429 tiếng Việt; body > 1MB trả 413; Origin lạ bị chặn CORS. |
| **C12** | Realtime Socket.IO | **ĐẠT** | 2 client hợp lệ join room `{ projectId }`, đổi trạng thái task bắn sự kiện `task:status_changed` sang client kia; client không token bị từ chối kết nối. |
| **C13** | Frontend (Playwright + Chrome headless, 3 vai trò) | **ĐẠT** | Chạy Vite dev server kết nối API tạm `5097`, đăng nhập 3 vai trò, duyệt 13 màn hình (Admin, KPI & Lương, What-if, Phê duyệt, Manager, Dự án, Kanban, Gantt, Burndown & EVM, Lịch, AI Assistant, My Work, Hồ sơ): **0 console error, 0 page error, 0 HTTP >= 400**. Ảnh chụp lưu tại `docs/screenshots/kiem-tra/`. |
| **D14** | Kiểm tra Dockerfile, compose, env, socket, prod guard | **LỖI ĐÃ SỬA** (tĩnh) / **CHƯA KIỂM CHỨNG** (Docker runtime) | Đã sửa 5 điểm tĩnh: (a) copy Prisma CLI vào runtime image `server/Dockerfile`; (b) `docker-compose.yml` dùng `.env` thay `.env.example`; (c) thêm service `seed` (`profiles: ["seed"]`) vào `docker-compose.yml`; (d) đồng bộ `GEMINI_MODELS` mới vào `.env.example` gốc; (e) `client/src/socket.ts` suy ra URL từ `VITE_API_URL`; (f) `env.ts` chặn JWT secret mẫu khi `NODE_ENV=production`. **CHƯA KIỂM CHỨNG** `docker compose config` và `docker build` vì máy không cài đặt Docker. |
| **D15** | Đối chiếu tài liệu (`README.md`, `docs/*`, `openapi.yaml`) | **LỖI ĐÃ SỬA** | Đã cập nhật `README.md`: số lượng test (`8 suites, 48 tests`), lệnh `docker compose --profile seed run --rm seed`, và số liệu NLU/API khớp với `docs/evaluation/`. |
| **D16** | Dọn dẹp file/import thừa trong git | **ĐẠT** | Không có file rác (`.bak`, `.tmp`, `.orig`, dump SQL) bị theo dõi trong git. |

---

## 2. Danh sách lỗi theo mức độ

### Mức độ Nghiêm trọng (Đã sửa)
1. **Thiếu `jspdf` trong `client/package.json`** (`93ad184`): `client/src/utils/pdfGenerator.ts` import `jspdf` nhưng không khai báo trong dependencies → `npm ci` + `npm run build` ở client thất bại hoàn toàn. **Khắc phục**: Đã cài `jspdf` vào `client/package.json` và `package-lock.json`.
2. **`optionalDateString` trong Zod v4 thiếu `.optional()`** (`d1138e3`): `server/src/validators/schemas.ts` dùng `z.union([..., z.undefined()])` không có `.optional()`, khiến mọi request `POST /tasks` không gửi `startDate` bị lỗi 400. **Khắc phục**: Thêm `.optional()` vào `optionalDateString`.
3. **Refresh Token trùng `tokenHash` khi làm mới trong cùng 1 giây** (`6028239`): `generateRefreshToken` trong `server/src/utils/jwtUtils.ts` không có `jwtid`, nên gọi `/auth/refresh-token` ngay sau `/auth/login` trong cùng 1 giây tạo ra JWT giống hệt và vấp lỗi unique constraint `tokenHash` → trả 401. **Khắc phục**: Thêm `jwtid: randomUUID()`.
4. **Kỳ lương đã `LOCKED` vẫn cho phép gọi `confirmEnterprisePayroll`** (`d7559a4`): `confirmEnterprisePayroll` trong `server/src/controllers/kpiController.ts` chưa kiểm tra `PayrollPeriod.isLocked / status === 'LOCKED'`. **Khắc phục**: Bổ sung kiểm tra và trả HTTP 400 khi kỳ đã khóa.
5. **Docker runtime image thiếu Prisma CLI & `docker-compose.yml` dùng `.env.example`** (`dfa26f5`, `0052eda`): Stage 2 của `server/Dockerfile` dùng `npm ci --omit=dev` nên không có `prisma` CLI cục bộ để chạy `migrate deploy`; `docker-compose.yml` nạp `.env.example` và chưa có cách chạy `seed-demo`. **Khắc phục**: Copy `node_modules/prisma` và `.bin/prisma` sang runtime image; đổi sang `.env` và thêm service `seed` với profile `seed`.

### Mức độ Vừa (Đã sửa)
1. **CI (`ci.yml`) thiếu biến môi trường & khóa cứng tên nhánh** (`703f834`): Thiếu `DATABASE_URL` và `CLIENT_URL` làm 2 test suite import `env.ts` bị `process.exit(1)`. **Khắc phục**: Bổ sung biến test giả và bỏ giới hạn tên nhánh `push`.
2. **`client/src/socket.ts` hardcode `http://localhost:5000`** (`94533b5`): Bỏ qua Nginx reverse proxy khi triển khai Docker. **Khắc phục**: Suy ra `origin` từ `VITE_API_URL` giống `useSocket.ts`.
3. **`env.ts` cho phép JWT secret mẫu ở `production`** (`13676de`): **Khắc phục**: Chặn khởi động nếu `NODE_ENV=production` mà secret còn chứa `replace_with` hoặc `your_`.
4. **`.env.example` gốc dùng `gemini-2.0-flash` cũ** (`61e822f`) và **`README.md` lệch số liệu test/NLU/API** (`bec0611`): **Khắc phục**: Đã đồng bộ theo `server/.env.example` và `docs/evaluation/`.

### Mức độ Nhẹ / Cảnh báo chưa sửa (Giữ nguyên có chủ đích)
1. **15 ESLint warnings ở `client`** (`react-hooks/exhaustive-deps`, `react-refresh/only-export-components`): Khiến `npm run lint` (`--max-warnings 0`) trả exit 1. Không tự thêm dependency vào `useEffect` để tránh phát sinh vòng lặp render ngoài ý muốn.
2. **`npm audit --omit=dev`**: Còn 2 lỗ hổng `high` ở `server` (`body-parser`, `multer`) và 1 lỗ hổng `high` ở `client` (`follow-redirects`), cùng các cảnh báo cần breaking upgrade (`exceljs`, `react-router-dom`). Không tự nâng phiên bản để giữ ổn định trước bảo vệ.
3. **Job `deadline-reminder/run` gửi SMTP tuần tự**: Nếu cấu hình SMTP thật và DB có nhiều task quá hạn với email ảo (`@taskflow.local`), việc chờ gửi từng email tuần tự có thể kéo dài >30s.

---

## 3. Danh sách việc người dùng cần tự thực hiện

1. **Kiểm chứng Docker trên máy có cài Docker Desktop / Engine**:
   - Tạo `.env` ở thư mục gốc từ `.env.example` (thay mật khẩu DB và JWT secrets).
   - Chạy `docker compose config`, `docker compose up -d --build`, và `docker compose --profile seed run --rm seed`.
   - Kiểm tra truy cập `http://localhost:5173` qua Nginx và kết nối Socket.IO realtime.
2. **Kiểm tra trực quan giao diện**: Mở xem các ảnh chụp tại `docs/screenshots/kiem-tra/` để đánh giá bố cục, tiếng Việt và biểu đồ.
3. **Xử lý sau kiểm tra**: Quyết định có cập nhật patch `npm audit fix` (không `--force`) cho `body-parser`, `multer`, `follow-redirects` hay giữ nguyên bản lock hiện tại.

---

## 4. Kết luận

- **Trạng thái**: **SẴN SÀNG BẢO VỆ** ở môi trường chạy trực tiếp (Local Node.js + MySQL + Vite/Express), sau khi đã phát hiện và sửa dứt điểm các lỗi build client (`jspdf`), lỗi runtime API (Zod v4 `optionalDateString`, trùng `refreshToken` trong cùng giây, khóa kỳ lương `LOCKED`), lỗi CI và đồng bộ tài liệu.
- **Điểm chưa kiểm chứng**: Triển khai container thực tế bằng Docker (`docker compose config`, `docker compose up --build`) do máy kiểm tra không cài đặt Docker.
