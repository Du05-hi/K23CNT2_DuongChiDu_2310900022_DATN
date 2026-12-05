import { describe, expect, it } from 'vitest';
import {
  suggestAssignees,
  type AssigneeCandidateInput,
} from '../src/services/assigneeSuggestionService';

const FIXED_NOW = new Date('2026-12-05T09:00:00.000Z');
const DUE_5_DAYS = new Date('2026-12-10T17:00:00.000Z');

describe('assigneeSuggestionService.suggestAssignees', () => {
  it('ứng viên ít tải thắng khi các yếu tố khác tương đương', () => {
    const candidates: AssigneeCandidateInput[] = [
      {
        userId: 'u-heavy',
        name: 'Nguyễn Văn Nặng',
        isActive: true,
        projectRole: 'MEMBER',
        openTasksCount: 7,
        remainingHoursNext7Days: 38,
        kpiLogs: [{ period: '2026-11', tasksCompleted: 10, tasksOnTime: 9 }],
        doneSameCategoryCount: 3,
        doneSameCategoryInProjectCount: 1,
      },
      {
        userId: 'u-light',
        name: 'Trần Thị Nhẹ',
        isActive: true,
        projectRole: 'MEMBER',
        openTasksCount: 1,
        remainingHoursNext7Days: 6,
        kpiLogs: [{ period: '2026-11', tasksCompleted: 10, tasksOnTime: 9 }],
        doneSameCategoryCount: 3,
        doneSameCategoryInProjectCount: 1,
      },
    ];

    const result = suggestAssignees(
      { category: 'CORE_PROJECT', dueDate: DUE_5_DAYS, estimatedHours: 4 },
      candidates,
      { now: FIXED_NOW }
    );

    expect(result).toHaveLength(2);
    expect(result[0].userId).toBe('u-light');
    expect(result[0].score).toBeGreaterThan(result[1].score);
    expect(result[0].breakdown).toHaveLength(4);
  });

  it('loại hẳn ứng viên có đơn nghỉ phép APPROVED trùng toàn bộ [hôm nay, dueDate]', () => {
    const candidates: AssigneeCandidateInput[] = [
      {
        userId: 'u-leave',
        name: 'Lê Văn Nghỉ',
        isActive: true,
        projectRole: 'MEMBER',
        openTasksCount: 0,
        remainingHoursNext7Days: 0,
        approvedLeaves: [
          {
            startDate: '2026-12-04T00:00:00.000Z',
            endDate: '2026-12-12T23:59:59.000Z',
          },
        ],
      },
      {
        userId: 'u-avail',
        name: 'Phạm Thị Sẵn',
        isActive: true,
        projectRole: 'PROJECT_MANAGER',
        openTasksCount: 2,
        remainingHoursNext7Days: 10,
      },
    ];

    const result = suggestAssignees(
      { category: 'CORE_PROJECT', dueDate: DUE_5_DAYS },
      candidates,
      { now: FIXED_NOW }
    );

    expect(result.map((r) => r.userId)).toEqual(['u-avail']);
  });

  it('trùng nghỉ phép một phần thì trừ điểm và có warning nhưng không loại', () => {
    const candidates: AssigneeCandidateInput[] = [
      {
        userId: 'u-partial',
        name: 'Hoàng Văn Nửa',
        isActive: true,
        projectRole: 'MEMBER',
        openTasksCount: 0,
        remainingHoursNext7Days: 0,
        approvedLeaves: [
          {
            startDate: '2026-12-07T00:00:00.000Z',
            endDate: '2026-12-08T23:59:59.000Z',
          },
        ],
      },
    ];

    const result = suggestAssignees(
      { category: 'RD', dueDate: DUE_5_DAYS },
      candidates,
      { now: FIXED_NOW }
    );

    expect(result).toHaveLength(1);
    const avail = result[0].breakdown.find((b) => b.key === 'availability');
    expect(avail).toBeDefined();
    expect(avail!.points).toBeLessThan(15);
    expect(result[0].warnings.some((w) => w.toLowerCase().includes('nghỉ phép'))).toBe(true);
  });

  it('thiếu KpiLog nhận điểm trung tính 15 và warning "chưa có lịch sử"', () => {
    const candidates: AssigneeCandidateInput[] = [
      {
        userId: 'u-nokpi',
        name: 'Đỗ Thị Mới',
        isActive: true,
        projectRole: 'MEMBER',
        kpiLogs: [],
      },
    ];

    const result = suggestAssignees(
      { category: 'OPERATIONS', dueDate: DUE_5_DAYS },
      candidates,
      { now: FIXED_NOW }
    );

    expect(result).toHaveLength(1);
    const kpiItem = result[0].breakdown.find((b) => b.key === 'on_time_history');
    expect(kpiItem?.points).toBe(15);
    expect(
      result[0].warnings.some((w) => w.toLowerCase().includes('chưa có lịch sử'))
    ).toBe(true);
  });

  it('loại bỏ thành viên có vai trò VIEWER hoặc không còn hoạt động', () => {
    const candidates: AssigneeCandidateInput[] = [
      { userId: 'u-viewer', name: 'Người Xem', isActive: true, projectRole: 'VIEWER' },
      { userId: 'u-inactive', name: 'Đã Nghỉ', isActive: false, projectRole: 'MEMBER' },
      { userId: 'u-pm', name: 'Quản Lý Dự Án', isActive: true, projectRole: 'PROJECT_MANAGER' },
    ];

    const result = suggestAssignees({ category: 'CORE_PROJECT' }, candidates, {
      now: FIXED_NOW,
    });

    expect(result.map((r) => r.userId)).toEqual(['u-pm']);
  });

  it('trả về mảng rỗng khi không có ứng viên', () => {
    expect(suggestAssignees({ category: 'CORE_PROJECT' }, [])).toEqual([]);
  });
});
