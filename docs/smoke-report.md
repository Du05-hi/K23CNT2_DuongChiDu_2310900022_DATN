# Báo cáo Smoke Test Toàn Hệ Thống

- Thời gian chạy: 2026-12-06T12:49:15.752Z
- DB tạm sử dụng: `taskflow_smoke_temp` (đã xóa sau khi chạy xong)
- Kết quả tổng hợp: **40/40 đạt** (0 lỗi)

| # | Hạng mục kiểm tra | Trạng thái | Chi tiết |
|---|---|---|---|
| 1 | Khởi động server tạm | PASS | Cổng 5099 sẵn sàng |
| 2 | Đăng nhập 3 vai trò | PASS | ADMIN, MANAGER, EMPLOYEE (và outsider) đăng nhập thành công |
| 3 | GET /api/projects (MANAGER) | PASS | HTTP 200, số dự án: 6 |
| 4 | Tạo việc cá nhân bằng API Lịch cho đủ 3 vai trò | PASS | ADMIN=true, MANAGER=true, EMPLOYEE=true |
| 5 | Riêng tư Lịch/Việc của tôi/Dashboard và danh sách dự án | PASS | Mỗi vai trò chỉ thấy việc cá nhân của mình ở Lịch/Việc của tôi; dashboard và danh sách dự án không lộ dự án cá nhân |
| 6 | Dự án cá nhân trả 404 qua mọi API; chủ sở hữu vẫn xem/sửa task | PASS | Tất cả API bị chặn đúng cho cả 3 vai trò, task của chính chủ vẫn thao tác được |
| 7 | Dự án thật hoạt động cho ADMIN, MANAGER, EMPLOYEE có quyền | PASS | create=201, projectId=336b41f3-092b-46cc-b6d8-c85b06aba716 |
| 8 | Tính lại KPI không tính việc cá nhân cho đủ 3 vai trò | PASS | POST=200; so sánh số task/hoàn thành/đúng hạn với tập dự án thật sau bộ lọc |
| 9 | Giờ công/lương chỉ lấy task dự án thật cho đủ 3 vai trò | PASS | Mỗi người có task dự án 777 giờ và task cá nhân hoàn thành; kết quả giờ dự án bằng đúng 777 |
| 10 | Phạm vi KPI/lương theo ADMIN, MANAGER và EMPLOYEE | PASS | EMPLOYEE chỉ nhận bản ghi của mình; MANAGER trong phòng ban; ADMIN toàn công ty |
| 11 | Báo cáo Excel lương của MANAGER chỉ chứa phòng ban mình | PASS | HTTP 200, emails=10 |
| 12 | MANAGER không xác nhận lương ngoài phòng ban hoặc khóa toàn công ty | PASS | 403, 403, 403, 403 |
| 13 | AI nhận xét KPI không đưa việc cá nhân vào dữ liệu | PASS | HTTP 200, không chứa tiêu đề việc cá nhân của nhân viên |
| 14 | Phiếu lương và kỳ LOCKED bất biến khi tính lại/chốt hàng loạt | PASS | KPI=200, confirm-all=400, record và kỳ giữ nguyên |
| 15 | Confirm-all giữ nguyên bản ghi LOCKED/CONFIRMED trong kỳ nháp | PASS | HTTP 200; dữ liệu và trạng thái của cả hai phiếu lương không đổi |
| 16 | GET /api/tasks/my-tasks & project tasks | PASS | my-tasks=200, project-tasks=200 |
| 17 | GET /api/projects/:id/gantt | PASS | HTTP 200, tasks=41, criticalPath=5, invalidNum=none |
| 18 | GET /api/projects/:id/risks | PASS | HTTP 200, tasks=41, invalidNum=none |
| 19 | GET /api/reports/projects/:id/burndown | PASS | HTTP 200, hasEnoughData=true, invalidNum=none |
| 20 | GET /api/reports/projects/:id/evm (MANAGER) | PASS | HTTP 200, BAC=119800000, CPI=0.48, SPI=0.25, invalidNum=none |
| 21 | GET /api/approvals | PASS | HTTP 200 |
| 22 | GET /api/kpi & /api/kpi/my-kpi | PASS | kpi=200, my-kpi=200 |
| 23 | GET /api/kpi/enterprise-payroll | PASS | admin=200 (30 bản ghi), emp=200, invalidNum=none |
| 24 | POST /api/kpi/payroll-what-if | PASS | HTTP 200, totalWithP3Salary=31800000 |
| 25 | Đối chiếu phiếu lương và bảng lương của kỳ LOCKED | PASS | period=2026-11, my-payroll-pdf=24620000, enterprise-payroll=24620000 |
| 26 | GET /api/reports/* (my-performance, manager-summary, enterprise-summary) | PASS | my-perf=200, mgr-sum=200, ent-sum=200 |
| 27 | POST /api/ai/chat | PASS | HTTP 200 |
| 28 | GET /api/notifications | PASS | HTTP 200 |
| 29 | RBAC EMPLOYEE bị chặn 403 ở API quản trị/KPI người khác | PASS | EMPLOYEE -> /users/dashboard-stats=403, EMPLOYEE -> /reports/enterprise-summary=403, EMPLOYEE -> /reports/manager-summary=403, EMPLOYEE -> /reports/projects/:id/evm=403, EMPLOYEE -> POST /kpi/calculate=403, EMPLOYEE -> /kpi/user/:otherId=403 |
| 30 | Cô lập phạm vi dự án (non-member bị chặn) | PASS | seesMainProj=false, gantt=403, risks=403, burndown=403 |
| 31 | RBAC POST /api/ai/project-report (EMPLOYEE & outsider bị 403) | PASS | employee=403, outsider=403 |
| 32 | POST /api/ai/project-report (Gemini tắt -> 200 Smart Fallback) | PASS | HTTP 200, source=fallback, invalidNum=none |
| 33 | GET /api/reports/projects/:id/ai-report-excel (mở được & đủ 4 sheet) | PASS | HTTP 200, sheets=[Tóm tắt, Rủi ro, Nhân sự, Công việc] |
| 34 | RBAC GET /api/tasks/assignee-suggestions (outsider & EMPLOYEE bị 403) | PASS | outsider=403, employee=403 |
| 35 | GET /api/tasks/assignee-suggestions (không nhầm :id & đủ breakdown) | PASS | HTTP 200, count=3 |
| 36 | RBAC GET /api/activity/audit (EMPLOYEE & MANAGER bị 403) | PASS | employee=403, manager=403 |
| 37 | GET /api/activity/audit (lọc q/user/action và che metadata lồng nhau) | PASS | HTTP 200, metadataMasked=true |
| 38 | GET /api/activity/audit (ADMIN phân trang, lọc, summary & ghi nhận hành động nhạy cảm) | PASS | HTTP 200, page1=1, page2=1, total=2, paginationFilters=true, hasRoleChangeLog=true |
| 39 | Ghi log duyệt và từ chối đơn phê duyệt đơn lẻ | PASS | approve=200, reject=200, bothLogged=true |
| 40 | GET /api/reports/audit-logs-export (ADMIN lọc theo action) | PASS | HTTP 200 |
