# Đánh giá hiệu năng phản hồi API (Benchmark trên DB demo tạm)

- **Môi trường đo**: Localhost MySQL (`taskflow_eval_temp` tạm, xóa ngay sau khi đo), server chạy cục bộ trên cổng `5098`.
- **Dữ liệu**: Seed chuẩn từ `prisma/seed-demo.ts`.
- **Cấu hình lặp**: 3 lần khởi động (warmup) + 25 lần đo tuần tự mỗi endpoint.

| API | Endpoint | HTTP 2xx | Min (ms) | p50 (ms) | Avg (ms) | p95 (ms) | Max (ms) |
|---|---|---:|---:|---:|---:|---:|---:|
| Kanban (Tasks theo dự án) | `GET /api/tasks/project/aa6bb07e-e202-426d-aff3-db718ca72c8d` | 25/25 | 25.78 | **29.14** | 29.61 | **33.30** | 35.25 |
| Gantt & CPM | `GET /api/projects/aa6bb07e-e202-426d-aff3-db718ca72c8d/gantt` | 25/25 | 12.06 | **13.83** | 14.24 | **17.68** | 18.38 |
| Điểm rủi ro dự án (Risks) | `GET /api/projects/aa6bb07e-e202-426d-aff3-db718ca72c8d/risks` | 25/25 | 18.41 | **20.35** | 20.72 | **22.96** | 24.57 |
| Earned Value Management (EVM) | `GET /api/reports/projects/aa6bb07e-e202-426d-aff3-db718ca72c8d/evm` | 25/25 | 10.22 | **11.51** | 11.53 | **12.58** | 12.70 |
| Biểu đồ Burndown | `GET /api/reports/projects/aa6bb07e-e202-426d-aff3-db718ca72c8d/burndown` | 25/25 | 9.58 | **10.73** | 10.85 | **11.87** | 12.62 |
| Danh sách KPI | `GET /api/kpi?month=11&year=2026` | 25/25 | 9.57 | **10.69** | 10.77 | **11.75** | 12.23 |
| Bảng lương 3P (Payroll) | `GET /api/payroll?month=11&year=2026` | 25/25 | 31.97 | **36.28** | 36.07 | **39.84** | 40.03 |

## Nhận xét & Hạn chế

- Toàn bộ 7 nhóm API nghiệp vụ cốt lõi đều phản hồi thành công (HTTP 200) và có độ trễ p50/p95 thấp trên tập dữ liệu demo.
- Phép đo thực hiện tuần tự trên máy cục bộ (single-client, loopback), chưa bao gồm độ trễ mạng WAN hoặc tải đồng thời nhiều người dùng (concurrency load test).