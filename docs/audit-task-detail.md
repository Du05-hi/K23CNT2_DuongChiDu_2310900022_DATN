# Ma trận quyền và nội dung chi tiết công việc

Quyền trong `TaskDetailsModal` được tính từ task đầy đủ do `GET /tasks/:id` trả về và cùng dùng cho Lịch, Dự án, Kanban, Việc của tôi, Trợ lý AI và Dashboard.

## Quy ước

- Dự án cá nhân chỉ truy cập được bởi người tạo task (`createdById`); người khác nhận `404`, kể cả ADMIN.
- `canManage`: ADMIN; hoặc MANAGER là người tạo dự án / cùng phòng ban. MANAGER khác phòng chỉ quản lý được dự án nếu chính họ tạo dự án.
- EMPLOYEE được giao có thể xem task trong phạm vi truy cập, sửa việc con và đổi trạng thái; không có quyền gán người, sửa cấu hình quản trị hay nghiệm thu (trừ khi là reviewer được chỉ định).
- Tab Phụ thuộc hiện khi có liên kết hoặc người dùng có quyền gán. Tab Nâng cao chỉ hiện với `canManage`.
- Khung nghiệm thu chỉ hiện cho reviewer được chỉ định hoặc người quản lý dự án, khi task ở REVIEW hoặc có lý do từ chối. Nút nghiệm thu chỉ bật ở REVIEW.

## Ma trận mặc định

| Vai trò / quan hệ | Việc dự án | Việc cá nhân của mình | Việc cá nhân người khác |
|---|---|---|---|
| ADMIN | Tổng quan, Việc cần làm, Trao đổi, Phụ thuộc, Nâng cao; có thể quản lý, gán việc và đổi trạng thái. Nghiệm thu khi REVIEW. | Chỉ giao diện đơn giản; chủ sở hữu được đánh dấu hoàn thành / mở lại và trao đổi. | Không truy cập (404); không có nút. |
| MANAGER cùng phòng | Như ADMIN về tab quản trị dự án; có thể gán việc và nghiệm thu khi REVIEW. | Chỉ giao diện đơn giản; nếu là chủ task thì có thể hoàn thành / mở lại. | Không truy cập (404); không có nút. |
| MANAGER khác phòng | Tổng quan, Việc cần làm, Trao đổi; Phụ thuộc chỉ khi có liên kết; không có Nâng cao, nút gán hay nghiệm thu. Có thể đổi trạng thái nếu được giao / là reviewer. | Chỉ giao diện đơn giản nếu là chủ sở hữu. | Không truy cập (404); không có nút. |
| EMPLOYEE được giao | Tổng quan, Việc cần làm, Trao đổi; được sửa việc con và đổi trạng thái. Phụ thuộc chỉ khi đã có liên kết; không có Nâng cao / gán việc. Nghiệm thu chỉ khi là reviewer chỉ định. | Chỉ giao diện đơn giản; chỉ có nút trạng thái nếu chính họ tạo task. | Không truy cập (404); không có nút. |
| EMPLOYEE không liên quan | Không truy cập nếu ngoài phạm vi dự án (403); không có nút. | Chỉ thấy việc cá nhân do chính họ tạo. | Không truy cập (404); không có nút. |

Các ô ở trên giả định MANAGER cùng phòng có quyền xem dự án theo phòng ban, MANAGER khác phòng không phải người tạo/thành viên/người được giao, và EMPLOYEE không liên quan không thuộc phạm vi truy cập. Quyền xem dự án vẫn tuân theo `canAccessProject`; quyền quản lý và thao tác trong modal tuân theo `canManageProject` cùng `useTaskPermissions`.

## Kiểm tra nhất quán theo trang

Các trang không truyền cờ quyền riêng vào modal. Vì vậy cùng một task và cùng một user phải có cùng tab, khối nghiệm thu, quyền cập nhật trạng thái và quyền lưu khi mở từ Lịch hoặc Dự án (cũng như Kanban, Việc của tôi, Trợ lý AI và Dashboard). Riêng task cá nhân luôn dùng bố cục rút gọn, không hiển thị QA, DoD, WBS, phụ thuộc hay cấu hình dự án.
