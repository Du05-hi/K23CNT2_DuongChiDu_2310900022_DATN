# Đánh giá thực nghiệm bộ phân tích câu lệnh tiếng Việt (NLU)

- **Bộ Development (`nluDataset.json`)**: 100 câu lệnh tiếng Việt.
- **Bộ Held-out (`nluHeldout.json`)**: 60 câu lệnh tiếng Việt độc lập mới (không dùng để tinh chỉnh bộ fallback).
- **Mốc thời gian tham chiếu**: `2026-10-23` (khớp với hằng số tham chiếu trong `fallbackParseVoiceCommand` và prompt `parseVoiceIntent`).
- **Cách tính khớp tiêu đề**: `Exact` (khớp chuỗi sau chuẩn hóa chữ thường + bỏ dấu câu) và `Soft` (bỏ dấu tiếng Việt, bỏ dấu câu, khớp nếu một chuỗi chứa chuỗi kia hoặc F1 token ≥ 0.7).

## Bảng tổng hợp so sánh: Development vs Held-out | Strict vs Soft | Fallback vs Gemini

| Bộ dữ liệu | Mô hình | Intent | Title (Exact) | Title (Soft) | Assignee | Date | Time | Priority | Exact Match (Strict) | Exact Match (Soft) | Độ trễ TB |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| development (100) | Fallback Regex | 100.0% (100/100) | 88.6% (78/88) | 97.7% (86/88) | 100.0% (10/10) | 100.0% (88/88) | 100.0% (75/75) | 100.0% (75/75) | **90.0% (90/100)** | **98.0% (98/100)** | 0.543 ms |
| development (100) | Gemini (`parseVoiceIntent`) | 99.0% (99/100) | 83.0% (73/88) | 96.6% (85/88) | 100.0% (10/10) | 100.0% (88/88) | 100.0% (75/75) | 100.0% (75/75) | **84.0% (84/100)** | **96.0% (96/100)** | 1717.555 ms |
| held-out (60) | Fallback Regex | 93.3% (56/60) | 63.6% (35/55) | 94.5% (52/55) | 88.9% (8/9) | 100.0% (55/55) | 98.0% (48/49) | 95.9% (47/49) | **63.3% (38/60)** | **86.7% (52/60)** | 0.197 ms |
| held-out (60) | Gemini (`parseVoiceIntent`) | 98.3% (59/60) | 81.8% (45/55) | 98.2% (54/55) | 100.0% (9/9) | 98.2% (54/55) | 100.0% (49/49) | 98.0% (48/49) | **80.0% (48/60)** | **93.3% (56/60)** | 1705.281 ms |

## Bộ Development (nluDataset.json)

| Chỉ số | `fallbackParseVoiceCommand` (Regex) | `parseVoiceIntent` (Gemini) |
|---|---:|---:|
| Độ chính xác Ý định (`intent`) | 100.0% (100/100) | 99.0% (99/100) |
| Độ chính xác Tiêu đề — Exact (`title`) | 88.6% (78/88) | 83.0% (73/88) |
| Độ chính xác Tiêu đề — Soft (F1 >= 0.7 / chứa nhau) | 97.7% (86/88) | 96.6% (85/88) |
| Độ chính xác Người thực hiện (`assignee`) | 100.0% (10/10) | 100.0% (10/10) |
| Độ chính xác Ngày (`date`) | 100.0% (88/88) | 100.0% (88/88) |
| Độ chính xác Giờ (`time`) | 100.0% (75/75) | 100.0% (75/75) |
| Độ chính xác Độ ưu tiên (`priority`) | 100.0% (75/75) | 100.0% (75/75) |
| **Khớp toàn phần — Strict** | **90.0% (90/100)** | **84.0% (84/100)** |
| **Khớp toàn phần — Soft** | **98.0% (98/100)** | **96.0% (96/100)** |
| Thời gian xử lý trung bình | 0.543 ms/câu | 1717.555 ms/câu |

> **Ghi chú Gemini (development)**: Đã chạy toàn bộ 100 câu qua parseVoiceIntent (Gemini live: 99, fallback: 1 [ID: 56]).

### Phân tích theo nhóm — Development (nluDataset.json) (Fallback Regex)

| Nhóm câu lệnh | Số câu | Exact Match | Intent đúng |
|---|---:|---:|---:|
| `standard` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `relative_time` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `colloquial` | 10 | 70.0% (7/10) | 100.0% (10/10) |
| `abbreviations` | 10 | 30.0% (3/10) | 100.0% (10/10) |
| `no_diacritics` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `with_assignee` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `multi_intent` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `summary_intent` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `filter_intent` | 10 | 100.0% (10/10) | 100.0% (10/10) |
| `edge_cases` | 10 | 100.0% (10/10) | 100.0% (10/10) |

### Các câu sai ở Fallback Regex — Development (nluDataset.json) (10 câu)

| ID | Nhóm | Câu lệnh gốc | Lỗi phát hiện |
|---:|---|---|---|
| 28 | `colloquial` | Cần nộp gấp bản kế hoạch ngân sách quý 4 vào ngày mai | title("Bản kế hoạch ngân sách quý 4"!="Nộp bản kế hoạch ngân sách quý 4" [soft ok]) |
| 29 | `colloquial` | Hôm nay 5h chiều nhớ review pull request của đội mobile | title("Review pull request của đội mobile"!="Nhớ review pull request của đội mobile" [soft ok]) |
| 30 | `colloquial` | Sáng thứ hai 8h30 có buổi đào tạo nhân viên mới nhé | title("Đào tạo nhân viên mới"!="Có buổi đào tạo nhân viên mới" [soft ok]) |
| 32 | `abbreviations` | Them cv viet unit test cho module payroll ngay 28/10 | title("Viết unit test cho module payroll"!="Viet unit test cho module payroll" [soft ok]) |
| 33 | `abbreviations` | Nhac hop team dev 10h sang mai | title("Họp team dev"!="Hop team dev" [soft ok]) |
| 34 | `abbreviations` | DL nop bc tuan T6 tuan sau 17h | title("Nộp báo cáo tuần"!="Nop bc tuan") |
| 35 | `abbreviations` | Tao viec ktra server prod 21h hom nay uu tien cao | title("Kiểm tra server prod"!="Ktra server prod") |
| 36 | `abbreviations` | Add task setup Docker va CI CD ngay 29/10 | title("Setup Docker và CI CD"!="Setup Docker va CI CD" [soft ok]) |
| 38 | `abbreviations` | Len lich sync DB voi staging 23h toi nay | title("Sync DB với staging"!="Sync DB voi staging" [soft ok]) |
| 40 | `abbreviations` | Nhac gui email cho PM truoc 11h trua mai | title("Gửi email cho PM"!="Gui email cho PM" [soft ok]) |

## Bộ Held-out (nluHeldout.json)

| Chỉ số | `fallbackParseVoiceCommand` (Regex) | `parseVoiceIntent` (Gemini) |
|---|---:|---:|
| Độ chính xác Ý định (`intent`) | 93.3% (56/60) | 98.3% (59/60) |
| Độ chính xác Tiêu đề — Exact (`title`) | 63.6% (35/55) | 81.8% (45/55) |
| Độ chính xác Tiêu đề — Soft (F1 >= 0.7 / chứa nhau) | 94.5% (52/55) | 98.2% (54/55) |
| Độ chính xác Người thực hiện (`assignee`) | 88.9% (8/9) | 100.0% (9/9) |
| Độ chính xác Ngày (`date`) | 100.0% (55/55) | 98.2% (54/55) |
| Độ chính xác Giờ (`time`) | 98.0% (48/49) | 100.0% (49/49) |
| Độ chính xác Độ ưu tiên (`priority`) | 95.9% (47/49) | 98.0% (48/49) |
| **Khớp toàn phần — Strict** | **63.3% (38/60)** | **80.0% (48/60)** |
| **Khớp toàn phần — Soft** | **86.7% (52/60)** | **93.3% (56/60)** |
| Thời gian xử lý trung bình | 0.197 ms/câu | 1705.281 ms/câu |

> **Ghi chú Gemini (held-out)**: Đã chạy toàn bộ 60 câu qua parseVoiceIntent (Gemini live: 59, fallback: 1 [ID: 32]).

### Phân tích theo nhóm — Held-out (nluHeldout.json) (Fallback Regex)

| Nhóm câu lệnh | Số câu | Exact Match | Intent đúng |
|---|---:|---:|---:|
| `standard` | 8 | 100.0% (8/8) | 100.0% (8/8) |
| `relative_time` | 8 | 100.0% (8/8) | 100.0% (8/8) |
| `colloquial` | 8 | 12.5% (1/8) | 100.0% (8/8) |
| `abbreviations` | 8 | 0.0% (0/8) | 100.0% (8/8) |
| `no_diacritics` | 8 | 75.0% (6/8) | 75.0% (6/8) |
| `with_assignee` | 8 | 87.5% (7/8) | 100.0% (8/8) |
| `multi_intent` | 6 | 66.7% (4/6) | 100.0% (6/6) |
| `summary_intent` | 3 | 33.3% (1/3) | 33.3% (1/3) |
| `filter_intent` | 3 | 100.0% (3/3) | 100.0% (3/3) |

### Các câu sai ở Fallback Regex — Held-out (nluHeldout.json) (22 câu)

| ID | Nhóm | Câu lệnh gốc | Lỗi phát hiện |
|---:|---|---|---|
| 17 | `colloquial` | Ê nhắc giùm mình sáng mai 8h30 đặt mua thêm hai màn hình rời cho phòng dev nha | title("Đặt mua thêm hai màn hình rời cho phòng dev"!="Ê nhắc giùm mình đặt mua thêm hai màn hình rời cho phòng dev" [soft ok]) |
| 18 | `colloquial` | Ghi hộ cái lịch chiều nay 4h gọi bên vận chuyển hỏi đơn hàng bị kẹt nhé | title("Gọi bên vận chuyển hỏi đơn hàng bị kẹt"!="Ghi hộ cái lịch gọi bên vận chuyển hỏi đơn hàng bị kẹt" [soft ok]), time(16:00!=04:00) |
| 19 | `colloquial` | Tạo giúp tôi việc sửa lỗi giỏ hàng bị trắng màn hình trên iPhone ngay hôm nay gấp lắm | title("Sửa lỗi giỏ hàng bị trắng màn hình trên iPhone"!="Việc sửa lỗi giỏ hàng bị trắng màn hình trên iPhone lắm" [soft ok]) |
| 20 | `colloquial` | Nhớ nhắc tối thứ bảy tuần sau 9h tối đổi mật khẩu wifi văn phòng nha | priority(LOW!=MEDIUM) |
| 22 | `colloquial` | Lên giúp mình cái hẹn trưa thứ ba 12h30 ăn cơm trao đổi với đối tác giao nhận | title("Ăn cơm trao đổi với đối tác giao nhận"!="Cái hẹn ăn cơm trao đổi với đối tác giao nhận" [soft ok]) |
| 23 | `colloquial` | Thêm cho anh việc rà lại quyền truy cập thư mục kế toán vào ngày 29/10 nhé | title("Rà lại quyền truy cập thư mục kế toán"!="Cho anh việc rà lại quyền truy cập thư mục kế toán" [soft ok]) |
| 24 | `colloquial` | Sáng thứ hai 9h nhớ gửi biên bản nghiệm thu cho bên khách hàng đó nha | title("Gửi biên bản nghiệm thu cho bên khách hàng"!="Nhớ gửi biên bản nghiệm thu cho bên khách hàng đó" [soft ok]) |
| 25 | `abbreviations` | Tao cv don dep kho hang ngay 26/10 14h | title("Dọn dẹp kho hàng"!="Don dep kho hang" [soft ok]) |
| 26 | `abbreviations` | Them task ktra toc do tai anh san pham hom nay 20h gap | title("Kiểm tra tốc độ tải ảnh sản phẩm"!="Ktra toc do tai anh san pham" [soft ok]) |
| 27 | `abbreviations` | Nhac nop bc chi phi quang cao T5 tuan sau 16h30 | title("Nộp báo cáo chi phí quảng cáo"!="Nop bc chi phi quang cao" [soft ok]) |
| 28 | `abbreviations` | DL ban giao tai khoan ads ngay 28/10 11h ut cao | title("Bàn giao tài khoản ads"!="Ban giao tai khoan ads ut cao" [soft ok]), priority(HIGH!=MEDIUM) |
| 29 | `abbreviations` | Hen KH chot mau thiet ke app T4 tuan sau 10h qtrong | title("Chốt mẫu thiết kế app"!="Chot mau thiet ke app" [soft ok]) |
| 30 | `abbreviations` | Tao viec viet script backup anh S3 ngay 30/10 muc thap | title("Viết script backup ảnh S3"!="Viet script backup anh S3" [soft ok]) |
| 31 | `abbreviations` | Add task cap nhat chinh sach bao mat moi ngay mai 15h | title("Cập nhật chính sách bảo mật mới"!="Cap nhat chinh sach bao mat moi" [soft ok]) |
| 32 | `abbreviations` | Len lich hop noi bo phong kinh doanh T2 tuan toi 9h | title("Họp nội bộ phòng kinh doanh"!="Hop noi bo phong kinh doanh" [soft ok]) |
| 39 | `no_diacritics` | ngay 30/10 co nhung viec gi can lam | intent(SUMMARY!=CREATE_TASK), title("Tóm tắt lịch trình ngày 2026-10-30"!="Co nhung viec gi can lam") |
| 40 | `no_diacritics` | loc danh sach cong viec chua phan cong | intent(FILTER!=CREATE_TASK) |
| 47 | `with_assignee` | Để Sơn phụ trách đóng gói hàng mẫu gửi chi nhánh Đà Nẵng hôm nay lúc 16:00 | title("Đóng gói hàng mẫu gửi chi nhánh Đà Nẵng"!="Để Sơn phụ trách đóng gói hàng mẫu gửi chi nhánh Đà Nẵng" [soft ok]), assignee("Sơn"!="null") |
| 50 | `multi_intent` | Tìm các việc chưa hoàn thành của phòng kỹ thuật rồi tạo thêm lịch họp xử lý lúc 16:30 hôm nay | title("Họp xử lý"!="Tìm các việc chưa hoàn thành của phòng kỹ thuật rồi tạo thêm lịch họp xử lý" [soft ok]) |
| 54 | `multi_intent` | Tra cứu tiến độ chiến dịch thu đông sau đó thêm việc chốt bài đăng tuần tới vào thứ sáu tuần sau | title("Chốt bài đăng tuần tới"!="Tra cứu tiến độ chiến dịch thu đông sau đó thêm việc chốt bài đăng tuần tới" [soft ok]) |
| 55 | `summary_intent` | Cho tôi xem tổng hợp công việc hôm nay | intent(SUMMARY!=CREATE_TASK), title("Tóm tắt lịch trình ngày 2026-10-23"!="Cho tôi xem tổng hợp công việc") |
| 56 | `summary_intent` | Ngày 28 tháng 10 mình có lịch hẹn nào không | intent(SUMMARY!=CREATE_TASK), title("Tóm tắt lịch trình ngày 2026-10-28"!="Mình có lịch hẹn nào không") |

## Nhận xét & Hạn chế

- **Mức độ học thuộc của bộ Fallback Regex**: Khoảng chênh giữa bộ Development (được dùng để tinh chỉnh rule) và bộ Held-out độc lập cho thấy bộ Regex có hiện tượng khớp theo mẫu câu quen thuộc; trên câu lệnh mới tự nhiên, tỷ lệ khớp toàn phần giảm rõ rệt.
- **Cỡ mẫu còn nhỏ**: 100 câu Development và 60 câu Held-out (riêng nhóm có người thực hiện chỉ 9–10 câu/bộ) nên sai số thống kê còn lớn; mỗi câu sai làm tỷ lệ biến động 1–11% ở từng trường.
- **Khớp mềm (Soft) vs Khớp tuyệt đối (Strict)**: Chỉ số Soft (chuẩn hóa không dấu, F1 token ≥ 0.7 hoặc chuỗi chứa nhau) giúp đánh giá công bằng hơn khi LLM rút gọn hoặc diễn đạt lại tiêu đề tương đương ngữ nghĩa so với nhãn chuẩn.
- **Tốc độ vs Độ linh hoạt**: Fallback Regex xử lý cục bộ < 1 ms/câu, còn Gemini cần ~1.5–3 s/câu và phụ thuộc mạng/quota API.