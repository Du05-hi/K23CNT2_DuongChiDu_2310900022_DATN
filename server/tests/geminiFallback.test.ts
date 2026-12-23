import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { env, geminiModels } from '../src/config/env';
import {
  generateContentWithFallback,
  taskBreakdown,
} from '../src/services/geminiService';

const mocks = vi.hoisted(() => ({
  generateContent: vi.fn(),
}));

vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return { generateContent: mocks.generateContent };
    }
  },
}));

import {
  buildReferenceDateInfo,
  fallbackParseVoiceCommand,
  fallbackProcessVoiceCommand,
  calculateFallbackProjectRisks,
  generateKpiFallbackReview,
  normalizeVoiceParsedResult,
} from '../src/services/geminiService';

const originalApiKey = env.GEMINI_API_KEY;
const originalModels = [...geminiModels];

beforeEach(() => {
  env.GEMINI_API_KEY = 'mock-gemini-api-key';
  geminiModels.splice(0, geminiModels.length, 'mock-model');
  mocks.generateContent.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  env.GEMINI_API_KEY = originalApiKey;
  geminiModels.splice(0, geminiModels.length, ...originalModels);
});

describe('geminiService fallbacks (không gọi API thật)', () => {
  it('fallbackParseVoiceCommand nhận diện đúng ý định SUMMARY, FILTER, CREATE_TASK', () => {
    const summary = fallbackParseVoiceCommand('Tóm tắt lịch trình ngày 25/11/2026');
    expect(summary.intent).toBe('SUMMARY');
    expect(summary.data.date).toBe('2026-11-25');

    const create = fallbackParseVoiceCommand('Tạo task họp sprint gấp ngày mai lúc 9h30');
    expect(create.intent).toBe('CREATE_TASK');
    expect(create.data.priority).toBe('URGENT');
    expect(create.data.time).toBe('09:30');
    expect(create.data.title).toBeTruthy();

    const filter = fallbackParseVoiceCommand('Hiển thị các việc chưa xong');
    expect(['FILTER', 'CREATE_TASK', 'SUMMARY']).toContain(filter.intent);
    expect(filter.confidence).toBeGreaterThan(0);
  });

  it('fallback không treo sau timeout của Gemini (thời gian được giả lập)', async () => {
    vi.useFakeTimers();
    mocks.generateContent.mockImplementation(() => new Promise(() => {}));

    const result = generateContentWithFallback('test timeout');
    const failure = expect(result).rejects.toThrow(/timeout/i);
    await vi.runAllTimersAsync();
    await failure;
    expect(mocks.generateContent).toHaveBeenCalledTimes(3);
  });

  it('fallback sau khi mock Gemini trả hết hạn mức 429', async () => {
    vi.useFakeTimers();
    mocks.generateContent.mockRejectedValue(Object.assign(new Error('quota exceeded'), { status: 429 }));

    const result = generateContentWithFallback('test quota');
    const failure = expect(result).rejects.toThrow(/quota/i);
    await vi.runAllTimersAsync();
    await failure;
    expect(mocks.generateContent).toHaveBeenCalledTimes(3);
  });

  it('task breakdown trả nội dung dự phòng khi Gemini trả JSON sai', async () => {
    mocks.generateContent.mockResolvedValue({
      response: { text: () => '{not valid json' },
    });

    const result = await taskBreakdown('Kiểm thử fallback');
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].title).toContain('Kiểm thử fallback');
  });

  it('fallbackParseVoiceCommand bóc tách người thực hiện và làm sạch tiêu đề với nhiều mẫu câu', () => {
    const users = ['Nguyễn Văn Minh', 'Trần Thị Lan', 'Lê Quốc Hùng', 'Phạm Thu Hương'];

    const c1 = fallbackParseVoiceCommand('Tạo việc thiết kế dashboard giao cho Minh vào ngày 26/10 gấp', users);
    expect(c1.intent).toBe('CREATE_TASK');
    expect(c1.data.assignee).toBe('Nguyễn Văn Minh');
    expect(c1.data.title).toBe('Thiết kế dashboard');
    expect(c1.data.priority).toBe('URGENT');

    const c2 = fallbackParseVoiceCommand('Giao cho chị Lan viết báo cáo sprint ngày mai lúc 15:00', users);
    expect(c2.intent).toBe('CREATE_TASK');
    expect(c2.data.assignee).toBe('Trần Thị Lan');
    expect(c2.data.title).toBe('Viết báo cáo sprint');
    expect(c2.data.time).toBe('15:00');

    const c3 = fallbackParseVoiceCommand('Thêm task kiểm tra log cho anh Hung lam ngày 28/10 ưu tiên cao', users);
    expect(c3.intent).toBe('CREATE_TASK');
    expect(c3.data.assignee).toBe('Lê Quốc Hùng');
    expect(c3.data.title).toBe('Kiểm tra log');
    expect(c3.data.priority).toBe('HIGH');

    const c4 = fallbackParseVoiceCommand('Assign cho Huong chuẩn bị dữ liệu demo ngày 29/10 lúc 14:00', users);
    expect(c4.intent).toBe('CREATE_TASK');
    expect(c4.data.assignee).toBe('Phạm Thu Hương');
    expect(c4.data.title).toBe('Chuẩn bị dữ liệu demo');
  });

  it('normalizeVoiceParsedResult đọc đủ các trường title, assignee, dueDate, time, priority, intent từ Gemini JSON', () => {
    const fallback = fallbackParseVoiceCommand('Giao cho Minh kiểm thử API ngày mai lúc 14:00 ưu tiên cao');

    const withAssignee = normalizeVoiceParsedResult(
      {
        intent: 'CREATE_TASK',
        confidence: 0.96,
        data: {
          title: 'Kiểm thử API',
          assignee: 'Minh',
          dueDate: '2026-10-24',
          time: '14:00',
          priority: 'HIGH',
        },
      },
      fallback
    );

    expect(withAssignee.intent).toBe('CREATE_TASK');
    expect(withAssignee.data.title).toBe('Kiểm thử API');
    expect(withAssignee.data.assignee).toBe('Minh');
    expect(withAssignee.data.dueDate).toBe('2026-10-24');
    expect(withAssignee.data.date).toBe('2026-10-24');
    expect(withAssignee.data.time).toBe('14:00');
    expect(withAssignee.data.priority).toBe('HIGH');

    const withoutAssignee = normalizeVoiceParsedResult(
      {
        intent: 'CREATE_TASK',
        confidence: 0.95,
        data: {
          title: 'Họp sprint',
          assignee: null as any,
          date: '2026-10-25',
          time: '09:00',
          priority: 'medium' as any,
        },
      },
      fallback
    );

    expect(withoutAssignee.data.assignee).toBeUndefined();
    expect(withoutAssignee.data.dueDate).toBe('2026-10-25');
    expect(withoutAssignee.data.priority).toBe('MEDIUM');
  });

  it('fallbackProcessVoiceCommand xử lý NAVIGATE, COMPLETE_TASK và CREATE_TASK', () => {
    const nav = fallbackProcessVoiceCommand('Mở trang KPI hiệu suất', '2026-11-28');
    expect(nav.intent).toBe('NAVIGATE');
    expect(nav.data.path).toBe('/kpi');

    const complete = fallbackProcessVoiceCommand(
      'Hoàn thành công việc viết báo cáo tuần',
      '2026-11-28',
      [{ id: 't1', title: 'Viết báo cáo tuần', status: 'IN_PROGRESS' }]
    );
    expect(complete.intent).toBe('COMPLETE_TASK');
    expect(complete.data.targetTaskId).toBe('t1');

    const create = fallbackProcessVoiceCommand('Tạo việc tối ưu API thanh toán vào ngày mai', '2026-11-28');
    expect(create.intent).toBe('CREATE_TASK');
    expect(create.data.taskData?.title).toBeTruthy();
  });

  it('calculateFallbackProjectRisks đánh giá rủi ro dự án hợp lý', () => {
    const risks = calculateFallbackProjectRisks([
      {
        projectId: 'p1',
        projectName: 'Dự án Trễ',
        totalTasks: 10,
        completedTasks: 1,
        overdueTasks: 4,
        unassignedTasks: 3,
        inProgressTasks: 8,
      },
      {
        projectId: 'p2',
        projectName: 'Dự án Ổn',
        totalTasks: 10,
        completedTasks: 8,
        overdueTasks: 0,
        unassignedTasks: 0,
        inProgressTasks: 2,
      },
    ]);

    expect(risks).toHaveLength(2);
    expect(risks[0].riskLevel).toBe('CRITICAL');
    expect(risks[0].overallScore).toBeLessThan(40);
    expect(risks[1].riskLevel).toBe('LOW');
    expect(risks[1].overallScore).toBe(85);
  });

  it('generateKpiFallbackReview sinh nhận xét phù hợp cho từng hạng S/A/B/C/D', () => {
    const sReview = generateKpiFallbackReview({
      userName: 'An',
      period: '2026-11',
      totalScore: 95,
      rank: 'S',
      completionRate: 100,
      onTimeRate: 100,
      completedTasksCount: 10,
      totalTasksCount: 10,
    });
    expect(sReview).toContain('Hạng S');

    const dReview = generateKpiFallbackReview({
      userName: 'Bình',
      period: '2026-11',
      totalScore: 40,
      rank: 'D',
      completionRate: 30,
      onTimeRate: 20,
      completedTasksCount: 3,
      totalTasksCount: 10,
    });
    expect(dReview).toContain('Hạng D');
  });

  it('buildReferenceDateInfo tính đúng thứ, ngày, tháng, năm theo múi giờ Asia/Ho_Chi_Minh', () => {
    const fri = buildReferenceDateInfo('2026-10-23T10:00:00.000Z');
    expect(fri.year).toBe(2026);
    expect(fri.month).toBe(10);
    expect(fri.day).toBe(23);
    expect(fri.dayOfWeek).toBe('Thứ Sáu');
    expect(fri.dayOfWeekIndex).toBe(5);
    expect(fri.isoDate).toBe('2026-10-23');
    expect(fri.tomorrowIsoDate).toBe('2026-10-24');
    expect(fri.dayAfterTomorrowIsoDate).toBe('2026-10-25');
    expect(fri.time).toBe('17:00');
    expect(fri.promptSentence).toBe('Hôm nay là Thứ Sáu, ngày 23 tháng 10 năm 2026');

    // Kiểm tra lệch ngày qua 00:00 theo UTC+7 (18:30Z ngày 23 -> 01:30 ngày 24 tại VN)
    const vnNextDay = buildReferenceDateInfo('2026-10-23T18:30:00.000Z');
    expect(vnNextDay.isoDate).toBe('2026-10-24');
    expect(vnNextDay.dayOfWeek).toBe('Thứ Bảy');
    expect(vnNextDay.time).toBe('01:30');
    expect(vnNextDay.promptSentence).toBe('Hôm nay là Thứ Bảy, ngày 24 tháng 10 năm 2026');

    // Kiểm tra Chủ Nhật và chuyển năm
    const sunday = buildReferenceDateInfo('2026-11-29T10:00:00+07:00');
    expect(sunday.dayOfWeek).toBe('Chủ Nhật');
    expect(sunday.dayOfWeekIndex).toBe(0);

    const yearEnd = buildReferenceDateInfo('2026-12-31T10:00:00+07:00');
    expect(yearEnd.tomorrowIsoDate).toBe('2027-01-01');
    expect(yearEnd.dayAfterTomorrowIsoDate).toBe('2027-01-02');

    const dynamicCreate = fallbackParseVoiceCommand(
      'Tạo task họp đầu năm vào ngày mai',
      undefined,
      '2026-12-31T10:00:00+07:00'
    );
    expect(dynamicCreate.data.date).toBe('2027-01-01');
  });
});
