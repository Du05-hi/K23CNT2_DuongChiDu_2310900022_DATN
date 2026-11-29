import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
import {
  fallbackParseVoiceCommand,
  parseVoiceIntent,
  runWithAiMetaTracking,
  VoiceParsedResult,
} from '../src/services/geminiService';

// Giữ ngày tham chiếu cố định để đảm bảo tính tái lập của benchmark NLU
const EVAL_REFERENCE_DATE = new Date('2026-10-23T17:00:00+07:00');

interface NluSample {
  id: number;
  category: string;
  text: string;
  expected: {
    intent: 'CREATE_TASK' | 'SUMMARY' | 'FILTER';
    title: string | null;
    assignee: string | null;
    date: string | null;
    time: string | null;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' | null;
  };
}

interface SampleEvalRow {
  dataset: string;
  id: number;
  category: string;
  text: string;
  expectedIntent: string;
  actualIntent: string;
  intentOk: boolean;
  titleOk: boolean;
  titleSoftOk: boolean;
  assigneeOk: boolean;
  dateOk: boolean;
  timeOk: boolean;
  priorityOk: boolean;
  exactMatch: boolean;
  exactMatchSoft: boolean;
  latencyMs: number;
  actualTitle: string;
  actualAssignee: string;
  actualDate: string;
  actualTime: string;
  actualPriority: string;
  fellBack?: boolean;
  errors: string[];
}

function normalizeTitle(s?: string | null): string {
  if (!s) return '';
  return s
    .toLowerCase()
    .replace(/[.,!?;:"'()\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleSoft(s?: string | null): string {
  if (!s) return '';
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSoftTitleMatch(actual?: string | null, expected?: string | null): boolean {
  const a = normalizeTitleSoft(actual);
  const b = normalizeTitleSoft(expected);
  if (!a || !b) return a === b;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;

  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = b.split(' ').filter(Boolean);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const freqB = new Map<string, number>();
  for (const t of tokensB) {
    freqB.set(t, (freqB.get(t) || 0) + 1);
  }
  let overlap = 0;
  for (const t of tokensA) {
    const count = freqB.get(t) || 0;
    if (count > 0) {
      overlap++;
      freqB.set(t, count - 1);
    }
  }
  if (overlap === 0) return false;
  const precision = overlap / tokensA.length;
  const recall = overlap / tokensB.length;
  const f1 = (2 * precision * recall) / (precision + recall);
  return f1 >= 0.7;
}

function evaluateResult(
  datasetName: string,
  sample: NluSample,
  res: VoiceParsedResult,
  latencyMs: number,
  fellBack?: boolean
): SampleEvalRow {
  const exp = sample.expected;
  const errors: string[] = [];

  const intentOk = res.intent === exp.intent;
  if (!intentOk) errors.push(`intent(${exp.intent}!=${res.intent})`);

  let titleOk = true;
  let titleSoftOk = true;
  if (exp.title !== null) {
    titleOk = normalizeTitle(res.data?.title) === normalizeTitle(exp.title);
    titleSoftOk = isSoftTitleMatch(res.data?.title, exp.title);
    if (!titleOk) errors.push(`title("${exp.title}"!="${res.data?.title || ''}"${titleSoftOk ? ' [soft ok]' : ''})`);
  }

  let assigneeOk = true;
  if (exp.assignee !== null) {
    const actualAssignee = (res.data as any)?.assignee ?? null;
    const normActual = normalizeTitleSoft(actualAssignee);
    const normExp = normalizeTitleSoft(exp.assignee);
    assigneeOk = Boolean(
      normActual &&
        normExp &&
        (normActual === normExp || normActual.split(' ').includes(normExp))
    );
    if (!assigneeOk) errors.push(`assignee("${exp.assignee}"!="${actualAssignee ?? 'null'}")`);
  }

  let dateOk = true;
  if (exp.date !== null) {
    const actualDate = res.data?.date || res.data?.dueDate || '';
    dateOk = actualDate === exp.date;
    if (!dateOk) errors.push(`date(${exp.date}!=${actualDate})`);
  }

  let timeOk = true;
  if (exp.time !== null) {
    timeOk = (res.data?.time || '') === exp.time;
    if (!timeOk) errors.push(`time(${exp.time}!=${res.data?.time || ''})`);
  }

  let priorityOk = true;
  if (exp.priority !== null) {
    priorityOk = (res.data?.priority || '') === exp.priority;
    if (!priorityOk) errors.push(`priority(${exp.priority}!=${res.data?.priority || ''})`);
  }

  const exactMatch = intentOk && titleOk && assigneeOk && dateOk && timeOk && priorityOk;
  const exactMatchSoft = intentOk && titleSoftOk && assigneeOk && dateOk && timeOk && priorityOk;

  return {
    dataset: datasetName,
    id: sample.id,
    category: sample.category,
    text: sample.text,
    expectedIntent: exp.intent,
    actualIntent: res.intent,
    intentOk,
    titleOk,
    titleSoftOk,
    assigneeOk,
    dateOk,
    timeOk,
    priorityOk,
    exactMatch,
    exactMatchSoft,
    latencyMs,
    actualTitle: res.data?.title || '',
    actualAssignee: (res.data as any)?.assignee || '',
    actualDate: res.data?.date || '',
    actualTime: res.data?.time || '',
    actualPriority: res.data?.priority || '',
    fellBack,
    errors,
  };
}

function summarize(rows: SampleEvalRow[], samples: NluSample[]) {
  const total = rows.length;
  const intentCorrect = rows.filter((r) => r.intentOk).length;

  const titleTotal = samples.filter((s) => s.expected.title !== null).length;
  const titleCorrect = rows.filter((r, i) => samples[i].expected.title !== null && r.titleOk).length;
  const titleSoftCorrect = rows.filter((r, i) => samples[i].expected.title !== null && r.titleSoftOk).length;

  const assigneeTotal = samples.filter((s) => s.expected.assignee !== null).length;
  const assigneeCorrect = rows.filter((r, i) => samples[i].expected.assignee !== null && r.assigneeOk).length;

  const dateTotal = samples.filter((s) => s.expected.date !== null).length;
  const dateCorrect = rows.filter((r, i) => samples[i].expected.date !== null && r.dateOk).length;

  const timeTotal = samples.filter((s) => s.expected.time !== null).length;
  const timeCorrect = rows.filter((r, i) => samples[i].expected.time !== null && r.timeOk).length;

  const priorityTotal = samples.filter((s) => s.expected.priority !== null).length;
  const priorityCorrect = rows.filter((r, i) => samples[i].expected.priority !== null && r.priorityOk).length;

  const exactCount = rows.filter((r) => r.exactMatch).length;
  const exactSoftCount = rows.filter((r) => r.exactMatchSoft).length;
  const avgLatencyMs = rows.reduce((sum, r) => sum + r.latencyMs, 0) / Math.max(1, total);

  const pct = (a: number, b: number) => (b === 0 ? 'N/A' : `${((a / b) * 100).toFixed(1)}% (${a}/${b})`);

  return {
    total,
    intent: pct(intentCorrect, total),
    title: pct(titleCorrect, titleTotal),
    titleSoft: pct(titleSoftCorrect, titleTotal),
    assignee: pct(assigneeCorrect, assigneeTotal),
    date: pct(dateCorrect, dateTotal),
    time: pct(timeCorrect, timeTotal),
    priority: pct(priorityCorrect, priorityTotal),
    exactMatch: pct(exactCount, total),
    exactMatchSoft: pct(exactSoftCount, total),
    avgLatencyMs: avgLatencyMs.toFixed(3),
    exactCount,
    exactSoftCount,
    wrongRows: rows.filter((r) => !r.exactMatch),
  };
}

function csvEscape(val: string | number | boolean): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface DatasetRunResult {
  name: string;
  label: string;
  samples: NluSample[];
  fallbackRows: SampleEvalRow[];
  fbSummary: ReturnType<typeof summarize>;
  geminiRows: SampleEvalRow[];
  geminiSummary: ReturnType<typeof summarize> | null;
  geminiNote: string;
  geminiFallbackIds: number[];
}

async function evaluateDataset(
  name: string,
  label: string,
  filePath: string,
  hasKey: boolean
): Promise<DatasetRunResult> {
  const samples: NluSample[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  console.log(`\n=== ĐÁNH GIÁ NLU [${label}] (${samples.length} câu lệnh tiếng Việt) ===`);

  const fallbackRows: SampleEvalRow[] = [];
  for (const sample of samples) {
    const t0 = performance.now();
    const res = fallbackParseVoiceCommand(sample.text, undefined, EVAL_REFERENCE_DATE);
    const t1 = performance.now();
    fallbackRows.push(evaluateResult(name, sample, res, t1 - t0));
  }
  const fbSummary = summarize(fallbackRows, samples);
  console.log(`[Fallback Regex - ${label}]`, {
    intent: fbSummary.intent,
    titleExact: fbSummary.title,
    titleSoft: fbSummary.titleSoft,
    assignee: fbSummary.assignee,
    date: fbSummary.date,
    time: fbSummary.time,
    priority: fbSummary.priority,
    exactMatchStrict: fbSummary.exactMatch,
    exactMatchSoft: fbSummary.exactMatchSoft,
    avgLatencyMs: `${fbSummary.avgLatencyMs} ms`,
  });

  let geminiSummary: ReturnType<typeof summarize> | null = null;
  const geminiRows: SampleEvalRow[] = [];
  let geminiNote = 'Không có GEMINI_API_KEY hoặc đang bật --fallback-only nên chưa chạy Gemini trực tiếp.';
  const geminiFallbackIds: number[] = [];

  if (hasKey) {
    console.log(`Đang chạy Gemini cho bộ [${label}]...`);
    let consecutiveFallbacks = 0;
    let abortedEarly = false;
    let geminiLiveCalls = 0;

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const t0 = performance.now();
      let res: VoiceParsedResult = fallbackParseVoiceCommand(sample.text, undefined, EVAL_REFERENCE_DATE);
      let fellBack = true;

      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const tracked = await runWithAiMetaTracking(() =>
            parseVoiceIntent(sample.text, EVAL_REFERENCE_DATE)
          );
          res = tracked.result;
          fellBack = tracked.meta.source !== 'gemini';
          if (!fellBack) break;
        } catch {
          res = fallbackParseVoiceCommand(sample.text, undefined, EVAL_REFERENCE_DATE);
          fellBack = true;
        }
        if (attempt < 2) {
          // Đợi thêm để tránh rate limit 429 khi rơi về fallback
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      const t1 = performance.now();

      if (fellBack) {
        geminiFallbackIds.push(sample.id);
        consecutiveFallbacks++;
      } else {
        geminiLiveCalls++;
        consecutiveFallbacks = 0;
      }

      geminiRows.push(evaluateResult(name, sample, res, t1 - t0, fellBack));

      if ((i + 1) % 20 === 0 || i + 1 === samples.length) {
        console.log(`  [${label}] Tiến độ: ${i + 1}/${samples.length} (live: ${geminiLiveCalls}, fallback: ${geminiFallbackIds.length})`);
      }

      if (consecutiveFallbacks >= 5) {
        abortedEarly = true;
        geminiNote = `Dừng sớm ở câu ${i + 1}/${samples.length} do 5 lỗi/fallback liên tiếp sau retry (live: ${geminiLiveCalls}, fallback IDs: ${geminiFallbackIds.join(', ')}).`;
        break;
      }

      await new Promise((r) => setTimeout(r, 1500));
    }

    if (!abortedEarly) {
      geminiSummary = summarize(geminiRows, samples);
      geminiNote = `Đã chạy toàn bộ ${samples.length} câu qua parseVoiceIntent (Gemini live: ${geminiLiveCalls}, fallback: ${geminiFallbackIds.length}${geminiFallbackIds.length ? ` [ID: ${geminiFallbackIds.join(', ')}]` : ''}).`;
    } else {
      geminiSummary = summarize(geminiRows, samples.slice(0, geminiRows.length));
    }
    console.log(`[Gemini Parser - ${label}]`, geminiNote);
  }

  return {
    name,
    label,
    samples,
    fallbackRows,
    fbSummary,
    geminiRows,
    geminiSummary,
    geminiNote,
    geminiFallbackIds,
  };
}

async function run() {
  const fallbackOnly = process.argv.includes('--fallback-only');
  const hasKey = !fallbackOnly && Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10);

  const devResult = await evaluateDataset(
    'development',
    'Development (nluDataset.json)',
    path.resolve(__dirname, 'nluDataset.json'),
    hasKey
  );
  const heldoutResult = await evaluateDataset(
    'held-out',
    'Held-out (nluHeldout.json)',
    path.resolve(__dirname, 'nluHeldout.json'),
    hasKey
  );

  const outDir = path.resolve(__dirname, '../../docs/evaluation');
  fs.mkdirSync(outDir, { recursive: true });

  const csvHeader = [
    'dataset',
    'id',
    'category',
    'text',
    'expected_intent',
    'actual_intent',
    'intent_ok',
    'title_ok',
    'title_soft_ok',
    'assignee_ok',
    'date_ok',
    'time_ok',
    'priority_ok',
    'exact_match',
    'exact_match_soft',
    'latency_ms',
    'errors',
  ].join(',');

  const csvLines = [csvHeader];
  for (const r of [...devResult.fallbackRows, ...heldoutResult.fallbackRows]) {
    csvLines.push(
      [
        r.dataset,
        r.id,
        r.category,
        r.text,
        r.expectedIntent,
        r.actualIntent,
        r.intentOk,
        r.titleOk,
        r.titleSoftOk,
        r.assigneeOk,
        r.dateOk,
        r.timeOk,
        r.priorityOk,
        r.exactMatch,
        r.exactMatchSoft,
        r.latencyMs.toFixed(3),
        r.errors.join('; '),
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  fs.writeFileSync(path.join(outDir, 'nlu-eval.csv'), '\uFEFF' + csvLines.join('\n'), 'utf-8');

  const md: string[] = [];
  md.push('# Đánh giá thực nghiệm bộ phân tích câu lệnh tiếng Việt (NLU)');
  md.push('');
  md.push(`- **Bộ Development (\`nluDataset.json\`)**: ${devResult.samples.length} câu lệnh tiếng Việt.`);
  md.push(`- **Bộ Held-out (\`nluHeldout.json\`)**: ${heldoutResult.samples.length} câu lệnh tiếng Việt độc lập mới (không dùng để tinh chỉnh bộ fallback).`);
  md.push('- **Mốc thời gian tham chiếu**: `2026-10-23` (truyền cố định vào `fallbackParseVoiceCommand` và `parseVoiceIntent` để đảm bảo tính tái lập).');
  md.push('- **Cách tính khớp tiêu đề**: `Exact` (khớp chuỗi sau chuẩn hóa chữ thường + bỏ dấu câu) và `Soft` (bỏ dấu tiếng Việt, bỏ dấu câu, khớp nếu một chuỗi chứa chuỗi kia hoặc F1 token ≥ 0.7).');
  md.push('');
  md.push('## Bảng tổng hợp so sánh: Development vs Held-out | Strict vs Soft | Fallback vs Gemini');
  md.push('');
  md.push('| Bộ dữ liệu | Mô hình | Intent | Title (Exact) | Title (Soft) | Assignee | Date | Time | Priority | Exact Match (Strict) | Exact Match (Soft) | Độ trễ TB |');
  md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const ds of [devResult, heldoutResult]) {
    md.push(
      `| ${ds.name} (${ds.samples.length}) | Fallback Regex | ${ds.fbSummary.intent} | ${ds.fbSummary.title} | ${ds.fbSummary.titleSoft} | ${ds.fbSummary.assignee} | ${ds.fbSummary.date} | ${ds.fbSummary.time} | ${ds.fbSummary.priority} | **${ds.fbSummary.exactMatch}** | **${ds.fbSummary.exactMatchSoft}** | ${ds.fbSummary.avgLatencyMs} ms |`
    );
    if (ds.geminiSummary) {
      md.push(
        `| ${ds.name} (${ds.samples.length}) | Gemini (\`parseVoiceIntent\`) | ${ds.geminiSummary.intent} | ${ds.geminiSummary.title} | ${ds.geminiSummary.titleSoft} | ${ds.geminiSummary.assignee} | ${ds.geminiSummary.date} | ${ds.geminiSummary.time} | ${ds.geminiSummary.priority} | **${ds.geminiSummary.exactMatch}** | **${ds.geminiSummary.exactMatchSoft}** | ${ds.geminiSummary.avgLatencyMs} ms |`
      );
    }
  }
  md.push('');

  for (const ds of [devResult, heldoutResult]) {
    md.push(`## Bộ ${ds.label}`);
    md.push('');
    md.push('| Chỉ số | `fallbackParseVoiceCommand` (Regex) | `parseVoiceIntent` (Gemini) |');
    md.push('|---|---:|---:|');
    md.push(`| Độ chính xác Ý định (\`intent\`) | ${ds.fbSummary.intent} | ${ds.geminiSummary ? ds.geminiSummary.intent : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Tiêu đề — Exact (\`title\`) | ${ds.fbSummary.title} | ${ds.geminiSummary ? ds.geminiSummary.title : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Tiêu đề — Soft (F1 >= 0.7 / chứa nhau) | ${ds.fbSummary.titleSoft} | ${ds.geminiSummary ? ds.geminiSummary.titleSoft : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Người thực hiện (\`assignee\`) | ${ds.fbSummary.assignee} | ${ds.geminiSummary ? ds.geminiSummary.assignee : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Ngày (\`date\`) | ${ds.fbSummary.date} | ${ds.geminiSummary ? ds.geminiSummary.date : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Giờ (\`time\`) | ${ds.fbSummary.time} | ${ds.geminiSummary ? ds.geminiSummary.time : 'Chưa chạy'} |`);
    md.push(`| Độ chính xác Độ ưu tiên (\`priority\`) | ${ds.fbSummary.priority} | ${ds.geminiSummary ? ds.geminiSummary.priority : 'Chưa chạy'} |`);
    md.push(`| **Khớp toàn phần — Strict** | **${ds.fbSummary.exactMatch}** | **${ds.geminiSummary ? ds.geminiSummary.exactMatch : 'Chưa chạy'}** |`);
    md.push(`| **Khớp toàn phần — Soft** | **${ds.fbSummary.exactMatchSoft}** | **${ds.geminiSummary ? ds.geminiSummary.exactMatchSoft : 'Chưa chạy'}** |`);
    md.push(`| Thời gian xử lý trung bình | ${ds.fbSummary.avgLatencyMs} ms/câu | ${ds.geminiSummary ? `${ds.geminiSummary.avgLatencyMs} ms/câu` : 'Chưa chạy'} |`);
    md.push('');
    md.push(`> **Ghi chú Gemini (${ds.name})**: ${ds.geminiNote}`);
    md.push('');
    md.push(`### Phân tích theo nhóm — ${ds.label} (Fallback Regex)`);
    md.push('');
    md.push('| Nhóm câu lệnh | Số câu | Exact Match | Intent đúng |');
    md.push('|---|---:|---:|---:|');
    const categories = Array.from(new Set(ds.samples.map((s) => s.category)));
    for (const cat of categories) {
      const catRows = ds.fallbackRows.filter((r) => r.category === cat);
      const catExact = catRows.filter((r) => r.exactMatch).length;
      const catIntent = catRows.filter((r) => r.intentOk).length;
      md.push(`| \`${cat}\` | ${catRows.length} | ${((catExact / catRows.length) * 100).toFixed(1)}% (${catExact}/${catRows.length}) | ${((catIntent / catRows.length) * 100).toFixed(1)}% (${catIntent}/${catRows.length}) |`);
    }
    md.push('');
    md.push(`### Các câu sai ở Fallback Regex — ${ds.label} (${ds.fbSummary.wrongRows.length} câu)`);
    md.push('');
    md.push('| ID | Nhóm | Câu lệnh gốc | Lỗi phát hiện |');
    md.push('|---:|---|---|---|');
    for (const r of ds.fbSummary.wrongRows) {
      md.push(`| ${r.id} | \`${r.category}\` | ${r.text.replace(/\|/g, '\\|')} | ${r.errors.join(', ').replace(/\|/g, '\\|')} |`);
    }
    md.push('');
  }

  md.push('## Nhận xét & Hạn chế');
  md.push('');
  md.push('- **Mức độ học thuộc của bộ Fallback Regex**: Khoảng chênh giữa bộ Development (được dùng để tinh chỉnh rule) và bộ Held-out độc lập cho thấy bộ Regex có hiện tượng khớp theo mẫu câu quen thuộc; trên câu lệnh mới tự nhiên, tỷ lệ khớp toàn phần giảm rõ rệt.');
  md.push('- **Cỡ mẫu còn nhỏ**: 100 câu Development và 60 câu Held-out (riêng nhóm có người thực hiện chỉ 9–10 câu/bộ) nên sai số thống kê còn lớn; mỗi câu sai làm tỷ lệ biến động 1–11% ở từng trường.');
  md.push('- **Khớp mềm (Soft) vs Khớp tuyệt đối (Strict)**: Chỉ số Soft (chuẩn hóa không dấu, F1 token ≥ 0.7 hoặc chuỗi chứa nhau) giúp đánh giá công bằng hơn khi LLM rút gọn hoặc diễn đạt lại tiêu đề tương đương ngữ nghĩa so với nhãn chuẩn.');
  md.push('- **Tốc độ vs Độ linh hoạt**: Fallback Regex xử lý cục bộ < 1 ms/câu, còn Gemini cần ~1.5–3 s/câu và phụ thuộc mạng/quota API.');

  fs.writeFileSync(path.join(outDir, 'nlu-eval.md'), md.join('\n'), 'utf-8');
  console.log('\nĐã xuất báo cáo NLU vào docs/evaluation/nlu-eval.md và nlu-eval.csv');
}

run().catch((err) => {
  console.error('Lỗi eval:nlu:', err);
  process.exit(1);
});
