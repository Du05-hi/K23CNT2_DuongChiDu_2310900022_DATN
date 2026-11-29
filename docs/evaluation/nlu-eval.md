# Đánh giá thực nghiệm bộ phân tích câu lệnh tiếng Việt (NLU)

- **Số lượng mẫu kiểm thử**: 100 câu lệnh tiếng Việt (đa dạng: chuẩn, thời gian tương đối, văn nói, viết tắt, thiếu dấu, gán người thực hiện, nhiều ý định trong một câu, tóm tắt, tìm/lọc).
- **Mốc thời gian tham chiếu**: `2026-10-23` (khớp với hằng số tham chiếu trong `fallbackParseVoiceCommand` và prompt `parseVoiceIntent`).

## 1. Bảng kết quả tổng hợp

| Chỉ số | `fallbackParseVoiceCommand` (Regex) | `parseVoiceIntent` (Gemini) |
|---|---:|---:|
| Độ chính xác Ý định (`intent`) | 94.0% (94/100) | 100.0% (3/3) |
| Độ chính xác Tiêu đề (`title`) | 40.9% (36/88) | 100.0% (3/3) |
| Độ chính xác Người thực hiện (`assignee`) | 0.0% (0/10) | N/A |
| Độ chính xác Ngày (`date`) | 83.0% (73/88) | 100.0% (3/3) |
| Độ chính xác Giờ (`time`) | 94.7% (71/75) | 100.0% (3/3) |
| Độ chính xác Độ ưu tiên (`priority`) | 90.7% (68/75) | 100.0% (3/3) |
| **Khớp toàn phần (Exact Match)** | **45.0% (45/100)** | **100.0% (3/3)** |
| Thời gian xử lý trung bình | 0.137 ms/câu | 33594.950 ms/câu |

> **Ghi chú về Gemini API**: Đã phát hiện GEMINI_API_KEY nhưng 3 yêu cầu đầu đều không nhận được phản hồi hợp lệ từ Gemini API (rơi về fallback). Dừng gọi API để tránh treo; số liệu Gemini bên dưới chỉ phản ánh 3 câu thử nghiệm đầu tiên (đều fallback).

## 2. Phân tích theo nhóm câu lệnh (Fallback Regex)

| Nhóm câu lệnh | Số câu | Exact Match | Intent đúng |
|---|---:|---:|---:|
| `standard` | 10 | 90.0% (9/10) | 100.0% (10/10) |
| `relative_time` | 10 | 80.0% (8/10) | 100.0% (10/10) |
| `colloquial` | 10 | 0.0% (0/10) | 100.0% (10/10) |
| `abbreviations` | 10 | 0.0% (0/10) | 100.0% (10/10) |
| `no_diacritics` | 10 | 0.0% (0/10) | 60.0% (6/10) |
| `with_assignee` | 10 | 0.0% (0/10) | 90.0% (9/10) |
| `multi_intent` | 10 | 20.0% (2/10) | 100.0% (10/10) |
| `summary_intent` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `filter_intent` | 10 | 90.0% (9/10) | 90.0% (9/10) |
| `edge_cases` | 10 | 70.0% (7/10) | 100.0% (10/10) |

## 3. Danh sách các câu sai ở bộ Fallback Regex (55 câu)

| ID | Nhóm | Câu lệnh gốc | Lỗi phát hiện |
|---:|---|---|---|
| 10 | `standard` | Lên lịch bảo trì máy chủ staging vào 22 giờ tối nay | title("Bảo trì máy chủ staging"!="Bảo trì máy chủ staging vào nay") |
| 13 | `relative_time` | Thêm lịch kiểm tra log hệ thống vào thứ tư tuần sau lúc 16:30 | title("Kiểm tra log hệ thống"!="Lịch kiểm tra log hệ thống vào thứ tư tuần sau"), date(2026-10-28!=2026-10-23) |
| 14 | `relative_time` | Tạo công việc dọn dẹp dữ liệu test vào chủ nhật lúc 19:00 | title("Dọn dẹp dữ liệu test"!="Dọn dẹp dữ liệu test vào chủ nhật"), date(2026-10-25!=2026-10-23) |
| 21 | `colloquial` | Nhắc hộ mình mai 9h sáng gọi lại cho anh Hùng chốt đơn nhé | title("Gọi lại cho anh Hùng chốt đơn"!="Hộ mình mai gọi lại cho anh Hùng chốt đơn nhé"), date(2026-10-24!=2026-10-23) |
| 22 | `colloquial` | Tạo giùm cái task fix lỗi đăng nhập ngay hôm nay gấp lắm rồi | title("Fix lỗi đăng nhập"!="Giùm cái task fix lỗi đăng nhập ngay lắm rồi") |
| 23 | `colloquial` | Ghi chú lịch chiều mai 4h rưỡi họp nhóm backend nha | title("Họp nhóm backend"!="Lịch chiều mai rưỡi họp nhóm backend nha"), date(2026-10-24!=2026-10-23), time(16:30!=04:00) |
| 24 | `colloquial` | Thêm cho tôi việc mua chứng chỉ SSL mới trước ngày 27/10 | title("Mua chứng chỉ SSL mới"!="Mua chứng chỉ SSL mới trước") |
| 25 | `colloquial` | Nhớ nhắc tối mai 8h tối bật cron đồng bộ dữ liệu nhé | title("Bật cron đồng bộ dữ liệu"!="Nhớ nhắc tối mai bật cron đồng bộ dữ liệu nhé"), date(2026-10-24!=2026-10-23) |
| 26 | `colloquial` | Đặt cái hẹn thứ sáu tuần sau đi cafe bàn thiết kế UI với team | title("Đi cafe bàn thiết kế UI với team"!="Đặt cái hẹn đi cafe bàn thiết kế UI với team") |
| 27 | `colloquial` | Lên giúp lịch khám sức khỏe định kỳ cho công ty ngày 30/10 | title("Khám sức khỏe định kỳ cho công ty"!="Lên giúp lịch khám sức khỏe định kỳ cho công ty") |
| 28 | `colloquial` | Cần nộp gấp bản kế hoạch ngân sách quý 4 vào ngày mai | title("Bản kế hoạch ngân sách quý 4"!="Nộp bản kế hoạch ngân sách quý 4") |
| 29 | `colloquial` | Hôm nay 5h chiều nhớ review pull request của đội mobile | title("Review pull request của đội mobile"!="Nhớ review pull request của đội mobile") |
| 30 | `colloquial` | Sáng thứ hai 8h30 có buổi đào tạo nhân viên mới nhé | title("Đào tạo nhân viên mới"!="Sáng có buổi đào tạo nhân viên mới nhé") |
| 31 | `abbreviations` | Tao task fix bug UI trang login ngay mai 14h gap | title("Fix bug UI trang login"!="Tao task fix bug UI trang login ngay mai gap"), date(2026-10-24!=2026-10-23), priority(URGENT!=MEDIUM) |
| 32 | `abbreviations` | Them cv viet unit test cho module payroll ngay 28/10 | title("Viết unit test cho module payroll"!="Them cv viet unit test cho module payroll ngay") |
| 33 | `abbreviations` | Nhac hop team dev 10h sang mai | title("Họp team dev"!="Nhac hop team dev sang mai"), date(2026-10-24!=2026-10-23) |
| 34 | `abbreviations` | DL nop bc tuan T6 tuan sau 17h | title("Nộp báo cáo tuần"!="DL nop bc tuan T6 tuan sau"), date(2026-10-30!=2026-10-23) |
| 35 | `abbreviations` | Tao viec ktra server prod 21h hom nay uu tien cao | title("Kiểm tra server prod"!="Tao viec ktra server prod hom nay uu tien cao"), priority(HIGH!=MEDIUM) |
| 36 | `abbreviations` | Add task setup Docker va CI CD ngay 29/10 | title("Setup Docker và CI CD"!="Add task setup Docker va CI CD ngay") |
| 37 | `abbreviations` | Hen KH demo app 15h30 ngay 26/10 qtrong | title("Demo app"!="Hen KH demo app ngay qtrong"), priority(URGENT!=MEDIUM) |
| 38 | `abbreviations` | Len lich sync DB voi staging 23h toi nay | title("Sync DB với staging"!="Len lich sync DB voi staging toi nay") |
| 39 | `abbreviations` | Them task update Swagger API docs 27/10 muc thap | title("Update Swagger API docs"!="Them task update Swagger API docs muc thap"), priority(LOW!=MEDIUM) |
| 40 | `abbreviations` | Nhac gui email cho PM truoc 11h trua mai | title("Gửi email cho PM"!="Nhac gui email cho PM truoc trua mai"), date(2026-10-24!=2026-10-23) |
| 41 | `no_diacritics` | tao cong viec thiet ke co so du lieu ngay 25/10 luc 10 gio | title("Thiet ke co so du lieu"!="Tao cong viec thiet ke co so du lieu ngay luc 10 gio"), time(10:00!=09:00) |
| 42 | `no_diacritics` | them viec kiem tra bao mat he thong ngay mai khan cap | title("Kiem tra bao mat he thong"!="Them viec kiem tra bao mat he thong ngay mai khan cap"), date(2026-10-24!=2026-10-23), priority(URGENT!=MEDIUM) |
| 43 | `no_diacritics` | nhac toi nop bao cao tai chinh ngay 30 thang 10 luc 16:00 | title("Nop bao cao tai chinh"!="Nhac toi nop bao cao tai chinh ngay 30 thang 10 luc"), date(2026-10-30!=2026-10-23) |
| 44 | `no_diacritics` | tom tat cong viec hom nay | intent(SUMMARY!=CREATE_TASK), title("Tóm tắt lịch trình ngày 2026-10-23"!="Tom tat cong viec hom nay") |
| 45 | `no_diacritics` | tim cac cong viec qua han | intent(FILTER!=CREATE_TASK) |
| 46 | `no_diacritics` | lap lich hop danh gia KPI thang 10 thu sau tuan sau luc 14:00 | title("Hop danh gia KPI thang 10"!="Lap lich hop danh gia KPI thang 10 thu sau tuan sau luc"), date(2026-10-30!=2026-10-23) |
| 47 | `no_diacritics` | tao task cai dat moi truong docker ngay 27/10 uu tien cao | title("Cai dat moi truong docker"!="Tao task cai dat moi truong docker ngay uu tien cao"), priority(HIGH!=MEDIUM) |
| 48 | `no_diacritics` | ngay 29/10 co viec gi | intent(SUMMARY!=CREATE_TASK), title("Tóm tắt lịch trình ngày 2026-10-29"!="Ngay co viec gi") |
| 49 | `no_diacritics` | loc tat ca du an dang thuc hien | intent(FILTER!=CREATE_TASK) |
| 50 | `no_diacritics` | dat lich sao luu du lieu ngay mai luc 23 gio | title("Sao luu du lieu"!="Dat lich sao luu du lieu ngay mai luc 23 gio"), date(2026-10-24!=2026-10-23), time(23:00!=09:00) |
| 51 | `with_assignee` | Tạo việc thiết kế màn hình dashboard giao cho Minh vào ngày 26/10 | title("Thiết kế màn hình dashboard"!="Thiết kế màn hình dashboard giao cho Minh"), assignee("Minh"!=null) |
| 52 | `with_assignee` | Giao cho Lan viết báo cáo tổng kết sprint vào ngày mai lúc 15:00 | intent(CREATE_TASK!=SUMMARY), title("Viết báo cáo tổng kết sprint"!="Tóm tắt lịch trình ngày 2026-10-24"), assignee("Lan"!=null), time(15:00!=), priority(MEDIUM!=) |
| 53 | `with_assignee` | Thêm task kiểm thử tải hệ thống cho Tuấn phụ trách ngày 28/10 ưu tiên cao | title("Kiểm thử tải hệ thống"!="Kiểm thử tải hệ thống cho Tuấn phụ trách"), assignee("Tuấn"!=null) |
| 54 | `with_assignee` | Nhắc Hùng sửa lỗi xuất file Excel vào thứ hai tuần tới lúc 10 giờ | title("Sửa lỗi xuất file Excel"!="Hùng sửa lỗi xuất file Excel"), assignee("Hùng"!=null) |
| 55 | `with_assignee` | Tạo công việc cấu hình Redis cache giao bạn Nam xử lý hôm nay gấp | title("Cấu hình Redis cache"!="Cấu hình Redis cache giao bạn Nam xử lý"), assignee("Nam"!=null) |
| 56 | `with_assignee` | Phân công cho Hương chuẩn bị dữ liệu demo ngày 29/10 lúc 14:00 | title("Chuẩn bị dữ liệu demo"!="Phân công cho Hương chuẩn bị dữ liệu demo"), assignee("Hương"!=null) |
| 57 | `with_assignee` | Thêm việc kiểm tra log bảo mật cho Dũng làm vào thứ sáu tuần sau | title("Kiểm tra log bảo mật"!="Kiểm tra log bảo mật cho Dũng làm"), assignee("Dũng"!=null) |
| 58 | `with_assignee` | Giao Thảo cập nhật tài liệu API trước ngày 31/10 lúc 17:00 | title("Cập nhật tài liệu API"!="Giao Thảo cập nhật tài liệu API trước"), assignee("Thảo"!=null) |
| 59 | `with_assignee` | Tạo task tối ưu hình ảnh landing page cho Khoa mức thấp ngày 27/10 | title("Tối ưu hình ảnh landing page"!="Tối ưu hình ảnh landing page cho Khoa"), assignee("Khoa"!=null) |
| 60 | `with_assignee` | Nhờ Linh gửi thông báo lịch nghỉ lễ cho toàn công ty ngày mai lúc 9h | title("Gửi thông báo lịch nghỉ lễ cho toàn công ty"!="Nhờ Linh gửi thông báo lịch nghỉ lễ cho toàn công ty"), assignee("Linh"!=null) |
| 61 | `multi_intent` | Tạo việc họp kickoff dự án mới lúc 9h mai và tóm tắt lịch ngày mai luôn nhé | title("Họp kickoff dự án mới"!="Họp kickoff dự án mới mai và tóm tắt lịch luôn nhé") |
| 62 | `multi_intent` | Xem tóm tắt công việc hôm nay rồi tạo thêm task dọn backlog lúc 16:00 | title("Dọn backlog"!="Xem tóm tắt công việc rồi tạo thêm task dọn backlog") |
| 63 | `multi_intent` | Tìm các task quá hạn và nhắc tôi xử lý lỗi thanh toán vào ngày 25/10 gấp | title("Xử lý lỗi thanh toán"!="Tìm các task quá hạn và nhắc tôi xử lý lỗi thanh toán") |
| 64 | `multi_intent` | Lập lịch kiểm tra server ngày 26/10 đồng thời lọc danh sách dự án đang chạy | title("Kiểm tra server"!="Lịch kiểm tra server đồng thời lọc danh sách dự án đang chạy") |
| 65 | `multi_intent` | Tạo hai việc: viết test API và deploy staging vào ngày mai lúc 15:00 | title("Viết test API và deploy staging"!="Hai việc: viết test API và deploy staging") |
| 68 | `multi_intent` | Tìm việc cần xử lý hôm nay sau đó tạo nhắc nhở họp nhóm lúc 14:30 | title("Họp nhóm"!="Tìm việc cần xử lý sau đó tạo nhắc nhở họp nhóm") |
| 69 | `multi_intent` | Thêm việc rà soát hợp đồng ngày 29/10 quan trọng và xem tổng quan công việc tuần này | title("Rà soát hợp đồng"!="Rà soát hợp đồng và xem tổng quan công việc tuần này") |
| 70 | `multi_intent` | Tra cứu dự án CRM và tạo task cập nhật tiến độ CRM vào thứ sáu tuần sau | title("Cập nhật tiến độ CRM"!="Tra cứu dự án CRM và tạo task cập nhật tiến độ CRM") |
| 87 | `filter_intent` | Các công việc chưa xong của tôi | intent(FILTER!=CREATE_TASK) |
| 92 | `edge_cases` | Thêm vào ngày 24 tháng 10 lúc 7 giờ 15 phút sáng chạy kiểm thử hồi quy | title("Chạy kiểm thử hồi quy"!="Sáng chạy kiểm thử hồi quy") |
| 93 | `edge_cases` | Tạo việc kiểm tra hiệu năng API mức cao vào 12 giờ trưa mai | title("Kiểm tra hiệu năng API"!="Kiểm tra hiệu năng API vào trưa mai"), date(2026-10-24!=2026-10-23) |
| 99 | `edge_cases` | Ghi chú lịch trao đổi với giảng viên hướng dẫn vào thứ tư tuần sau 9h30 | title("Trao đổi với giảng viên hướng dẫn"!="Lịch trao đổi với giảng viên hướng dẫn vào thứ tư tuần sau"), date(2026-10-28!=2026-10-23) |

## 4. Nhận xét & Hạn chế

- **Tốc độ xử lý**: Bộ phân tích dự phòng Regex xử lý cục bộ cực nhanh (< 1 ms/câu), đảm bảo hệ thống không bị gián đoạn khi mất mạng hoặc hết quota Gemini.
- **Hạn chế của Regex**:
  - Chưa hỗ trợ trích xuất trường `assignee` (người thực hiện) nên toàn bộ nhóm `with_assignee` bị thiếu thông tin người nhận việc.
  - Chưa hỗ trợ tốt chữ viết tắt không dấu (`cv`, `bc`, `ktra`, `T6`, `qtrong`, `muc thap`) và câu không dấu tiếng Việt (`thu sau tuan sau`, `khan cap`).
  - Với câu chứa nhiều ý định (`multi_intent`), Regex chỉ trích xuất một ý định chính và giữ lại phần văn bản còn lại vào tiêu đề.