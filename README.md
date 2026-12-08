# TaskFlow AI — Hệ thống Quản lý Công việc, Tiến độ Dự án, KPI & Lương 3P Tích hợp AI

ADMIN dùng Phòng điều khiển tối với thanh biểu tượng; MANAGER dùng Bảng chỉ huy ngang; EMPLOYEE có Không gian cá nhân tập trung công việc.

**TaskFlow AI** là nền tảng quản trị dự án và đánh giá hiệu suất nhân sự doanh nghiệp (Đồ án Tốt nghiệp), kết hợp giữa quản lý công việc thời gian thực (Kanban, Gantt/CPM, Burndown/EVM, Risk Scoring), quy trình phê duyệt đề xuất, tính điểm KPI tự động, bảng lương 3P (kèm mô phỏng What-if) và Trợ lý AI Gemini có cơ chế dự phòng an toàn.

---

## 1. Ảnh minh họa giao diện (Screenshots)

> Bộ ảnh chụp màn hình thực tế được lưu tại: `docs/screenshots/kiem-tra/`

| STT | File ảnh | Nội dung màn hình |
|---:|---|---|
| 1 | `docs/screenshots/kiem-tra/01-admin-dashboard.png` | Dashboard tổng quan Admin (nhân sự, quỹ lương 3P, tiến độ dự án) |
| 2 | `docs/screenshots/kiem-tra/02-kpi-payroll.png` | Bảng tổng hợp KPI & bảng lương 3P doanh nghiệp |
| 3 | `docs/screenshots/kiem-tra/03-kpi-whatif.png` | Công cụ mô phỏng lương 3P What-if (không ghi DB) |
| 4 | `docs/screenshots/kiem-tra/04-approvals.png` | Trung tâm phê duyệt (nghỉ phép, OT, gia hạn deadline, nguồn lực) & AI |
| 5 | `docs/screenshots/kiem-tra/05-manager-dashboard.png` | Dashboard quản lý dự án & nhóm công việc |
| 6 | `docs/screenshots/kiem-tra/06-projects.png` | Danh sách dự án & tổng quan tiến độ |
| 7 | `docs/screenshots/kiem-tra/07-kanban.png` | Bảng Kanban kéo thả & badge Delay Risk Score |
| 8 | `docs/screenshots/kiem-tra/08-gantt.png` | Biểu đồ Gantt & đường găng CPM |
| 9 | `docs/screenshots/kiem-tra/09-burndown-evm.png` | Biểu đồ Burndown & chỉ số Earned Value Management (BAC, PV, EV, AC, SPI, CPI) |
| 10 | `docs/screenshots/kiem-tra/10-calendar.png` | Lịch làm việc & hạn chót công việc |
| 11 | `docs/screenshots/kiem-tra/11-ai-assistant.png` | Trợ lý AI Chat dữ liệu trực tiếp & nhập liệu giọng nói tiếng Việt |
| 12 | `docs/screenshots/kiem-tra/12-employee-my-work.png` | Không gian làm việc cá nhân (Employee My Work) |
| 13 | `docs/screenshots/kiem-tra/13-profile.png` | Hồ sơ cá nhân & cài đặt tài khoản |

---

## 2. Công nghệ sử dụng (Tech Stack)

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Radix UI, Redux Toolkit, TanStack Query, Recharts, Socket.IO Client, Lucide Icons.
- **Backend**: Node.js, Express, TypeScript, Prisma ORM, MySQL 8.0, Socket.IO, Zod, Helmet, Express Rate Limit, Node-Cron, ExcelJS, Nodemailer, Passport Google OAuth 2.0, Swagger UI (`swagger-ui-express`).
- **AI**: Google Gemini API (`@google/generative-ai`) với cơ chế Retry, Multi-model Fallback, Cache TTL 5 phút và Local Regex/Heuristic Fallback.
- **Kiểm thử & Đánh giá**: Vitest, Supertest, tập lệnh Smoke Test và bộ đánh giá thực nghiệm (`eval:nlu`, `eval:risk`, `eval:api`).
- **Triển khai & CI**: Docker, Docker Compose, Nginx reverse proxy, GitHub Actions CI.

---

## 3. Tính năng chính

1. **Xác thực & Phân quyền (RBAC)**:
   - Đăng nhập Email/Mật khẩu, Google OAuth 2.0, OTP qua Email, JWT Access/Refresh Token Rotation, phân quyền 3 vai trò (`ADMIN`, `MANAGER`, `EMPLOYEE`) gắn với phạm vi dự án (`ProjectMember`).
2. **Quản lý Dự án & Công việc**:
   - Kanban board kéo-thả cập nhật realtime qua Socket.IO.
   - Task Dependencies (`BLOCKS`, `BLOCKED_BY`, `RELATES_TO`) có kiểm tra chống chu trình (DAG).
   - Checklist tiêu chí nghiệm thu (DoD), WorkLog ghi nhận giờ công thực tế, bình luận, đính kèm tệp bảo mật.
3. **Lập lịch & Kiểm soát Tiến độ Dự án**:
   - **Gantt & CPM**: Tính `ES`, `EF`, `LS`, `LF`, `slack`, tự động xác định đường găng (Critical Path).
   - **Delay Risk Score**: Chấm điểm rủi ro trễ hạn (0–100) theo 5 yếu tố (`LOW` / `MEDIUM` / `HIGH` / `CRITICAL`).
   - **Burndown & EVM**: Tính `BAC`, `PV`, `EV`, `AC`, `SPI`, `CPI`, `EAC`, `VAC` và dự báo ngày hoàn thành.
   - **Cron nhắc deadline**: Quét định kỳ công việc sắp đến hạn / quá hạn và bắn thông báo realtime + `ReminderLog`.
4. **Quy trình Phê duyệt (Approvals)**:
   - Xin gia hạn deadline (`EXTEND_DEADLINE`), nghỉ phép (`LEAVE`), làm thêm giờ (`OT`), nguồn lực (`RESOURCE`); duyệt đơn lẻ hoặc hàng loạt; tích hợp AI phân tích tác động trước khi duyệt.
5. **KPI & Lương 3P Doanh nghiệp**:
   - Tính điểm KPI tự động (40% hoàn thành + 40% đúng hạn + 20% điểm thưởng - phạt) và xếp hạng `S/A/B/C/D`.
   - Tính lương 3P (`P1` vị trí, `P2` năng lực thâm niên + R&D, `P3` dự án nhân hệ số KPI) và **mô phỏng What-if** không ghi DB.
   - Chốt lương nhân sự, khóa/mở khóa kỳ lương (`PayrollPeriod`), xuất Excel & PDF.
6. **Trợ lý AI Gemini (Có Fallback an toàn)**:
   - Chat hỏi đáp dữ liệu dự án trực tiếp, phân rã WBS & DoD, phân tích rủi ro phòng ban, bóc tách câu lệnh giọng nói tiếng Việt.
   - **Báo cáo Dự án Tự động bằng AI**: Tổng hợp tiến độ, EVM, Burndown, Top 5 rủi ro, tải nhân sự, đơn chờ duyệt và hạn chót 7 ngày tới; hỗ trợ xuất Excel 4 sheet (`Tóm tắt`, `Rủi ro`, `Nhân sự`, `Công việc`) và In / Lưu PDF.
   - **Gợi ý người phụ trách khi giao task**: Chấm điểm Top 3 ứng viên (`0–100`) theo tải hiện tại, tỷ lệ đúng hạn KPI, kinh nghiệm cùng loại việc và lịch nghỉ phép đã duyệt.
   - Gắn header `X-AI-Source` / `meta.source` (`gemini` hoặc `fallback`) để minh bạch nguồn phản hồi.
7. **Quản trị Hệ thống & Nhật ký Kiểm toán (Audit Log)**:
   - Theo dõi toàn bộ hành động nhạy cảm (phân quyền, khóa/mở khóa tài khoản, đăng nhập thất bại, chốt/khóa/mở khóa kỳ lương, duyệt/từ chối đơn, xóa dự án/task, đổi `SystemSetting`).
   - Tự động che giấu dữ liệu nhạy cảm (`maskSensitive`), hỗ trợ tra cứu phân trang phía server, lọc đa điều kiện, thống kê 7 ngày và xuất Excel kiểm toán (`ADMIN`).

---

## 4. Cài đặt & Chạy hệ thống

### Cách 1: Chạy thủ công (Local Development)

**Yêu cầu**: Node.js >= 20, MySQL 8.0.

```bash
# 1. Cài đặt dependencies cho cả server và client
cd server && npm install
cd ../client && npm install

# 2. Cấu hình biến môi trường
# Copy server/.env.example thành server/.env và cập nhật DATABASE_URL, JWT secrets
```

Khởi tạo cơ sở dữ liệu và dữ liệu mẫu:
```bash
cd server
npx prisma migrate deploy
npx prisma generate

# Nạp dữ liệu demo (yêu cầu xác nhận an toàn)
npm run demo:setup
```

Chạy ứng dụng ở chế độ phát triển (từ thư mục gốc):
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000`
- Swagger API Docs: `http://localhost:5000/api/docs`

### Cách 2: Chạy bằng Docker Compose

> Lưu ý: Cấu hình Docker đã được chuẩn bị sẵn sàng (`server/Dockerfile`, `client/Dockerfile`, `docker-compose.yml`).

```bash
# 1. Tạo file .env từ .env.example ở thư mục gốc và cập nhật mật khẩu DB, JWT secrets
cp .env.example .env

# 2. Build và khởi chạy MySQL + Server + Client (Nginx)
docker compose up -d --build

# 3. (Tùy chọn) Nạp tài khoản và dữ liệu demo vào DB Docker
docker compose --profile seed run --rm seed
```
- Giao diện Web (Nginx): `http://localhost:5173`
- API & Swagger Docs: `http://localhost:5000/api/docs`

---

## 5. Tài khoản Demo (sau khi chạy `demo:setup` / `seed:demo`)

| Vai trò | Email | Ghi chú |
|---|---|---|
| **ADMIN** | `admin.demo1@taskflow.local` | Toàn quyền hệ thống, chạy job nhắc deadline, khóa kỳ lương |
| **MANAGER** | `manager.demo1@taskflow.local` | Quản lý dự án, duyệt đề xuất, chấm KPI, tính lương 3P |
| **EMPLOYEE** | `emp.demo1@taskflow.local` | Thành viên dự án, cập nhật task, log giờ, xem phiếu lương cá nhân |

Mật khẩu được cấu hình qua biến `SEED_DEMO_PASSWORD` trong `server/.env` (mặc định cục bộ khi chạy `demo:setup` sẽ in ra màn hình hoặc dùng giá trị trong `.env`).

---

## 6. Kiểm thử, Smoke Test & Đánh giá Thực nghiệm

Từ thư mục gốc hoặc `server/`:

```bash
# Chạy Unit & Integration Tests (Vitest — 8 suites, 48 tests)
npm test

# Chạy Smoke Test E2E trên DB tạm (tự tạo & tự xóa DB tạm)
npm run smoke

# Chạy toàn bộ bộ đánh giá thực nghiệm (NLU, Risk, API)
npm run eval:all
```

### Tóm tắt kết quả thực nghiệm (xem chi tiết tại [docs/evaluation/README.md](docs/evaluation/README.md))
- **NLU tiếng Việt**:
  - Bộ Development (100 câu): Fallback Regex đạt `intent` 100.0%, Exact Match **90.0% (Strict)** / **98.0% (Soft)** (`0.917 ms/câu`); Gemini đạt `intent` 99.0%, Exact Match **83.0% (Strict)** / **97.0% (Soft)**.
  - Bộ Held-out (60 câu): Fallback Regex đạt **63.3% (Strict)** / **86.7% (Soft)** (`0.247 ms/câu`); Gemini đạt **80.0% (Strict)** / **93.3% (Soft)**.
- **Delay Risk Score (300 task mô phỏng có kiểm soát)**: Accuracy **84.00%**, Precision **100.00%**, Recall **68.00%**, F1-Score **80.95%**.
- **Hiệu năng API (DB demo tạm)**: 7 nhóm API trọng yếu đạt 100% HTTP 200 với p50 từ **10.59–35.80 ms** và p95 từ **11.40–42.17 ms**.

---

## 7. Danh mục Tài liệu Đồ án

- [Kiến trúc hệ thống & Luồng xử lý (Mermaid)](docs/architecture.md)
- [Sơ đồ thực thể liên kết ERD](docs/erd.md)
- [Bảo mật hệ thống & Phân tích rủi ro](docs/security.md)
- [Thuật toán cốt lõi (KPI, Lương 3P, CPM, Risk, EVM)](docs/algorithms.md)
- [Báo cáo Đánh giá Thực nghiệm](docs/evaluation/README.md)
- [Kịch bản Demo 10 phút](docs/demo-script.md)
- [20 Câu hỏi Phản biện & Gợi ý Trả lời](docs/qa-phan-bien.md)
- [Đặc tả OpenAPI 3.0](server/openapi.yaml)
