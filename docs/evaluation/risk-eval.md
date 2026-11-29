# Đánh giá thực nghiệm hàm tính điểm rủi ro trễ hạn (`computeTaskRisk`)

> **Lưu ý quan trọng**: Thí nghiệm này chạy trên **300 công việc mô phỏng có kiểm soát** (seed cố định `20261023`), không phải dữ liệu vận hành thực tế tại doanh nghiệp.

- **Ngưỡng dự báo trễ**: `HIGH` trở lên (`score >= 55`, gồm `HIGH` và `CRITICAL`).
- **Nhãn dương (`actualDelayed = true`)**: 150 task (60 trễ nặng/quá hạn, 60 quá tải & lệch tiến độ, 30 trường hợp biên có nguy cơ trễ).
- **Nhãn âm (`actualDelayed = false`)**: 150 task (90 đúng tiến độ, 30 trường hợp biên an toàn, 30 hoàn thành/mới tạo).

## 1. Ma trận nhầm lẫn (Confusion Matrix)

| Thực tế \ Dự báo | Dự báo TRỄ (`HIGH`/`CRITICAL`) | Dự báo KHÔNG TRỄ (`LOW`/`MEDIUM`) | Tổng |
|---|---:|---:|---:|
| **Thực tế TRỄ** | **TP = 102** | **FN = 48** | 150 |
| **Thực tế KHÔNG TRỄ** | **FP = 0** | **TN = 150** | 150 |
| **Tổng** | 102 | 198 | **300** |

## 2. Các chỉ số đánh giá

| Chỉ số | Giá trị |
|---|---:|
| Accuracy | **84.00%** |
| Precision | **100.00%** |
| Recall | **68.00%** |
| F1-Score | **80.95%** |
| ROC-AUC (theo toàn dải điểm số) | **0.9999** |

## 2b. Bảng phân tích đa ngưỡng (Threshold Sweep) & ROC

> **Lưu ý minh họa**: Các nhãn `actualDelayed` là dữ liệu mô phỏng có kiểm soát (không phải dữ liệu lịch sử thực tế), do đó bảng ngưỡng và chỉ số AUC dưới đây mang tính minh họa cho đặc tính phân tách của hàm tính điểm.

| Ngưỡng (`score >= T`) | Accuracy | Precision | Recall (TPR) | FPR | F1-Score |
|---|---:|---:|---:|---:|---:|
| `>= 35` ⭐ (Tốt nhất) | 92.67% | 100.00% | 85.33% | 0.00% | **92.09%** |
| `>= 45` | 88.67% | 100.00% | 77.33% | 0.00% | **87.22%** |
| `>= 55` (Mặc định) | 84.00% | 100.00% | 68.00% | 0.00% | **80.95%** |
| `>= 65` | 78.33% | 100.00% | 56.67% | 0.00% | **72.34%** |
| `>= 75` | 71.33% | 100.00% | 42.67% | 0.00% | **59.81%** |

- **Nhận xét ngưỡng**: Ngưỡng đạt F1 cao nhất trên tập mô phỏng là `>= 35` (F1 = **92.09%**, Recall = **85.33%**, Precision = **100.00%**). Hệ thống vẫn giữ nguyên ngưỡng mặc định `55` cho mức `HIGH`; ngưỡng `35` chỉ mang tính **đề xuất** cân nhắc hiệu chỉnh khi có dữ liệu thực tế.

## 3. Phân bố mức độ rủi ro (RiskLevel)

| Mức rủi ro | Số lượng task | Tỷ lệ |
|---|---:|---:|
| `LOW` | 161 | 53.7% |
| `MEDIUM` | 37 | 12.3% |
| `HIGH` | 38 | 12.7% |
| `CRITICAL` | 64 | 21.3% |

## 4. Phân tích theo kịch bản mô phỏng

| Kịch bản | Số task | Nhãn thật | Số dự báo đúng | Tỷ lệ đúng |
|---|---:|---|---:|---:|
| `overdue_or_critical_lag` | 60 | Trễ | 60 | 100.0% |
| `high_pressure_overload` | 60 | Trễ | 42 | 70.0% |
| `borderline_delayed` | 30 | Trễ | 0 | 0.0% |
| `on_track` | 90 | Không trễ | 90 | 100.0% |
| `borderline_safe` | 30 | Không trễ | 30 | 100.0% |
| `completed_done` | 15 | Không trễ | 15 | 100.0% |
| `newly_created` | 15 | Không trễ | 15 | 100.0% |

## 5. Nhận xét & Hạn chế

- Mô hình heuristic 5 yếu tố (`progress_gap`, `remaining_capacity`, `assignee_load`, `extend_deadline`, `dependency_critical`) đạt độ phân tách tốt trên dữ liệu mô phỏng có kiểm soát.
- Các ca sai sót (FN) chủ yếu tập trung ở nhóm `borderline_delayed` khi điểm nằm trong vùng `MEDIUM` (40–54 điểm), chưa vượt ngưỡng cảnh báo `HIGH` (>= 55).
- Trọng số hiện tại là tham số thiết kế ban đầu, chưa được hiệu chỉnh (calibrate) bằng dữ liệu lịch sử trễ hạn thực tế của một tổ chức cụ thể.