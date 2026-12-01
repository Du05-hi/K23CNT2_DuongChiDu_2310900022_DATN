# Báo cáo Đánh giá Thực nghiệm Hệ thống TaskFlow AI

Thư mục này chứa toàn bộ kịch bản và kết quả đánh giá thực nghiệm cho 3 thành phần cốt lõi của hệ thống **TaskFlow AI**:
1. **NLU tiếng Việt** (`npm run eval:nlu` → [nlu-eval.md](./nlu-eval.md), [nlu-eval.csv](./nlu-eval.csv))
2. **Mô hình điểm rủi ro trễ hạn** (`npm run eval:risk` → [risk-eval.md](./risk-eval.md), [risk-eval.csv](./risk-eval.csv))
3. **Hiệu năng phản hồi API** (`npm run eval:api` → [api-eval.md](./api-eval.md), [api-eval.csv](./api-eval.csv))

---

## 1. Tổng hợp kết quả đánh giá NLU (100 câu Development + 60 câu Held-out)

| Bộ dữ liệu | Mô hình | Intent | Title (Exact) | Title (Soft) | Assignee | Date | Time | Priority | Exact Match (Strict) | Exact Match (Soft) | Độ trễ TB |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Development (100) | Fallback Regex | 100.0% | 88.6% | 97.7% | 100.0% | 100.0% | 100.0% | 100.0% | **90.0%** (90/100) | **98.0%** (98/100) | 0.543 ms |
| Development (100) | Gemini (`parseVoiceIntent`) | 99.0% | 83.0% | 97.0% | 100.0% | 100.0% | 100.0% | 100.0% | **83.0%** (83/100) | **97.0%** (97/100) | 1717.555 ms |
| Held-out (60) | Fallback Regex | 93.3% | 63.6% | 94.5% | 88.9% | 100.0% | 98.0% | 95.9% | **63.3%** (38/60) | **86.7%** (52/60) | 0.197 ms |
| Held-out (60) | Gemini (`parseVoiceIntent`) | 98.3% | 81.8% | 98.2% | 100.0% | 98.2% | 100.0% | 98.0% | **80.0%** (48/60) | **93.3%** (56/60) | 1705.281 ms |

> **Ghi chú thực nghiệm**:
> - Chạy với `NODE_OPTIONS="--dns-result-order=ipv4first"`, ngủ 1.5s giữa các câu và tự retry khi gặp 429: bộ Development đạt 99/100 câu Gemini live (1 câu fallback: ID 56), bộ Held-out đạt 59/60 câu Gemini live (1 câu fallback: ID 32).
> - Khoảng chênh giữa bộ Development (90.0% Strict) và bộ Held-out độc lập (63.3% Strict) cho thấy bộ Fallback Regex có hiện tượng "học thuộc" mẫu câu quen thuộc khi tinh chỉnh trên bộ Development, trong khi Gemini giữ độ tổng quát hóa tốt hơn (80.0% Strict / 93.3% Soft trên Held-out).
> - Cỡ mẫu còn nhỏ (100 câu dev, 60 câu held-out; nhóm `with_assignee` chỉ 9–10 câu) nên sai số thống kê còn lớn. Chỉ số `Soft` (chuẩn hóa không dấu, F1 token ≥ 0.7 hoặc chuỗi chứa nhau) giúp đo tiêu đề công bằng hơn khi LLM rút gọn hoặc diễn đạt tương đương ngữ nghĩa.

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
  - Toàn bộ 7 API trọng yếu đều phản hồi ổn định (100% HTTP 200) với p50 từ **10.59–35.80 ms** và p95 từ **11.40–42.17 ms** trên dữ liệu demo.
  - Cơ chế AI Fallback giúp tính năng NLU vẫn hoạt động tức thời (0.137 ms/câu) ngay cả khi Gemini API gặp sự cố 404/503/timeout.
  - Mô hình tính điểm rủi ro đạt Precision 100% trên tập mô phỏng, tránh gây nhiễu cảnh báo giả cho quản lý.
- **Hạn chế cần lưu ý**:
  - Bộ dữ liệu `eval:risk` là **dữ liệu mô phỏng có kiểm soát**, chưa được hiệu chỉnh trọng số trên log trễ hạn thực tế tại doanh nghiệp.
  - Cỡ mẫu đánh giá NLU còn nhỏ (100 câu Development, 60 câu Held-out) nên sai số còn lớn; bộ Fallback Regex bị giảm hiệu năng trên dữ liệu mới (63.3% Strict / 86.7% Soft trên Held-out so với 90.0% / 98.0% trên Development) do phụ thuộc luật tĩnh.
  - Benchmark API thực hiện tuần tự trên môi trường loopback cục bộ, chưa đại diện cho tải đồng thời cao (concurrency load test) hoặc độ trễ mạng thực tế.
