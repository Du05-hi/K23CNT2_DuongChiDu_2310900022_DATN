# Đánh giá thực nghiệm bộ phân tích câu lệnh tiếng Việt (NLU)

- **Số lượng mẫu kiểm thử**: 100 câu lệnh tiếng Việt (đa dạng: chuẩn, thời gian tương đối, văn nói, viết tắt, thiếu dấu, gán người thực hiện, nhiều ý định trong một câu, tóm tắt, tìm/lọc).
- **Mốc thời gian tham chiếu**: `2026-10-23` (khớp với hằng số tham chiếu trong `fallbackParseVoiceCommand` và prompt `parseVoiceIntent`).

## 1. Bảng kết quả tổng hợp

| Chỉ số | `fallbackParseVoiceCommand` (Regex) | `parseVoiceIntent` (Gemini) |
|---|---:|---:|
| Độ chính xác Ý định (`intent`) | 100.0% (100/100) | 97.0% (97/100) [đã đo] |
| Độ chính xác Tiêu đề (`title`) | 88.6% (78/88) | 51.1% (45/88) [đã đo] |
| Độ chính xác Người thực hiện (`assignee`) | 100.0% (10/10) | 0.0% (0/10) [đã đo] |
| Độ chính xác Ngày (`date`) | 100.0% (88/88) | 96.6% (85/88) [đã đo] |
| Độ chính xác Giờ (`time`) | 100.0% (75/75) | 97.3% (73/75) [đã đo] |
| Độ chính xác Độ ưu tiên (`priority`) | 100.0% (75/75) | 94.7% (71/75) [đã đo] |
| **Khớp toàn phần (Exact Match)** | **90.0% (90/100)** | **55.0% (55/100) [đã đo]** |
| Thời gian xử lý trung bình | 0.578 ms/câu | 2556.807 ms/câu [đã đo] |

> **Ghi chú về Gemini API**: Bỏ qua gọi Gemini trực tiếp (--fallback-only); sử dụng số liệu Gemini đã đo ở lần chạy trước (Gemini live: 96/100, fallback: 4/100; Exact Match: 55.0%).

## 1b. So sánh Fallback Regex TRƯỚC và SAU cải tiến

| Chỉ số | Trước cải tiến | Sau cải tiến | Mức tăng |
|---|---:|---:|---:|
| Độ chính xác Ý định (`intent`) | 94.0% (94/100) | 100.0% (100/100) | +6.0% |
| Độ chính xác Tiêu đề (`title`) | 40.9% (36/88) | 88.6% (78/88) | +47.7% |
| Độ chính xác Người thực hiện (`assignee`) | 0.0% (0/10) | 100.0% (10/10) | +100.0% |
| Độ chính xác Ngày (`date`) | 83.0% (73/88) | 100.0% (88/88) | +17.0% |
| Độ chính xác Giờ (`time`) | 94.7% (71/75) | 100.0% (75/75) | +5.3% |
| Độ chính xác Độ ưu tiên (`priority`) | 90.7% (68/75) | 100.0% (75/75) | +9.3% |
| **Khớp toàn phần (Exact Match)** | **45.0% (45/100)** | **90.0% (90/100)** | **+45.0%** |

## 2. Phân tích theo nhóm câu lệnh (Fallback Regex)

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

## 3. Danh sách các câu sai ở bộ Fallback Regex (10 câu)

| ID | Nhóm | Câu lệnh gốc | Lỗi phát hiện |
|---:|---|---|---|
| 28 | `colloquial` | Cần nộp gấp bản kế hoạch ngân sách quý 4 vào ngày mai | title("Bản kế hoạch ngân sách quý 4"!="Nộp bản kế hoạch ngân sách quý 4") |
| 29 | `colloquial` | Hôm nay 5h chiều nhớ review pull request của đội mobile | title("Review pull request của đội mobile"!="Nhớ review pull request của đội mobile") |
| 30 | `colloquial` | Sáng thứ hai 8h30 có buổi đào tạo nhân viên mới nhé | title("Đào tạo nhân viên mới"!="Có buổi đào tạo nhân viên mới") |
| 32 | `abbreviations` | Them cv viet unit test cho module payroll ngay 28/10 | title("Viết unit test cho module payroll"!="Viet unit test cho module payroll") |
| 33 | `abbreviations` | Nhac hop team dev 10h sang mai | title("Họp team dev"!="Hop team dev") |
| 34 | `abbreviations` | DL nop bc tuan T6 tuan sau 17h | title("Nộp báo cáo tuần"!="Nop bc tuan") |
| 35 | `abbreviations` | Tao viec ktra server prod 21h hom nay uu tien cao | title("Kiểm tra server prod"!="Ktra server prod") |
| 36 | `abbreviations` | Add task setup Docker va CI CD ngay 29/10 | title("Setup Docker và CI CD"!="Setup Docker va CI CD") |
| 38 | `abbreviations` | Len lich sync DB voi staging 23h toi nay | title("Sync DB với staging"!="Sync DB voi staging") |
| 40 | `abbreviations` | Nhac gui email cho PM truoc 11h trua mai | title("Gửi email cho PM"!="Gui email cho PM") |

## 4. Nhận xét & Hạn chế

- **Tốc độ xử lý**: Bộ phân tích dự phòng Regex xử lý cục bộ cực nhanh (< 1 ms/câu), đảm bảo hệ thống không bị gián đoạn khi mất mạng hoặc hết quota Gemini.
- **Hạn chế của Regex**:
  - Chưa hỗ trợ trích xuất trường `assignee` (người thực hiện) nên toàn bộ nhóm `with_assignee` bị thiếu thông tin người nhận việc.
  - Chưa hỗ trợ tốt chữ viết tắt không dấu (`cv`, `bc`, `ktra`, `T6`, `qtrong`, `muc thap`) và câu không dấu tiếng Việt (`thu sau tuan sau`, `khan cap`).
  - Với câu chứa nhiều ý định (`multi_intent`), Regex chỉ trích xuất một ý định chính và giữ lại phần văn bản còn lại vào tiêu đề.