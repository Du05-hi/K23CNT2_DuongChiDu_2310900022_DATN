import { describe, it, expect } from 'vitest';
import { computeBurndown, computeEvm, DEFAULT_EVM_HOURLY_RATE } from '../src/services/evmService';

describe('evmService', () => {
  it('tính SPI/CPI/EAC/VAC chuẩn khi đúng tiến độ và tiết kiệm chi phí', () => {
    const tasks = [
      { id: '1', title: 'T1', status: 'DONE', estimatedHours: 20 },
      { id: '2', title: 'T2', status: 'IN_PROGRESS', estimatedHours: 20 },
    ];
    const workLogs = [{ hours: 10 }]; // AC = 10 * 100k = 1M, EV = 20 * 100k = 2M
    const res = computeEvm(tasks, workLogs, '2026-11-01', '2026-11-11', '2026-11-06', DEFAULT_EVM_HOURLY_RATE);
    expect(res.hasEnoughData).toBe(true);
    expect(res.BAC).toBe(4000000);
    expect(res.PV).toBe(2000000); // 50%
    expect(res.EV).toBe(2000000);
    expect(res.AC).toBe(1000000);
    expect(res.SPI).toBe(1);
    expect(res.CPI).toBe(2);
    expect(res.EAC).toBe(2000000);
    expect(res.VAC).toBe(2000000);
    expect(res.statusSummary).toBe('ON_TRACK');
  });

  it('tính đúng trạng thái WARNING và CRITICAL khi SPI/CPI thấp', () => {
    const tasks = [
      { id: '1', title: 'T1', status: 'DONE', estimatedHours: 10 },
      { id: '2', title: 'T2', status: 'TODO', estimatedHours: 90 },
    ];
    const workLogs = [{ hours: 20 }]; // EV = 1M, AC = 2M => CPI = 0.5
    const res = computeEvm(tasks, workLogs, '2026-11-01', '2026-11-11', '2026-11-06');
    expect(res.SPI).toBe(0.2);
    expect(res.CPI).toBe(0.5);
    expect(res.statusSummary).toBe('CRITICAL');
  });

  it('xử lý chia cho 0 khi PV = 0 hoặc AC = 0 hoặc thiếu ngày/giờ ước lượng', () => {
    const tasks = [{ id: '1', title: 'T1', status: 'TODO', estimatedHours: 10 }];
    // Trước ngày bắt đầu => PV = 0, AC = 0
    const resZero = computeEvm(tasks, [], '2026-11-10', '2026-11-20', '2026-11-01');
    expect(resZero.SPI).toBeNull();
    expect(resZero.CPI).toBeNull();
    expect(resZero.EAC).toBeNull();
    expect(resZero.VAC).toBeNull();
    expect(resZero.nullReasons.SPI).toBeTruthy();
    expect(resZero.nullReasons.CPI).toBeTruthy();

    const resInsufficient = computeEvm([], [], null, null, '2026-11-01');
    expect(resInsufficient.hasEnoughData).toBe(false);
    expect(resInsufficient.statusSummary).toBe('INSUFFICIENT_DATA');
  });

  it('computeBurndown tạo series lý tưởng, thực tế và dự đoán ngày hoàn thành', () => {
    const tasks = [
      { id: '1', title: 'T1', status: 'DONE', estimatedHours: 20, completedAt: '2026-11-03' },
      { id: '2', title: 'T2', status: 'IN_PROGRESS', estimatedHours: 20 },
      { id: 'p', title: 'Parent', status: 'IN_PROGRESS', isParent: true, estimatedHours: 999 },
    ];
    const bd = computeBurndown(tasks, '2026-11-01', '2026-11-11', '2026-11-05');
    expect(bd.hasEnoughData).toBe(true);
    expect(bd.totalEstimatedHours).toBe(40);
    expect(bd.currentRemainingHours).toBe(20);
    expect(bd.burnRate7Days).toBeGreaterThan(0);
    expect(bd.predictedEndDate).not.toBeNull();
    expect(bd.series.length).toBeGreaterThan(0);

    const bdEmpty = computeBurndown([], '2026-11-01', '2026-11-11');
    expect(bdEmpty.hasEnoughData).toBe(false);
    expect(bdEmpty.insufficientData).toBe(true);
    expect(bdEmpty.reasons.length).toBeGreaterThan(0);
    expect(bdEmpty.series).toEqual([]);
  });

  it('suy ra ngày dự án và đưa đường thực tế về 0 khi 100% task DONE thiếu ngày dự án', () => {
    const tasks = [
      {
        id: '1',
        title: 'Done 1',
        status: 'DONE',
        estimatedHours: 20,
        actualHours: 18,
        createdAt: '2026-10-14T00:00:00.000Z',
        completedAt: '2026-10-20T00:00:00.000Z',
      },
      {
        id: '2',
        title: 'Done 2',
        status: 'DONE',
        estimatedHours: 20,
        actualHours: 22,
        createdAt: '2026-10-15T00:00:00.000Z',
        completedAt: '2026-10-25T00:00:00.000Z',
      },
    ];
    const bd = computeBurndown(tasks, null, null, '2026-11-01');
    expect(bd.hasEnoughData).toBe(true);
    expect(bd.currentRemainingHours).toBe(0);
    expect(bd.predictedEndDate).toBeNull();
    expect(bd.actualCompletedDate).toBe('2026-10-25T00:00:00.000Z');
    const lastActual = bd.series.filter((p) => p.actualRemaining !== null).pop();
    expect(lastActual?.actualRemaining).toBe(0);

    const evm = computeEvm(tasks, [], null, null, '2026-11-01');
    expect(evm.hasEnoughData).toBe(true);
    expect(evm.SPI).toBe(1);
    expect(evm.CPI).toBe(1);
    expect(Number.isFinite(evm.SPI)).toBe(true);
    expect(Number.isFinite(evm.CPI)).toBe(true);
  });

  it('dùng actualHours làm cơ sở thay thế cho Burndown khi thiếu estimatedHours', () => {
    const tasks = [
      { id: '1', title: 'T1', status: 'DONE', estimatedHours: null, actualHours: 10, completedAt: '2026-11-03' },
      { id: '2', title: 'T2', status: 'IN_PROGRESS', estimatedHours: 0, actualHours: 10 },
    ];
    const bd = computeBurndown(tasks, '2026-11-01', '2026-11-11', '2026-11-05');
    expect(bd.hasEnoughData).toBe(true);
    expect(bd.insufficientData).toBe(true);
    expect(bd.totalEstimatedHours).toBe(20);
    expect(bd.currentRemainingHours).toBe(10);
    expect(bd.reasons.length).toBeGreaterThan(0);
  });

  it('AC ưu tiên actualHours, dùng WorkLog nếu lớn hơn, và cảnh báo chênh lệch > 25% hoặc CPI bất thường', () => {
    const tasks = [
      { id: '1', title: 'T1', status: 'DONE', estimatedHours: 100, actualHours: 20 },
    ];
    // actualHours (20) >= WorkLog (10) => AC dùng actualHours (20h), chênh lệch 50% (> 25%)
    const resActual = computeEvm(tasks, [{ hours: 10 }], '2026-11-01', '2026-11-11', '2026-11-06');
    expect(resActual.AC).toBe(20 * DEFAULT_EVM_HOURLY_RATE);
    expect(resActual.acSource).toBe('TASK_ACTUAL_HOURS');
    expect(resActual.CPI).toBe(5);
    expect(resActual.dataQualityWarnings.some((w) => w.includes('25%'))).toBe(true);

    // WorkLog (600) > actualHours (20) => AC dùng WorkLog (600h), CPI = 100/600 = 0.17 (< 0.2)
    const resWorklog = computeEvm(tasks, [{ hours: 600 }], '2026-11-01', '2026-11-11', '2026-11-06');
    expect(resWorklog.AC).toBe(600 * DEFAULT_EVM_HOURLY_RATE);
    expect(resWorklog.acSource).toBe('WORK_LOG');
    expect(resWorklog.CPI).toBe(0.17);
    expect(resWorklog.dataQualityWarnings.some((w) => w.includes('chỉ số bất thường, kiểm tra dữ liệu giờ công'))).toBe(true);

    // CPI > 5 => vẫn trả CPI và kèm cảnh báo bất thường
    const resHighCpi = computeEvm(
      [{ id: '1', title: 'T1', status: 'DONE', estimatedHours: 100, actualHours: 10 }],
      [{ hours: 10 }],
      '2026-11-01',
      '2026-11-11',
      '2026-11-06'
    );
    expect(resHighCpi.CPI).toBe(10);
    expect(resHighCpi.dataQualityWarnings.some((w) => w.includes('chỉ số bất thường, kiểm tra dữ liệu giờ công'))).toBe(true);
  });
});
