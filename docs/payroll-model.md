# Tài liệu Mô hình Tính lương TaskFlow AI

> Tài liệu này ghi lại chính xác mô hình tính lương hiện có trong mã nguồn (`payrollEngine.ts`, `kpiController.ts`, `reportController.ts`, `PayrollWhatIfPanel.tsx`) và quy ước ánh xạ thống nhất về một nguồn tính duy nhất (`payrollEngine`).

---

## 1. Kết luận quan trọng: KPI có ảnh hưởng đến số tiền lương trong mô hình (b) hay không?

**CÓ.** Trong mô hình bảng lương doanh nghiệp chính thức **(b)** (`computeEnterprisePayroll` trong `server/src/services/payrollEngine.ts` và `PayrollRecord` trong Prisma):

- Điểm KPI (`kpiScore`) và hạng KPI (`kpiRank`: `S`/`A`/`B`/`C`/`D`) lấy từ `KpiLog` của cùng `(userId, period)` sẽ **điều chỉnh trực tiếp thành phần P3** thông qua `performanceBonus` (có thể âm ở hạng C/D).
- Nếu nhân sự **chưa có `KpiLog`** trong kỳ đó thì `kpiRank = null`, `kpiMultiplier = 1.0` (`performanceBonus = 0`, không đổi lương).
- **Không đổi giá trị** của các bản ghi đã `CONFIRMED` hoặc `LOCKED` (kỳ đã khóa giữ nguyên 100%). Chỉ áp dụng khi tính/tính lại cho bản ghi `DRAFT`/`PENDING` hoặc khi tạo mới.

### Việc cá nhân không tính vào KPI/lương
Task thuộc dự án ẩn **“Công việc cá nhân & Lịch hẹn”** không tham gia tính điểm KPI, giờ công, báo cáo hiệu suất hoặc lương. Các truy vấn task dùng điều kiện loại trừ dùng chung; hàm tổng hợp giờ cũng phòng vệ nếu nhận task cá nhân. Công thức 3P và công thức KPI giữ nguyên. Việc cá nhân vẫn dùng được ở Lịch và “Việc của tôi”. Không có tính lại hàng loạt lúc khởi động; thao tác chủ động tính KPI, AI review, cập nhật bonus hoặc xác nhận lương mới tính lại dữ liệu cho nhân sự/kỳ liên quan. Bản ghi/kỳ `CONFIRMED` hoặc `LOCKED` không bị ghi đè; kỳ nháp tính giờ lại từ task dự án thay vì dùng số giờ PENDING cũ.

### Bảng hệ số hiệu suất KPI (`KPI_PERFORMANCE_MULTIPLIERS`)
Cấu hình qua `SystemSetting` key `KPI_PERFORMANCE_MULTIPLIERS` (JSON, validate bằng Zod trong khoảng `[0.5, 1.5]`):

| Hạng KPI | Hệ số mặc định (`kpiMultiplier`) | Mức điều chỉnh trên `projectSalary` |
| --- | --- | --- |
| **S** | `1.2` | `+20%` |
| **A** | `1.1` | `+10%` |
| **B** | `1.0` | `0%` |
| **C** | `0.9` | `-10%` |
| **D** | `0.8` | `-20%` |
| *(Không có KpiLog)* | `1.0` | `0%` (`kpiRank = null`) |

---

## 2. Phân tích 3 mô hình đang tồn tại trước khi thống nhất

### (a) Phiếu lương cá nhân / PDF (`reportController.calculateUserPayrollData` & `getMyPayrollPdfData`)
- **P1**: Gán cứng theo vai trò (`ADMIN = 18.000.000 đ`, `MANAGER = 15.000.000 đ`, `EMPLOYEE = 12.000.000 đ`).
- **P2**: Tra bảng `p2ByGrade` theo hạng KPI (`A = 4.800.000`, `B = 4.000.000`, `C = 3.200.000`, `D = 2.000.000`, mặc định `B`), sau đó **chia giả** thành 30% `p2_seniorityAllowance`, 30% `p2_rdSalary`, 40% `p2_kpiBonus`.
- **P3**: Gán cứng theo vai trò (`ADMIN/MANAGER = 2.500.000 đ`, `EMPLOYEE = 1.500.000 đ`).
- **Danh sách kỳ lương**: Gắn cứng `'2026-11' (OPEN)` và `'2026-10' (LOCKED)` cùng 6 tháng gần nhất giả lập, trộn với `PayrollPeriod`.

### (b) Bảng lương doanh nghiệp chính thức (`payrollEngine.computeEnterprisePayroll` + `kpiController.ts` + `PayrollRecord`)
Đây là **nguồn tính chuẩn duy nhất** được lưu vào `PayrollRecord` và khóa kỳ trong `PayrollPeriod`.

#### Tham số định mức (`ENTERPRISE_NORMS`)
- `MANAGEMENT_INTERNAL_STANDARD_HOURS = 660` giờ/kỳ
- `PROJECT_CORE_HOURS = 200` giờ cốt lõi (`PROJECT_CONVERSION_RATIO = 3` → `600` giờ quy đổi)
- `RD_INNOVATION_MAX_HOURS = 500` giờ/kỳ (trần nhận thưởng; `rdCappedHours = min(rdHours, 500)`, `rdExceededHours = max(0, rdHours - 500)`)
- `TOTAL_ANNUAL_STANDARD_HOURS = 1760` giờ quy đổi (`660 + 600 + 500`)
- Đơn giá & hệ số mặc định:
  - `DEFAULT_STANDARD_HOUR_RATE = 100.000` VNĐ/giờ
  - `DEFAULT_PROJECT_HOUR_RATE = 180.000` VNĐ/giờ
  - `DEFAULT_PROJECT_SCALE_FACTOR = 1.2`
  - `SENIORITY_FACTORS`: `JUNIOR = 0.1`, `MIDDLE = 0.2`, `SENIOR = 0.4`, `TECH_LEAD_DIRECTOR = 0.6`

#### Công thức từng khoản và trường lưu trên `PayrollRecord`
1. **Cấp Quản lý (`role === 'ADMIN' || role === 'MANAGER'`)**:
   - `managementSalary = Math.round(managementHours * standardHourRate * projectScaleFactor)`
   - `seniorityAllowance = Math.round(managementSalary * seniorityFactor)`
   - `rdSalary = Math.round(rdCappedHours * standardHourRate)`
   - `projectSalary = Math.round(projectHours * projectHourRate)`
   - `performanceBonus = Math.round(projectSalary * (kpiMultiplier - 1))`
   - `totalSalary = managementSalary + seniorityAllowance + rdSalary + projectSalary + performanceBonus`
2. **Nhân viên (`role === 'EMPLOYEE'`)**:
   - `managementSalary = Math.round(managementHours * standardHourRate)`
   - `seniorityAllowance = 0`
   - `rdSalary = Math.round(rdCappedHours * standardHourRate)`
   - `projectSalary = Math.round(projectHours * projectHourRate)`
   - `performanceBonus = Math.round(projectSalary * (kpiMultiplier - 1))`
   - `totalSalary = managementSalary + seniorityAllowance + rdSalary + projectSalary + performanceBonus`
3. **Các trường lưu trên `PayrollRecord`**:
   - Giờ công: `managementHours`, `projectHours`, `projectConvertedHours`, `rdHours`, `rdCappedHours`, `rdExceededHours`, `totalConvertedHours`
   - Tham số: `standardHourRate`, `projectHourRate`, `projectScaleFactor`, `seniorityLevel`, `seniorityFactor`, `kpiRank`, `kpiMultiplier`
   - Thành tiền: `managementSalary`, `seniorityAllowance`, `rdSalary`, `projectSalary`, `performanceBonus`, `totalSalary`, `monthlySalaryEstimate`, `formulaDescription`
   - Trạng thái: `status` (`PENDING` | `CONFIRMED` | `LOCKED`), `confirmedAt`, `confirmedBy`

#### Ví dụ số thật (cùng giờ công & đơn giá: `managementHours = 80`, `projectHours = 120`, `rdHours = 60`, `standardHourRate = 60.000`, `projectHourRate = 100.000`)
- **Nhân viên hạng A** (`kpiMultiplier = 1.1`):
  - `managementSalary = 80 * 60.000 = 4.800.000 đ` (P1)
  - `seniorityAllowance = 0 đ`, `rdSalary = 60 * 60.000 = 3.600.000 đ` (P2 = `3.600.000 đ`)
  - `projectSalary = 120 * 100.000 = 12.000.000 đ`
  - `performanceBonus = round(12.000.000 * (1.1 - 1)) = +1.200.000 đ`
  - `P3 = 12.000.000 + 1.200.000 = 13.200.000 đ`
  - `totalSalary = 4.800.000 + 3.600.000 + 13.200.000 = 21.600.000 đ`
- **Nhân viên hạng D** (`kpiMultiplier = 0.8`):
  - `managementSalary = 4.800.000 đ` (P1), `rdSalary = 3.600.000 đ` (P2)
  - `projectSalary = 12.000.000 đ`
  - `performanceBonus = round(12.000.000 * (0.8 - 1)) = -2.400.000 đ`
  - `P3 = 12.000.000 - 2.400.000 = 9.600.000 đ`
  - `totalSalary = 4.800.000 + 3.600.000 + 9.600.000 = 18.000.000 đ`

#### Ví dụ số thật trên DB local (kỳ `2026-11`, trạng thái `DRAFT`)
1. **MANAGER** (`Quản Lý Dự Án` - `manager@taskflow.vn`, `seniorityLevel = SENIOR`, `seniorityFactor = 0.4`, `projectScaleFactor = 1.2`):
   - `managementHours = 580`, `projectHours = 180`, `rdHours = 460` (`rdCappedHours = 460`)
   - `managementSalary = 580 * 100.000 * 1.2 = 69.600.000 đ`
   - `seniorityAllowance = 69.600.000 * 0.4 = 27.840.000 đ`
   - `rdSalary = 460 * 100.000 = 46.000.000 đ`
   - `projectSalary = 180 * 180.000 = 32.400.000 đ`
   - `totalSalary = 175.840.000 đ`
2. **EMPLOYEE** (`Du` - `user@taskflow.vn`, `status = CONFIRMED`):
   - `managementHours = 180`, `projectHours = 200`, `rdHours = 460` (`rdCappedHours = 460`)
   - `managementSalary = 180 * 100.000 = 18.000.000 đ`
   - `seniorityAllowance = 0 đ`
   - `rdSalary = 460 * 100.000 = 46.000.000 đ`
   - `projectSalary = 200 * 180.000 = 36.000.000 đ`
   - `totalSalary = 100.000.000 đ`
3. **ADMIN** (`Quản Trị Viênn` - `admin@taskflow.vn`):
   - `managementHours = 0`, `projectHours = 0`, `rdHours = 1234` (`rdCappedHours = 500`, `rdExceededHours = 734`)
   - `managementSalary = 0 đ`, `seniorityAllowance = 0 đ`, `projectSalary = 0 đ`
   - `rdSalary = 500 * 100.000 = 50.000.000 đ`
   - `totalSalary = 50.000.000 đ`

### (c) Mô phỏng What-if (`POST /api/kpi/payroll-what-if` + `PayrollWhatIfPanel.tsx`)
- Trước khi thống nhất: dùng `computePayroll3PWhatIf` với `DEFAULT_P3_KPI_RATES` (`S: 15%, A: 10%, B: 5%, C: 0%, D: -5%`) và đọc `SystemSetting` key `P3_KPI_RATES` để cộng/trừ thêm `p3Salary = p1Salary * p3Rate` — đây là tỷ lệ tự đặt không tồn tại trong mô hình (b).

---

## 3. Quy ước ánh xạ thống nhất về 3P (cho Phiếu lương, Excel, What-if)

Khi ánh xạ từ `PayrollRecord` / `EnterprisePayrollResult` sang cấu trúc 3P của phiếu lương và mô phỏng:
- **P1 (Lương vị trí / vận hành)**: `p1 = managementSalary`
- **P2 (Lương năng lực)**: `p2 = seniorityAllowance + rdSalary` (`p2_seniorityAllowance = seniorityAllowance`, `p2_rdSalary = rdSalary`, `p2_kpiBonus = 0` — không tái sử dụng `p2_kpiBonus`)
- **P3 (Thưởng dự án & kết quả - đã điều chỉnh theo hạng KPI)**: `p3 = projectSalary + performanceBonus`
- **Tổng thực nhận**: `totalNet = p1 + p2 + p3 = managementSalary + seniorityAllowance + rdSalary + projectSalary + performanceBonus = totalSalary`
