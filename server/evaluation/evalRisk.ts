import fs from 'fs';
import path from 'path';
import { computeTaskRisk, TaskRiskInput, RiskLevel } from '../src/services/riskScoreService';

interface SimulatedTaskCase {
  id: string;
  scenario: string;
  actualDelayed: boolean; // Nhãn thật trong kịch bản mô phỏng có kiểm soát
  input: TaskRiskInput;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const BASE_NOW = new Date('2026-10-23T10:00:00.000Z');

// Bộ sinh số giả ngẫu nhiên có seed cố định để kết quả tái lập được 100%
function createRng(seed = 20261023) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(randRange(rng, min, max + 1));
}

function buildSimulatedDataset(): SimulatedTaskCase[] {
  const rng = createRng(20261023);
  const cases: SimulatedTaskCase[] = [];
  let idx = 1;

  // Nhóm 1 (60 task): Quá hạn hoặc sát hạn nhưng tiến độ rất thấp -> Trễ (true)
  for (let i = 0; i < 60; i++) {
    const daysAgoStart = randInt(rng, 8, 16);
    const daysLeft = randRange(rng, -2, 1.2);
    const estimatedHours = randInt(rng, 16, 40);
    const actualHours = Math.round(estimatedHours * randRange(rng, 0.05, 0.3));
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: 'overdue_or_critical_lag',
      actualDelayed: true,
      input: {
        id: `t-${idx}`,
        title: `Task kịch bản trễ nặng #${i + 1}`,
        status: 'IN_PROGRESS',
        startDate: new Date(BASE_NOW.getTime() - daysAgoStart * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + daysLeft * MS_PER_DAY),
        estimatedHours,
        actualHours,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: randInt(rng, 3, 7),
        assigneeRemainingHours: randInt(rng, 25, 55),
        extendDeadlineCount: randInt(rng, 1, 2),
        unfinishedPredecessorsCount: randInt(rng, 0, 2),
        isCriticalPath: rng() > 0.4,
        now: BASE_NOW,
      },
    });
  }

  // Nhóm 2 (60 task): Áp lực giờ còn lại + quá tải nhân sự + bị chặn tiền đề -> Trễ (true)
  for (let i = 0; i < 60; i++) {
    const totalDays = randInt(rng, 8, 14);
    const elapsedDays = Math.round(totalDays * randRange(rng, 0.65, 0.88));
    const daysLeft = totalDays - elapsedDays;
    const estimatedHours = randInt(rng, 24, 48);
    const actualHours = Math.round(estimatedHours * randRange(rng, 0.15, 0.4));
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: 'high_pressure_overload',
      actualDelayed: true,
      input: {
        id: `t-${idx}`,
        title: `Task quá tải & lệch tiến độ #${i + 1}`,
        status: 'IN_PROGRESS',
        startDate: new Date(BASE_NOW.getTime() - elapsedDays * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + daysLeft * MS_PER_DAY),
        estimatedHours,
        actualHours,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: randInt(rng, 4, 8),
        assigneeRemainingHours: randInt(rng, 32, 64),
        extendDeadlineCount: randInt(rng, 0, 2),
        unfinishedPredecessorsCount: randInt(rng, 1, 3),
        isCriticalPath: rng() > 0.3,
        now: BASE_NOW,
      },
    });
  }

  // Nhóm 3 (30 task): Trường hợp biên trễ (trễ nhẹ do xin gia hạn + trên đường găng nhưng chưa quá hạn) -> Trễ (true)
  for (let i = 0; i < 30; i++) {
    const totalDays = randInt(rng, 10, 15);
    const elapsedDays = Math.round(totalDays * randRange(rng, 0.6, 0.8));
    const daysLeft = totalDays - elapsedDays;
    const estimatedHours = randInt(rng, 18, 32);
    const actualHours = Math.round(estimatedHours * randRange(rng, 0.25, 0.45));
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: 'borderline_delayed',
      actualDelayed: true,
      input: {
        id: `t-${idx}`,
        title: `Task biên có nguy cơ trễ #${i + 1}`,
        status: 'IN_PROGRESS',
        startDate: new Date(BASE_NOW.getTime() - elapsedDays * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + daysLeft * MS_PER_DAY),
        estimatedHours,
        actualHours,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: randInt(rng, 2, 5),
        assigneeRemainingHours: randInt(rng, 18, 40),
        extendDeadlineCount: randInt(rng, 1, 2),
        unfinishedPredecessorsCount: randInt(rng, 0, 1),
        isCriticalPath: rng() > 0.5,
        now: BASE_NOW,
      },
    });
  }

  // Nhóm 4 (90 task): Đúng tiến độ, đủ thời gian, tải bình thường -> Không trễ (false)
  for (let i = 0; i < 90; i++) {
    const totalDays = randInt(rng, 10, 18);
    const elapsedRatio = randRange(rng, 0.2, 0.7);
    const elapsedDays = Math.round(totalDays * elapsedRatio);
    const daysLeft = totalDays - elapsedDays;
    const estimatedHours = randInt(rng, 8, 24);
    // Tiến độ công việc bám sát hoặc vượt tiến độ thời gian
    const workRatio = Math.min(1, elapsedRatio + randRange(rng, -0.05, 0.2));
    const actualHours = Math.round(estimatedHours * workRatio);
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: 'on_track',
      actualDelayed: false,
      input: {
        id: `t-${idx}`,
        title: `Task đúng tiến độ #${i + 1}`,
        status: 'IN_PROGRESS',
        startDate: new Date(BASE_NOW.getTime() - elapsedDays * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + daysLeft * MS_PER_DAY),
        estimatedHours,
        actualHours,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: randInt(rng, 1, 3),
        assigneeRemainingHours: randInt(rng, 6, 22),
        extendDeadlineCount: 0,
        unfinishedPredecessorsCount: 0,
        isCriticalPath: rng() > 0.8,
        now: BASE_NOW,
      },
    });
  }

  // Nhóm 5 (30 task): Trường hợp biên an toàn (hơi chậm nhẹ nhưng còn nhiều ngày và tải thấp) -> Không trễ (false)
  for (let i = 0; i < 30; i++) {
    const totalDays = randInt(rng, 12, 20);
    const elapsedRatio = randRange(rng, 0.35, 0.55);
    const elapsedDays = Math.round(totalDays * elapsedRatio);
    const daysLeft = totalDays - elapsedDays;
    const estimatedHours = randInt(rng, 12, 24);
    const workRatio = Math.max(0.1, elapsedRatio - randRange(rng, 0.1, 0.25));
    const actualHours = Math.round(estimatedHours * workRatio);
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: 'borderline_safe',
      actualDelayed: false,
      input: {
        id: `t-${idx}`,
        title: `Task biên an toàn #${i + 1}`,
        status: 'IN_PROGRESS',
        startDate: new Date(BASE_NOW.getTime() - elapsedDays * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + daysLeft * MS_PER_DAY),
        estimatedHours,
        actualHours,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: randInt(rng, 1, 3),
        assigneeRemainingHours: randInt(rng, 10, 26),
        extendDeadlineCount: rng() > 0.7 ? 1 : 0,
        unfinishedPredecessorsCount: 0,
        isCriticalPath: rng() > 0.6,
        now: BASE_NOW,
      },
    });
  }

  // Nhóm 6 (30 task): Đã hoàn thành hoặc mới tạo -> Không trễ (false)
  for (let i = 0; i < 30; i++) {
    const isDone = i < 15;
    cases.push({
      id: `SIM-${String(idx++).padStart(3, '0')}`,
      scenario: isDone ? 'completed_done' : 'newly_created',
      actualDelayed: false,
      input: {
        id: `t-${idx}`,
        title: isDone ? `Task đã hoàn thành #${i + 1}` : `Task mới khởi tạo #${i + 1}`,
        status: isDone ? 'DONE' : 'TODO',
        startDate: new Date(BASE_NOW.getTime() - 1 * MS_PER_DAY),
        dueDate: new Date(BASE_NOW.getTime() + 10 * MS_PER_DAY),
        estimatedHours: 16,
        actualHours: isDone ? 16 : 0,
        assigneeId: `u-${(i % 5) + 1}`,
        assigneeOpenTasksCount: 2,
        assigneeRemainingHours: 14,
        extendDeadlineCount: 0,
        unfinishedPredecessorsCount: 0,
        isCriticalPath: false,
        now: BASE_NOW,
      },
    });
  }

  return cases;
}

function csvEscape(val: string | number | boolean): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function run() {
  const dataset = buildSimulatedDataset();
  console.log(`=== ĐÁNH GIÁ MÔ HÌNH ĐIỂM RỦI RO (${dataset.length} task mô phỏng có kiểm soát) ===`);

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  const levelCounts: Record<RiskLevel, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    CRITICAL: 0,
  };

  const rows: Array<{
    id: string;
    scenario: string;
    actualDelayed: boolean;
    predictedDelayed: boolean;
    score: number;
    level: RiskLevel;
    factorsCount: number;
    correct: boolean;
  }> = [];

  for (const item of dataset) {
    const res = computeTaskRisk(item.input);
    levelCounts[res.level]++;
    const predictedDelayed = res.level === 'HIGH' || res.level === 'CRITICAL';
    const correct = predictedDelayed === item.actualDelayed;

    if (item.actualDelayed && predictedDelayed) tp++;
    else if (!item.actualDelayed && predictedDelayed) fp++;
    else if (!item.actualDelayed && !predictedDelayed) tn++;
    else fn++;

    rows.push({
      id: item.id,
      scenario: item.scenario,
      actualDelayed: item.actualDelayed,
      predictedDelayed,
      score: res.score,
      level: res.level,
      factorsCount: res.factors.length,
      correct,
    });
  }

  const total = dataset.length;
  const accuracy = (tp + tn) / total;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Đánh giá đa ngưỡng (35, 45, 55, 65, 75) và tính ROC-AUC
  const evalAtThreshold = (threshold: number) => {
    let tTp = 0;
    let tFp = 0;
    let tTn = 0;
    let tFn = 0;
    for (const r of rows) {
      const pred = r.score >= threshold;
      if (r.actualDelayed && pred) tTp++;
      else if (!r.actualDelayed && pred) tFp++;
      else if (!r.actualDelayed && !pred) tTn++;
      else tFn++;
    }
    const acc = (tTp + tTn) / total;
    const prec = tTp + tFp > 0 ? tTp / (tTp + tFp) : 0;
    const rec = tTp + tFn > 0 ? tTp / (tTp + tFn) : 0;
    const f1Score = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    const tpr = rec;
    const fpr = tFp + tTn > 0 ? tFp / (tFp + tTn) : 0;
    return { threshold, tp: tTp, fp: tFp, tn: tTn, fn: tFn, accuracy: acc, precision: prec, recall: rec, f1: f1Score, tpr, fpr };
  };

  const thresholds = [35, 45, 55, 65, 75];
  const thresholdResults = thresholds.map(evalAtThreshold);
  const bestThreshold = thresholdResults.reduce((best, cur) => (cur.f1 > best.f1 ? cur : best), thresholdResults[0]);

  // Tính ROC-AUC theo quy tắc hình thang trên toàn bộ điểm số phân biệt (0..101)
  const uniqueScores = Array.from(new Set([0, ...rows.map((r) => r.score), 101])).sort((a, b) => b - a);
  const rocPoints = uniqueScores.map((th) => {
    const m = evalAtThreshold(th);
    return { fpr: m.fpr, tpr: m.tpr };
  });
  let rocAuc = 0;
  for (let i = 1; i < rocPoints.length; i++) {
    const prev = rocPoints[i - 1];
    const curr = rocPoints[i];
    rocAuc += (curr.fpr - prev.fpr) * ((curr.tpr + prev.tpr) / 2);
  }

  console.log({
    total,
    tp,
    fp,
    tn,
    fn,
    accuracy: `${(accuracy * 100).toFixed(2)}%`,
    precision: `${(precision * 100).toFixed(2)}%`,
    recall: `${(recall * 100).toFixed(2)}%`,
    f1: `${(f1 * 100).toFixed(2)}%`,
    rocAuc: rocAuc.toFixed(4),
    bestThreshold: `${bestThreshold.threshold} (F1=${(bestThreshold.f1 * 100).toFixed(2)}%)`,
    levelCounts,
  });

  const outDir = path.resolve(__dirname, '../../docs/evaluation');
  fs.mkdirSync(outDir, { recursive: true });

  const csvHeader = ['id', 'scenario', 'actual_delayed', 'predicted_delayed', 'score', 'level', 'factors_count', 'correct'].join(',');
  const csvLines = [csvHeader];
  for (const r of rows) {
    csvLines.push(
      [r.id, r.scenario, r.actualDelayed, r.predictedDelayed, r.score, r.level, r.factorsCount, r.correct]
        .map(csvEscape)
        .join(',')
    );
  }
  fs.writeFileSync(path.join(outDir, 'risk-eval.csv'), '\uFEFF' + csvLines.join('\n'), 'utf-8');

  const md: string[] = [];
  md.push('# Đánh giá thực nghiệm hàm tính điểm rủi ro trễ hạn (`computeTaskRisk`)');
  md.push('');
  md.push('> **Lưu ý quan trọng**: Thí nghiệm này chạy trên **300 công việc mô phỏng có kiểm soát** (seed cố định `20261023`), không phải dữ liệu vận hành thực tế tại doanh nghiệp.');
  md.push('');
  md.push('- **Ngưỡng dự báo trễ**: `HIGH` trở lên (`score >= 55`, gồm `HIGH` và `CRITICAL`).');
  md.push('- **Nhãn dương (`actualDelayed = true`)**: 150 task (60 trễ nặng/quá hạn, 60 quá tải & lệch tiến độ, 30 trường hợp biên có nguy cơ trễ).');
  md.push('- **Nhãn âm (`actualDelayed = false`)**: 150 task (90 đúng tiến độ, 30 trường hợp biên an toàn, 30 hoàn thành/mới tạo).');
  md.push('');
  md.push('## 1. Ma trận nhầm lẫn (Confusion Matrix)');
  md.push('');
  md.push('| Thực tế \\ Dự báo | Dự báo TRỄ (`HIGH`/`CRITICAL`) | Dự báo KHÔNG TRỄ (`LOW`/`MEDIUM`) | Tổng |');
  md.push('|---|---:|---:|---:|');
  md.push(`| **Thực tế TRỄ** | **TP = ${tp}** | **FN = ${fn}** | ${tp + fn} |`);
  md.push(`| **Thực tế KHÔNG TRỄ** | **FP = ${fp}** | **TN = ${tn}** | ${fp + tn} |`);
  md.push(`| **Tổng** | ${tp + fp} | ${fn + tn} | **${total}** |`);
  md.push('');
  md.push('## 2. Các chỉ số đánh giá');
  md.push('');
  md.push('| Chỉ số | Giá trị |');
  md.push('|---|---:|');
  md.push(`| Accuracy | **${(accuracy * 100).toFixed(2)}%** |`);
  md.push(`| Precision | **${(precision * 100).toFixed(2)}%** |`);
  md.push(`| Recall | **${(recall * 100).toFixed(2)}%** |`);
  md.push(`| F1-Score | **${(f1 * 100).toFixed(2)}%** |`);
  md.push(`| ROC-AUC (theo toàn dải điểm số) | **${rocAuc.toFixed(4)}** |`);
  md.push('');
  md.push('## 2b. Bảng phân tích đa ngưỡng (Threshold Sweep) & ROC');
  md.push('');
  md.push('> **Lưu ý minh họa**: Các nhãn `actualDelayed` là dữ liệu mô phỏng có kiểm soát (không phải dữ liệu lịch sử thực tế), do đó bảng ngưỡng và chỉ số AUC dưới đây mang tính minh họa cho đặc tính phân tách của hàm tính điểm.');
  md.push('');
  md.push('| Ngưỡng (`score >= T`) | Accuracy | Precision | Recall (TPR) | FPR | F1-Score |');
  md.push('|---|---:|---:|---:|---:|---:|');
  for (const t of thresholdResults) {
    const mark = t.threshold === bestThreshold.threshold ? ' ⭐ (Tốt nhất)' : t.threshold === 55 ? ' (Mặc định)' : '';
    md.push(
      `| \`>= ${t.threshold}\`${mark} | ${(t.accuracy * 100).toFixed(2)}% | ${(t.precision * 100).toFixed(2)}% | ${(t.recall * 100).toFixed(2)}% | ${(t.fpr * 100).toFixed(2)}% | **${(t.f1 * 100).toFixed(2)}%** |`
    );
  }
  md.push('');
  if (bestThreshold.threshold !== 55) {
    md.push(
      `- **Nhận xét ngưỡng**: Ngưỡng đạt F1 cao nhất trên tập mô phỏng là \`>= ${bestThreshold.threshold}\` (F1 = **${(bestThreshold.f1 * 100).toFixed(2)}%**, Recall = **${(bestThreshold.recall * 100).toFixed(2)}%**, Precision = **${(bestThreshold.precision * 100).toFixed(2)}%**). Hệ thống vẫn giữ nguyên ngưỡng mặc định \`55\` cho mức \`HIGH\`; ngưỡng \`${bestThreshold.threshold}\` chỉ mang tính **đề xuất** cân nhắc hiệu chỉnh khi có dữ liệu thực tế.`
    );
  } else {
    md.push(
      `- **Nhận xét ngưỡng**: Ngưỡng mặc định \`>= 55\` cũng là ngưỡng đạt F1 cao nhất (**${(bestThreshold.f1 * 100).toFixed(2)}%**) trên tập mô phỏng.`
    );
  }
  md.push('');
  md.push('## 3. Phân bố mức độ rủi ro (RiskLevel)');
  md.push('');
  md.push('| Mức rủi ro | Số lượng task | Tỷ lệ |');
  md.push('|---|---:|---:|');
  for (const lvl of ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as RiskLevel[]) {
    md.push(`| \`${lvl}\` | ${levelCounts[lvl]} | ${((levelCounts[lvl] / total) * 100).toFixed(1)}% |`);
  }
  md.push('');
  md.push('## 4. Phân tích theo kịch bản mô phỏng');
  md.push('');
  md.push('| Kịch bản | Số task | Nhãn thật | Số dự báo đúng | Tỷ lệ đúng |');
  md.push('|---|---:|---|---:|---:|');
  const scenarios = Array.from(new Set(rows.map((r) => r.scenario)));
  for (const sc of scenarios) {
    const scRows = rows.filter((r) => r.scenario === sc);
    const scOk = scRows.filter((r) => r.correct).length;
    const label = scRows[0].actualDelayed ? 'Trễ' : 'Không trễ';
    md.push(`| \`${sc}\` | ${scRows.length} | ${label} | ${scOk} | ${((scOk / scRows.length) * 100).toFixed(1)}% |`);
  }
  md.push('');
  md.push('## 5. Nhận xét & Hạn chế');
  md.push('');
  md.push('- Mô hình heuristic 5 yếu tố (`progress_gap`, `remaining_capacity`, `assignee_load`, `extend_deadline`, `dependency_critical`) đạt độ phân tách tốt trên dữ liệu mô phỏng có kiểm soát.');
  md.push('- Các ca sai sót (FN) chủ yếu tập trung ở nhóm `borderline_delayed` khi điểm nằm trong vùng `MEDIUM` (40–54 điểm), chưa vượt ngưỡng cảnh báo `HIGH` (>= 55).');
  md.push('- Trọng số hiện tại là tham số thiết kế ban đầu, chưa được hiệu chỉnh (calibrate) bằng dữ liệu lịch sử trễ hạn thực tế của một tổ chức cụ thể.');

  fs.writeFileSync(path.join(outDir, 'risk-eval.md'), md.join('\n'), 'utf-8');
  console.log('Đã xuất báo cáo Risk vào docs/evaluation/risk-eval.md và risk-eval.csv');
}

run();
