# Thuật toán Cốt lõi & Ví dụ Số Thực tế

Tài liệu này trình bày các công thức toán học và thuật toán đang chạy trong mã nguồn `server/src/services/`.

---

## 1. Tính điểm KPI Nhân sự (`kpiEngine.ts`)

### Công thức
Với tập công việc được giao trong kỳ (`totalTasksCount > 0`):
- **Điểm hoàn thành (tối đa 40đ)**: `taskCompletionScore = round((completedTasksCount / totalTasksCount) * 40, 1)`
- **Điểm đúng hạn (tối đa 40đ)**: `onTimeScore = round((onTimeTasksCount / completedTasksCount) * 40, 1)` (nếu task không có `dueDate` được tính là đúng hạn).
- **Điểm thưởng (`bonusScore`, 0–20đ)**: Lấy từ đánh giá của Manager (`existingDetails.bonusScore`) hoặc tự động cộng theo mức độ ưu tiên của các task đúng hạn (`URGENT: +4`, `HIGH: +3`, khác: `+2`, cộng thêm `kpiBonusScore`), chặn trần `20`.
- **Tổng điểm**: `totalScore = clamp(round(taskCompletionScore + onTimeScore + bonusScore - penaltyScore, 1), 0, 100)`
- **Xếp hạng (`determineKpiRank`)**: `S >= 90`, `A >= 80`, `B >= 65`, `C >= 50`, `D < 50`.

### Phạm vi dữ liệu
Task thuộc dự án ẩn **“Công việc cá nhân & Lịch hẹn”** bị loại khỏi tập đầu vào trước khi tính số lượng, tỷ lệ hoàn thành, tỷ lệ đúng hạn và điểm KPI. Bộ lọc dùng chung `excludePersonalTaskWhere` ở truy vấn và `isPersonalProject` trong engine; công thức không thay đổi. Không có tính lại hàng loạt lúc khởi động; tính KPI, cập nhật bonus, AI review hoặc xác nhận lương là các thao tác chủ động sẽ tính lại dữ liệu task cho nhân sự/kỳ liên quan.

### Ví dụ số
Nhân viên A được giao `10` task, hoàn thành `9` task (`DONE`), trong đó `8` task đúng hạn, Manager thưởng `16` điểm, không có phạt (`0`):
- `taskCompletionScore = (9 / 10) * 40 = 36.0`
- `onTimeScore = (8 / 9) * 40 = 35.6`
- `bonusScore = 16.0`
- `totalScore = 36.0 + 35.6 + 16.0 = 87.6` → **Hạng A** (`A >= 80`).

---

## 2. Tính lương 3P & Mô phỏng What-if (`payrollEngine.ts` & `docs/payroll-model.md`)

### Định mức & Hệ số mặc định
- `STANDARD_HOUR_RATE = 100.000 đ/h`, `PROJECT_HOUR_RATE = 180.000 đ/h`, `PROJECT_SCALE_FACTOR = 1.2` (cho `ADMIN`/`MANAGER`).
- Trần giờ R&D: `RD_INNOVATION_MAX_HOURS = 500` giờ (`rdCappedHours = min(rdHours, 500)`).
- Hệ số thâm niên (`SENIORITY_FACTORS`, áp dụng cho cấp quản lý): `JUNIOR = 0.1`, `MIDDLE = 0.2`, `SENIOR = 0.4`, `TECH_LEAD_DIRECTOR = 0.6`.
- **Hệ số thưởng hiệu suất KPI (`KPI_PERFORMANCE_MULTIPLIERS`, cấu hình qua `SystemSetting`)**: `S = 1.2`, `A = 1.1`, `B = 1.0`, `C = 0.9`, `D = 0.8`.

### Công thức ánh xạ 3P
- **P1 (Vị trí / Vận hành)**: `managementSalary = round(managementHours * standardHourRate * (isManagerOrAdmin ? projectScaleFactor : 1))`
- **P2 (Năng lực)**: `seniorityAllowance + rdSalary`, trong đó:
  - `seniorityAllowance = isManagerOrAdmin ? round(managementSalary * seniorityFactor) : 0`
  - `rdSalary = round(rdCappedHours * standardHourRate)`
- **P3 (Dự án & Kết quả KPI)**: `projectSalary + performanceBonus`, trong đó:
  - `projectSalary = round(projectHours * projectHourRate)`
  - `performanceBonus = round(projectSalary * (kpiMultiplier - 1))`
- **Tổng thực nhận**: `totalSalary = P1 + P2 + P3`.

### Ví dụ số (theo `docs/payroll-model.md`)
Nhân viên (`EMPLOYEE`) có `managementHours = 80`, `projectHours = 120`, `rdHours = 60`, đơn giá `standardHourRate = 60.000`, `projectHourRate = 100.000`, đạt **KPI hạng A** (`kpiMultiplier = 1.1`):
- `P1 = 80 * 60.000 = 4.800.000 đ`
- `P2 = 0 + 60 * 60.000 = 3.600.000 đ`
- `projectSalary = 120 * 100.000 = 12.000.000 đ`
- `performanceBonus = round(12.000.000 * (1.1 - 1)) = +1.200.000 đ` → `P3 = 13.200.000 đ`
- **Tổng thực nhận**: `4.800.000 + 3.600.000 + 13.200.000 = 21.600.000 đ`.

*(Nếu dùng công cụ **What-if** giả định tụt xuống hạng D `kpiMultiplier = 0.8`, `performanceBonus = -2.400.000 đ`, tổng nhận còn `18.000.000 đ` — không ghi vào DB).*

---

## 3. Lập lịch CPM & Đường găng (`schedulingService.ts`)

Với đồ thị có hướng không chu trình (DAG) từ `TaskDependency` (`BLOCKS`, `BLOCKED_BY`; bỏ qua `RELATES_TO`):
- **Duyệt xuôi (Forward Pass)**:
  - `ES(v) = max_{u in Predecessors(v)} EF(u)` (nếu không có tiền đề thì `ES(v) = 0`)
  - `EF(v) = ES(v) + durationDays(v)`
- **Thời lượng dự án**: `projectDurationDays = max_v EF(v)`
- **Duyệt ngược (Backward Pass)**:
  - `LF(u) = min_{v in Successors(u)} LS(v)` (nếu không có kế tiếp thì `LF(u) = projectDurationDays`)
  - `LS(u) = LF(u) - durationDays(u)`
- **Thời gian dự trữ (Slack)** và **Đường găng**:
  - `slack(u) = LS(u) - ES(u)`
  - Task nằm trên đường găng khi `slack(u) === 0` (`isCritical = true`).
- **Quy tắc suy diễn ngày/thời lượng (`computeTaskDurationDays`)**:
  - Đủ `startDate` và `dueDate`: `durationDays = max(1, ceil((due - start) / 1 ngày))` (`inferred = false`).
  - Thiếu `startDate`, có `dueDate`: ưu tiên suy từ `createdAt` (`inferred = true`); nếu không có thì suy lùi từ `estimatedHours` (`ceil(estimatedHours / 8)` ngày) hoặc mặc định `1` ngày.
  - Có `startDate`, thiếu `dueDate`: `durationDays = hasEst ? max(1, ceil(estimatedHours / 8)) : 1` (`inferred = true`).
  - Thiếu cả `startDate` và `dueDate` nhưng có `estimatedHours > 0`: tính `durationDays = max(1, ceil(estimatedHours / 8))` và quy đổi ngày hiển thị theo `baselineStartDate + ES/EF`.
  - Thiếu cả ngày và `estimatedHours`: đánh dấu `unscheduled = true`, loại khỏi tính đường găng và ghi cảnh báo vào `warnings`.
- **Tổng hợp công việc cha–con (Parent Roll-up)**: Task cha (`isParent = true`) không tham gia DAG để tránh tính trùng, mà tổng hợp từ các task con hợp lệ: `ES = min(ES_con)`, `EF = max(EF_con)`, `LS = min(LS_con)`, `LF = max(LF_con)`, `durationDays = max(1, EF - ES)`, `isCritical = (có con critical) && slack === 0`.
- **Phát hiện chu trình (`hasCycle`, `cycleTaskIds`)**: Dùng thuật toán Kahn (Topological Sort); nếu `topoOrder.length < scheduledLeafIds.size` thì `hasCycle = true`, thu thập các task còn bậc vào `> 0` vào `cycleTaskIds` và phát cảnh báo.
- **Hiển thị Milestone**: Các task có `milestoneId` liên kết với thực thể `Milestone` để hiển thị mốc kim cương trên timeline Gantt.

### Ví dụ số
Task A (3 ngày) → Task B (4 ngày) → Task D (2 ngày); nhánh song song Task A (3 ngày) → Task C (2 ngày) → Task D (2 ngày):
- Nhánh A–B–D: `EF(D) = 3 + 4 + 2 = 9` ngày (`slack = 0` → **Đường găng**).
- Nhánh C: `ES(C) = 3`, `EF(C) = 5`, `LF(C) = LS(D) = 7`, `LS(C) = 5` → `slack(C) = 2` ngày.

---

## 4. Điểm Rủi ro Trễ hạn (`riskScoreService.ts`)

Hàm `computeTaskRisk` chấm điểm từ `0` đến `100` (task `DONE` trả về `0` điểm) dựa trên 5 yếu tố:
1. **Chênh lệch tiến độ (`progress_gap`, tối đa 35đ)**: So sánh tỷ lệ thời gian đã trôi `timeRatio` với tỷ lệ công việc `workRatio` (giờ làm hoặc checklist). Nếu `gap = timeRatio - workRatio > 0.1` thì cộng `min(35, round(gap * 40))`.
2. **Áp lực giờ còn lại (`remaining_capacity`, tối đa 25đ)**: Nếu quá hạn mà còn giờ → `+25`; nếu chưa quá hạn và `remainingHours > daysLeft * 6` thì cộng `clamp(round((overloadRatio - 1) * 16 + 6), 5, 25)`.
3. **Quá tải người phụ trách (`assignee_load`, tối đa 15đ)**: `openCount > 2` (tối đa 8đ) + `openHours > 24` (tối đa 7đ).
4. **Lịch sử xin gia hạn (`extend_deadline`, tối đa 10đ)**: `min(10, extendDeadlineCount * 5)`.
5. **Phụ thuộc & Đường găng (`dependency_critical`, tối đa 10đ)**: `+6` nếu có task tiền đề chưa xong, `+4` nếu nằm trên đường găng CPM.

**Phân ngưỡng**: `LOW (< 30)`, `MEDIUM (30–54)`, `HIGH (55–74)`, `CRITICAL (>= 75)`.

### Ví dụ số
Task đã trôi `80%` thời gian nhưng mới làm `20%` giờ (`gap = 0.6` → `24đ`), còn `24h` trong `2` ngày (`capacity = 12h`, `overloadRatio = 2.0` → `22đ`), người làm giữ `4` task mở (`4đ`), từng xin gia hạn `1` lần (`5đ`), nằm trên đường găng (`4đ`):
- Tổng điểm = `24 + 22 + 4 + 5 + 4 = 59` điểm → Mức **HIGH** (cảnh báo nguy cơ trễ).

---

## 5. Earned Value Management — EVM (`evmService.ts`)

Đơn giá mặc định `hourlyRate = 100.000 đ/h` (cấu hình qua `SystemSetting` `EVM_HOURLY_RATE`):
- **BAC** (Budget at Completion): `totalEstimatedHours * hourlyRate`
- **PV** (Planned Value): `BAC * plannedPercent` (tỷ lệ phần trăm kế hoạch đã trôi theo lịch dự án)
- **EV** (Earned Value): `completedEstimatedHours * hourlyRate` (tổng giờ ước lượng của các task `DONE`)
- **AC** (Actual Cost): `totalActualHours * hourlyRate` (ưu tiên `task.actualHours`, fallback sang `WorkLog`)
- **SPI** (Schedule Performance Index): `EV / PV` (`>= 1` là đúng/vượt tiến độ)
- **CPI** (Cost Performance Index): `EV / AC` (`>= 1` là trong ngân sách)
- **EAC** (Estimate at Completion): `BAC / CPI`
- **VAC** (Variance at Completion): `BAC - EAC`

### Ví dụ số
Dự án tổng ước lượng `500h` (`BAC = 50.000.000 đ`), kế hoạch đến hiện tại đạt `60%` (`PV = 30.000.000 đ`), thực tế hoàn thành `250h` task `DONE` (`EV = 25.000.000 đ`), đã log `280h` (`AC = 28.000.000 đ`):
- `SPI = 25 / 30 = 0.83` (chậm tiến độ)
- `CPI = 25 / 28 = 0.89` (vượt chi phí giờ công)
- `EAC = 50.000.000 / 0.89 = 56.179.775 đ`
- `VAC = 50.000.000 - 56.179.775 = -6.179.775 đ` (dự kiến thâm hụt ~6,18 triệu đ).

---

## 6. Biểu đồ Burndown & Dự báo Hoàn thành (`evmService.ts`)

Hàm `computeBurndown` tính chuỗi dữ liệu theo từng ngày từ `startDate` đến `max(endDate, latestDoneDate)` trên tập task lá (`!isParent`):
- **Tổng khối lượng chuẩn (`totalHoursBasis`)**: Tổng `estimatedHours` của các task lá; nếu chưa có `estimatedHours`, hệ thống fallback sang `actualHours` và bật cờ `insufficientData = true`.
- **Đường lý tưởng (`idealRemaining`)**: Tại ngày thứ `i` (`0 <= i <= totalPlanDays`), `idealRemaining = round2(totalHoursBasis * (1 - i / totalPlanDays))` (bằng `0` nếu vượt quá ngày kế hoạch).
- **Đường thực tế (`actualRemaining`)**: Với mỗi ngày `dayMs <= todayMs`, `actualRemaining = round2(max(0, totalHoursBasis - sum(hours của các task DONE có completedAt/updatedAt <= dayMs)))`.
- **Tốc độ đốt giờ 7 ngày (`burnRate7Days`)**: `burnRate7Days = round2(max(0, remaining7DaysAgo - remainingToday) / 7)`.
- **Dự báo ngày hoàn thành (`predictedEndDate`) & Đường dự báo (`predictedRemaining`)**:
  - Nếu `remainingToday <= 0`, trả về `actualCompletedDate`.
  - Nếu `remainingToday > 0` và `burnRate7Days > 0`: `daysNeeded = ceil(remainingToday / burnRate7Days)` (giới hạn tối đa `730` ngày) để tính `predictedEndDate`, và với các ngày tương lai `predictedRemaining = round2(max(0, remainingToday - burnRate7Days * daysAhead))`.
- **Cảnh báo thiếu dữ liệu (`insufficientData`, `reasons`, `nullReasons`)**: Khi dự án thiếu ngày bắt đầu/kết thúc, thiếu `estimatedHours`, hoặc ở EVM khi `PV = 0` / `AC = 0` khiến `SPI`, `CPI`, `EAC`, `VAC` mang giá trị `null`, hệ thống trả về `insufficientData = true`, danh sách `reasons` (Burndown) và `nullReasons` (EVM) giải thích rõ nguyên nhân thay vì ép về `0`.

---

## 7. Báo cáo Dự án Tự động (`projectReportService.ts`)

Hàm thuần `buildProjectReportData(input)` tổng hợp dữ liệu dự án theo kỳ (`period: 'week' | 'month'`, 7 ngày hoặc 30 ngày gần nhất tính đến `referenceDate`) từ các hàm thuần có sẵn mà không truy vấn DB hay gọi AI:
- **Tiến độ (`progress`)**: Tính trên tập task lá (`!isParent`), gồm `totalTasks`, `completedInPeriod`, `completedTotal`, `inProgress` (`IN_PROGRESS` + `REVIEW`), `todo`, `overdue` (chưa `DONE` và `dueDate < referenceDate`), và `completionRate` (%).
- **Top 5 Rủi ro (`topRisks`)**: Gọi `computeTaskRisk` trên các task chưa `DONE`, sắp xếp giảm dần theo `score`, lấy tối đa 5 task.
- **EVM & Burndown (`evm`, `burndown`)**: Gọi trực tiếp `computeEvm` và `computeBurndown`, giữ nguyên `dataQualityWarnings` và trạng thái thiếu dữ liệu (`null` thay vì bịa số).
- **Tải từng thành viên (`memberWorkloads`)**: Tổng hợp giờ `WorkLog` trong kỳ (`hoursLoggedInPeriod`), số task mở (`openTasksCount`), giờ ước lượng còn lại (`remainingHours`), gắn cờ quá tải (`isOverloaded`) khi `openTasksCount >= 5` hoặc `remainingHours > 40` hoặc `hoursLoggedInPeriod > ngưỡng kỳ` (`45h/tuần`, `180h/tháng`).
- **Hạng mục cần xử lý**: Danh sách đơn phê duyệt đang chờ (`pendingApprovals`) và các task đến hạn trong 7 ngày tới (`upcomingDeadlines`).
- **Diễn giải (`narrative`)**: Controller gọi Gemini qua `generateContentWithFallback` (cache theo hash dữ liệu `computeReportDataHash`, ràng buộc chỉ dùng số liệu JSON cung cấp); nếu Gemini lỗi/429/tắt thì rơi về hàm thuần `buildFallbackNarrative(data)` sinh đủ 5 mục (*Tóm tắt điều hành, Tiến độ, Rủi ro, Nhân sự và tải công việc, Việc cần xử lý kỳ tới*).

---

## 8. Gợi ý Người phụ trách khi Giao Task (`assigneeSuggestionService.ts`)

Hàm thuần `suggestAssignees(task, candidates, options)` lọc thành viên dự án đang hoạt động (`isActive = true`) có vai trò `MEMBER` hoặc `PROJECT_MANAGER` (loại `VIEWER`), loại bỏ ứng viên có đơn nghỉ phép `LEAVE` đã `APPROVED` trùng toàn bộ khoảng `[hôm nay, dueDate]`, sau đó chấm điểm `0–100` theo 4 thành phần giải thích được:

1. **Tải hiện tại (`workload`, tối đa 35 điểm)**:
   - Công suất tuần chuẩn `W` đọc từ `SystemSetting` (`WEEKLY_CAPACITY` / `DEFAULT_SPRINT_CAPACITY`, mặc định `40h`).
   - `hoursPoints = round(25 × (1 - min(1, remainingHoursNext7Days / W)))`
   - `countPoints = round(10 × (1 - min(1, openTasksCount / 8)))`
   - Nếu `remainingHoursNext7Days > W` → gắn cảnh báo vượt công suất tuần.
2. **Đúng hạn lịch sử (`on_time_history`, tối đa 30 điểm)**:
   - Tổng hợp từ tối đa 3 kỳ `KpiLog` gần nhất: `rate = totalOnTime / totalCompleted`, `points = round(rate × 30)`.
   - Nếu chưa có dữ liệu (`totalCompleted = 0`): gán điểm trung tính **15** và cảnh báo `"Ứng viên chưa có lịch sử KPI 3 kỳ gần nhất."`.
3. **Kinh nghiệm cùng loại việc (`category_experience`, tối đa 20 điểm)**:
   - `baseExp = min(14, doneSameCategoryCount × 3)`
   - `projBonus = min(6, doneSameCategoryInProjectCount × 2)`
   - `points = min(20, baseExp + projBonus)`.
4. **Khả dụng (`availability`, tối đa 15 điểm)**:
   - Không trùng đơn `LEAVE` đã duyệt: **15 điểm**.
   - Trùng toàn bộ `[hôm nay, dueDate]`: **loại khỏi danh sách**.
   - Trùng một phần: trừ `clamp(round(overlapRatio × 15), 5, 14)` điểm và gắn cảnh báo.

**Ví dụ số cụ thể**:
Xét task `CORE_PROJECT`, `dueDate` sau 5 ngày, công suất tuần `W = 40h`, ứng viên **An** (`MEMBER`, `isActive = true`):
- Đang mở `2` task, còn `10h` trong 7 ngày tới → `hoursPoints = round(25 × (1 - 10/40)) = 19`, `countPoints = round(10 × (1 - 2/8)) = 8` → **27/35** điểm.
- `KpiLog` 3 kỳ gần nhất: đúng hạn `18/20` task (`90%`) → `round(0.9 × 30)` = **27/30** điểm.
- Đã hoàn thành `3` task `CORE_PROJECT`, trong đó `2` task thuộc dự án hiện tại → `min(14, 3×3) + min(6, 2×2) = 9 + 4` = **13/20** điểm.
- Không có đơn nghỉ phép trùng → **15/15** điểm.
- **Tổng điểm**: `27 + 27 + 13 + 15 = 82/100`.
