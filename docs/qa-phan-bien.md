# 20 Câu hỏi Phản biện Hội đồng & Gợi ý Trả lời (TaskFlow AI)

Tài liệu tổng hợp các câu hỏi thường gặp từ hội đồng bảo vệ đồ án và câu trả lời trung thực, bám sát mã nguồn và số liệu thực nghiệm của **TaskFlow AI**.

---

## Nhóm 1: Kiến trúc & Nghiệp vụ Dự án

**1. Điểm khác biệt của TaskFlow AI so với Trello hay Jira là gì?**
- *Trả lời*: Trello/Jira mạnh về theo dõi bảng công việc, còn TaskFlow AI tích hợp khép kín vòng đời **Quản lý công việc (Kanban/Gantt/CPM/EVM/Risk) → Đánh giá KPI → Tính lương 3P** trên cùng một mô hình dữ liệu, kèm lớp trợ lý AI tiếng Việt có cơ chế dự phòng cục bộ.

**2. Tại sao chọn MySQL + Prisma ORM thay vì MongoDB?**
- *Trả lời*: Dữ liệu dự án, phụ thuộc công việc (`TaskDependency`), nhật ký giờ công (`WorkLog`), bảng KPI và bảng lương (`PayrollRecord`, `PayrollPeriod`) có tính quan hệ chặt chẽ và cần giao dịch ACID khi chốt/khóa kỳ lương. Prisma ORM giúp kiểm soát schema rõ ràng, sinh migration an toàn và type-safe với TypeScript.

**3. Hệ thống xử lý cập nhật realtime như thế nào khi nhiều người dùng cùng thao tác?**
- *Trả lời*: Backend dùng Socket.IO xác thực JWT khi handshake, chia room theo `user:{id}` và `project:{id}`. Khi có thay đổi task, phê duyệt hoặc thông báo nhắc hạn, server emit sự kiện để client invalidate cache TanStack Query và cập nhật UI tức thời.

**4. Nếu người dùng tạo phụ thuộc công việc vòng lặp (A chặn B, B chặn A) thì sao?**
- *Trả lời*: API `POST /api/tasks/:id/dependencies` kiểm tra đồ thị có hướng không chu trình (DAG) trước khi lưu; nếu phát hiện chu trình sẽ từ chối với mã `400 Bad Request`, đảm bảo thuật toán đường găng CPM không bị lặp vô hạn.

**5. Thuật toán CPM trong hệ thống xử lý thế nào với task thiếu ngày bắt đầu hoặc thời lượng?**
- *Trả lời*: Trong `schedulingService.ts`, nếu task thiếu ngày hoặc `estimatedHours`, dịch vụ sẽ suy diễn thời lượng mặc định hợp lý (hoặc đánh dấu `unscheduled`/`inferred` kèm `warnings` và `insufficientData`) để biểu đồ Gantt không bị sập, đồng thời thông báo rõ cho quản lý.

---

## Nhóm 2: Thuật toán & Số liệu Thực nghiệm

**6. Mô hình tính điểm rủi ro trễ hạn có dùng Machine Learning không? Tại sao?**
- *Trả lời*: Hiện tại hệ thống dùng mô hình **heuristic 5 yếu tố** (`computeTaskRisk`, thang 0–100) thay vì ML vì chưa có tập dữ liệu lịch sử trễ hạn đủ lớn từ doanh nghiệp thật. Ưu điểm của heuristic là minh bạch tuyệt đối (hiển thị rõ từng yếu tố cộng bao nhiêu điểm) và dễ giải trình với quản lý.

**7. Kết quả đánh giá `eval:risk` đạt Precision 100%, Recall 68% nghĩa là gì? Hạn chế ở đâu?**
- *Trả lời*: Trên **300 task mô phỏng có kiểm soát** (`docs/evaluation/risk-eval.md`), mô hình đạt Accuracy **84.00%**, F1 **80.95%**, Precision **100%** (không báo động giả trên nhóm an toàn). Tuy nhiên Recall đạt **68%** vì 30 ca biên (`borderline_delayed`) rơi vào mức `MEDIUM` (40–54đ) chưa chạm ngưỡng `HIGH` (>= 55đ). Cần nhấn mạnh đây là dữ liệu mô phỏng có kiểm soát, chưa hiệu chỉnh trọng số trên dữ liệu doanh nghiệp thật.

**8. Chỉ số EVM (`SPI`, `CPI`) lấy dữ liệu từ đâu? Nếu nhân viên không log giờ thì sao?**
- *Trả lời*: `BAC` và `EV` tính từ `estimatedHours` (nhân `hourlyRate` mặc định `100.000 đ/h` hoặc cấu hình `SystemSetting`). `AC` ưu tiên lấy từ `task.actualHours`, fallback sang tổng `WorkLog`. Nếu thiếu dữ liệu giờ công, `evmService.ts` trả về `insufficientData: true` và `nullReasons` rõ ràng thay vì chia cho 0 hay hiển thị số sai.

**9. Công thức lương 3P và hệ số thưởng KPI có cố định cứng trong code không?**
- *Trả lời*: Hệ số thưởng hiệu suất KPI mặc định (`S: 1.2, A: 1.1, B: 1.0, C: 0.9, D: 0.8`) và đơn giá giờ công là **cấu hình mặc định**, có thể chỉnh sửa linh hoạt qua bảng `SystemSetting` (có validate Zod khoảng `[0.5, 1.5]`) mà không cần sửa code.

**10. Khi đã khóa kỳ lương (`LOCKED`), nếu tính lại KPI thì lương cũ có bị thay đổi không?**
- *Trả lời*: Không. `payrollEngine.ts` kiểm tra trạng thái `CONFIRMED` và `LOCKED`; mọi bản ghi đã chốt hoặc thuộc kỳ đã khóa được giữ nguyên 100% để đảm bảo tính toàn vẹn kế toán.

**11. Chức năng What-if lương 3P hoạt động thế nào?**
- *Trả lời*: `POST /api/kpi/payroll-what-if` chạy mô phỏng thuần trên bộ nhớ với điểm/hạng KPI hoặc giờ công giả định, sử dụng cùng một hàm tính `payrollEngine` với bảng lương chính thức để đảm bảo kết quả khớp 100%, và **không ghi vào DB**.

---

## Nhóm 3: AI & Xử lý Ngôn ngữ Tự nhiên (NLU)

**12. Khi Gemini API hết quota, bị chặn mạng hoặc đổi model (404/503) thì hệ thống có chết không?**
- *Trả lời*: Không. `geminiService.ts` có chuỗi phòng thủ 3 lớp: Retry tối đa 3 lần (timeout 20s) → chuyển sang model dự phòng trong `GEMINI_MODELS` → rơi về **Local Fallback** (Regex/Heuristic) và gắn header `X-AI-Source: fallback`. Trong chính lần chạy `eval:nlu` gần nhất, Gemini trả về 404/503 và hệ thống đã chuyển fallback mượt mà, không sập.

**13. Bộ phân tích câu lệnh tiếng Việt dự phòng (Regex) đạt kết quả thực nghiệm thế nào?**
- *Trả lời*: Trên 100 câu lệnh tiếng Việt đa dạng (`docs/evaluation/nlu-eval.md`), bộ Regex đạt `intent` **94.0%**, `time` **94.7%**, `priority` **90.7%**, `date` **83.0%**, `Exact Match` **45.0%** với tốc độ trung bình **0.137 ms/câu**.

**14. Tại sao Exact Match của bộ Regex chỉ đạt 45%?**
- *Trả lời*: Có 3 nguyên nhân trung thực: (1) `VoiceParsedResult` hiện chưa hỗ trợ trích xuất trường `assignee` nên 10 câu có tên người thực hiện bị tính sai; (2) câu văn nói nhiều từ đệm khiến phần làm sạch `title` còn dính từ thừa; (3) câu viết tắt/không dấu tiếng Việt (`cv`, `bc`, `thu sau tuan sau`) vượt quá khả năng của Regex đơn giản — đây cũng là lý do cần Gemini làm bộ phân tích chính.

**15. Làm sao chống lạm dụng API AI tốn chi phí/quota?**
- *Trả lời*: Áp dụng `aiRateLimiter` theo user trên toàn bộ `/api/ai/*`, kết hợp In-Memory Cache (TTL 5 phút) để tránh gọi trùng lặp cùng một ngữ cảnh.

---

## Nhóm 4: Bảo mật, Kiểm thử & Triển khai

**16. Hệ thống bảo vệ chống lộ dữ liệu giữa các nhân viên/dự án (IDOR) ra sao?**
- *Trả lời*: Mọi route đều qua `authenticateToken`, kết hợp `authorizeRoles` và kiểm tra thành viên dự án (`ProjectMember`). Với `EMPLOYEE`, các API như `GET /api/kpi` hay `GET /api/reports/my-payroll` ép lọc `where.userId = req.user.id` từ token, không nhận `userId` tự do từ query. Các case này đã được kiểm chứng bằng `rbac.integration.test.ts`.

**17. Cơ chế JWT Refresh Token có an toàn nếu token bị đánh cắp không?**
- *Trả lời*: Hệ thống dùng **Refresh Token Rotation** lưu trong bảng `RefreshToken`: mỗi lần làm mới sẽ thu hồi token cũ và cấp token mới. Nếu kẻ tấn công dùng lại token cũ đã bị thu hồi, server từ chối `401`. Khi đổi mật khẩu hoặc đăng xuất, toàn bộ refresh token của user bị thu hồi.

**18. Hiệu năng phản hồi các API chính của hệ thống như thế nào?**
- *Trả lời*: Đo trên DB demo tạm (`docs/evaluation/api-eval.md`, 25 lượt/API), 7 API trọng yếu (Kanban, Gantt, Risks, EVM, Burndown, KPI, Payroll) đều đạt 100% HTTP 200 với p50 từ **10.69–36.28 ms** và p95 từ **11.75–39.84 ms**. Hạn chế là phép đo thực hiện tuần tự trên localhost, chưa phải load test đồng thời nhiều người dùng.

**19. Hệ thống đã có kiểm thử tự động chưa?**
- *Trả lời*: Có. Gồm 8 bộ test Vitest (45 test cases unit & integration cho Scheduling/CPM, EVM, Risk, KPI, Payroll, Gemini Fallback, RBAC), 1 bộ Smoke Test E2E tự tạo/xóa DB tạm (`npm run smoke`), và GitHub Actions CI chạy tự động khi push code.

**20. Nếu triển khai thực tế lên server, hệ thống cần bổ sung gì?**
- *Trả lời*: Cần thay toàn bộ secret trong `.env` (JWT, MySQL, SMTP), chạy sau HTTPS/TLS (Nginx/Cloudflare), chuyển lưu trữ file đính kèm từ `/uploads` cục bộ sang Object Storage (S3/MinIO) và bổ sung sao lưu MySQL tự động hàng ngày.
