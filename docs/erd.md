# Sơ đồ Thực thể Liên kết (ERD — TaskFlow AI)

Sơ đồ dưới đây được tổng hợp trực tiếp từ `server/prisma/schema.prisma` (22 model trên MySQL 8.0).

```mermaid
erDiagram
    Department ||--o{ User : "có nhân sự"
    User ||--o{ RefreshToken : "sở hữu"
    User ||--o{ OneTimeCode : "nhận OTP"
    User ||--o{ Notification : "nhận thông báo"
    User ||--o{ ProjectMember : "tham gia"
    Project ||--o{ ProjectMember : "có thành viên"
    Project ||--o{ Milestone : "có mốc"
    Project ||--o{ Task : "chứa công việc"
    Milestone ||--o{ Task : "gom nhóm"

    User ||--o{ Task : "assignee / creator / reviewer"
    Task ||--o{ Task : "parent - subtask"
    Task ||--o{ TaskDependency : "taskId / dependsOnTaskId"
    Task ||--o{ TaskChecklist : "có tiêu chí DoD"
    Task ||--o{ TaskAttachment : "có tệp đính kèm"
    Task ||--o{ SubTask : "có việc con"
    Task ||--o{ Comment : "có bình luận"
    Task ||--o{ WorkLog : "ghi nhận giờ"
    Task ||--o{ ActivityLog : "nhật ký thay đổi"
    Task ||--o{ ApprovalRequest : "xin gia hạn"
    Task ||--o{ ReminderLog : "lịch sử nhắc hạn"

    User ||--o{ WorkLog : "thực hiện"
    User ||--o{ ApprovalRequest : "gửi / duyệt"
    User ||--o{ KpiLog : "được chấm KPI"
    User ||--o{ PayrollRecord : "nhận lương 3P"
    PayrollPeriod ||--o{ PayrollRecord : "thuộc kỳ lương"
```

## Phân nhóm 22 Model trong `schema.prisma`

1. **Tổ chức & Xác thực**: `Department`, `User`, `RefreshToken`, `OneTimeCode`, `SystemSetting`.
2. **Dự án & Công việc**: `Project`, `ProjectMember`, `Milestone`, `Task`, `TaskDependency`, `TaskChecklist`, `TaskAttachment`, `SubTask`, `Comment`, `WorkLog`.
3. **Phê duyệt, Giám sát & Nhắc hạn**: `ApprovalRequest`, `ActivityLog`, `Notification`, `ReminderLog`.
4. **Hiệu suất & Lương 3P**: `KpiLog`, `PayrollPeriod`, `PayrollRecord`.
