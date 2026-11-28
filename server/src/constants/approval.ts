export const APPROVAL_TYPES = ['LEAVE', 'OT', 'EXTEND_DEADLINE', 'RESOURCE'] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];

export const APPROVAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type ApprovalPriority = (typeof APPROVAL_PRIORITIES)[number];

export const APPROVAL_TYPE_LABELS: Record<ApprovalType, string> = {
  LEAVE: 'Nghỉ phép',
  OT: 'Làm thêm giờ (OT)',
  EXTEND_DEADLINE: 'Gia hạn công việc',
  RESOURCE: 'Cấp thiết bị / Tài nguyên',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy',
};
