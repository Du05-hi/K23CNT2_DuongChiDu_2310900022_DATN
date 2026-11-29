import { describe, it, expect } from 'vitest';
import { computeCriticalPath } from '../src/services/schedulingService';

describe('schedulingService - CPM', () => {
  it('tính đúng chuỗi tuần tự A -> B -> C', () => {
    const tasks = [
      { id: 'A', title: 'Task A', status: 'TODO', estimatedHours: 16 }, // 2 ngày
      { id: 'B', title: 'Task B', status: 'TODO', estimatedHours: 24 }, // 3 ngày
      { id: 'C', title: 'Task C', status: 'TODO', estimatedHours: 8 },  // 1 ngày
    ];
    const deps = [
      { taskId: 'B', dependsOnTaskId: 'A', type: 'BLOCKS' },
      { taskId: 'C', dependsOnTaskId: 'B', type: 'BLOCKED_BY' },
    ];
    const res = computeCriticalPath(tasks, deps, '2026-11-01');
    expect(res.hasCycle).toBe(false);
    expect(res.projectDurationDays).toBe(6);
    expect(res.criticalTaskIds).toEqual(['A', 'B', 'C']);
    const taskB = res.tasks.find((t) => t.id === 'B')!;
    expect(taskB.ES).toBe(2);
    expect(taskB.EF).toBe(5);
    expect(taskB.slack).toBe(0);
  });

  it('tính đúng nhánh song song với slack > 0 cho nhánh ngắn hơn', () => {
    const tasks = [
      { id: 'A', title: 'Start', status: 'TODO', estimatedHours: 8 },
      { id: 'B', title: 'Nhánh dài', status: 'TODO', estimatedHours: 40 }, // 5 ngày
      { id: 'C', title: 'Nhánh ngắn', status: 'TODO', estimatedHours: 16 }, // 2 ngày
      { id: 'D', title: 'End', status: 'TODO', estimatedHours: 8 },
    ];
    const deps = [
      { taskId: 'B', dependsOnTaskId: 'A', type: 'BLOCKS' },
      { taskId: 'C', dependsOnTaskId: 'A', type: 'BLOCKS' },
      { taskId: 'D', dependsOnTaskId: 'B', type: 'BLOCKS' },
      { taskId: 'D', dependsOnTaskId: 'C', type: 'BLOCKS' },
      { taskId: 'C', dependsOnTaskId: 'B', type: 'RELATES_TO' }, // bỏ qua RELATES_TO
    ];
    const res = computeCriticalPath(tasks, deps, '2026-11-01');
    expect(res.projectDurationDays).toBe(7);
    expect(res.criticalTaskIds).toEqual(['A', 'B', 'D']);
    const taskC = res.tasks.find((t) => t.id === 'C')!;
    expect(taskC.isCritical).toBe(false);
    expect(taskC.slack).toBe(3);
  });

  it('xử lý nhiều đường găng bằng nhau', () => {
    const tasks = [
      { id: 'A', title: 'Nhánh 1', status: 'TODO', estimatedHours: 24 }, // 3 ngày
      { id: 'B', title: 'Nhánh 2', status: 'TODO', estimatedHours: 24 }, // 3 ngày
    ];
    const res = computeCriticalPath(tasks, [], '2026-11-01');
    expect(res.projectDurationDays).toBe(3);
    expect(res.criticalTaskIds.sort()).toEqual(['A', 'B']);
  });

  it('đánh dấu unscheduled và phát sinh warning cho task thiếu dữ liệu', () => {
    const tasks = [
      { id: 'A', title: 'Có ngày', status: 'TODO', startDate: '2026-11-01', dueDate: '2026-11-04' },
      { id: 'B', title: 'Thiếu dữ liệu', status: 'TODO', startDate: null, dueDate: null, estimatedHours: null },
    ];
    const res = computeCriticalPath(tasks, []);
    const taskB = res.tasks.find((t) => t.id === 'B')!;
    expect(taskB.unscheduled).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('phát hiện chu trình (cycle) và trả về hasCycle = true', () => {
    const tasks = [
      { id: 'A', title: 'A', status: 'TODO', estimatedHours: 8 },
      { id: 'B', title: 'B', status: 'TODO', estimatedHours: 8 },
    ];
    const deps = [
      { taskId: 'B', dependsOnTaskId: 'A', type: 'BLOCKS' },
      { taskId: 'A', dependsOnTaskId: 'B', type: 'BLOCKS' },
    ];
    const res = computeCriticalPath(tasks, deps);
    expect(res.hasCycle).toBe(true);
    expect(res.cycleTaskIds.sort()).toEqual(['A', 'B']);
    expect(res.warnings.some((w) => w.includes('chu trình'))).toBe(true);
  });

  it('tổng hợp thời gian cho task cha-con (parent roll-up)', () => {
    const tasks = [
      { id: 'P', title: 'Parent', status: 'IN_PROGRESS', isParent: true },
      { id: 'C1', title: 'Child 1', status: 'DONE', parentId: 'P', estimatedHours: 16 },
      { id: 'C2', title: 'Child 2', status: 'TODO', parentId: 'P', estimatedHours: 24 },
    ];
    const deps = [{ taskId: 'C2', dependsOnTaskId: 'C1', type: 'BLOCKS' }];
    const res = computeCriticalPath(tasks, deps, '2026-11-01');
    const parent = res.tasks.find((t) => t.id === 'P')!;
    expect(parent.ES).toBe(0);
    expect(parent.EF).toBe(5);
    expect(parent.durationDays).toBe(5);
    expect(parent.unscheduled).toBe(false);
  });

  it('xử lý dự án toàn task DONE thiếu startDate (suy ra từ createdAt) và không có dependency', () => {
    const tasks = [
      {
        id: 'D1',
        title: 'Done 1',
        status: 'DONE',
        startDate: null,
        dueDate: '2026-10-22T00:00:00.000Z',
        createdAt: '2026-10-14T00:00:00.000Z',
        estimatedHours: 16,
      },
      {
        id: 'D2',
        title: 'Done 2',
        status: 'DONE',
        startDate: null,
        dueDate: null,
        createdAt: '2026-10-15T00:00:00.000Z',
        estimatedHours: null,
      },
    ];
    const res = computeCriticalPath(tasks, [], '2026-10-14');
    expect(res.insufficientData).toBe(false);
    const d1 = res.tasks.find((t) => t.id === 'D1')!;
    const d2 = res.tasks.find((t) => t.id === 'D2')!;
    expect(d1.unscheduled).toBe(false);
    expect(d1.inferred).toBe(true);
    expect(d1.durationDays).toBe(8);
    expect(d2.unscheduled).toBe(true);
    expect(res.reasons.length).toBeGreaterThan(0);
  });

  it('xử lý dự án rỗng trả về insufficientData = true và reasons rõ ràng', () => {
    const res = computeCriticalPath([], []);
    expect(res.tasks).toEqual([]);
    expect(res.projectDurationDays).toBe(0);
    expect(res.insufficientData).toBe(true);
    expect(res.reasons.length).toBeGreaterThan(0);
  });
});
