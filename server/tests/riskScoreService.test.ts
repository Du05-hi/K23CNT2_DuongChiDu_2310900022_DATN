import { describe, it, expect } from 'vitest';
import { computeTaskRisk, getRiskLevel } from '../src/services/riskScoreService';

describe('riskScoreService', () => {
  it('ngưỡng getRiskLevel chính xác tại các điểm biên', () => {
    expect(getRiskLevel(0)).toBe('LOW');
    expect(getRiskLevel(29)).toBe('LOW');
    expect(getRiskLevel(30)).toBe('MEDIUM');
    expect(getRiskLevel(54)).toBe('MEDIUM');
    expect(getRiskLevel(55)).toBe('HIGH');
    expect(getRiskLevel(74)).toBe('HIGH');
    expect(getRiskLevel(75)).toBe('CRITICAL');
    expect(getRiskLevel(100)).toBe('CRITICAL');
  });

  it('task DONE luôn có score = 0 và level = LOW', () => {
    const res = computeTaskRisk({
      id: 't1',
      title: 'Done task',
      status: 'DONE',
      dueDate: '2020-01-01T00:00:00Z',
    });
    expect(res.score).toBe(0);
    expect(res.level).toBe('LOW');
    expect(res.factors).toEqual([]);
  });

  it('task quá hạn chưa DONE có score >= 90 và level CRITICAL', () => {
    const res = computeTaskRisk({
      id: 't2',
      title: 'Overdue task',
      status: 'IN_PROGRESS',
      dueDate: '2026-11-01T00:00:00Z',
      now: new Date('2026-11-05T00:00:00Z'),
      assigneeId: 'u1',
      reviewerId: 'u2',
    });
    expect(res.score).toBeGreaterThanOrEqual(90);
    expect(res.level).toBe('CRITICAL');
    expect(res.factors.some((f) => f.key === 'overdue')).toBe(true);
  });

  it('tổng hợp đầy đủ các yếu tố rủi ro (progress_gap, remaining_capacity, assignee_load, extend_deadline, dependency_critical, missing_owner)', () => {
    const res = computeTaskRisk({
      id: 't3',
      title: 'High risk task',
      status: 'IN_PROGRESS',
      startDate: '2026-11-01T00:00:00Z',
      dueDate: '2026-11-11T00:00:00Z',
      now: new Date('2026-11-10T00:00:00Z'), // 90% thời gian đã trôi, còn 1 ngày
      estimatedHours: 40,
      actualHours: 4, // 10% công việc, còn 36h > 6h capacity
      assigneeId: 'u1',
      reviewerId: null, // +2 điểm
      assigneeOpenTasksCount: 6, // +8 điểm
      assigneeRemainingHours: 80, // +7 điểm => max 15
      extendDeadlineCount: 2, // +10 điểm
      unfinishedPredecessorsCount: 2, // +6 điểm
      isCriticalPath: true, // +4 điểm
    });

    const keys = res.factors.map((f) => f.key);
    expect(keys).toContain('progress_gap');
    expect(keys).toContain('remaining_capacity');
    expect(keys).toContain('assignee_load');
    expect(keys).toContain('extend_deadline');
    expect(keys).toContain('dependency_critical');
    expect(keys).toContain('missing_owner');
    expect(res.score).toBeGreaterThanOrEqual(75);
    expect(res.level).toBe('CRITICAL');
  });

  it('dùng checklist khi không có estimatedHours và bỏ qua yếu tố thiếu dữ liệu', () => {
    const res = computeTaskRisk({
      id: 't4',
      title: 'Checklist task',
      status: 'IN_PROGRESS',
      startDate: '2026-11-01T00:00:00Z',
      dueDate: '2026-11-11T00:00:00Z',
      now: new Date('2026-11-09T00:00:00Z'), // 80% thời gian
      checklistTotal: 10,
      checklistCompleted: 1, // 10%
      assigneeId: null, // +3
      reviewerId: 'u2',
    });
    expect(res.factors.some((f) => f.key === 'progress_gap')).toBe(true);
    expect(res.factors.some((f) => f.key === 'missing_owner')).toBe(true);
    expect(res.score).toBeGreaterThan(0);
    expect(res.score).toBeLessThan(90);
  });
});
