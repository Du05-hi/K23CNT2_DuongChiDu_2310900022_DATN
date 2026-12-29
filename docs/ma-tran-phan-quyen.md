# Ma trận phân quyền API TaskFlow AI

- Sinh tự động từ `server/src/routes/*` và mount trong `server/src/routes/index.ts`. Endpoint được tìm thấy: **173**.
- Bảng kết hợp chính sách từ route source và kết quả HTTP Supertest. `NOT RUN`/`Handler / NOT RUN` là chưa probe; `Handler / <status>` là status thật nhưng chưa đủ expected policy để kết luận.
- HTTP dự kiến: endpoint bảo vệ trả 401 khi thiếu token; vai trò bị chặn bởi `authorizeRoles` trả 403; quy tắc dữ liệu cá nhân có thể trả 404; route còn lại phụ thuộc controller và dữ liệu.

| Method | Endpoint | Guard trong source | Không token | Token sai | ADMIN | MANAGER cùng phòng | MANAGER khác phòng | EMPLOYEE được giao | EMPLOYEE không liên quan | Kết luận |
|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/activity` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/activity/audit` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | 200 / 200 | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/admin/jobs/deadline-reminder/run` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/chat` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/query-data` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/breakdown` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/task-breakdown` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/summary` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/my-work` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/risks` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/department-risk` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/ai/department-risk` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/ai/search` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/voice-command` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/ai/project-report` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/approvals` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/approvals/my-tasks` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/approvals` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/approvals/batch-review` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/approvals/:id/ai-analyze` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/approvals/:id/review` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/approvals/:id/cancel` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/approvals/:id` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/register` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/verify-email` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/resend-verification` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/login` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/forgot-password` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/reset-password` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/auth/google` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/auth/google/callback` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/refresh-token` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/auth/logout` | public (no authentication middleware) | Public / NOT RUN | Public / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/auth/me` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| PUT | `/auth/profile` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/auth/change-password` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/calendar` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/calendar/events` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/calendar/quick-task` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/calendar/reminders` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/calendar/voice-parse` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/calendar/tasks/:id` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/calendar/:id` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/kpi` | authenticateToken, authorizeRoles(ADMIN, MANAGER, EMPLOYEE) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/report` | authenticateToken, authorizeRoles(ADMIN, MANAGER, EMPLOYEE) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/my-kpi` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/leaderboard` | authenticateToken, authorizeRoles(ADMIN, MANAGER, EMPLOYEE) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/dashboard` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/user/:userId` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 403 / 403 | 200 / 200 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/kpi/ai-review` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/kpi/ai-feedback` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/kpi/ai-feedback` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/kpi/:userId/ai-feedback` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/kpi/:userId/ai-feedback` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/calculate` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/kpi/bonus` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/kpi/:userId/bonus` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/kpi/bonus` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/kpi/:userId/bonus` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/kpi/export` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/kpi/enterprise-payroll` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/kpi/enterprise-payroll/calculate` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/payroll-what-if` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/enterprise-payroll/confirm` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/enterprise-payroll/confirm-all` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/enterprise-payroll/lock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/payroll/lock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/enterprise-payroll/unlock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/kpi/payroll/unlock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/kpi/enterprise-workflow` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/kpi/enterprise-workflow/step` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/notifications` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/notifications/unread-count` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| PUT | `/notifications/read-all` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/notifications/:id/read` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/notifications/:id` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/payroll` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/payroll/lock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/payroll/finalize` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/payroll/unlock-period` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/payroll/confirm` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/payroll/confirm-all` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/payroll/calculate` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/projects` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/projects` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 200 / 200 | 200 / 200 | 200 / 200 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/projects/:id/stats` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/projects/:projectId/gantt` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/projects/:projectId/risks` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/projects/:id` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| PUT | `/projects/:id` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/projects/:id` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/projects/:id/milestones` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/projects/:id/milestones` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | 201 / 201 | 201 / 201 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/projects/:id/members` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/projects/:id/members/:userId` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/projects/:id/workload` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/projects/:id/workload/ai-rebalance` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/projects/:id/workload/apply-rebalance` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/reports/my-payroll` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/my-payroll-pdf` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/my-performance` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:projectId/burndown` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 403 | Handler / 200 | Handler / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:projectId/evm` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 403 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/company-analytics` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:projectId/wbs-velocity` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:id/wbs` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/manager-summary` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/project-wbs-velocity` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects` | authenticateToken, authorizeRoles(ADMIN, MANAGER, EMPLOYEE) | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 200 / 200 | 200 / 200 | 200 / 200 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/reports/projects/:projectId/export-excel` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:id/export-excel` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 404 | Handler / 404 | Handler / 404 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/projects/:projectId/ai-report-excel` | authenticateToken, rejectPersonalProject | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 403 | Handler / 403 | Handler / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/team-productivity-excel` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/enterprise-summary` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/company-payroll-excel` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | 403 / 403 | 403 / 403 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/reports/audit-logs-export` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | 200 / 200 | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/settings` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/settings/:key` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 404 | Handler / 404 | Handler / 404 | Handler / 404 | Handler / 404 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| PUT | `/settings/:key` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/settings` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/settings/batch` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/my-tasks` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/tasks/assignee-suggestions` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 400 | Handler / 400 | Handler / 400 | Handler / 400 | Handler / 400 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/tasks/project/:projectId` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/tasks/search-nl` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| PUT | `/tasks/:id` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/tasks/:id/deadline` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/tasks/:id/deadline` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/tasks/:id/status` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PATCH | `/tasks/:id/status` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/tasks/:id` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/review-approve` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/review-reject` | authenticateToken, authorizeRoles(ADMIN, MANAGER), rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/ai-breakdown` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id/checklists` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/tasks/:id/checklists` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/tasks/checklists/:checklistId/toggle` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/tasks/checklists/:checklistId` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id/dependencies` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/tasks/:id/dependencies` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/tasks/dependencies/:dependencyId` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/milestones/project/:projectId` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/tasks/milestones/project/:projectId` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | 201 / 201 | 201 / 201 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| PUT | `/tasks/milestones/:id` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/tasks/milestones/:id` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/attachments` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id/attachments/:attachmentId/content` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| DELETE | `/tasks/:id/attachments/:attachmentId` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/comments` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id/comments` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/tasks/:id/subtasks` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/tasks/subtasks/:subTaskId` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/tasks/subtasks/:subTaskId` | authenticateToken | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| POST | `/tasks/:id/worklogs` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | Handler / NOT RUN | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/tasks/:id/worklogs` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/tasks/:id/activities` | authenticateToken, rejectForeignPersonalTask | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 200 / 200 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/users/role-dashboard` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| GET | `/users/departments` | authenticateToken | 401 / 401 | 401 / 401 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | Handler / 200 | ĐÃ CHẠY: handler cần đối chiếu chính sách |
| POST | `/users/departments` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/users/departments/:id` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| DELETE | `/users/departments/:id` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/users/dashboard-stats` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | 200 / 200 | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/users/audit-logs` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | 200 / 200 | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/users/system-health` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | 200 / 200 | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| GET | `/users` | authenticateToken, authorizeRoles(ADMIN, MANAGER) | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 200 / 200 | 403 / 403 | 403 / 403 | Đúng (mọi ô đã so với quy tắc) |
| POST | `/users` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/users/:id/role` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/users/:id/department` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/users/:id/reset-password` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| PUT | `/users/:id/status` | authenticateToken, authorizeRoles(ADMIN) | 401 / 401 | 401 / 401 | Handler / NOT RUN | 403 / 403 | 403 / 403 | 403 / 403 | 403 / 403 | CHƯA ĐỦ: còn ô chưa probe |
| GET | `/users/:id` | authenticateToken | 401 / 401 | 401 / 401 | 200 / 200 | 200 / 200 | 403 / 403 | 403 / 403 | 200 / 200 | Đúng (mọi ô đã so với quy tắc) |

## Kết quả probe HTTP thật (Supertest + ứng dụng Express + DB seed)

- Endpoint trong ma trận: **173**; endpoint được bảo vệ đã gọi với không token và token sai: **163/163** (mỗi trạng thái trả 401 mới tính đúng).
- Probe vai trò / scope: **476** ô danh tính đã quan sát; **66/66** GET được bảo vệ đã gọi với đủ 5 tài khoản seed.
- Endpoint có đủ 6 danh tính và đã so mọi ô với quy tắc: **27/173**; các ô `NOT RUN` hoặc `Handler / NOT RUN` chưa được xác minh và không phải Pass.
- Kết quả lệch: **0**.

### Scope đặc biệt đã probe

- /projects: fixture được thấy bởi ADMIN, MANAGER cùng phòng và EMPLOYEE được giao; không thấy bởi MANAGER khác phòng hoặc EMPLOYEE không liên quan.
- /reports/projects: fixture được thấy bởi ADMIN, MANAGER cùng phòng và EMPLOYEE được giao; không thấy bởi MANAGER khác phòng hoặc EMPLOYEE không liên quan.
- /users: danh sách nhân sự chỉ chứa phòng ban của MANAGER; EMPLOYEE bị chặn bởi 403.
- GET /tasks/:id: chủ việc cá nhân → HTTP 200 (dự kiến 200).
- GET /tasks/:id: người khác → HTTP 404 (dự kiến 404).
- Endpoint public không gửi token thử vì gọi handler public có thể ghi dữ liệu hoặc kích hoạt dịch vụ ngoài.
- Với POST/PUT/PATCH/DELETE, chỉ gửi actor bị middleware vai trò từ chối; không gọi handler thay đổi dữ liệu. Fixture scope là project/task có tên duy nhất, được xóa sau test.
- Ứng dụng được import trực tiếp bằng Supertest; không chạy startup jobs hoặc gọi Gemini. Mọi kết nối Prisma đều được kiểm tra target local `taskflow_test` trước khi mở.

### Các ô lệch

- Không có sai lệch trong các ô đã probe. Các ô chưa chạy vẫn chưa được kết luận.

- Lệnh chạy lại: `npm run test:rbac-http` (từ thư mục `server`; nạp `.env.test`, chỉ chấp nhận localhost/taskflow_test).

## Cách đọc

- `Đúng` chỉ dùng khi cả sáu danh tính đã được probe và so với quy tắc được khai báo cho endpoint.
- `ĐÃ CHẠY` và `Handler / <status>` là bằng chứng HTTP thực tế nhưng chưa đủ expected policy để kết luận đúng/sai.
- `CHƯA ĐỦ`, `NOT RUN` là chưa probe; không tính Pass. Public auth handlers và mutation handlers có thể ghi dữ liệu hoặc gọi dịch vụ ngoài nên không gọi nếu chưa có fixture/mocking phù hợp.
