# Báo cáo Đánh giá Thực nghiệm Hệ thống TaskFlow AI

Thư mục này chứa toàn bộ kịch bản và kết quả đánh giá thực nghiệm cho 3 thành phần cốt lõi của hệ thống **TaskFlow AI**:
1. **NLU tiếng Việt** (`npm run eval:nlu` → [nlu-eval.md](./nlu-eval.md), [nlu-eval.csv](./nlu-eval.csv))
2. **Mô hình điểm rủi ro trễ hạn** (`npm run eval:risk` → [risk-eval.md](./risk-eval.md), [risk-eval.csv](./risk-eval.csv))
3. **Hiệu năng phản hồi API** (`npm run eval:api` → [api-eval.md](./api-eval.md), [api-eval.csv](./api-eval.csv))

---

## 1. Tổng hợp kết quả đánh giá NLU (100 câu lệnh tiếng Việt)

| Chỉ số | `fallbackParseVoiceCommand` (Regex) | Ghi chú |
|---|---:|---|
| Độ chính xác Ý định (`intent`) | **94.0%** (94/100) | Nhận diện tốt `CREATE_TASK`, `SUMMARY`, `FILTER` |
| Độ chính xác Ngày (`date`) | **83.0%** (73/88) | Tốt với ngày tuyệt đối & tương đối có dấu |
| Độ chính xác Giờ (`time`) | **94.7%** (71/75) | Hỗ trợ `HH:mm`, `HHh`, `HH giờ` |
| Độ chính xác Độ ưu tiên (`priority`) | **90.7%** (68/75) | Phân biệt tốt `URGENT`, `HIGH`, `LOW`, `MEDIUM` |
| Độ chính xác Tiêu đề (`title`) | **40.9%** (36/88) | Dễ dính từ đệm văn nói/không dấu |
| Độ chính xác Người thực hiện (`assignee`) | **0.0%** (0/10) | `VoiceParsedResult` chưa có trường `assignee` |
| **Khớp toàn phần (Exact Match)** | **45.0%** (45/100) | Đạt 80–100% ở nhóm chuẩn, thời gian tương đối, tóm tắt, lọc |
| **Thời gian xử lý trung bình** | **0.137 ms/câu** | Xử lý cục bộ, không phụ thuộc mạng |

> **So sánh với Gemini API**: Hệ thống đã cấu hình `GEMINI_API_KEY`, nhưng khi kiểm thử thực tế, 3 yêu cầu đầu tiên tới Gemini API đều không nhận được phản hồi hợp lệ (`gemini-2.0-flash` trả về 404 do model ngừng hỗ trợ trên endpoint v1beta, `gemini-flash-latest` trả về 503/timeout) và tự động kích hoạt cơ chế **fallback an toàn** về `fallbackParseVoiceCommand`. Kịch bản đánh giá đã dừng gọi API sớm để tránh treo, minh chứng thực tế cho khả năng chống chịu lỗi của tầng AI.

---

## 2. Tổng hợp kết quả đánh giá Điểm rủi ro (`computeTaskRisk`)

> **Nguồn dữ liệu**: **300 công việc mô phỏng có kiểm soát** (seed `20261023`, 150 trễ / 150 không trễ), ngưỡng dự báo trễ là `HIGH` trở lên (`score >= 55`).

| Chỉ số | Kết quả | Chi tiết ma trận nhầm lẫn |
|---|---:|---|
| **Accuracy** | **84.00%** | TP = 102, TN = 150 |
| **Precision** | **100.00%** | FP = 0 (không cảnh báo nhầm nhóm an toàn) |
| **Recall** | **68.00%** | FN = 48 (chủ yếu ở nhóm `borderline_delayed` có điểm 40–54) |
| **F1-Score** | **80.95%** | Phân bố: 161 `LOW`, 37 `MEDIUM`, 38 `HIGH`, 64 `CRITICAL` |

---

## 3. Tổng hợp hiệu năng phản hồi API (DB demo tạm)

Đo trên MySQL cục bộ (`taskflow_eval_temp`, seed `seed-demo.ts`), 3 warmup + 25 lượt đo tuần tự/endpoint:

| API | Endpoint | HTTP 2xx | p50 (ms) | p95 (ms) | Avg (ms) |
|---|---|---:|---:|---:|---:|
| Kanban (Tasks theo dự án) | `GET /api/tasks/project/:projectId` | 25/25 | **29.14** | **33.30** | 29.61 |
| Gantt & CPM | `GET /api/projects/:projectId/gantt` | 25/25 | **13.83** | **17.68** | 14.24 |
| Điểm rủi ro dự án (Risks) | `GET /api/projects/:projectId/risks` | 25/25 | **20.35** | **22.96** | 20.72 |
| Earned Value Management (EVM) | `GET /api/reports/projects/:projectId/evm` | 25/25 | **11.51** | **12.58** | 11.53 |
| Biểu đồ Burndown | `GET /api/reports/projects/:projectId/burndown` | 25/25 | **10.73** | **11.87** | 10.85 |
| Danh sách KPI | `GET /api/kpi?month=11&year=2026` | 25/25 | **10.69** | **11.75** | 10.77 |
| Bảng lương 3P (Payroll) | `GET /api/payroll?month=11&year=2026` | 25/25 | **36.28** | **39.84** | 36.07 |

---

## 4. Nhận xét chung & Hạn chế

- **Điểm mạnh**:
  - Toàn bộ 7 API trọng yếu đều phản hồi ổn định (100% HTTP 200) với p95 dưới 40 ms trên dữ liệu demo.
  - Cơ chế AI Fallback giúp tính năng NLU vẫn hoạt động tức thời (0.137 ms/câu) ngay cả khi Gemini API gặp sự cố 404/503/timeout.
  - Mô hình tính điểm rủi ro đạt Precision 100% trên tập mô phỏng, tránh gây nhiễu cảnh báo giả cho quản lý.
- **Hạn chế cần lưu ý**:
  - Bộ dữ liệu `eval:risk` là **dữ liệu mô phỏng có kiểm soát**, chưa được hiệu chỉnh trọng số trên log trễ hạn thực tế tại doanh nghiệp.
  - Bộ phân tích Regex dự phòng chưa hỗ trợ trích xuất `assignee` và còn nhạy cảm với văn nói nhiều từ đệm, viết tắt không dấu hoặc câu đa ý định.
  - Benchmark API thực hiện tuần tự trên môi trường loopback cục bộ, chưa đại diện cho tải đồng thời cao (concurrency load test) hoặc độ trễ mạng thực tế.
