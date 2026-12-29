import { z } from 'zod';
import { APPROVAL_PRIORITIES, APPROVAL_TYPES } from '../constants/approval';

const optionalDateString = z
  .union([z.string(), z.date(), z.null(), z.undefined()])
  .refine(
    (val) => {
      if (val === null || val === undefined || val === '') return true;
      const d = val instanceof Date ? val : new Date(val);
      return !Number.isNaN(d.getTime());
    },
    { message: 'Định dạng ngày giờ không hợp lệ.' }
  )
  .optional();

const optionalTaskHours = z.preprocess(
  (value) => (value === null || value === '' ? null : value),
  z.coerce
    .number()
    .min(0, 'Số giờ không được âm.')
    .max(10000, 'Số giờ quá lớn.')
    .nullable()
).optional();

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'] as const;

const optionalTaskPosition = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed ? Number(trimmed) : Number.NaN;
  },
  z
    .number({ message: 'Vị trí công việc phải là số nguyên không âm.' })
    .min(0, 'Vị trí công việc phải là số nguyên không âm.')
    .refine(Number.isInteger, 'Vị trí công việc phải là số nguyên không âm.')
).optional();

export const loginSchema = z.object({
  email: z
    .string('Vui lòng nhập email.')
    .trim()
    .min(1, 'Vui lòng nhập email.')
    .email('Email không đúng định dạng.'),
  password: z
    .string('Vui lòng nhập mật khẩu.')
    .min(1, 'Vui lòng nhập mật khẩu.'),
});

export const registerSchema = z.object({
  name: z
    .string('Vui lòng nhập họ tên.')
    .trim()
    .min(1, 'Vui lòng nhập họ tên.')
    .max(100, 'Họ tên không được vượt quá 100 ký tự.'),
  email: z
    .string('Vui lòng nhập email.')
    .trim()
    .min(1, 'Vui lòng nhập email.')
    .email('Email không đúng định dạng.'),
  password: z
    .string('Vui lòng nhập mật khẩu.')
    .min(6, 'Mật khẩu phải chứa ít nhất 6 ký tự.')
    .max(128, 'Mật khẩu không được vượt quá 128 ký tự.'),
});

export const changePasswordSchema = z.object({
  oldPassword: z.string().optional(),
  newPassword: z
    .string('Vui lòng nhập mật khẩu mới.')
    .min(6, 'Mật khẩu mới phải có tối thiểu 6 ký tự.')
    .max(128, 'Mật khẩu mới không được vượt quá 128 ký tự.'),
});

export const createTaskSchema = z
  .object({
    title: z
      .string('Tiêu đề công việc là bắt buộc.')
      .trim()
      .min(1, 'Tiêu đề công việc không được để trống.')
      .max(255, 'Tiêu đề công việc tối đa 255 ký tự.'),
    description: z.string().max(5000, 'Mô tả công việc tối đa 5000 ký tự.').optional().nullable(),
    projectId: z.string().min(1, 'Mã dự án không hợp lệ.').optional(),
    status: z.enum(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    category: z.enum(['CORE_PROJECT', 'RD', 'OPERATIONS']).optional(),
    startDate: optionalDateString,
    dueDate: optionalDateString,
    estimatedHours: z.coerce
      .number()
      .min(0, 'Giờ ước tính không được âm.')
      .max(10000, 'Giờ ước tính quá lớn.')
      .optional()
      .nullable(),
  })
  .passthrough()
  .refine(
    (data) => {
      if (data.startDate && data.dueDate) {
        const s = new Date(data.startDate);
        const e = new Date(data.dueDate);
        if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
          return s.getTime() <= e.getTime();
        }
      }
      return true;
    },
    { message: 'Ngày bắt đầu phải nhỏ hơn hoặc bằng hạn chót.', path: ['startDate'] }
  );

export const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Tiêu đề công việc không được để trống.')
      .max(255, 'Tiêu đề công việc tối đa 255 ký tự.')
      .optional(),
    description: z.string().max(5000, 'Mô tả công việc tối đa 5000 ký tự.').optional().nullable(),
    status: z.enum(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    category: z.enum(['CORE_PROJECT', 'RD', 'OPERATIONS']).optional(),
    startDate: optionalDateString,
    dueDate: optionalDateString,
    estimatedHours: optionalTaskHours,
    actualHours: optionalTaskHours,
  })
  .passthrough()
  .refine(
    (data) => {
      if (data.startDate && data.dueDate) {
        const s = new Date(data.startDate);
        const e = new Date(data.dueDate);
        if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
          return s.getTime() <= e.getTime();
        }
      }
      return true;
    },
    { message: 'Ngày bắt đầu phải nhỏ hơn hoặc bằng hạn chót.', path: ['startDate'] }
  );

export const updateTaskStatusSchema = z
  .object({
    status: z.enum(TASK_STATUSES, {
      message: 'Trạng thái công việc không hợp lệ. Chỉ hỗ trợ TODO, IN_PROGRESS, REVIEW, DONE.',
    }),
    position: optionalTaskPosition,
    rejectReason: z.string().nullable().optional(),
  })
  .passthrough();

export const logWorkSchema = z
  .object({
    hours: z.coerce
      .number('Vui lòng nhập số giờ làm việc.')
      .positive('Số giờ làm việc phải lớn hơn 0.')
      .max(24, 'Số giờ ghi nhận mỗi lần không được vượt quá 24 giờ.'),
    description: z.string().max(1000, 'Mô tả công việc tối đa 1000 ký tự.').optional().nullable(),
    loggedDate: optionalDateString,
  })
  .passthrough();

export const createApprovalSchema = z
  .object({
    title: z
      .string('Vui lòng nhập tiêu đề đơn phê duyệt.')
      .trim()
      .min(1, 'Tiêu đề đơn phê duyệt không được để trống.')
      .max(200, 'Tiêu đề tối đa 200 ký tự.'),
    type: z.enum(APPROVAL_TYPES, {
      message: 'Loại đơn phê duyệt không hợp lệ.',
    }),
    description: z
      .string('Vui lòng nhập lý do / mô tả chi tiết.')
      .trim()
      .min(1, 'Mô tả chi tiết không được để trống.')
      .max(3000, 'Mô tả tối đa 3000 ký tự.'),
    priority: z.enum(APPROVAL_PRIORITIES).optional().default('MEDIUM'),
    taskId: z.string().optional().nullable(),
    startDate: optionalDateString,
    endDate: optionalDateString,
  })
  .passthrough();

export const createProjectSchema = z
  .object({
    name: z
      .string('Vui lòng nhập tên dự án.')
      .trim()
      .min(1, 'Tên dự án không được để trống.')
      .max(200, 'Tên dự án tối đa 200 ký tự.'),
    description: z.string().max(3000, 'Mô tả dự án tối đa 3000 ký tự.').optional().nullable(),
    status: z.enum(['PLANNING', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED']).optional(),
    startDate: optionalDateString,
    endDate: optionalDateString,
    departmentId: z.string().optional().nullable(),
    memberIds: z.array(z.string()).optional(),
  })
  .passthrough();

export const payrollPeriodSchema = z
  .object({
    period: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Kỳ lương phải có định dạng YYYY-MM (vd: 2026-11).')
      .optional(),
    confirmedBy: z.string().max(150).optional(),
  })
  .passthrough();

export const recalculateLockedPayrollSchema = z.object({
  period: z
    .string('Vui lòng chọn kỳ lương.')
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Kỳ lương phải có định dạng YYYY-MM (vd: 2026-11).'),
  reason: z
    .string('Vui lòng nhập lý do tính lại.')
    .trim()
    .min(10, 'Lý do điều chỉnh phải có ít nhất 10 ký tự.')
    .max(1000, 'Lý do điều chỉnh không được vượt quá 1000 ký tự.'),
  departmentId: z.string().trim().min(1).optional(),
});

export const aiChatSchema = z
  .object({
    message: z.string().trim().max(2000, 'Tin nhắn AI tối đa 2000 ký tự.').optional(),
    query: z.string().trim().max(2000, 'Câu hỏi AI tối đa 2000 ký tự.').optional(),
    history: z.array(z.any()).optional(),
  })
  .passthrough()
  .refine(
    (data) => Boolean((data.message && data.message.length > 0) || (data.query && data.query.length > 0)),
    { message: 'Vui lòng nhập nội dung câu hỏi cho trợ lý AI.', path: ['message'] }
  );

export const aiVoiceSchema = z
  .object({
    transcript: z.string().trim().max(2000, 'Nội dung giọng nói tối đa 2000 ký tự.').optional(),
    text: z.string().trim().max(2000, 'Nội dung lệnh tối đa 2000 ký tự.').optional(),
    currentDate: z.string().optional(),
    tasks: z.array(z.any()).optional(),
  })
  .passthrough()
  .refine(
    (data) => Boolean((data.transcript && data.transcript.length > 0) || (data.text && data.text.length > 0)),
    { message: 'Vui lòng cung cấp nội dung giọng nói hoặc văn bản lệnh.', path: ['transcript'] }
  );

export const payrollWhatIfSchema = z
  .object({
    userId: z.string().trim().min(1).optional(),
    kpiScore: z.coerce.number().min(0, 'Điểm KPI tối thiểu 0.').max(100, 'Điểm KPI tối đa 100.').optional(),
    kpiRank: z.enum(['S', 'A', 'B', 'C', 'D']).optional(),
    managementHours: z.coerce.number().min(0).max(10000).optional(),
    projectHours: z.coerce.number().min(0).max(10000).optional(),
    rdHours: z.coerce.number().min(0).max(10000).optional(),
    standardHourRate: z.coerce.number().min(0).optional(),
    projectHourRate: z.coerce.number().min(0).optional(),
    projectScaleFactor: z.coerce.number().min(0.1).max(5).optional(),
    seniorityLevel: z.string().trim().optional(),
  })
  .passthrough();

export const aiProjectReportSchema = z.object({
  projectId: z
    .string('Mã dự án là bắt buộc.')
    .trim()
    .min(1, 'Vui lòng cung cấp mã dự án hợp lệ.'),
  period: z
    .enum(['week', 'month'], {
      message: "Kỳ báo cáo chỉ nhận giá trị 'week' hoặc 'month'.",
    })
    .default('week'),
});

export const projectReportQuerySchema = z.object({
  period: z
    .enum(['week', 'month'], {
      message: "Kỳ báo cáo chỉ nhận giá trị 'week' hoặc 'month'.",
    })
    .optional()
    .default('week'),
});

export const assigneeSuggestionsQuerySchema = z.object({
  projectId: z
    .string('Vui lòng cung cấp mã dự án.')
    .trim()
    .min(1, 'Vui lòng cung cấp mã dự án.'),
  category: z.enum(['CORE_PROJECT', 'RD', 'OPERATIONS']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  dueDate: optionalDateString,
  estimatedHours: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : val),
    z.coerce
      .number()
      .min(0, 'Giờ ước lượng không được âm.')
      .max(10000, 'Giờ ước lượng quá lớn.')
      .optional()
  ),
  topN: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : val),
    z.coerce.number().int().min(1).max(20).optional()
  ),
});

const optionalQueryString = (maxLen = 120) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(maxLen, `Tham số tìm kiếm tối đa ${maxLen} ký tự.`).optional()
  );

const optionalIsoOrDateParam = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z
    .string()
    .trim()
    .refine(
      (val) => !Number.isNaN(new Date(val).getTime()),
      { message: 'Định dạng ngày lọc không hợp lệ.' }
    )
    .optional()
);

const auditFilterBaseSchema = z.object({
  q: optionalQueryString(200),
  userId: optionalQueryString(100),
  action: optionalQueryString(100),
  entityType: optionalQueryString(100),
  from: optionalIsoOrDateParam,
  to: optionalIsoOrDateParam,
});

export const auditLogQuerySchema = auditFilterBaseSchema
  .extend({
    page: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? 1 : val),
      z.coerce
        .number('Số trang phải là số hợp lệ.')
        .int('Số trang phải là số nguyên.')
        .min(1, 'Số trang phải từ 1 trở lên.')
    ),
    pageSize: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? 20 : val),
      z.coerce
        .number('Kích thước trang phải là số hợp lệ.')
        .int('Kích thước trang phải là số nguyên.')
        .min(1, 'Kích thước trang tối thiểu là 1.')
        .max(100, 'Kích thước trang tối đa là 100.')
    ),
  })
  .refine(
    (data) => {
      if (!data.from || !data.to) return true;
      return new Date(data.from).getTime() <= new Date(data.to).getTime();
    },
    { message: 'Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to).', path: ['from'] }
  );

export const auditLogExportQuerySchema = auditFilterBaseSchema.refine(
  (data) => {
    if (!data.from || !data.to) return true;
    return new Date(data.from).getTime() <= new Date(data.to).getTime();
  },
  { message: 'Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to).', path: ['from'] }
);
