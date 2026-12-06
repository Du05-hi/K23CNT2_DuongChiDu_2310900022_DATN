import { describe, it, expect } from 'vitest';
import {
  calculateKpiForUser,
  determineKpiRank,
  determineRank,
  parseKpiDetails,
} from '../src/services/kpiEngine';

describe('kpiEngine', () => {
  it('xếp hạng S/A/B/C/D đúng tại các ngưỡng biên', () => {
    expect(determineKpiRank(100)).toBe('S');
    expect(determineKpiRank(90)).toBe('S');
    expect(determineKpiRank(89.9)).toBe('A');
    expect(determineKpiRank(80)).toBe('A');
    expect(determineKpiRank(79.9)).toBe('B');
    expect(determineKpiRank(65)).toBe('B');
    expect(determineKpiRank(64.9)).toBe('C');
    expect(determineKpiRank(50)).toBe('C');
    expect(determineKpiRank(49.9)).toBe('D');
    expect(determineKpiRank(0)).toBe('D');

    expect(determineRank(90)).toContain('S');
    expect(determineRank(80)).toContain('A');
    expect(determineRank(65)).toContain('B');
    expect(determineRank(50)).toContain('C');
    expect(determineRank(40)).toContain('D');
  });

  it('parseKpiDetails xử lý object, JSON string hợp lệ, JSON lỗi và null', () => {
    expect(parseKpiDetails(null)).toEqual({});
    expect(parseKpiDetails(undefined)).toEqual({});
    expect(parseKpiDetails('{"bonusScore": 15}')).toEqual({ bonusScore: 15 });
    expect(parseKpiDetails('invalid-json')).toEqual({});
    expect(parseKpiDetails([1, 2, 3])).toEqual({});
    expect(parseKpiDetails({ bonus: 12 })).toEqual({ bonus: 12 });
  });

  it('trường hợp 0 task trả về 0 điểm và hạng D', () => {
    const res = calculateKpiForUser({ tasks: [] });
    expect(res.hasTasks).toBe(false);
    expect(res.totalScore).toBe(0);
    expect(res.rank).toBe('D');
    expect(res.bonusScore).toBe(0);
    expect(res.completionRate).toBe(0);
    expect(res.onTimeRate).toBe(0);
  });

  it('loại việc cá nhân khỏi số task, điểm hoàn thành và điểm đúng hạn', () => {
    const res = calculateKpiForUser({
      tasks: [
        {
          id: 'project-task',
          status: 'DONE',
          priority: 'LOW',
          dueDate: '2026-04-03T00:00:00Z',
          completedAt: '2026-04-04T00:00:00Z',
          updatedAt: '2026-04-04T00:00:00Z',
          project: { name: 'Dự án thật' },
        },
        {
          id: 'personal-task',
          status: 'DONE',
          priority: 'URGENT',
          dueDate: '2026-04-03T00:00:00Z',
          completedAt: '2026-04-02T00:00:00Z',
          updatedAt: '2026-04-02T00:00:00Z',
          project: { name: 'Công việc cá nhân & Lịch hẹn' },
        },
      ],
    });

    expect(res.totalTasksCount).toBe(1);
    expect(res.completedTasksCount).toBe(1);
    expect(res.onTimeTasksCount).toBe(0);
    expect(res.taskCompletionScore).toBe(40);
    expect(res.onTimeScore).toBe(0);
    expect(res.bonusScore).toBe(10);
    expect(res.totalScore).toBe(50);
  });

  it('tính đúng khi tất cả task hoàn thành đúng hạn và có auto bonus', () => {
    const tasks = [
      {
        id: 't1',
        status: 'DONE',
        priority: 'URGENT',
        dueDate: '2026-11-10T00:00:00Z',
        completedAt: '2026-11-09T00:00:00Z',
        updatedAt: '2026-11-09T00:00:00Z',
      },
      {
        id: 't2',
        status: 'DONE',
        priority: 'HIGH',
        dueDate: '2026-11-12T00:00:00Z',
        completedAt: '2026-11-12T00:00:00Z',
        updatedAt: '2026-11-12T00:00:00Z',
      },
      {
        id: 't3',
        status: 'DONE',
        priority: 'MEDIUM',
        dueDate: null,
        completedAt: null,
        updatedAt: '2026-11-08T00:00:00Z',
        kpiBonusScore: 5,
      },
    ];
    const res = calculateKpiForUser({ tasks });
    expect(res.completionRate).toBe(100);
    expect(res.onTimeRate).toBe(100);
    expect(res.taskCompletionScore).toBe(40);
    expect(res.onTimeScore).toBe(40);
    // autoBonus = 4 + 3 + 2 + 5 = 14
    expect(res.bonusScore).toBe(14);
    expect(res.totalScore).toBe(94);
    expect(res.rank).toBe('S');
  });

  it('tính đúng khi tất cả task hoàn thành trễ hạn và không có điểm bonus từ Manager', () => {
    const tasks = [
      {
        id: 't1',
        status: 'DONE',
        priority: 'MEDIUM',
        dueDate: '2026-11-01T00:00:00Z',
        completedAt: '2026-11-05T00:00:00Z',
        updatedAt: '2026-11-05T00:00:00Z',
      },
    ];
    const res = calculateKpiForUser({
      tasks,
      existingDetails: { bonusScore: 0 },
    });
    expect(res.taskCompletionScore).toBe(40);
    expect(res.onTimeScore).toBe(0);
    expect(res.bonusScore).toBe(0);
    expect(res.totalScore).toBe(40);
    expect(res.rank).toBe('D');
  });

  it('giới hạn bonus trong [0, 20], áp dụng penalty và làm tròn 1 chữ số thập phân', () => {
    const tasks = [
      { id: 't1', status: 'DONE', updatedAt: '2026-11-01T00:00:00Z' },
      { id: 't2', status: 'IN_PROGRESS', updatedAt: '2026-11-01T00:00:00Z' },
      { id: 't3', status: 'TODO', updatedAt: '2026-11-01T00:00:00Z' },
    ];
    const res = calculateKpiForUser({
      tasks,
      existingDetails: { bonus: 30 }, // clamp 20
      penaltyScore: 5.25,
    });
    // completion = (1/3)*40 = 13.3, onTime = 40, bonus = 20, penalty = 5.25 => 68.05 -> 68.1
    expect(res.taskCompletionScore).toBe(13.3);
    expect(res.bonusScore).toBe(20);
    expect(res.totalScore).toBe(68.1);
    expect(res.rank).toBe('B');
  });
});
