# Báo cáo Smoke Test Toàn Hệ Thống

- Thời gian chạy: 2026-12-06T12:13:20.890Z
- DB tạm sử dụng: `taskflow_smoke_temp` (đã xóa sau khi chạy xong)
- Kết quả tổng hợp: **32/32 đạt** (0 lỗi)

| # | Hạng mục kiểm tra | Trạng thái | Chi tiết |
|---|---|---|---|
| 1 | Khởi động server tạm | PASS | Cổng 5099 sẵn sàng |
| 2 | Đăng nhập 3 vai trò | PASS | ADMIN, MANAGER, EMPLOYEE (và outsider) đăng nhập thành công |
| 3 | GET /api/projects (MANAGER) | PASS | HTTP 200, số dự án: 6 |
| 4 | Tạo việc cá nhân bằng API Lịch cho đủ 3 vai trò | PASS | ADMIN=true, MANAGER=true, EMPLOYEE=true |
| 5 | Riêng tư Lịch/Việc của tôi/Dashboard và danh sách dự án | PASS | Mỗi vai trò chỉ thấy việc cá nhân của mình ở Lịch/Việc của tôi; dashboard và danh sách dự án không lộ dự án cá nhân |
| 6 | Dự án cá nhân trả 404 qua mọi API; chủ sở hữu vẫn xem/sửa task | PASS | Tất cả API bị chặn đúng cho cả 3 vai trò, task của chính chủ vẫn thao tác được |
| 7 | Dự án thật hoạt động cho ADMIN, MANAGER, EMPLOYEE có quyền | PASS | create=201, projectId=28add01d-ce64-4f4e-bd96-04a8e33c6d79 |
| 8 | GET /api/tasks/my-tasks & project tasks | PASS | my-tasks=200, project-tasks=200 |
| 9 | GET /api/projects/:id/gantt | PASS | HTTP 200, tasks=41, criticalPath=5, invalidNum=none |
| 10 | GET /api/projects/:id/risks | PASS | HTTP 200, tasks=41, invalidNum=none |
| 11 | GET /api/reports/projects/:id/burndown | PASS | HTTP 200, hasEnoughData=true, invalidNum=none |
| 12 | GET /api/reports/projects/:id/evm (MANAGER) | PASS | HTTP 200, BAC=119800000, CPI=0.48, SPI=0.25, invalidNum=none |
| 13 | GET /api/approvals | PASS | HTTP 200 |
| 14 | GET /api/kpi & /api/kpi/my-kpi | PASS | kpi=200, my-kpi=200 |
| 15 | GET /api/kpi/enterprise-payroll | PASS | admin=200 (30 bản ghi), emp=200, invalidNum=none |
| 16 | POST /api/kpi/payroll-what-if | PASS | HTTP 200, totalWithP3Salary=31800000 |
| 17 | Đối chiếu tổng lương phiếu lương = bảng lương | PASS | my-payroll-pdf=24620000, enterprise-payroll=24620000 |
| 18 | GET /api/reports/* (my-performance, manager-summary, enterprise-summary) | PASS | my-perf=200, mgr-sum=200, ent-sum=200 |
| 19 | POST /api/ai/chat | PASS | HTTP 200 |
| 20 | GET /api/notifications | PASS | HTTP 200 |
| 21 | RBAC EMPLOYEE bị chặn 403 ở API quản trị/KPI người khác | PASS | EMPLOYEE -> /users/dashboard-stats=403, EMPLOYEE -> /reports/enterprise-summary=403, EMPLOYEE -> /reports/manager-summary=403, EMPLOYEE -> /reports/projects/:id/evm=403, EMPLOYEE -> POST /kpi/calculate=403, EMPLOYEE -> /kpi/user/:otherId=403 |
| 22 | Cô lập phạm vi dự án (non-member bị chặn) | PASS | seesMainProj=false, gantt=403, risks=403, burndown=403 |
| 23 | RBAC POST /api/ai/project-report (EMPLOYEE & outsider bị 403) | PASS | employee=403, outsider=403 |
| 24 | POST /api/ai/project-report (Gemini tắt -> 200 Smart Fallback) | PASS | HTTP 200, source=fallback, invalidNum=none |
| 25 | GET /api/reports/projects/:id/ai-report-excel (mở được & đủ 4 sheet) | PASS | HTTP 200, sheets=[Tóm tắt, Rủi ro, Nhân sự, Công việc] |
| 26 | RBAC GET /api/tasks/assignee-suggestions (outsider & EMPLOYEE bị 403) | PASS | outsider=403, employee=403 |
| 27 | GET /api/tasks/assignee-suggestions (không nhầm :id & đủ breakdown) | PASS | HTTP 200, count=3 |
| 28 | RBAC GET /api/activity/audit (EMPLOYEE & MANAGER bị 403) | PASS | employee=403, manager=403 |
| 29 | GET /api/activity/audit (lọc q/user/action và che metadata lồng nhau) | PASS | HTTP 200, metadataMasked=true |
| 30 | GET /api/activity/audit (ADMIN phân trang, lọc, summary & ghi nhận hành động nhạy cảm) | PASS | HTTP 200, page1=1, page2=1, total=2, paginationFilters=true, hasRoleChangeLog=true |
| 31 | Ghi log duyệt và từ chối đơn phê duyệt đơn lẻ | PASS | approve=200, reject=200, bothLogged=true |
| 32 | GET /api/reports/audit-logs-export (ADMIN lọc theo action) | PASS | HTTP 200 |
