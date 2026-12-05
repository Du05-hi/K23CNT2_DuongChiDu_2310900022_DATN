# Báo cáo Smoke Test Toàn Hệ Thống

- Thời gian chạy: 2026-12-05T11:32:40.130Z
- DB tạm sử dụng: `taskflow_smoke_temp` (đã xóa sau khi chạy xong)
- Kết quả tổng hợp: **28/28 đạt** (0 lỗi)

| # | Hạng mục kiểm tra | Trạng thái | Chi tiết |
|---|---|---|---|
| 1 | Khởi động server tạm | PASS | Cổng 5099 sẵn sàng |
| 2 | Đăng nhập 3 vai trò | PASS | ADMIN, MANAGER, EMPLOYEE (và outsider) đăng nhập thành công |
| 3 | GET /api/projects (MANAGER) | PASS | HTTP 200, số dự án: 6 |
| 4 | GET /api/tasks/my-tasks & project tasks | PASS | my-tasks=200, project-tasks=200 |
| 5 | GET /api/projects/:id/gantt | PASS | HTTP 200, tasks=41, criticalPath=5, invalidNum=none |
| 6 | GET /api/projects/:id/risks | PASS | HTTP 200, tasks=41, invalidNum=none |
| 7 | GET /api/reports/projects/:id/burndown | PASS | HTTP 200, hasEnoughData=true, invalidNum=none |
| 8 | GET /api/reports/projects/:id/evm (MANAGER) | PASS | HTTP 200, BAC=119800000, CPI=0.48, SPI=0.25, invalidNum=none |
| 9 | GET /api/approvals | PASS | HTTP 200 |
| 10 | GET /api/kpi & /api/kpi/my-kpi | PASS | kpi=200, my-kpi=200 |
| 11 | GET /api/kpi/enterprise-payroll | PASS | admin=200 (30 bản ghi), emp=200, invalidNum=none |
| 12 | POST /api/kpi/payroll-what-if | PASS | HTTP 200, totalWithP3Salary=31800000 |
| 13 | Đối chiếu tổng lương phiếu lương = bảng lương | PASS | my-payroll-pdf=24620000, enterprise-payroll=24620000 |
| 14 | GET /api/reports/* (my-performance, manager-summary, enterprise-summary) | PASS | my-perf=200, mgr-sum=200, ent-sum=200 |
| 15 | POST /api/ai/chat | PASS | HTTP 200 |
| 16 | GET /api/notifications | PASS | HTTP 200 |
| 17 | RBAC EMPLOYEE bị chặn 403 ở API quản trị/KPI người khác | PASS | EMPLOYEE -> /users/dashboard-stats=403, EMPLOYEE -> /reports/enterprise-summary=403, EMPLOYEE -> /reports/manager-summary=403, EMPLOYEE -> /reports/projects/:id/evm=403, EMPLOYEE -> POST /kpi/calculate=403, EMPLOYEE -> /kpi/user/:otherId=403 |
| 18 | Cô lập phạm vi dự án (non-member bị chặn) | PASS | seesMainProj=false, gantt=403, risks=403, burndown=403 |
| 19 | RBAC POST /api/ai/project-report (EMPLOYEE & outsider bị 403) | PASS | employee=403, outsider=403 |
| 20 | POST /api/ai/project-report (Gemini tắt -> 200 Smart Fallback) | PASS | HTTP 200, source=fallback, invalidNum=none |
| 21 | GET /api/reports/projects/:id/ai-report-excel (mở được & đủ 4 sheet) | PASS | HTTP 200, sheets=[Tóm tắt, Rủi ro, Nhân sự, Công việc] |
| 22 | RBAC GET /api/tasks/assignee-suggestions (outsider & EMPLOYEE bị 403) | PASS | outsider=403, employee=403 |
| 23 | GET /api/tasks/assignee-suggestions (không nhầm :id & đủ breakdown) | PASS | HTTP 200, count=3 |
| 24 | RBAC GET /api/activity/audit (EMPLOYEE & MANAGER bị 403) | PASS | employee=403, manager=403 |
| 25 | GET /api/activity/audit (lọc q/user/action và che metadata lồng nhau) | PASS | HTTP 200, metadataMasked=true |
| 26 | GET /api/activity/audit (ADMIN phân trang, lọc, summary & ghi nhận hành động nhạy cảm) | PASS | HTTP 200, page1=1, page2=1, total=2, paginationFilters=true, hasRoleChangeLog=true |
| 27 | Ghi log duyệt và từ chối đơn phê duyệt đơn lẻ | PASS | approve=200, reject=200, bothLogged=true |
| 28 | GET /api/reports/audit-logs-export (ADMIN lọc theo action) | PASS | HTTP 200 |
