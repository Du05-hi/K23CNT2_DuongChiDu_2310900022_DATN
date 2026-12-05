import { describe, expect, it } from 'vitest';
import {
  buildFallbackNarrative,
  buildProjectReportData,
} from '../src/services/projectReportService';

describe('projectReportService', () => {
  const refDate = new Date('2026-12-05T12:00:00.000Z');

  it('xử lý an toàn dự án rỗng (0 task, 0 worklog, 0 thành viên)', () => {
    const data = buildProjectReportData({
      project: {
        id: 'proj-empty',
        name: 'Dự án Khởi tạo',
        status: 'PLANNING',
        startDate: null,
        endDate: null,
      },
      tasks: [],
      workLogs: [],
      members: [],
      pendingApprovals: [],
      period: 'week',
      referenceDate: refDate,
    });

    expect(data.progress.totalTasks).toBe(0);
    expect(data.progress.completedTotal).toBe(0);
    expect(data.progress.completedInPeriod).toBe(0);
    expect(data.progress.overdue).toBe(0);
    expect(data.progress.completionRate).toBe(0);
    expect(data.topRisks).toEqual([]);
    expect(data.evm.hasEnoughData).toBe(false);
    expect(data.evm.SPI).toBeNull();
    expect(data.evm.CPI).toBeNull();
    expect(data.burndown.hasEnoughData).toBe(false);
    expect(data.memberWorkloads).toEqual([]);
    expect(data.pendingApprovals.count).toBe(0);
    expect(data.upcomingDeadlines.count).toBe(0);

    const narrative = buildFallbackNarrative(data);
    expect(narrative).toContain('## Tóm tắt điều hành');
    expect(narrative).toContain('## Tiến độ');
    expect(narrative).toContain('## Rủi ro');
    expect(narrative).toContain('## Nhân sự và tải công việc');
    expect(narrative).toContain('## Việc cần xử lý kỳ tới');
    expect(narrative).toContain('Dự án Khởi tạo');
  });

  it('phát hiện đúng rủi ro, quá hạn, SPI < 1 và quá tải ở dự án trễ', () => {
    const data = buildProjectReportData({
      project: {
        id: 'proj-late',
        name: 'Dự án Chuyển đổi Số',
        status: 'IN_PROGRESS',
        startDate: '2026-11-01T00:00:00.000Z',
        endDate: '2026-12-10T00:00:00.000Z',
      },
      tasks: [
        {
          id: 't1',
          title: 'Tích hợp cổng thanh toán',
          status: 'IN_PROGRESS',
          priority: 'URGENT',
          startDate: '2026-11-05T00:00:00.000Z',
          dueDate: '2026-12-01T00:00:00.000Z', // quá hạn
          estimatedHours: 40,
          actualHours: 10,
          assigneeId: 'u1',
          assigneeName: 'Nguyễn Văn A',
          extendDeadlineCount: 2,
          unfinishedPredecessorsCount: 1,
          isCriticalPath: true,
        },
        {
          id: 't2',
          title: 'Kiểm thử hiệu năng',
          status: 'TODO',
          priority: 'HIGH',
          startDate: '2026-11-10T00:00:00.000Z',
          dueDate: '2026-12-08T00:00:00.000Z', // trong 7 ngày tới
          estimatedHours: 30,
          actualHours: 0,
          assigneeId: 'u1',
          assigneeName: 'Nguyễn Văn A',
        },
        {
          id: 't3',
          title: 'Thiết kế kiến trúc DB',
          status: 'DONE',
          priority: 'MEDIUM',
          startDate: '2026-11-02T00:00:00.000Z',
          dueDate: '2026-11-15T00:00:00.000Z',
          completedAt: '2026-11-14T00:00:00.000Z',
          estimatedHours: 20,
          actualHours: 22,
          assigneeId: 'u2',
          assigneeName: 'Trần Thị B',
        },
      ],
      workLogs: [
        { taskId: 't1', userId: 'u1', hours: 50, loggedDate: '2026-12-03T10:00:00.000Z' },
        { taskId: 't3', userId: 'u2', hours: 22, loggedDate: '2026-11-14T10:00:00.000Z' },
      ],
      members: [
        { userId: 'u1', name: 'Nguyễn Văn A', role: 'MEMBER', globalOpenTasksCount: 6, globalRemainingHours: 60 },
        { userId: 'u2', name: 'Trần Thị B', role: 'PROJECT_MANAGER', globalOpenTasksCount: 0, globalRemainingHours: 0 },
      ],
      pendingApprovals: [
        {
          id: 'app-1',
          title: 'Xin gia hạn cổng thanh toán',
          type: 'EXTEND_DEADLINE',
          priority: 'HIGH',
          requesterName: 'Nguyễn Văn A',
          taskTitle: 'Tích hợp cổng thanh toán',
          createdAt: '2026-12-04T08:00:00.000Z',
        },
      ],
      period: 'week',
      referenceDate: refDate,
    });

    expect(data.progress.totalTasks).toBe(3);
    expect(data.progress.completedTotal).toBe(1);
    expect(data.progress.overdue).toBe(1);
    expect(data.topRisks.length).toBe(2);
    expect(data.topRisks[0].taskId).toBe('t1');
    expect(data.topRisks[0].score).toBeGreaterThanOrEqual(55);
    expect(['HIGH', 'CRITICAL']).toContain(data.topRisks[0].level);
    expect(data.evm.hasEnoughData).toBe(true);
    expect(data.evm.SPI).not.toBeNull();
    expect(data.evm.SPI!).toBeLessThan(1);

    const overloadedUser = data.memberWorkloads.find((m) => m.userId === 'u1');
    expect(overloadedUser?.isOverloaded).toBe(true);
    expect(overloadedUser?.hoursLoggedInPeriod).toBe(50);

    expect(data.pendingApprovals.count).toBe(1);
    expect(data.upcomingDeadlines.count).toBe(1);
    expect(data.upcomingDeadlines.items[0].taskId).toBe('t2');

    const narrative = buildFallbackNarrative(data);
    expect(narrative).toContain('Tích hợp cổng thanh toán');
    expect(narrative).toContain('Nguyễn Văn A');
    expect(narrative).toContain('Cần lưu ý điều chỉnh tiến độ và rủi ro');
  });

  it('tính chính xác chỉ số cho dự án khỏe (đúng hạn, không quá tải)', () => {
    const data = buildProjectReportData({
      project: {
        id: 'proj-healthy',
        name: 'Dự án Landing Page',
        status: 'IN_PROGRESS',
        startDate: '2026-11-20T00:00:00.000Z',
        endDate: '2026-12-20T00:00:00.000Z',
      },
      tasks: [
        {
          id: 'h1',
          title: 'Thiết kế UI trang chủ',
          status: 'DONE',
          priority: 'MEDIUM',
          startDate: '2026-11-20T00:00:00.000Z',
          dueDate: '2026-12-03T00:00:00.000Z',
          completedAt: '2026-12-02T15:00:00.000Z', // hoàn thành trong kỳ tuần
          estimatedHours: 16,
          actualHours: 14,
          assigneeId: 'u1',
          assigneeName: 'Lê Minh C',
        },
        {
          id: 'h2',
          title: 'Cắt HTML/CSS responsive',
          status: 'DONE',
          priority: 'MEDIUM',
          startDate: '2026-11-25T00:00:00.000Z',
          dueDate: '2026-12-05T00:00:00.000Z',
          completedAt: '2026-12-04T16:00:00.000Z', // hoàn thành trong kỳ tuần
          estimatedHours: 20,
          actualHours: 18,
          assigneeId: 'u1',
          assigneeName: 'Lê Minh C',
        },
        {
          id: 'h3',
          title: 'Triển khai CDN & SEO',
          status: 'IN_PROGRESS',
          priority: 'LOW',
          startDate: '2026-12-03T00:00:00.000Z',
          dueDate: '2026-12-18T00:00:00.000Z',
          estimatedHours: 10,
          actualHours: 4,
          assigneeId: 'u2',
          assigneeName: 'Phạm D',
        },
      ],
      workLogs: [
        { taskId: 'h1', userId: 'u1', hours: 14, loggedDate: '2026-12-01T10:00:00.000Z' },
        { taskId: 'h2', userId: 'u1', hours: 18, loggedDate: '2026-12-03T10:00:00.000Z' },
        { taskId: 'h3', userId: 'u2', hours: 4, loggedDate: '2026-12-04T10:00:00.000Z' },
      ],
      members: [
        { userId: 'u1', name: 'Lê Minh C', role: 'MEMBER' },
        { userId: 'u2', name: 'Phạm D', role: 'MEMBER' },
      ],
      pendingApprovals: [],
      period: 'week',
      referenceDate: refDate,
    });

    expect(data.progress.totalTasks).toBe(3);
    expect(data.progress.completedTotal).toBe(2);
    expect(data.progress.completedInPeriod).toBe(2);
    expect(data.progress.overdue).toBe(0);
    expect(data.progress.completionRate).toBe(66.7);
    expect(data.evm.SPI).toBeGreaterThanOrEqual(1);
    expect(data.evm.CPI).toBeGreaterThanOrEqual(1);
    expect(data.memberWorkloads.every((m) => !m.isOverloaded)).toBe(true);

    const narrative = buildFallbackNarrative(data);
    expect(narrative).toContain('Ổn định');
    expect(narrative).toContain('chưa có thành viên vượt ngưỡng');
  });
});
