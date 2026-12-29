import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { validate } from '../src/middlewares/validate';
import {
  aiChatSchema,
  aiProjectReportSchema,
  aiVoiceSchema,
  assigneeSuggestionsQuerySchema,
  auditLogQuerySchema,
  auditLogExportQuerySchema,
  changePasswordSchema,
  createApprovalSchema,
  createProjectSchema,
  createTaskSchema,
  loginSchema,
  logWorkSchema,
  payrollPeriodSchema,
  payrollWhatIfSchema,
  projectReportQuerySchema,
  registerSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
} from '../src/validators/schemas';

const everySchemaCase = [
  { name: 'login', schema: loginSchema, source: 'body', valid: { email: 'qa@example.test', password: 'password' }, invalid: { email: 'bad', password: '' } },
  { name: 'register', schema: registerSchema, source: 'body', valid: { name: 'QA', email: 'qa@example.test', password: 'password' }, invalid: { name: ' ', email: 'bad', password: 'x' } },
  { name: 'change-password', schema: changePasswordSchema, source: 'body', valid: { newPassword: 'new-password' }, invalid: { newPassword: '' } },
  { name: 'create-task', schema: createTaskSchema, source: 'body', valid: { title: 'Task' }, invalid: { title: ' ' } },
  { name: 'update-task', schema: updateTaskSchema, source: 'body', valid: { title: 'Task' }, invalid: { title: ' ' } },
  { name: 'task-status', schema: updateTaskStatusSchema, source: 'body', valid: { status: 'TODO' }, invalid: { status: 'INVALID' } },
  { name: 'work-log', schema: logWorkSchema, source: 'body', valid: { hours: 1 }, invalid: { hours: -1 } },
  { name: 'approval', schema: createApprovalSchema, source: 'body', valid: { title: 'Approval', type: 'LEAVE', description: 'Reason' }, invalid: { title: '', type: 'UNKNOWN', description: '' } },
  { name: 'project', schema: createProjectSchema, source: 'body', valid: { name: 'Project' }, invalid: { name: ' ' } },
  { name: 'payroll-period', schema: payrollPeriodSchema, source: 'body', valid: { period: '2026-12' }, invalid: { period: '2026-13' } },
  { name: 'ai-chat', schema: aiChatSchema, source: 'body', valid: { message: 'Hello' }, invalid: { message: '' } },
  { name: 'ai-voice', schema: aiVoiceSchema, source: 'body', valid: { transcript: 'Hello' }, invalid: { transcript: '' } },
  { name: 'payroll-what-if', schema: payrollWhatIfSchema, source: 'body', valid: { kpiScore: 50 }, invalid: { kpiScore: -1 } },
  { name: 'ai-project-report', schema: aiProjectReportSchema, source: 'body', valid: { projectId: 'project-id', period: 'week' }, invalid: { projectId: '' } },
  { name: 'project-report-query', schema: projectReportQuerySchema, source: 'query', valid: { period: 'week' }, invalid: { period: 'year' } },
  { name: 'assignee-suggestions', schema: assigneeSuggestionsQuerySchema, source: 'query', valid: { projectId: 'project-id' }, invalid: { projectId: '' } },
  { name: 'audit-query', schema: auditLogQuerySchema, source: 'query', valid: {}, invalid: { from: '2026-12-20', to: '2026-12-19' } },
  { name: 'audit-export-query', schema: auditLogExportQuerySchema, source: 'query', valid: {}, invalid: { from: '2026-12-20', to: '2026-12-19' } },
] as const;

function createValidationApp() {
  const app = express();
  app.use(express.json());
  app.post('/tasks', validate({ body: createTaskSchema }), (req, res) => res.status(200).json(req.body));
  app.put('/tasks/:id', validate({ body: updateTaskSchema }), (req, res) => res.status(200).json(req.body));
  app.post('/approvals', validate({ body: createApprovalSchema }), (req, res) => res.status(200).json(req.body));
  app.post('/worklogs', validate({ body: logWorkSchema }), (_req, res) => res.sendStatus(204));
  app.get('/audit', validate({ query: auditLogQuerySchema }), (_req, res) => res.sendStatus(204));
  for (const testCase of everySchemaCase) {
    const schema = testCase.schema;
    const middleware = testCase.source === 'body' ? validate({ body: schema }) : validate({ query: schema });
    const handler = (_req: express.Request, res: express.Response) => res.sendStatus(204);
    if (testCase.source === 'body') app.post(`/schemas/${testCase.name}`, middleware, handler);
    else app.get(`/schemas/${testCase.name}`, middleware, handler);
  }
  return app;
}

const app = createValidationApp();
const taskPayload = (title: string, extra: Record<string, unknown> = {}) => ({ title, ...extra });
const approvalPayload = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  type: 'LEAVE',
  description: 'Đề nghị kiểm thử',
  ...extra,
});

describe('L2: kiểm tra biên validation HTTP, không kết nối CSDL', () => {
  it.each(everySchemaCase)('mọi schema công khai đều trả 400 cho dữ liệu sai: $name', async (testCase) => {
    const response = testCase.source === 'body'
      ? await request(app).post(`/schemas/${testCase.name}`).send(testCase.invalid)
      : await request(app).get(`/schemas/${testCase.name}`).query(testCase.invalid);
    expect(response.status).toBe(400);
    expect(response.status).not.toBe(500);
  });

  it.each(everySchemaCase)('mọi schema công khai chấp nhận dữ liệu hợp lệ: $name', async (testCase) => {
    const response = testCase.source === 'body'
      ? await request(app).post(`/schemas/${testCase.name}`).send(testCase.valid)
      : await request(app).get(`/schemas/${testCase.name}`).query(testCase.valid);
    expect(response.status).toBe(204);
  });

  it.each([191, 192, 255])('chấp nhận tiêu đề task dài %i ký tự theo giới hạn schema hiện tại', async (length) => {
    const response = await request(app).post('/tasks').send(taskPayload('T'.repeat(length)));
    expect(response.status).toBe(200);
  });

  it('từ chối tiêu đề task vượt giới hạn và tiêu đề rỗng hoặc chỉ có khoảng trắng bằng 400', async () => {
    for (const title of [' ', 'T'.repeat(256)]) {
      const response = await request(app).post('/tasks').send(taskPayload(title));
      expect(response.status).toBe(400);
    }
  });

  it.each([191, 192, 200])('chấp nhận tiêu đề đơn dài %i ký tự theo giới hạn schema hiện tại', async (length) => {
    const response = await request(app).post('/approvals').send(approvalPayload('A'.repeat(length)));
    expect(response.status).toBe(200);
  });

  it('từ chối tiêu đề đơn vượt giới hạn và thiếu dữ liệu bắt buộc bằng 400', async () => {
    const tooLong = await request(app).post('/approvals').send(approvalPayload('A'.repeat(201)));
    const missing = await request(app).post('/approvals').send(approvalPayload(' '));
    expect(tooLong.status).toBe(400);
    expect(missing.status).toBe(400);
  });

  it('giữ tiếng Việt, emoji và cắt khoảng trắng đầu cuối theo schema', async () => {
    const response = await request(app)
      .post('/tasks')
      .send(taskPayload('  Hoàn thành kiểm thử 🚀  '));
    expect(response.status).toBe(200);
    expect(response.body.title).toBe('Hoàn thành kiểm thử 🚀');
  });

  it.each(['<script>alert(1)</script>', "' OR 1=1 --"])(
    'coi payload %s là chuỗi dữ liệu, không gây lỗi 500 hoặc thực thi',
    async (title) => {
      const response = await request(app).post('/tasks').send(taskPayload(title));
      expect(response.status).toBe(200);
      expect(response.body.title).toBe(title);
    }
  );

  it('trả 400 cho ngày sai, ngày bắt đầu sau hạn và số giờ âm', async () => {
    const invalidDate = await request(app)
      .post('/tasks')
      .send(taskPayload('Task', { dueDate: 'khong-phai-ngay' }));
    const reversedDates = await request(app)
      .post('/tasks')
      .send(taskPayload('Task', { startDate: '2026-12-20', dueDate: '2026-12-19' }));
    const negativeHours = await request(app)
      .post('/worklogs')
      .send({ hours: -1 });

    expect(invalidDate.status).toBe(400);
    expect(reversedDates.status).toBe(400);
    expect(negativeHours.status).toBe(400);
    for (const response of [invalidDate, reversedDates, negativeHours]) {
      expect(response.status).not.toBe(500);
    }
  });

  it('trả 400 cho ngày sai và khoảng lọc audit đảo ngược', async () => {
    const badDate = await request(app)
      .put('/tasks/task-id')
      .send(taskPayload('Task', { startDate: 'invalid-date' }));
    const reversedRange = await request(app)
      .get('/audit?from=2026-12-20&to=2026-12-19');

    expect(badDate.status).toBe(400);
    expect(reversedRange.status).toBe(400);
    expect(badDate.status).not.toBe(500);
    expect(reversedRange.status).not.toBe(500);
  });

  it('schema-level checks confirm the requested title lengths are accepted by the current limits', () => {
    for (const length of [191, 192]) {
      expect(createTaskSchema.safeParse(taskPayload('T'.repeat(length))).success).toBe(true);
      expect(createApprovalSchema.safeParse(approvalPayload('A'.repeat(length))).success).toBe(true);
    }
  });
});
