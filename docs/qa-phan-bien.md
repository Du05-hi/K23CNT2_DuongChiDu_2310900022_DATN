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

**13. Bộ phân tích câu lệnh tiếng Việt (Gemini và Regex dự phòng) đạt kết quả thực nghiệm thế nào?**
- *Trả lời*: Theo `docs/evaluation/nlu-eval.md`, trên **bộ Development (100 câu)**, Fallback Regex đạt **90.0%** Exact Match Strict (**98.0%** Soft) và Gemini (`parseVoiceIntent`, live 99/100) đạt **83.0%** Strict (**97.0%** Soft), đều đạt `assignee` **100.0%**. Tuy nhiên, trên **bộ Held-out độc lập (60 câu)** không dùng để tinh chỉnh luật, Fallback Regex giảm xuống **63.3%** Strict (**86.7%** Soft, tốc độ ~0.25 ms/câu), trong khi Gemini (live 59/60) giữ ổn định ở **80.0%** Strict (**93.3%** Soft, `assignee` **100.0%**, độ trễ ~1.7 s/câu).

**14. Tại sao có sự chênh lệch giữa bộ Development và Held-out, và giữa Strict với Soft?**
- *Trả lời*: Có 2 nguyên nhân trung thực: (1) Bộ Regex được tinh chỉnh dựa trên bộ Development nên có mức độ "học thuộc" mẫu câu (chênh 26.7% Strict khi sang Held-out), còn Gemini tổng quát hóa tốt hơn trên câu mới; (2) Chỉ số Strict yêu cầu tiêu đề khớp chuỗi tuyệt đối nên dễ đánh trượt khi Gemini rút gọn hoặc diễn đạt tương đương, trong khi chỉ số Soft (bỏ dấu, F1 token ≥ 0.7 hoặc chứa nhau) phản ánh đúng hơn ý nghĩa câu lệnh. Hạn chế là cỡ mẫu còn nhỏ (100 và 60 câu) nên sai số thống kê vẫn lớn.

**15. Làm sao chống lạm dụng API AI tốn chi phí/quota?**
- *Trả lời*: Áp dụng `aiRateLimiter` theo user trên toàn bộ `/api/ai/*`, kết hợp In-Memory Cache (TTL 5 phút) để tránh gọi trùng lặp cùng một ngữ cảnh.

**16. AI có bịa số liệu khi viết Báo cáo dự án tự động không?**
- *Trả lời*: Không. Toàn bộ số liệu (tiến độ, SPI/CPI/EAC, Burndown, Top 5 rủi ro, tải nhân sự, đơn chờ duyệt, hạn chót 7 ngày) được tính trước bằng **hàm thuần** `buildProjectReportData` từ dữ liệu thật trong DB; Gemini chỉ nhận JSON số liệu đã tính sẵn kèm prompt ràng buộc nghiêm ngặt không suy đoán ngoài dữ liệu để viết phần diễn giải Markdown. Nếu Gemini lỗi/429 hoặc tắt, hệ thống chuyển sang **Bộ quy tắc nội bộ** (`buildFallbackNarrative`) đọc trực tiếp từ cùng object số liệu và gắn nhãn nguồn rõ ràng trên UI (`"Phân tích bởi AI"` vs `"Bộ quy tắc nội bộ"`). Khi thiếu dữ liệu giờ công/ngày kế hoạch, chỉ số EVM hiển thị `"Chưa đủ dữ liệu"` (`null`) thay vì ép về `0`.

**17. Tính năng gợi ý người phụ trách dựa vào đâu?**
- *Trả lời*: Dựa trên hàm thuần `suggestAssignees` chấm điểm minh bạch `0–100` từ 4 nguồn dữ liệu thật trong DB (lấy theo lô): (1) **Tải hiện tại (tối đa 35đ)** từ số task mở và giờ ước lượng còn lại 7 ngày tới so với công suất tuần (`SystemSetting`); (2) **Đúng hạn lịch sử (tối đa 30đ)** từ 3 kỳ `KpiLog` gần nhất (thiếu dữ liệu nhận điểm trung tính 15 và cảnh báo); (3) **Kinh nghiệm cùng loại việc (tối đa 20đ)** từ số task `DONE` cùng `category` và thưởng thêm nếu cùng dự án; (4) **Khả dụng (tối đa 15đ)** đối chiếu đơn `LEAVE` đã duyệt (trùng toàn bộ `[hôm nay, dueDate]` bị loại hẳn, trùng một phần bị trừ điểm và cảnh báo). Thành viên `VIEWER` hoặc đã khóa đều bị loại.

---

## Nhóm 4: Bảo mật, Kiểm thử & Triển khai

**16. Hệ thống bảo vệ chống lộ dữ liệu giữa các nhân viên/dự án (IDOR) ra sao?**
- *Trả lời*: Mọi route đều qua `authenticateToken`, kết hợp `authorizeRoles` và kiểm tra thành viên dự án (`ProjectMember`). Với `EMPLOYEE`, các API như `GET /api/kpi` hay `GET /api/reports/my-payroll` ép lọc `where.userId = req.user.id` từ token, không nhận `userId` tự do từ query. Các case này đã được kiểm chứng bằng `rbac.integration.test.ts`.

**17. Cơ chế JWT Refresh Token có an toàn nếu token bị đánh cắp không?**
- *Trả lời*: Hệ thống dùng **Refresh Token Rotation** lưu trong bảng `RefreshToken`: mỗi lần làm mới sẽ thu hồi token cũ và cấp token mới. Nếu kẻ tấn công dùng lại token cũ đã bị thu hồi, server từ chối `401`. Khi đổi mật khẩu hoặc đăng xuất, toàn bộ refresh token của user bị thu hồi.

**18. Hiệu năng phản hồi các API chính của hệ thống như thế nào?**
- *Trả lời*: Đo trên DB demo tạm (`docs/evaluation/api-eval.md`, 25 lượt/API), 7 API trọng yếu (Kanban, Gantt, Risks, EVM, Burndown, KPI, Payroll) đều đạt 100% HTTP 200 với p50 từ **10.59–35.80 ms** và p95 từ **11.40–42.17 ms**. Hạn chế là phép đo thực hiện tuần tự trên localhost, chưa phải load test đồng thời nhiều người dùng.

**19. Hệ thống đã có kiểm thử tự động chưa?**
- *Trả lời*: Có. Gồm 11 bộ test Vitest (63 test cases unit & integration cho Scheduling/CPM, EVM, Risk, KPI, Payroll, ReportPayroll, ProjectReport, AssigneeSuggestion, AuditLog/maskSensitive, Gemini Fallback, RBAC), 1 bộ Smoke Test E2E tự tạo/xóa DB tạm (`npm run smoke`), và GitHub Actions CI chạy tự động khi push code.

**20. Nhật ký hoạt động (Audit Log) có làm lộ mật khẩu/token nếu ghi `metadata` không?**
- *Trả lời*: Không. Mọi `metadata` đều đi qua hàm thuần `maskSensitive(obj)` (tự động che đệ quy các trường chứa `password`, `token`, `secret`, `apiKey`, `authorization` không phân biệt hoa thường thành `"***"`) cả lúc ghi vào MySQL lẫn lúc trả ra API `GET /api/activity/audit` (chỉ `ADMIN` mới được truy cập).

**21. Nếu triển khai thực tế lên server, hệ thống cần bổ sung gì?**
- *Trả lời*: Cần thay toàn bộ secret trong `.env` (JWT, MySQL, SMTP), chạy sau HTTPS/TLS (Nginx/Cloudflare), chuyển lưu trữ file đính kèm từ `/uploads` cục bộ sang Object Storage (S3/MinIO) và bổ sung sao lưu MySQL tự động hàng ngày.

**22. KPI có bị gian lận bằng việc tự tạo không?**
- *Trả lời*: Việc cá nhân tạo từ Lịch được lưu trong dự án ẩn và bị loại khỏi dữ liệu tính KPI, giờ công, hiệu suất và lương; chỉ task thuộc dự án thật mới đi vào các phép tính này. Người dùng vẫn xem và quản lý việc cá nhân của chính mình ở Lịch/“Việc của tôi”. Công thức KPI và lương không thay đổi. Số liệu kỳ cũ chỉ được cập nhật khi người có quyền chủ động tính lại; phiếu/kỳ đã `CONFIRMED` hoặc `LOCKED` được giữ nguyên.
