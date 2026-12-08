# Kịch bản Demo Bảo vệ Đồ án (10 Phút Liền Mạch)

## 1. Chuẩn bị trước khi trình bày (Checklist 2 phút)

1. Đảm bảo MySQL đang chạy và đã nạp dữ liệu sạch: `cd server && npm run demo:setup`.
2. Khởi động hệ thống từ thư mục gốc: `npm run dev` (Client `http://localhost:5173`, Server `http://localhost:5000`, Swagger `http://localhost:5000/api/docs`).
3. Mở sẵn 2 tab trình duyệt:
   - **Tab 1 (Manager)**: Đăng nhập `manager.demo1@taskflow.local`
   - **Tab 2 (Employee - cửa sổ ẩn danh)**: Đăng nhập `emp.demo1@taskflow.local`
   - *(Tài khoản Admin `admin.demo1@taskflow.local` dùng để chạy job nhắc deadline thủ công nếu cần).*
4. Đăng nhập lần lượt cả ba vai trò để thấy ba không gian riêng:
   - **Admin — Phòng điều khiển**: nền tối mặc định, thanh biểu tượng gọn và dải trạng thái hệ thống; dashboard gom chỉ số, nhân sự và luồng nhật ký.
   - **Manager — Bảng chỉ huy**: nền sáng, menu ngang, hàng đợi cần xử lý, thẻ dự án và tải nhân sự.
   - **Employee — Không gian cá nhân**: nền ấm, điều hướng tối giản, việc cần tập trung hôm nay và KPI cá nhân.

---

## 2. Diễn biến chi tiết từng phút

| Thời lượng | Bước | Vai trò & Thao tác trực tiếp trên UI | Điểm nhấn kỹ thuật cần nói |
|---|---|---|---|
| **0:00 – 1:00** | **1. Tạo dự án mới** | **Manager** vào mục *Dự án* → *Tạo dự án* (VD: `"Triển khai Cổng Thanh Toán v2"`, ngày bắt đầu/kết thúc, ngân sách) và thêm `emp.demo1` vào dự án. | Kiểm tra RBAC (`ADMIN`/`MANAGER` mới tạo được dự án), Zod validation ngày hợp lệ. |
| **1:00 – 2:00** | **2. AI phân rã WBS & Gợi ý giao việc** | **Manager** tạo 1 task mới trên Kanban → chọn loại việc/hạn chót để xem khối **Gợi ý người phụ trách** (Top 3 kèm điểm & lý do, bấm chọn `emp.demo1`) → bấm **AI Phân rã WBS & DoD** → AI sinh danh sách subtask và checklist nghiệm thu. | Trình diễn chấm điểm gợi ý đa tiêu chí (`suggestAssignees`) + Gemini AI Copilot (kèm cơ chế fallback + header `X-AI-Source`). |
| **2:00 – 3:00** | **3. Nhân viên Log giờ & Cập nhật Kanban** | Chuyển sang **Tab 2 (Employee)**: thấy thông báo realtime giao việc → mở task, tick 1 phần checklist, bấm **Log Work** ghi `4 giờ` thực tế, kéo task sang `IN_PROGRESS`. | Socket.IO realtime cập nhật ngay trên Tab 1 của Manager không cần F5. |
| **3:00 – 4:00** | **4. Cảnh báo Rủi ro Trễ hạn** | **Tab 1 (Manager)** mở chi tiết dự án demo (`TaskFlow Enterprise v3` tại `/projects/:id/kanban`) → xem badge **Delay Risk Score** trên từng thẻ Kanban hoặc bật bộ lọc **"Chỉ hiện task rủi ro cao"** → chỉ ra các task mức `HIGH`/`CRITICAL` kèm 5 yếu tố cấu thành điểm. | Thuật toán `computeTaskRisk` (0–100đ) minh bạch từng yếu tố, không hộp đen. |
| **4:00 – 5:00** | **5. Xin lùi hạn & Thẩm định AI duyệt** | **Tab 2 (Employee)** vào *Phê duyệt* → tạo đơn `EXTEND_DEADLINE` cho task đang bị rủi ro. **Tab 1 (Manager)** bấm **Phân tích AI** xem tác động → bấm **Phê duyệt**. | Khi duyệt, `dueDate` của task tự động cập nhật và ghi `ActivityLog`. |
| **5:00 – 6:00** | **6. Gantt & Đường găng CPM** | **Tab 1 (Manager)** chuyển sang tab **Gantt** ngay trong trang chi tiết dự án (`/projects/:id/kanban`) → chỉ vào các thanh task màu đỏ (Critical Path, `slack = 0`) và mũi tên phụ thuộc `BLOCKS`. | Thuật toán Forward/Backward Pass DAG, tự động chặn tạo phụ thuộc vòng lặp. |
| **6:00 – 7:00** | **7. Burndown, EVM & Báo cáo AI** | **Tab 1 (Manager)** chuyển sang tab **Burndown & EVM** xem biểu đồ & bảng EVM (`SPI`, `CPI`, `EAC`); sau đó bấm nút **Báo cáo AI** trên thanh công cụ Kanban → chọn *Tuần/Tháng* → bấm **Tạo báo cáo**, xem nhãn nguồn, bấm **Xuất Excel** (4 sheet) hoặc **In / Lưu PDF**. | So sánh dự án có rủi ro với dự án khỏe theo chuẩn PMBOK; báo cáo AI dùng số liệu thuần từ DB, tự động fallback nếu mất Gemini, xuất Excel tiếng Việt Unicode chuẩn. |
| **7:00 – 8:00** | **8. Chốt KPI định kỳ** | **Tab 1 (Manager)** vào *KPI* → chọn kỳ hiện tại → bấm **Tính KPI** → xem bảng điểm (`40% hoàn thành + 40% đúng hạn + 20% thưởng`) và hạng `S/A/B/C/D`. | Công thức rõ ràng, có thể điều chỉnh điểm thưởng/nhận xét AI. Việc cá nhân không tham gia tính KPI/lương. |
| **8:00 – 9:00** | **9. Bảng lương 3P, chi tiết & What-if** | **Manager** mở *Lương*, chọn kỳ → bấm **Chi tiết** ở nhân sự trong phòng ban → xem cơ cấu `P1/P2/P3`, giờ công và chạy **Mô phỏng what-if** (không lưu DB); có thể chốt riêng nhân sự. **Admin** có thể chốt hàng loạt hoặc mở khóa kỳ theo quyền. **Employee** chỉ thấy thẻ phiếu lương của mình và nút xem/in phiếu. | Bảng chính rút gọn theo đúng phạm vi vai trò; số liệu chi tiết và một khối what-if nằm trong drawer. Kỳ `LOCKED` giữ nguyên, việc cá nhân bị loại khỏi KPI/lương. |
| **9:00 – 10:00** | **10. Nhật ký hoạt động Admin, Trợ lý AI & Kết thúc** | Chuyển sang tài khoản **Admin** vào `/admin` → mở tab **Nhật ký hoạt động** xem thống kê 7 ngày, lọc hành động nhạy cảm (khóa kỳ lương, duyệt đơn, đổi vai trò), mở chi tiết `metadata` đã che dữ liệu nhạy cảm và bấm **Xuất Excel**. Mở nhanh **AI Chat** & `/api/docs` để kết thúc. | Kiểm toán tập trung (`GET /api/activity/audit`), che `password`/`token`/`apiKey` bằng `maskSensitive`, kết hợp số liệu kiểm thử & benchmark API. |

---

## 3. Phương án Dự phòng khi Mạng / Gemini API Lỗi

- **Không cần lo lắng nếu mất mạng hoặc Gemini API trả về 404/429/503**:
  - Toàn bộ chức năng **AI Phân rã WBS**, **Thẩm định đề xuất**, **AI Chat dữ liệu live** và **Voice Command** đều tự động chuyển sang **Local Fallback** trong < 5 ms (hiển thị badge/header `fallback`).
  - Khi thuyết trình, có thể biến tình huống này thành điểm cộng: *"Hệ thống được thiết kế theo kiến trúc Resilient AI — tự động retry, chuyển model và fallback cục bộ để nghiệp vụ không bao giờ bị gián đoạn."*
- Nếu cần minh họa **Cron nhắc deadline** ngay lập tức không chờ giờ chạy cron: dùng tài khoản `admin.demo1@taskflow.local` gọi `POST /api/admin/jobs/deadline-reminder/run` (hoặc qua Swagger `/api/docs`) để bắn thông báo realtime ngay trên màn hình.
