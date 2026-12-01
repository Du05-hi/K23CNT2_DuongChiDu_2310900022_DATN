# Báo Cáo Kiểm Thử Hệ Thống TaskFlow AI

- **Ngày thực hiện:** 2026-11-28
- **Công cụ:** Vitest v5.1.2 + `@vitest/coverage-v8` + `supertest` (mock Prisma, không gọi Gemini API thật)
- **Tổng kết:** **8/8** test suites đạt, **48/48** test cases passed.

## 1. Độ Phủ Mã Nguồn (v8 Coverage)

| Tệp dịch vụ thuần | % Statements | % Branch | % Functions | % Lines |
|---|---:|---:|---:|---:|
| `kpiEngine.ts` | 100.00% | 91.04% | 100.00% | **100.00%** |
| `schedulingService.ts` | 96.73% | 71.73% | 100.00% | **98.10%** |
| `riskScoreService.ts` | 97.82% | 81.48% | 100.00% | **97.59%** |
| `payrollEngine.ts` | 93.15% | 81.91% | 100.00% | **95.71%** |
| `evmService.ts` | 94.73% | 73.91% | 100.00% | **94.48%** |
| **Tổng cộng** | **96.36%** | **78.54%** | **100.00%** | **96.95%** |

## 2. Danh Sách Bộ Kiểm Thử

1. `server/tests/kpiEngine.test.ts` (6 tests): Xếp hạng S/A/B/C/D theo ngưỡng biên, `parseKpiDetails`, trường hợp 0 task, tất cả đúng hạn + auto bonus, tất cả trễ hạn, giới hạn bonus `[0, 20]`, penalty và làm tròn 1 chữ số thập phân.
2. `server/tests/payrollEngine.test.ts` (5 tests): Phân loại giờ công `RD`/`MANAGEMENT`/`PROJECT`, quota 660h, hệ số dự án 1:3, trần R&D 500h, phụ cấp thâm niên Manager, xử lý giờ công = 0 an toàn, mô phỏng lương 3P What-If.
3. `server/tests/schedulingService.test.ts` (6 tests): Chuỗi tuần tự, nhánh song song (slack > 0, bỏ qua `RELATES_TO`), nhiều đường găng bằng nhau, task thiếu dữ liệu (`unscheduled` + warning), phát hiện chu trình (`hasCycle`), tổng hợp cha-con (parent roll-up).
4. `server/tests/riskScoreService.test.ts` (5 tests): Ngưỡng `LOW`/`MEDIUM`/`HIGH`/`CRITICAL`, task `DONE` = 0đ, quá hạn >= 90đ, tổng hợp 6 yếu tố rủi ro, fallback checklist khi thiếu `estimatedHours`.
5. `server/tests/evmService.test.ts` (4 tests): SPI/CPI/EAC/VAC (`ON_TRACK`, `CRITICAL`), chia cho 0 (`PV = 0`, `AC = 0`, thiếu dữ liệu), biểu đồ Burndown & dự đoán ngày hoàn thành.
6. `server/tests/geminiFallback.test.ts` (4 tests): `fallbackParseVoiceCommand`, `fallbackProcessVoiceCommand`, `calculateFallbackProjectRisks`, `generateKpiFallbackReview` (không gọi Gemini API thật).
7. `server/tests/rbac.integration.test.ts` (5 tests): Từ chối đăng nhập sai (401), `EMPLOYEE` gọi What-If hoặc lịch sử KPI của người khác bị 403, `EMPLOYEE` xem dự án không thuộc về mình bị 403, `chatWithLiveData` chặn `EMPLOYEE` hỏi lương/KPI/dữ liệu của nhân sự khác.
8. `server/tests/reportPayroll.test.ts`: Kiểm thử đồng bộ tính toán bảng lương 3P và báo cáo doanh nghiệp (`calculateUserPayrollData`, `PayrollRecord`, `computeEnterprisePayroll`).

## 3. Vá Lỗ Hổng Bảo Mật AI (`chatWithLiveData`)

- **Phát hiện:** Trước khi sửa, `chatWithLiveData` trong `server/src/controllers/aiController.ts` truy vấn toàn bộ `tasks` và `members` thuộc các dự án mà `EMPLOYEE` tham gia, dẫn đến nguy cơ lộ thông tin task/người phụ trách khác hoặc bị khai thác hỏi về lương/KPI nhân sự khác.
- **Khắc phục:**
  - Chặn sớm khi `EMPLOYEE` đặt câu hỏi liên quan đến lương, thu nhập, KPI hoặc dữ liệu của nhân sự/phòng ban khác (`restricted: true`, không gọi Prisma/Gemini).
  - Lọc `tasks` (`assigneeId: user.id`) và `members` (`userId: user.id`) theo đúng `user.id` khi `user.role === 'EMPLOYEE'`.
