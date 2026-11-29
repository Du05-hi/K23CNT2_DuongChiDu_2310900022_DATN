import dns from 'dns';
import { GoogleGenerativeAI, GenerationConfig } from '@google/generative-ai';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'crypto';
import { env, geminiModels } from '../config/env';

// Ưu tiên IPv4 để tránh lỗi UND_ERR_CONNECT_TIMEOUT của Node fetch trên Windows
dns.setDefaultResultOrder('ipv4first');

export interface AiMeta {
  source: 'gemini' | 'fallback';
  model?: string;
}

const aiMetaStorage = new AsyncLocalStorage<{ meta: AiMeta }>();

export async function runWithAiMetaTracking<T>(
  fn: () => Promise<T>
): Promise<{ result: T; meta: AiMeta }> {
  const store: { meta: AiMeta } = { meta: { source: 'fallback' } };
  const result = await aiMetaStorage.run(store, fn);
  return { result, meta: store.meta };
}

export function getCurrentAiMeta(): AiMeta {
  return aiMetaStorage.getStore()?.meta || { source: 'fallback' };
}

/**
 * Kiểm tra kết nối Gemini khi server khởi động (không chặn khởi động).
 */
export async function verifyGeminiOnStartup(): Promise<void> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.warn('⚠️  Gemini chưa sẵn sàng: thiếu GEMINI_API_KEY.');
    return;
  }

  const defaultModel = env.GEMINI_DEFAULT_MODEL?.trim() || geminiModels[0];
  if (!defaultModel) {
    console.warn('⚠️  Gemini chưa sẵn sàng: chưa cấu hình GEMINI_DEFAULT_MODEL hoặc GEMINI_MODELS.');
    return;
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: defaultModel,
      generationConfig: { maxOutputTokens: 8, temperature: 0 },
    });
    const result = await callWithTimeout(model.generateContent('OK'), 8_000);
    const text = result.response.text()?.trim();
    if (text) {
      console.log(`✅ Gemini sẵn sàng (model ${defaultModel})`);
      return;
    }
    console.warn(`⚠️  Gemini cảnh báo (model ${defaultModel}): phản hồi rỗng.`);
  } catch (err: any) {
    const status = Number(err?.status || err?.statusCode || 0);
    const msg = String(err?.message || err || '');
    const lower = msg.toLowerCase();

    if (status === 404 || lower.includes('404') || lower.includes('not found')) {
      console.warn(`⚠️  Gemini lỗi 404 (sai tên model ${defaultModel}).`);
    } else if (status === 429 || status === 503 || lower.includes('429') || lower.includes('503') || lower.includes('overloaded') || lower.includes('high demand')) {
      console.warn(`⚠️  Gemini lỗi ${status || '429/503'} (model ${defaultModel} đang quá tải hoặc hết hạn mức).`);
    } else if (status === 401 || status === 403 || lower.includes('api key')) {
      console.warn(`⚠️  Gemini lỗi xác thực (${status || '401/403'}): khóa API không hợp lệ hoặc bị từ chối.`);
    } else {
      const shortMsg = msg.split(/\r?\n/)[0].slice(0, 140);
      console.warn(`⚠️  Gemini chưa sẵn sàng (model ${defaultModel}): ${shortMsg}`);
    }
  }
}

export function markAiFallback(): void {
  const store = aiMetaStorage.getStore();
  if (store) {
    store.meta = { source: 'fallback' };
  }
}

function markAiGemini(model: string): void {
  const store = aiMetaStorage.getStore();
  if (store) {
    store.meta = { source: 'gemini', model };
  }
}

const getGeminiApiKey = (): string => {
  const key = env.GEMINI_API_KEY?.trim() || '';
  if (!key || key.includes('your_gemini_api_key')) return '';
  return key;
};

// In-memory cache (TTL 5 phút)
const CACHE_TTL_MS = 5 * 60 * 1000;
const aiResponseCache = new Map<string, { text: string; modelUsed: string; expiresAt: number }>();

const buildCacheKey = (prompt: unknown, generationConfig?: GenerationConfig): string => {
  const payload = JSON.stringify({ prompt, generationConfig: generationConfig || null });
  return createHash('sha256').update(payload).digest('hex');
};

// Circuit breaker: 5 lỗi liên tiếp trong 60s -> bỏ qua Gemini trong 60s
const CIRCUIT_WINDOW_MS = 60 * 1000;
const CIRCUIT_OPEN_MS = 60 * 1000;
const CIRCUIT_FAILURE_THRESHOLD = 5;
let failureTimestamps: number[] = [];
let circuitOpenUntil = 0;

const recordGeminiSuccess = (): void => {
  failureTimestamps = [];
  circuitOpenUntil = 0;
};

const recordGeminiFailure = (): void => {
  const now = Date.now();
  failureTimestamps = failureTimestamps.filter((ts) => now - ts <= CIRCUIT_WINDOW_MS);
  failureTimestamps.push(now);
  if (failureTimestamps.length >= CIRCUIT_FAILURE_THRESHOLD) {
    circuitOpenUntil = now + CIRCUIT_OPEN_MS;
    console.warn('[Gemini] Circuit breaker kích hoạt (5 lỗi liên tiếp/60s). Tạm chuyển sang Smart Fallback trong 60s.');
  }
};

const isRetryableError = (err: any): boolean => {
  const status = Number(err?.status || err?.statusCode || 0);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('timeout') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('503') ||
    msg.includes('429')
  );
};

const isModelUnsupportedOrNotFound = (err: any): boolean => {
  const status = Number(err?.status || err?.statusCode || 0);
  if (status === 404) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('404') || msg.includes('not found') || msg.includes('not supported');
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const callWithTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Gemini request timeout sau ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * Gọi Gemini với retry exponential backoff + jitter, timeout 20s, circuit breaker và cache 5 phút.
 */
export async function generateContentWithFallback(
  prompt: string | any,
  options?: {
    generationConfig?: GenerationConfig;
    preferredModel?: string;
    useCache?: boolean;
  }
): Promise<{ text: string; modelUsed: string }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    markAiFallback();
    throw new Error('GEMINI_API_KEY chưa được cấu hình trong môi trường hệ thống.');
  }

  if (options?.useCache) {
    const cacheKey = buildCacheKey(prompt, options.generationConfig);
    const cached = aiResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      markAiGemini(cached.modelUsed);
      return { text: cached.text, modelUsed: cached.modelUsed };
    }
    if (cached) aiResponseCache.delete(cacheKey);
  }

  if (Date.now() < circuitOpenUntil) {
    markAiFallback();
    throw new Error('Gemini circuit breaker đang mở, sử dụng Smart Fallback.');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelsToTry = Array.from(
    new Set(
      [
        ...(options?.preferredModel && geminiModels.includes(options.preferredModel) ? [options.preferredModel] : []),
        ...geminiModels,
      ].filter(Boolean)
    )
  );

  const MAX_ATTEMPTS = 3;
  const REQUEST_TIMEOUT_MS = 20_000;
  let lastError: any = null;

  for (const m of modelsToTry) {
    const model = genAI.getGenerativeModel({
      model: m,
      ...(options?.generationConfig ? { generationConfig: options.generationConfig } : {}),
    });

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const result = await callWithTimeout(model.generateContent(prompt), REQUEST_TIMEOUT_MS);
        const text = result.response.text();
        if (text && text.trim()) {
          const trimmed = text.trim();
          recordGeminiSuccess();
          markAiGemini(m);
          if (options?.useCache) {
            aiResponseCache.set(buildCacheKey(prompt, options.generationConfig), {
              text: trimmed,
              modelUsed: m,
              expiresAt: Date.now() + CACHE_TTL_MS,
            });
          }
          return { text: trimmed, modelUsed: m };
        }
        throw new Error('Phản hồi Gemini rỗng.');
      } catch (err: any) {
        lastError = err;
        const shortMsg = String(err?.message || err).split(/\r?\n/)[0].slice(0, 180);
        console.warn(`[Gemini] Model ${m} lỗi (lần ${attempt}/${MAX_ATTEMPTS}): ${shortMsg}`);

        if (isModelUnsupportedOrNotFound(err)) {
          break; // Chuyển sang model kế tiếp ngay
        }
        if (!isRetryableError(err) || attempt === MAX_ATTEMPTS) {
          break;
        }
        const baseDelay = 500 * Math.pow(2, attempt - 1);
        const jitter = Math.floor(Math.random() * 300);
        await sleep(baseDelay + jitter);
      }
    }
  }

  recordGeminiFailure();
  markAiFallback();
  throw lastError || new Error('Không thể kết nối đến các mô hình Gemini.');
}

const normalizeString = (value: string | null | undefined, fallback: string): string => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || fallback;
};

const normalizeTaskSummaryInput = (task: Partial<TaskSummaryInput>): TaskSummaryInput => ({
  id: task.id || 'task-unknown',
  title: normalizeString(task.title, 'Công việc chưa đặt tên'),
  status: normalizeString(task.status, 'TODO'),
  priority: normalizeString(task.priority, 'MEDIUM'),
  dueDate: task.dueDate ?? null,
  assigneeName: task.assigneeName ?? 'Chưa phân công',
  estimatedHours: typeof task.estimatedHours === 'number' ? task.estimatedHours : 0,
  actualHours: typeof task.actualHours === 'number' ? task.actualHours : 0,
});

const normalizePersonalWorkInsightInput = (task: Partial<PersonalWorkInsightInput>): PersonalWorkInsightInput => ({
  ...normalizeTaskSummaryInput(task as Partial<TaskSummaryInput>),
  projectName: normalizeString(task.projectName, 'Không xác định'),
});

export interface SubTaskSuggestion {
  title: string;
  estimatedHours: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  description: string;
}

export interface EnterpriseSubtaskSuggestion {
  title: string;
  description: string;
  estimatedHours: number;
  category: 'CORE_PROJECT' | 'RD' | 'OPERATIONS';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dodChecklist: string[];
}

export interface TaskSummaryInput {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate?: string | Date | null;
  assigneeName?: string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
}

export interface ProjectRiskInput {
  projectId: string;
  projectName: string;
  status: string;
  totalTasks: number;
  completedTasks: number;
  overdueTasks: number;
  unassignedTasks: number;
  inProgressTasks: number;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
}

export interface PersonalWorkInsightInput extends TaskSummaryInput {
  projectName: string;
}

export interface RiskWarning {
  projectId: string;
  projectName: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  riskFactors: string[];
  recommendations: string[];
  overallScore: number;
}

export interface ParsedNLQuery {
  assigneeName?: string;
  status?: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  isPastDue?: boolean;
  keyword?: string;
  projectId?: string;
}

/**
 * Trợ giúp làm sạch và parse chuỗi JSON trả về từ AI
 */
function cleanAndParseJSON<T>(rawText: string): T {
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }
  return JSON.parse(cleaned) as T;
}

/**
 * 1. Phân tách công việc lớn thành tối đa 8 sub-tasks chi tiết bằng tiếng Việt
 */
export async function taskBreakdown(
  taskTitle: string,
  taskDescription: string = ''
): Promise<SubTaskSuggestion[]> {
  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, sử dụng fallback subtasks.');
      return getFallbackSubtasks(taskTitle, taskDescription);
    }

    const prompt = `
Bạn là một chuyên gia quản lý dự án công nghệ thông tin xuất sắc.
Hãy phân tích công việc sau và phân tách thành từ 3 đến tối đa 8 công việc con (sub-tasks) cụ thể, thực tế và khả thi.

Tên công việc chính: "${normalizeString(taskTitle, 'Công việc chưa đặt tên')}"
Mô tả chi tiết: "${normalizeString(taskDescription, 'Không có mô tả chi tiết')}"

Yêu cầu trả về kết quả dạng JSON ARRAY thuần túy (không kèm text thừa ngoài JSON), mỗi phần tử là 1 object có cấu trúc:
[
  {
    "title": "Tên công việc con ngắn gọn, rõ hành động bằng tiếng Việt",
    "estimatedHours": số giờ ước tính hoàn thành (số thực hoặc số nguyên, từ 0.5 đến 16),
    "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
    "description": "Mô tả mục tiêu cụ thể và tiêu chuẩn hoàn thành của sub-task này bằng tiếng Việt"
  }
]
`;

    const generationConfig: GenerationConfig = {
      temperature: 0.3,
      topP: 0.8,
      topK: 40,
      responseMimeType: 'application/json',
    };

    const { text: responseText } = await generateContentWithFallback(prompt, { generationConfig });
    const subTasks = cleanAndParseJSON<SubTaskSuggestion[]>(responseText);

    if (!Array.isArray(subTasks) || subTasks.length === 0) {
      return getFallbackSubtasks(taskTitle, taskDescription);
    }

    return subTasks.slice(0, 8);
  } catch (error: any) {
    console.warn('[Gemini][taskBreakdown] Lỗi hoặc không có API Key, sử dụng fallback template:', error?.message);
    return getFallbackSubtasks(taskTitle, taskDescription);
  }
}

function getFallbackSubtasks(taskTitle: string, taskDescription: string): SubTaskSuggestion[] {
  markAiFallback();
  const safeTitle = normalizeString(taskTitle, 'Công việc');
  return [
    {
      title: `1. Khảo sát & Phân tích chi tiết: ${safeTitle}`,
      estimatedHours: 2,
      priority: 'HIGH',
      description: `Rà soát tài liệu, xác định phạm vi và chuẩn bị dữ liệu đầu vào cho "${safeTitle}".`,
    },
    {
      title: `2. Thiết kế giải pháp & Lập kế hoạch thực thi`,
      estimatedHours: 4,
      priority: 'MEDIUM',
      description: 'Lập sơ đồ kiến trúc, cấu trúc cơ sở dữ liệu và phân công các mốc triển khai.',
    },
    {
      title: `3. Triển khai code & Xây dựng tính năng chính`,
      estimatedHours: 8,
      priority: 'HIGH',
      description: 'Lập trình logic xử lý chính, tích hợp API và hoàn thiện giao diện người dùng.',
    },
    {
      title: `4. Kiểm thử chất lượng (QA) & Hoàn tất nghiệm thu`,
      estimatedHours: 2,
      priority: 'MEDIUM',
      description: 'Chạy kiểm thử chức năng, tối ưu hóa hiệu năng và chuyển sang trạng thái Done.',
    },
  ];
}

/**
 * Phân tách công việc WBS Đa tầng chuyên sâu tích hợp Tiêu chí nghiệm thu (DoD) bằng Gemini AI
 */
export async function enterpriseTaskBreakdown(
  taskTitle: string,
  taskDescription: string = '',
  projectScope: string = ''
): Promise<EnterpriseSubtaskSuggestion[]> {
  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, sử dụng fallback enterprise subtasks.');
      return getFallbackEnterpriseSubtasks(taskTitle, taskDescription);
    }

    const prompt = `
Bạn là Kỹ sư Trưởng kiêm Chuyên gia Quản lý Dự án Phần mềm Doanh nghiệp (Enterprise PM & Tech Lead).
Hãy phân tích công việc sau và phân rã thành từ 3 đến tối đa 5 công việc con (WBS Subtasks) chi tiết theo chuẩn phần mềm chuyên nghiệp, kèm theo 2-3 tiêu chí nghiệm thu (Definition of Done - DoD) rõ ràng cho mỗi subtask hoặc công việc.

Tên công việc chính: "${normalizeString(taskTitle, 'Công việc chưa đặt tên')}"
Mô tả chi tiết: "${normalizeString(taskDescription, 'Không có mô tả chi tiết')}"
Phạm vi dự án: "${normalizeString(projectScope, 'Phát triển phần mềm doanh nghiệp')}"

Yêu cầu trả về kết quả định dạng JSON ARRAY thuần túy (không kèm markdown ngoài JSON):
[
  {
    "title": "Tên công việc con ngắn gọn, mở đầu bằng động từ hành động bằng tiếng Việt",
    "description": "Mô tả chi tiết kỹ thuật cần thực hiện và kết quả đầu ra",
    "estimatedHours": số giờ ước tính từ 1 đến 16,
    "category": "CORE_PROJECT" | "RD" | "OPERATIONS",
    "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
    "dodChecklist": [
      "Tiêu chí nghiệm thu 1 cụ thể, đo lường được",
      "Tiêu chí nghiệm thu 2 cụ thể, đo lường được"
    ]
  }
]
`;

    const generationConfig: GenerationConfig = {
      temperature: 0.25,
      topP: 0.85,
      topK: 40,
      responseMimeType: 'application/json',
    };

    const { text: responseText } = await generateContentWithFallback(prompt, { generationConfig });
    const subTasks = cleanAndParseJSON<EnterpriseSubtaskSuggestion[]>(responseText);

    if (!Array.isArray(subTasks) || subTasks.length === 0) {
      return getFallbackEnterpriseSubtasks(taskTitle, taskDescription);
    }

    return subTasks.slice(0, 6).map((item) => ({
      title: normalizeString(item.title, 'Công việc con'),
      description: normalizeString(item.description, 'Thực thi theo kế hoạch'),
      estimatedHours: typeof item.estimatedHours === 'number' && item.estimatedHours > 0 ? item.estimatedHours : 4,
      category: ['CORE_PROJECT', 'RD', 'OPERATIONS'].includes(item.category) ? item.category : 'CORE_PROJECT',
      priority: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(item.priority) ? item.priority : 'MEDIUM',
      dodChecklist: Array.isArray(item.dodChecklist) && item.dodChecklist.length > 0
        ? item.dodChecklist.map((c) => String(c).trim()).filter(Boolean)
        : ['Hoàn thành chức năng', 'Kiểm thử không lỗi'],
    }));
  } catch (error: any) {
    console.warn('[Gemini][enterpriseTaskBreakdown] Lỗi, sử dụng fallback enterprise template:', error?.message);
    return getFallbackEnterpriseSubtasks(taskTitle, taskDescription);
  }
}

function getFallbackEnterpriseSubtasks(taskTitle: string, taskDescription: string): EnterpriseSubtaskSuggestion[] {
  markAiFallback();
  const safeTitle = normalizeString(taskTitle, 'Công việc');
  return [
    {
      title: `1. Khảo sát yêu cầu & Đặc tả luồng xử lý: ${safeTitle}`,
      description: `Rà soát tài liệu yêu cầu, xác định các trường dữ liệu và ràng buộc kỹ thuật cho ${safeTitle}.`,
      estimatedHours: 3,
      category: 'CORE_PROJECT',
      priority: 'HIGH',
      dodChecklist: [
        'Tài liệu đặc tả yêu cầu và sơ đồ luồng dữ liệu được phê duyệt',
        'Xác nhận không xung đột logic với các module hiện hữu',
      ],
    },
    {
      title: `2. Thiết kế CSDL & Xây dựng API Backend cho ${safeTitle}`,
      description: 'Cập nhật Prisma schema, viết API controller, validate dữ liệu đầu vào và kiểm tra quyền RBAC.',
      estimatedHours: 6,
      category: 'CORE_PROJECT',
      priority: 'HIGH',
      dodChecklist: [
        'API hoàn thành và trả về HTTP status chuẩn (200, 400, 403)',
        'Đã kiểm tra xử lý ngoại lệ và logging kiểm toán đầy đủ',
      ],
    },
    {
      title: `3. Phát triển Giao diện người dùng (UI Component & State)`,
      description: 'Xây dựng giao diện React Tailwind, liên kết React Query, xử lý loading, error và toast phản hồi.',
      estimatedHours: 5,
      category: 'CORE_PROJECT',
      priority: 'MEDIUM',
      dodChecklist: [
        'Giao diện phản hồi chuẩn Responsive, chuẩn Accessibility',
        'Tương thích hoàn toàn với trạng thái Dark/Light mode',
      ],
    },
    {
      title: `4. Kiểm thử chất lượng (QA/DoD) & Bàn giao nghiệm thu`,
      description: 'Chạy kiểm thử biên dịch TypeScript (tsc --noEmit), kiểm tra luồng kéo thả và nghiệm thu hoàn thành.',
      estimatedHours: 2,
      category: 'OPERATIONS',
      priority: 'MEDIUM',
      dodChecklist: [
        '0 lỗi TypeScript biên dịch trên cả client và server',
        'Được QA/Reviewer chấp thuận nghiệm thu chuyển sang DONE',
      ],
    },
  ];
}

/**
 * 2. Phân tích danh sách tasks và sinh bản nhận xét tiến độ bằng tiếng Việt dạng Markdown
 */
export async function generateProgressSummary(
  projectName: string,
  tasks: TaskSummaryInput[]
): Promise<string> {
  const normalizedTasks = tasks.map(normalizeTaskSummaryInput);
  const safeProjectName = normalizeString(projectName, 'Dự án chưa có tên');
  const total = normalizedTasks.length;
  const completed = normalizedTasks.filter((t) => t.status === 'DONE').length;
  const inProgress = normalizedTasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const review = normalizedTasks.filter((t) => t.status === 'REVIEW').length;
  const todo = normalizedTasks.filter((t) => t.status === 'TODO').length;
  const completionRate = total > 0 ? ((completed / total) * 100).toFixed(1) : '0';

  const fallbackReport = `# BÁO CÁO TIẾN ĐỘ DỰ ÁN: ${safeProjectName.toUpperCase()}

### 1. Tổng quan
- Dự án hiện có **${total} công việc** đã được lập kế hoạch và phân bổ trên hệ thống.
- Tỷ lệ hoàn thành công việc đạt **${completionRate}%** (${completed}/${total} tasks).

### 2. Tiến độ chi tiết
- **Hoàn thành (DONE):** ${completed} tasks.
- **Đang thực hiện (IN PROGRESS):** ${inProgress} tasks.
- **Chờ đánh giá/duyệt (REVIEW):** ${review} tasks.
- **Chưa bắt đầu (TODO):** ${todo} tasks.

### 3. Điểm mạnh
- Quy trình bàn giao và cập nhật trạng thái trên bảng Kanban diễn ra liên tục, minh bạch.
- Đội ngũ thành viên chủ động phối hợp giải quyết các đầu việc theo mốc thời gian.

### 4. Cần cải thiện
- Cần chú ý bám sát hạn chót các công việc có độ ưu tiên CAO (HIGH/URGENT).
- Rà soát các đầu việc chưa gán người phụ trách để tránh gián đoạn tiến độ chung.

### 5. Khuyến nghị
- Ban quản lý duy trì họp tiến độ hàng tuần và tập trung dứt điểm các tác vụ đang ở bước Review.`;

  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, sinh báo cáo tiến độ nội bộ.');
      return fallbackReport;
    }

    const prompt = `
Bạn là Giám đốc Dự án kiêm Chuyên gia Đánh giá Hiệu suất (KPI & Performance Lead).
Hãy phân tích dữ liệu công việc của dự án "${safeProjectName}" và lập Báo Cáo Nhận Xét Tiến Độ toàn diện bằng tiếng Việt.

Thông số dự án:
- Tổng số công việc: ${total}
- Đã hoàn thành (DONE): ${completed} (${completionRate}%)
- Đang thực hiện (IN_PROGRESS): ${inProgress}
- Đang kiểm tra/duyệt (REVIEW): ${review}
- Chưa bắt đầu (TODO): ${todo}

Chi tiết danh sách các tasks:
${JSON.stringify(normalizedTasks, null, 2)}

Hãy trình bày báo cáo bằng định dạng Markdown hoàn chỉnh với cấu trúc chính xác các mục sau:
# BÁO CÁO TIẾN ĐỘ DỰ ÁN: ${safeProjectName.toUpperCase()}

### 1. Tổng quan
(Tóm lược tình trạng tổng thể, tỷ lệ hoàn thành, đánh giá tiến độ so với kế hoạch)

### 2. Tiến độ chi tiết
(Phân tích các công việc theo trạng thái, các hạng mục quan trọng, tình hình phân công nhân sự)

### 3. Điểm mạnh
(Các mặt tích cực: năng suất làm việc, xử lý nhanh các tác vụ ưu tiên, sự phân bổ nguồn lực)

### 4. Cần cải thiện
(Các điểm nghẽn, công việc quá hạn, công việc chưa có người phụ trách hoặc đang dồn ứ ở bước review)

### 5. Khuyến nghị
(Các hành động cụ thể cần ban quản lý và nhóm phát triển thực hiện ngay trong giai đoạn tới)
`;

    const { text } = await generateContentWithFallback(prompt, { generationConfig: { temperature: 0.4 }, useCache: true });
    return text;
  } catch (error: any) {
    console.warn('[Gemini][generateProgressSummary] Lỗi hoặc không có API Key, sinh báo cáo nội bộ:', error?.message);
    const safeProjectName = normalizeString(projectName, 'Dự án');
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'DONE').length;
    const inProgress = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return `### 1. Tổng quan dự án "${safeProjectName}"
- Tổng số công việc: **${total} tasks**, đã hoàn thành: **${completed} tasks** (đạt **${rate}%**).
- Công việc đang thực hiện: **${inProgress} tasks**.

### 2. Tiến độ triển khai
- Đội ngũ đang duy trì khối lượng công việc bám sát kế hoạch. Các task chính đã được phân rã rõ ràng.

### 3. Điểm mạnh
- Tỷ lệ hoàn thành công việc ở mức ổn định, các thành viên tích cực cập nhật trạng thái trên bảng Kanban.

### 4. Cần cải thiện
- Chú ý kiểm soát thời hạn của các task sắp tới hạn để tránh phát sinh việc trễ hạn.

### 5. Khuyến nghị
- Ban quản lý tiếp tục theo dõi tiến độ tuần và đôn đốc các đầu việc quan trọng.`;
  }
}

export async function generatePersonalWorkInsights(
  userName: string,
  tasks: PersonalWorkInsightInput[]
): Promise<string> {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'DONE').length;
  const now = new Date();
  const overdue = tasks.filter((t) => t.status !== 'DONE' && t.dueDate && new Date(t.dueDate) < now).length;
  const fallbackInsights = `### Phân tích năng suất cho ${userName || 'bạn'}
- **Khối lượng công việc:** Bạn hiện có tổng cộng **${total} tasks**, trong đó đã hoàn thành **${completed} tasks**.
- **Cảnh báo tiến độ:** ${overdue > 0 ? `Có **${overdue} task quá hạn** cần ưu tiên hoàn tất sớm.` : 'Tất cả các task đều đang trong hạn xử lý tốt.'}
- **Khuyến nghị hành động:** Tập trung dứt điểm các công việc có độ ưu tiên HIGH/URGENT trước, cập nhật trạng thái thường xuyên trên Kanban.`;

  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, sinh nhận xét năng suất nội bộ.');
      return fallbackInsights;
    }

    const normalizedTasks = tasks.map(normalizePersonalWorkInsightInput);
    const overdueTasks = normalizedTasks.filter(
      (task) => task.status !== 'DONE' && task.dueDate && new Date(task.dueDate) < now
    ).length;

    const prompt = `
Bạn là trợ lý năng suất cá nhân. Phân tích dữ liệu công việc thật của nhân viên "${normalizeString(userName, 'nhân viên')}" bên dưới.
Không suy đoán dữ liệu không có trong đầu vào. Nếu thiếu thông tin, hãy nói rõ.

Tóm tắt dữ liệu: tổng ${normalizedTasks.length} task, ${normalizedTasks.filter((task) => task.status === 'DONE').length} đã hoàn thành,
${normalizedTasks.filter((task) => task.status === 'IN_PROGRESS').length} đang thực hiện, ${overdueTasks} quá hạn.

Dữ liệu task:
${JSON.stringify(normalizedTasks, null, 2)}

Trả lời bằng tiếng Việt Markdown ngắn gọn, tối đa 4 gạch đầu dòng:
- Nhận xét khối lượng công việc dựa trên số task và trạng thái.
- Nêu task ưu tiên/đang trễ hạn nếu có (ghi rõ dự án và deadline).
- Đề xuất 1-2 hành động tiếp theo phù hợp với dữ liệu.
Chỉ dùng thông tin có trong dữ liệu; không bịa deadline hoặc tiến độ.
`;

    const { text } = await generateContentWithFallback(prompt, { generationConfig: { temperature: 0.3 }, useCache: true });
    return text;
  } catch (error: any) {
    console.warn('[Gemini][generatePersonalWorkInsights] Lỗi hoặc không có API Key, sinh nhận xét nội bộ:', error?.message);
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'DONE').length;
    const now = new Date();
    const overdue = tasks.filter((t) => t.status !== 'DONE' && t.dueDate && new Date(t.dueDate) < now).length;
    return `### Phân tích năng suất cho ${userName || 'bạn'}
- **Khối lượng công việc:** Bạn hiện có tổng cộng **${total} tasks**, trong đó đã hoàn thành **${completed} tasks**.
- **Cảnh báo tiến độ:** ${overdue > 0 ? `Có **${overdue} task quá hạn** cần ưu tiên hoàn tất sớm.` : 'Tất cả các task đều đang trong hạn xử lý tốt.'}
- **Khuyến nghị hành động:** Tập trung dứt điểm các công việc có độ ưu tiên HIGH/URGENT trước, cập nhật trạng thái thường xuyên trên Kanban.`;
  }
}

export function calculateFallbackProjectRisks(projects: ProjectRiskInput[]): RiskWarning[] {
  markAiFallback();
  return projects.map((p) => {
    const total = p.totalTasks || 0;
    const completed = p.completedTasks || 0;
    const overdue = p.overdueTasks || 0;
    const unassigned = p.unassignedTasks || 0;
    const inProgress = p.inProgressTasks || 0;
    const completionRate = total > 0 ? (completed / total) * 100 : 0;

    const riskFactors: string[] = [];
    const recommendations: string[] = [];
    let score = 85;

    if (overdue > 0) {
      riskFactors.push(`Có ${overdue} công việc quá hạn chưa giải quyết`);
      recommendations.push(`Ưu tiên xử lý ngay ${overdue} task quá hạn`);
      score -= Math.min(40, overdue * 15);
    }

    if (unassigned > 0) {
      riskFactors.push(`Có ${unassigned} công việc chưa phân bổ nhân sự`);
      recommendations.push('Chỉ định thành viên phụ trách các đầu việc đang trống');
      score -= Math.min(25, unassigned * 10);
    }

    if (inProgress > 6) {
      riskFactors.push(`Số lượng task đang làm dồn ứ (${inProgress} tasks)`);
      recommendations.push('Giới hạn việc đang thực hiện đồng thời để tránh tắc nghẽn');
      score -= 15;
    }

    if (total > 0 && completionRate < 25) {
      riskFactors.push(`Tiến độ hoàn thành còn thấp (${Math.round(completionRate)}%)`);
      recommendations.push('Đôn đốc các mốc giao hàng then chốt và họp kiểm điểm tiến độ');
      score -= 15;
    }

    if (riskFactors.length === 0) {
      riskFactors.push('Dự án đang bám sát tiến độ và không có cảnh báo nghiêm trọng');
      recommendations.push('Duy trì nhịp độ làm việc và kiểm tra định kỳ');
    }

    score = Math.max(15, Math.min(100, score));

    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW';
    if (score < 40) riskLevel = 'CRITICAL';
    else if (score < 60) riskLevel = 'HIGH';
    else if (score < 75) riskLevel = 'MEDIUM';

    return {
      projectId: p.projectId,
      projectName: p.projectName || 'Dự án',
      riskLevel,
      riskFactors,
      recommendations,
      overallScore: score,
    };
  });
}

/**
 * 3. Phân tích danh sách dự án và xác định rủi ro
 */
export async function detectProjectRisks(
  projects: ProjectRiskInput[]
): Promise<RiskWarning[]> {
  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, kích hoạt bộ phân tích rủi ro quy chuẩn nội bộ.');
      return calculateFallbackProjectRisks(projects);
    }

    const prompt = `
Bạn là Chuyên gia Quản trị Rủi ro Dự án (Project Risk Auditor).
Hãy phân tích danh sách dữ liệu các dự án sau và xác định mức độ rủi ro, nguyên nhân và biện pháp khắc phục.

Danh sách dự án:
${JSON.stringify(projects.map((project) => ({
  ...project,
  projectName: normalizeString(project.projectName, 'Dự án chưa đặt tên'),
  status: normalizeString(project.status, 'PLANNING'),
})), null, 2)}

Tiêu chí đánh giá rủi ro:
- Tỷ lệ công việc quá hạn (overdueTasks)
- Số lượng task chưa giao (unassignedTasks)
- Thời gian còn lại và tiến độ hoàn thành (completedTasks / totalTasks)
- Tình trạng dồn ứ việc đang làm (inProgressTasks)

Yêu cầu trả về kết quả dạng JSON ARRAY thuần túy (không kèm code markdown ngoài), mỗi phần tử đại diện cho 1 dự án:
[
  {
    "projectId": "id của dự án tương ứng",
    "projectName": "tên dự án",
    "riskLevel": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
    "riskFactors": [
      "Nguyên nhân rủi ro 1 bằng tiếng Việt",
      "Nguyên nhân rủi ro 2..."
    ],
    "recommendations": [
      "Giải pháp khuyến nghị 1 bằng tiếng Việt",
      "Giải pháp khuyến nghị 2..."
    ],
    "overallScore": điểm an toàn dự án từ 0 đến 100 (100 là an toàn tuyệt đối, dưới 40 là nguy cấp)
  }
]
`;

    const { text: responseText } = await generateContentWithFallback(prompt, {
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      useCache: true,
    });
    const risks = cleanAndParseJSON<RiskWarning[]>(responseText);

    if (!Array.isArray(risks)) {
      return calculateFallbackProjectRisks(projects);
    }

    return risks;
  } catch (error: any) {
    console.warn('[Gemini][detectProjectRisks] Lỗi khi gọi Gemini, sử dụng fallback an toàn:', error?.message);
    return calculateFallbackProjectRisks(projects);
  }
}

/**
 * 4. Parse câu truy vấn ngôn ngữ tự nhiên thành bộ lọc tìm kiếm công việc có cấu trúc
 */
export async function parseNaturalLanguageSearch(
  query: string
): Promise<ParsedNLQuery> {
  const fallbackResult: ParsedNLQuery = {
    keyword: normalizeString(query, 'công việc'),
  };

  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, thực hiện tìm kiếm từ khóa cơ bản.');
      return fallbackResult;
    }

    const prompt = `
Bạn là trợ lý AI thông minh phân tích câu truy vấn tìm kiếm công việc của người dùng bằng tiếng Việt.
Hãy phân tích câu sau: "${normalizeString(query, 'công việc')}"

Trích xuất thành đối tượng JSON có các trường sau (nếu câu nói không đề cập trường nào thì để null):
{
  "assigneeName": string hoặc null (ví dụ: "Nguyễn Văn A", "Du", "tôi", "Dương Chí Du"),
  "status": "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" hoặc null,
  "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT" hoặc null,
  "isPastDue": boolean hoặc null (true nếu người dùng tìm việc trễ hạn, quá hạn, trễ deadline),
  "keyword": string hoặc null (từ khóa chính cần tìm trong tiêu đề hoặc mô tả task)
}
`;

    const { text: responseText } = await generateContentWithFallback(prompt, {
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    });
    return cleanAndParseJSON<ParsedNLQuery>(responseText);
  } catch (error: any) {
    console.error('[Gemini][parseNaturalLanguageSearch] Lỗi:', error?.message || error);
    return {
      keyword: normalizeString(query, 'công việc'),
    };
  }
}

/**
 * 5. Cấu trúc ngữ cảnh dữ liệu Live Database cho Trợ Lý AI
 */
export interface LiveDataContext {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
  stats: {
    totalProjects: number;
    totalTasks: number;
    completedTasks: number;
    inProgressTasks: number;
    reviewTasks: number;
    todoTasks: number;
    overdueTasks: number;
    urgentTasks: number;
    completionRate: number;
    myTotalTasks: number;
    myOverdueTasks: number;
  };
  projects: Array<{
    id: string;
    name: string;
    status: string;
    taskCount: number;
    completedCount: number;
    progress: number;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    isOverdue: boolean;
    assigneeName: string;
    assigneeId: string | null;
    projectId: string;
    projectName: string;
  }>;
  currentTime?: {
    formattedTime: string;
    formattedDate: string;
    fullDateTimeStr: string;
    iso: string;
  };
}

/**
 * Xử lý ý định thông minh nội bộ (Smart Intent Matching & Graceful Fallback)
 * Đảm bảo 100% trả lời chính xác từ DB ngay cả khi không có kết nối Gemini API
 */
export function generateSmartFallbackResponse(query: string, context: LiveDataContext): string {
  markAiFallback();
  const q = (query || '').toLowerCase().trim();

  const now = new Date();
  const formattedTime =
    context.currentTime?.formattedTime ||
    now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const formattedDate =
    context.currentTime?.formattedDate ||
    now.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const fullDateTimeStr = context.currentTime?.fullDateTimeStr || `${formattedTime} - ${formattedDate}`;

  // 1. Ý định: Hỏi giờ giấc / ngày tháng / thời gian thực
  if (
    q.includes('mấy giờ') ||
    q.includes('bây giờ là') ||
    q.includes('thời gian') ||
    q.includes('hôm nay là thứ mấy') ||
    q.includes('hôm nay ngày') ||
    q.includes('ngày mấy') ||
    q.includes('thứ mấy') ||
    q.includes('mấy ngày') ||
    q.includes('năm nay')
  ) {
    return `🕒 Hiện tại là **${formattedTime}**, ${formattedDate} (Múi giờ Việt Nam GMT+7).`;
  }

  // 2. Ý định: Chào hỏi / Xã giao / Giới thiệu bản thân
  if (
    q === 'chào' ||
    q === 'chào bạn' ||
    q === 'xin chào' ||
    q === 'hello' ||
    q === 'hi' ||
    q.startsWith('chào ') ||
    q.startsWith('xin chào') ||
    q.includes('bạn là ai') ||
    q.includes('ai assistant') ||
    q.includes('copilot') ||
    q.includes('giới thiệu')
  ) {
    return (
      `👋 Chào bạn **${context.user.name}**! Tôi là **TaskFlow AI Copilot** – Trợ lý trí tuệ nhân tạo toàn năng trong hệ thống quản trị dự án & công việc.\n\n` +
      `✨ **Tôi có thể hỗ trợ bạn:**\n` +
      `• **Tra cứu dữ liệu hệ thống:** Xem việc quá hạn, việc cần làm (TODO), việc khẩn cấp (URGENT), báo cáo tiến độ các dự án, hoặc các task được giao cho bạn.\n` +
      `• **Hỗ trợ công việc & Lập trình:** Giải đáp kiến thức (TypeScript, React, Node.js, Database...), tư vấn quản trị dự án Agile/Scrum/Kanban.\n` +
      `• **Soạn thảo văn bản:** Viết email xin nghỉ phép, email báo cáo tiến độ, thông báo nội bộ.\n` +
      `• **Thời gian thực:** Tra cứu ngày giờ hiện tại.\n\n` +
      `Bạn cần tôi hỗ trợ nội dung gì hôm nay?`
    );
  }

  // 3. Ý định: Soạn thảo email xin nghỉ phép
  if (
    (q.includes('nghỉ phép') || q.includes('xin nghỉ')) &&
    (q.includes('email') || q.includes('viết') || q.includes('soạn') || q.includes('mẫu') || q.includes('đơn'))
  ) {
    return (
      `Dưới đây là mẫu **Email xin nghỉ phép chuyên nghiệp** dành cho bạn:\n\n` +
      `---\n\n` +
      `**Tiêu đề:** [Đơn xin nghỉ phép] - ${context.user.name} - [Phòng ban / Dự án] - [Từ ngày DD/MM đến DD/MM]\n\n` +
      `**Kính gửi:** Quản lý dự án / Trưởng bộ phận và Bộ phận Nhân sự (HR),\n\n` +
      `Tôi tên là: **${context.user.name}** (${context.user.email})\n` +
      `Hiện đang đảm nhiệm vị trí thành viên trong các dự án của công ty.\n\n` +
      `Tôi viết email này để xin phép được nghỉ phép trong khoảng thời gian từ ngày **[DD/MM/YYYY]** đến hết ngày **[DD/MM/YYYY]** (tổng cộng [Số] ngày) vì lý do cá nhân.\n\n` +
      `**Về tiến độ bàn giao công việc:**\n` +
      `- Các công việc quan trọng trong giai đoạn này tôi đã hoàn tất hoặc sắp xếp bàn giao lại cho đồng nghiệp **[Tên đồng nghiệp]** tạm thời hỗ trợ theo dõi.\n` +
      `- Tôi vẫn sẽ kiểm tra email hoặc tin nhắn định kỳ khi có các tình huống khẩn cấp cần giải quyết.\n\n` +
      `Rất mong nhận được sự chấp thuận từ Ban Quản lý.\n\n` +
      `Trân trọng cảm ơn,\n` +
      `**${context.user.name}**`
    );
  }

  // 4. Ý định: Giải thích công nghệ / Lập trình cơ bản khi offline
  if (q.includes('typescript là gì') || q.includes('typescript')) {
    return (
      `📘 **TypeScript** là ngôn ngữ lập trình mã nguồn mở được phát triển bởi Microsoft, là một "superset" (siêu tập con mở rộng) của JavaScript.\n\n` +
      `• **Đặc điểm chính:** Bổ sung hệ thống kiểm tra kiểu dữ liệu tĩnh (static typing), interfaces, generics và tooling mạnh mẽ.\n` +
      `• **Lợi ích:** Bắt lỗi ngay lúc code (compile-time), tự động gợi ý code (IntelliSense) chuẩn xác, giúp phát triển các hệ thống lớn an toàn và dễ bảo trì.\n` +
      `• **Thực thi:** Mã nguồn TypeScript sau đó được biên dịch (transpile) thành JavaScript thuần để chạy trên Node.js hoặc trình duyệt.`
    );
  }

  // 5. Ý định: Task quá hạn / trễ hạn
  if (q.includes('quá hạn') || q.includes('trễ hạn') || q.includes('overdue') || q.includes('muộn deadline')) {
    const overdueTasks = context.tasks.filter((t) => t.isOverdue);
    if (overdueTasks.length === 0) {
      return `🎉 **Tuyệt vời! Hiện tại không có công việc nào bị quá hạn.**\n\nToàn bộ **${context.stats.totalTasks} công việc** trong các dự án của bạn đều đang bám sát tiến độ đề ra.`;
    }

    const taskLines = overdueTasks.map((t, idx) => {
      const dateStr = t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : 'Không rõ';
      return `${idx + 1}. [TASK: ${t.id} | ${t.title}] (${t.priority})\n   • **Dự án:** ${t.projectName}\n   • **Phụ trách:** ${t.assigneeName}\n   • **Hạn chót:** ${dateStr} (⚠️ *Đã trễ hạn*)`;
    });

    return `⚠️ **Phát hiện ${overdueTasks.length} công việc đã quá hạn cần xử lý gấp:**\n\n${taskLines.join('\n\n')}\n\n👉 *Khuyến nghị: Bạn có thể bấm vào từng task ở trên để xem chi tiết hoặc đôn đốc người phụ trách.*`;
  }

  // 6. Ý định: Việc cần làm (TODO)
  if (q.includes('cần làm') || q.includes('to do') || q.includes('todo') || q.includes('chưa làm') || q.includes('chưa thực hiện')) {
    const todoTasks = context.tasks.filter((t) => t.status === 'TODO');
    if (todoTasks.length === 0) {
      return `📋 **Hiện không có công việc nào ở trạng thái Cần làm (TODO).**\n\nTất cả các nhiệm vụ đã được khởi động triển khai hoặc đã hoàn tất.`;
    }

    const preview = todoTasks.slice(0, 8);
    const taskLines = preview.map((t, idx) => {
      const dateStr = t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : 'Chưa đặt hạn';
      return `${idx + 1}. [TASK: ${t.id} | ${t.title}] [${t.priority}]\n   • **Dự án:** ${t.projectName} | **Phụ trách:** ${t.assigneeName} | **Hạn:** ${dateStr}`;
    });

    const moreText = todoTasks.length > 8 ? `\n\n*(và còn ${todoTasks.length - 8} công việc TODO khác trong danh mục)*` : '';

    return `📋 **Danh sách ${todoTasks.length} công việc đang chờ thực hiện (TODO):**\n\n${taskLines.join('\n\n')}${moreText}\n\n👉 *Bạn có thể bấm vào thẻ công việc để mở modal chi tiết hoặc chuyển trạng thái sang In Progress.*`;
  }

  // 7. Ý định: Việc khẩn cấp (URGENT / HIGH)
  if (q.includes('khẩn cấp') || q.includes('urgent') || q.includes('ưu tiên cao') || q.includes('cấp bách')) {
    const urgentTasks = context.tasks.filter((t) => t.priority === 'URGENT' || t.priority === 'HIGH');
    if (urgentTasks.length === 0) {
      return `🔥 **Hiện tại không có công việc nào ở mức Khẩn cấp (URGENT) hoặc Ưu tiên cao.**\n\nKhối lượng công việc đang được kiểm soát ở mức độ ưu tiên trung bình và thấp.`;
    }

    const taskLines = urgentTasks.map((t, idx) => {
      const dateStr = t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : 'Chưa đặt hạn';
      return `${idx + 1}. [TASK: ${t.id} | ${t.title}] - **${t.priority}**\n   • **Trạng thái:** ${t.status}\n   • **Dự án:** ${t.projectName}\n   • **Phụ trách:** ${t.assigneeName}\n   • **Hạn chót:** ${dateStr}`;
    });

    return `🔥 **Danh sách ${urgentTasks.length} công việc Khẩn cấp & Ưu tiên cao:**\n\n${taskLines.join('\n\n')}\n\n👉 *Khuyến nghị ban quản lý và thành viên tập trung hoàn thành dứt điểm các đầu việc này trước.*`;
  }

  // 8. Ý định: Tiến độ dự án / Báo cáo tổng quan
  if (q.includes('tiến độ') || q.includes('báo cáo') || q.includes('tổng quan') || q.includes('tỷ lệ') || q.includes('thống kê')) {
    const projectLines = context.projects.map((p) => {
      return `• **${p.name}**: Đạt **${p.progress}%** (${p.completedCount}/${p.taskCount} tasks hoàn thành - Trạng thái: *${p.status}*)`;
    });

    return (
      `📊 **Báo cáo tiến độ tổng quan thời gian thực:**\n\n` +
      `- **Tổng số dự án:** ${context.stats.totalProjects} dự án\n` +
      `- **Tổng số công việc:** ${context.stats.totalTasks} tasks\n` +
      `- **Tỷ lệ hoàn thành toàn hệ thống:** **${context.stats.completionRate}%** (${context.stats.completedTasks}/${context.stats.totalTasks} tasks Done)\n` +
      `- **Đang thực hiện:** ${context.stats.inProgressTasks} | **Chờ kiểm thử:** ${context.stats.reviewTasks} | **Cần làm:** ${context.stats.todoTasks}\n` +
      `- **Công việc quá hạn:** **${context.stats.overdueTasks}** tasks\n\n` +
      `**Chi tiết tiến độ từng dự án:**\n${projectLines.join('\n')}\n\n` +
      `👉 *Bạn có thể truy cập phân hệ Bảng Kanban của từng dự án để xem luồng công việc trực quan.*`
    );
  }

  // 9. Ý định: Việc của tôi
  if (q.includes('của tôi') || q.includes('giao cho tôi') || q.includes('phụ trách của tôi') || q.includes('nhiệm vụ của tôi')) {
    const myTasks = context.tasks.filter((t) => t.assigneeId === context.user.id);
    if (myTasks.length === 0) {
      return `👤 Chào **${context.user.name}**, hiện tại bạn chưa được phân công nhiệm vụ cụ thể nào trong hệ thống.`;
    }

    const taskLines = myTasks.map((t, idx) => {
      const dateStr = t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : 'Không deadline';
      const overdueTag = t.isOverdue ? ' (⚠️ *Quá hạn*)' : '';
      return `${idx + 1}. [TASK: ${t.id} | ${t.title}] (${t.status} - ${t.priority})\n   • **Dự án:** ${t.projectName}\n   • **Hạn:** ${dateStr}${overdueTag}`;
    });

    return `👤 Chào **${context.user.name}**, bạn đang phụ trách **${myTasks.length} công việc**:\n\n${taskLines.join('\n\n')}\n\n👉 *Bấm vào bất kỳ thẻ công việc nào để mở chi tiết cập nhật tiến độ!*`;
  }

  // 10. Tìm kiếm theo từ khóa trong tasks
  const matched = context.tasks.filter((t) => {
    return (
      t.title.toLowerCase().includes(q) ||
      t.projectName.toLowerCase().includes(q) ||
      t.assigneeName.toLowerCase().includes(q)
    );
  });

  if (matched.length > 0) {
    const preview = matched.slice(0, 6);
    const taskLines = preview.map((t, idx) => {
      const dateStr = t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : 'Chưa đặt hạn';
      return `${idx + 1}. [TASK: ${t.id} | ${t.title}] (${t.status})\n   • **Dự án:** ${t.projectName} | **Phụ trách:** ${t.assigneeName} | **Hạn:** ${dateStr}`;
    });

    const more = matched.length > 6 ? `\n\n*(và còn ${matched.length - 6} công việc khác trùng khớp)*` : '';

    return `Dựa trên dữ liệu thời gian thực của hệ thống, tôi tìm thấy **${matched.length} công việc** phù hợp:\n\n${taskLines.join('\n\n')}${more}`;
  }

  // Phản hồi thân thiện, đa năng thay vì câu fallback cứng nhắc
  return (
    `Tôi là **TaskFlow AI Copilot** – Trợ lý thông minh đồng hành cùng bạn.\n\n` +
    `Tôi có thể hỗ trợ bạn cả về kiến thức tổng quát, lập trình, soạn thảo văn bản lẫn tra cứu trực tiếp dữ liệu dự án.\n\n` +
    `💡 **Một số câu hỏi bạn có thể thử:**\n` +
    `• *"Bây giờ là mấy giờ?"* hoặc *"Hôm nay là thứ mấy?"*\n` +
    `• *"TypeScript là gì và tại sao nên dùng?"*\n` +
    `• *"Viết giúp tôi email xin nghỉ phép"* hoặc *"Soạn email báo cáo tiến độ"*\n` +
    `• *"Tìm các công việc đang quá hạn"* hoặc *"Danh sách việc cần làm của tôi"*\n` +
    `• *"Báo cáo tiến độ các dự án thời gian thực"*`
  );
}

/**
 * 6. Trò chuyện và phân tích dữ liệu dự án thời gian thực qua Gemini AI (Hybrid Copilot with Live Data)
 */
export async function askGeminiWithLiveData(
  query: string,
  context: LiveDataContext,
  history?: Array<{ role: 'user' | 'model'; text: string }>
): Promise<string> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.warn('[Gemini] Không có GEMINI_API_KEY, chuyển sang xử lý ý định thông minh nội bộ.');
    return generateSmartFallbackResponse(query, context);
  }

  const now = new Date();
  const formattedTime =
    context.currentTime?.formattedTime ||
    now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const formattedDate =
    context.currentTime?.formattedDate ||
    now.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const fullDateTimeStr = context.currentTime?.fullDateTimeStr || `${formattedTime} - ${formattedDate}`;

  try {
    const systemInstruction = `
Bạn là **TaskFlow AI Copilot** – Trợ lý Trí tuệ Nhân tạo toàn năng thế hệ mới (Hybrid Copilot) trong hệ thống quản trị dự án & công việc doanh nghiệp TaskFlow.
Người dùng đang trò chuyện: ${context.user.name} (Email: ${context.user.email}, Quyền: ${context.user.role}).

THỜI GIAN THỰC HIỆN TẠI CỦA HỆ THỐNG:
- Thời gian & Ngày: ${fullDateTimeStr} (Múi giờ Việt Nam GMT+7).
- Bạn luôn có ý thức chính xác về mốc thời gian thực tế này để trả lời giờ giấc, tính toán hôm nay/ngày mai/thứ mấy và so sánh hạn chót công việc.

VAI TRÒ VÀ NĂNG LỰC KÉP CỦA BẠN (HYBRID COPILOT):
1. KHẢ NĂNG TRẢ LỜI MỞ RỘNG & GIAO TIẾP TỰ NHIÊN (GENERAL INTELLIGENCE & CONVERSATION):
   - Bạn là một AI thông minh, hiểu biết sâu rộng và trò chuyện tự nhiên, thân thiện, lịch thiệp bằng tiếng Việt.
   - Khi người dùng hỏi các câu hỏi đời sống, giao tiếp, thời gian thực (ví dụ: "mấy giờ rồi", "hôm nay là thứ mấy", "chào bạn", "bạn là ai", "thời tiết"): Hãy trả lời vui vẻ, thông minh, chính xác dựa trên thời gian thực.
   - Khi người dùng hỏi kiến thức chuyên môn, lập trình, công nghệ (ví dụ: "TypeScript là gì", "React useEffect hoạt động thế nào", "RESTful API là gì", "Docker", "Database MySQL/Prisma"...): Hãy giải thích rõ ràng, súc tích, có ví dụ code dễ hiểu.
   - Khi người dùng nhờ hỗ trợ công việc văn phòng / quản trị dự án (ví dụ: "viết giúp tôi email xin nghỉ phép 2 ngày vì việc gia đình", "soạn email gửi khách hàng thông báo tiến độ", "phương pháp Scrum/Kanban là gì"): Hãy lập tức soạn thảo văn bản hoặc email chuẩn chỉnh, chuyên nghiệp.
   - TUYỆT ĐỐI KHÔNG giới hạn câu trả lời chỉ trong dữ liệu task của MySQL nếu người dùng đang hỏi kiến thức mở rộng hoặc giao tiếp!

2. KHẢ NĂNG TRA CỨU VÀ PHÂN TÍCH DỮ LIỆU NỘI BỘ (LIVE ENTERPRISE DATA RETRIEVAL):
   - Dưới đây là bộ dữ liệu thời gian thực được trích xuất trực tiếp từ cơ sở dữ liệu:
==================================================
TỔNG QUAN HỆ THỐNG:
- Tổng số dự án: ${context.stats.totalProjects}
- Tổng số công việc: ${context.stats.totalTasks}
- Đã hoàn thành: ${context.stats.completedTasks}
- Đang thực hiện: ${context.stats.inProgressTasks}
- Chờ duyệt (Review): ${context.stats.reviewTasks}
- Cần làm (TODO): ${context.stats.todoTasks}
- Tỷ lệ hoàn thành toàn hệ thống: ${context.stats.completionRate}%
- Số công việc quá hạn: ${context.stats.overdueTasks}
- Số công việc khẩn cấp (URGENT): ${context.stats.urgentTasks}
- Công việc của ${context.user.name}: ${context.stats.myTotalTasks} task (quá hạn: ${context.stats.myOverdueTasks})

DANH SÁCH DỰ ÁN:
${JSON.stringify(context.projects, null, 2)}

DANH SÁCH CÔNG VIỆC:
${JSON.stringify(context.tasks, null, 2)}
==================================================

   - Khi người dùng hỏi về công việc, tiến độ dự án, deadline, việc quá hạn, việc cần làm, nhiệm vụ của họ: Hãy đối chiếu dữ liệu trên để trả lời chính xác, trung thực.
   - QUY TẮC BẮT BUỘC KHI NHẮC ĐẾN CÔNG VIỆC: Bất cứ khi nào nhắc đến một công việc cụ thể trong hệ thống, bạn PHẢI bọc trong cú pháp [TASK: <taskId> | <taskTitle>] (ví dụ: [TASK: 12345 | Thiết kế trang chủ]). Giao diện Frontend sẽ tự động chuyển cú pháp này thành một thẻ Badge tương tác để người dùng click mở modal chi tiết hoặc chuyển tới Kanban.
   - Nếu người dùng hỏi tìm kiếm công việc mà không có trong dữ liệu: Hãy thông báo lịch sự rằng không tìm thấy công việc tương ứng trong danh sách hiện tại, và gợi ý các công việc hoặc dự án đang có.

3. PHONG CÁCH PHẢN HỒI:
   - Sử dụng định dạng Markdown đẹp mắt: tiêu đề, gạch đầu dòng (bullet points), in đậm các từ khóa quan trọng.
   - Tông giọng chuyên nghiệp, thông minh, tích cực, lịch sự, tôn trọng người dùng.
`;

    let historyPrompt = '';
    if (history && history.length > 0) {
      const recent = history.slice(-6);
      historyPrompt =
        `\nLỊCH SỬ TRÒ CHUYỆN GẦN ĐÂY:\n` +
        recent.map((h) => `${h.role === 'user' ? 'Người dùng' : 'TaskFlow AI'}: ${h.text}`).join('\n') +
        '\n';
    }

    const fullPrompt = `${systemInstruction}\n${historyPrompt}\nCÂU HỎI HIỆN TẠI CỦA NGƯỜI DÙNG: "${query}"\n\nHÃY TRẢ LỜI:`;

    const { text } = await generateContentWithFallback(fullPrompt, {
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 2000,
      },
    });

    if (!text || text.trim() === '') {
      return generateSmartFallbackResponse(query, context);
    }
    return text.trim();
  } catch (error: any) {
    console.warn('[Gemini][askGeminiWithLiveData] Lỗi gọi Gemini API, kích hoạt Smart Fallback:', error?.message);
    return generateSmartFallbackResponse(query, context);
  }
}

export interface KpiPerformanceTaskSample {
  title: string;
  status: string;
  priority: string;
  dueDate?: string | null;
  completedAt?: string | null;
  isOnTime?: boolean;
  estimatedHours?: number | null;
  actualHours?: number | null;
  projectName?: string | null;
}

export interface KpiPerformanceInput {
  userName: string;
  userEmail?: string;
  departmentName?: string;
  role?: string;
  period: string;
  totalScore: number;
  rank: string;
  completedTasksCount: number;
  totalTasksCount: number;
  completionRate: number;
  onTimeTasksCount: number;
  onTimeRate: number;
  taskCompletionScore: number;
  onTimeScore: number;
  bonusScore: number;
  hasTasks?: boolean;
  overdueTasksCount?: number;
  inProgressTasksCount?: number;
  recentTasks?: KpiPerformanceTaskSample[];
}

export interface KpiAiFeedbackResult {
  strengths: string;
  weaknesses: string;
  actionPlan: string;
  source: 'gemini' | 'fallback';
  isFallback?: boolean;
  modelUsed?: string;
}

/**
 * Sinh nhận xét KPI có cấu trúc 3 phần (Điểm mạnh, Hạn chế, Kế hoạch hành động)
 * khi Gemini API bận hoặc chưa cấu hình GEMINI_API_KEY
 */
export function generateKpiStructuredFallback(input: KpiPerformanceInput): KpiAiFeedbackResult {
  markAiFallback();
  const compRate = input.completionRate ?? 0;
  const onTimeRate = input.onTimeRate ?? 0;
  const rawRank = (input.rank || '').toUpperCase().charAt(0);
  const rank = ['S', 'A', 'B', 'C', 'D'].includes(rawRank)
    ? rawRank
    : input.totalScore >= 90
    ? 'S'
    : input.totalScore >= 80
    ? 'A'
    : input.totalScore >= 65
    ? 'B'
    : input.totalScore >= 50
    ? 'C'
    : 'D';
  const totalTasks = input.totalTasksCount ?? 0;
  const completedTasks = input.completedTasksCount ?? 0;
  const onTimeTasks = input.onTimeTasksCount ?? 0;
  const overdueCount = input.overdueTasksCount ?? 0;
  const bonusScore = input.bonusScore ?? 0;
  const hasTasks = input.hasTasks ?? totalTasks > 0;

  if (!hasTasks || totalTasks === 0) {
    return {
      strengths: `${input.userName} đã hoàn thiện hồ sơ nhân sự trong kỳ ${input.period} và sẵn sàng tiếp nhận phân công công việc thuộc bộ phận ${input.departmentName || 'chuyên môn'}.`,
      weaknesses: `Trong kỳ ${input.period} hiện chưa ghi nhận công việc (Task) nào được giao hoặc hoàn tất trên hệ thống, dẫn đến điểm KPI chưa phản ánh được năng lực thực thi thực tế (${input.totalScore}/100đ - Hạng ${rank}).`,
      actionPlan: `1. Quản lý và ${input.userName} thống nhất danh sách đầu việc trọng tâm (OKR/Task) ngay đầu tuần.\n2. Cập nhật đầy đủ deadline, giờ ước tính và trạng thái tiến độ trên Kanban để hệ thống ghi nhận KPI chính xác.\n3. Đặt mục tiêu hoàn thành tối thiểu 85% công việc đúng hạn trong kỳ tiếp theo.`,
      source: 'fallback',
      isFallback: true,
    };
  }

  if (rank === 'S') {
    return {
      strengths: `${input.userName} đạt hiệu suất xuất sắc Hạng ${rank} (${input.totalScore}/100đ) trong kỳ ${input.period}. Hoàn thành ${completedTasks}/${totalTasks} công việc (${compRate}%), đúng hạn ${onTimeTasks}/${completedTasks || 0} công việc (${onTimeRate}%), cùng điểm đánh giá cộng thêm +${bonusScore}/20đ từ Quản lý.`,
      weaknesses: overdueCount > 0
        ? `Dù tổng thể rất tốt, vẫn còn ${overdueCount} đầu việc có dấu hiệu quá hạn cần theo sát để giữ vững chuẩn mực 100% đúng tiến độ.`
        : `Áp lực khối lượng công việc cao có thể tạo nguy cơ quá tải nếu không phân bổ đều; cần tăng cường chuẩn hóa tài liệu và chia sẻ kinh nghiệm cho các thành viên khác.`,
      actionPlan: `1. Duy trì nhịp độ bàn giao đúng hạn (${onTimeRate}%+) và chủ động review chất lượng đầu ra.\n2. Tham gia kèm cặp (mentoring) hoặc chia sẻ best practices giúp nâng hiệu suất chung của bộ phận ${input.departmentName || 'team'}.\n3. Đảm nhận các đầu việc R&D / dự án trọng điểm có độ ưu tiên cao trong kỳ tới.`,
      source: 'fallback',
      isFallback: true,
    };
  }

  if (rank === 'A') {
    return {
      strengths: `Hiệu suất làm việc ổn định và đáng tin cậy ở mức Tốt (Hạng ${rank} - ${input.totalScore}/100đ). Đã hoàn tất ${completedTasks}/${totalTasks} nhiệm vụ (${compRate}%), bàn giao đúng hạn ${onTimeTasks}/${completedTasks || 0} nhiệm vụ (${onTimeRate}%, đạt ${input.onTimeScore}/40đ).`,
      weaknesses: `${onTimeRate < 90 ? `Tỷ lệ đúng hạn (${onTimeRate}%) vẫn còn dư địa cải thiện để đạt ngưỡng xuất sắc. ` : ''}${bonusScore < 15 ? `Điểm thưởng định tính (+${bonusScore}/20đ) có thể tối ưu hơn thông qua chủ động phối hợp liên nhóm.` : 'Cần rút ngắn thời gian xử lý các công việc tồn đọng ở khâu Review.'}`,
      actionPlan: `1. Rà soát các đầu việc còn tồn (${Math.max(0, totalTasks - completedTasks)} task) và ưu tiên dứt điểm sớm trước hạn chót ít nhất 24h.\n2. Áp dụng nguyên tắc chia nhỏ (WBS) đối với các task có thời lượng ước tính lớn.\n3. Đặt mục tiêu nâng tổng điểm KPI kỳ tới lên ≥ 90đ (Hạng S).`,
      source: 'fallback',
      isFallback: true,
    };
  }

  if (rank === 'B') {
    return {
      strengths: `Duy trì tinh thần trách nhiệm và hoàn thành ${completedTasks}/${totalTasks} công việc được giao (${compRate}%), đúng hạn ${onTimeTasks}/${completedTasks || 0} công việc (${onTimeRate}%), đạt Hạng ${rank} (${input.totalScore}/100đ) trong kỳ ${input.period}.`,
      weaknesses: `Tỷ lệ hoàn thành (${compRate}%) hoặc tỷ lệ đúng hạn (${onTimeRate}%) chưa đồng đều.${overdueCount > 0 ? ` Hiện ghi nhận ${overdueCount} công việc bị trễ tiến độ.` : ''} Dễ phát sinh tình trạng dồn việc vào giai đoạn cuối kỳ.`,
      actionPlan: `1. Lập kế hoạch xử lý công việc theo tuần (Time-blocking), ưu tiên giải quyết triệt để các task HIGH/URGENT trước.\n2. Báo cáo sớm vướng mắc kỹ thuật hoặc xung đột deadline với Quản lý trước 48h.\n3. Phấn đấu nâng tỷ lệ đúng hạn lên ≥ 85% để bứt phá lên Hạng A trong kỳ tới.`,
      source: 'fallback',
      isFallback: true,
    };
  }

  if (rank === 'C') {
    return {
      strengths: `Đã tiếp nhận và nỗ lực hoàn thành ${completedTasks}/${totalTasks} công việc (${compRate}%), đúng hạn ${onTimeTasks}/${completedTasks || 0} công việc (${onTimeRate}%) trong kỳ ${input.period}, đạt Hạng ${rank} (${input.totalScore}/100đ).`,
      weaknesses: `Hiệu suất tổng thể mới đạt mức Trung bình (Hạng ${rank} - ${input.totalScore}/100đ). Tỷ lệ hoàn thành (${compRate}%) và đúng hạn (${onTimeRate}%) còn thấp so với kỳ vọng của bộ phận.${overdueCount > 0 ? ` Có ${overdueCount} task quá hạn ảnh hưởng trực tiếp tới điểm đúng hạn.` : ''}`,
      actionPlan: `1. Tham gia buổi kiểm điểm 1-1 với Quản lý để sắp xếp lại thứ tự ưu tiên công việc đang mở.\n2. Cập nhật tiến độ công việc hằng ngày trên Kanban và log giờ làm việc thực tế đầy đủ.\n3. Tập trung hoàn thành dứt điểm các đầu việc quá hạn trước khi nhận nhiệm vụ mới.`,
      source: 'fallback',
      isFallback: true,
    };
  }

  return {
    strengths: `Đã ghi nhận quá trình tham gia thực hiện công việc (${completedTasks}/${totalTasks} task hoàn tất, ${onTimeTasks} đúng hạn) trong kỳ ${input.period}.`,
    weaknesses: `Kết quả KPI đạt Hạng ${rank} (${input.totalScore}/100đ) ở mức cần cải thiện khẩn trương. Tỷ lệ hoàn thành (${compRate}%) và tỷ lệ đúng hạn (${onTimeRate}%) thấp, gây rủi ro chậm tiến độ chung của dự án.`,
    actionPlan: `1. Tổ chức họp 1-1 ngay với Trưởng bộ phận để xác định nguyên nhân nghẽn cổ chai (năng lực, công cụ hay phân bổ tải).\n2. Thiết lập checklist công việc rõ ràng theo từng ngày và kiểm tra tiến độ giữa tuần.\n3. Đặt mục tiêu cải thiện điểm KPI lên tối thiểu ≥ 65đ (Hạng B) ở kỳ đánh giá kế tiếp.`,
    source: 'fallback',
    isFallback: true,
  };
}

/**
 * Fallback tạo nhận xét tự động theo công thức và chỉ số KPI thực tế nếu AI bận hoặc thiếu API key
 */
export function generateKpiFallbackReview(input: KpiPerformanceInput): string {
  markAiFallback();
  const compRate = input.completionRate ?? 0;
  const onTimeRate = input.onTimeRate ?? 0;
  const rawRank = (input.rank || '').toUpperCase().charAt(0);
  const rank = ['S', 'A', 'B', 'C', 'D'].includes(rawRank)
    ? rawRank
    : input.totalScore >= 90
    ? 'S'
    : input.totalScore >= 80
    ? 'A'
    : input.totalScore >= 65
    ? 'B'
    : input.totalScore >= 50
    ? 'C'
    : 'D';
  const totalTasks = input.totalTasksCount || input.completedTasksCount || 1;

  if (rank === 'S') {
    return `🌟 Điểm sáng nổi bật: Hiệu suất làm việc vượt bậc với tỷ lệ hoàn thành ${compRate}% và đúng hạn ${onTimeRate}%, xuất sắc đạt Hạng ${rank} (${input.totalScore} điểm).
⚡ Điểm cần cải thiện: Tiếp tục phát huy thế mạnh chuyên môn, chủ động chia sẻ kinh nghiệm và hỗ trợ các thành viên trong nhóm xử lý các đầu việc phức tạp.
🚀 Lộ trình phát triển: Định hướng đảm nhận vai trò Trưởng nhóm chuyên môn (Team Lead) hoặc dẫn dắt các sáng kiến dự án trọng điểm tiếp theo.`;
  }
  if (rank === 'A') {
    return `🌟 Điểm sáng nổi bật: Năng suất công việc rất tốt (Hạng ${rank} - ${input.totalScore}đ), hoàn tất ${input.completedTasksCount}/${totalTasks} nhiệm vụ (${compRate}%), đảm bảo tiến độ bàn giao (${onTimeRate}% đúng hạn).
⚡ Điểm cần cải thiện: Tối ưu hóa khâu xử lý công việc phát sinh và tích cực phối hợp liên bộ phận để duy trì mức điểm thưởng tối đa.
🚀 Lộ trình phát triển: Sẵn sàng bứt phá lên Hạng S trong kỳ tới thông qua việc rút ngắn thời gian hoàn thành và nâng cao chất lượng bàn giao.`;
  }
  if (rank === 'B') {
    return `🌟 Điểm sáng nổi bật: Duy trì tiến độ công việc ổn định (${input.completedTasksCount} nhiệm vụ hoàn tất, đạt Hạng ${rank} - ${input.totalScore}đ), tinh thần trách nhiệm với dự án tốt.
⚡ Điểm cần cải thiện: Cần nâng cao tỷ lệ hoàn thành đúng hạn (${onTimeRate}%) và tránh tình trạng dồn ứ công việc vào các ngày sát hạn chót.
🚀 Lộ trình phát triển: Áp dụng phương pháp phân bổ thời gian (Time-blocking) và phối hợp sớm với quản lý để nâng hạng lên Rank A.`;
  }
  if (rank === 'C') {
    return `🌟 Điểm sáng nổi bật: Đã nỗ lực hoàn thành các nhiệm vụ cơ bản (${input.completedTasksCount} task, đạt Hạng ${rank} - ${input.totalScore}đ) được giao trong kỳ đánh giá.
⚡ Điểm cần cải thiện: Tỷ lệ hoàn thành (${compRate}%) và đúng hạn (${onTimeRate}%) còn thấp so với yêu cầu; cần tập trung giải quyết các việc ưu tiên cao.
🚀 Lộ trình phát triển: Cần lập kế hoạch công việc tuần chi tiết, chủ động trao đổi khi gặp vướng mắc kỹ thuật để cải thiện hiệu suất.`;
  }
  return `🌟 Điểm sáng nổi bật: Đã tiếp nhận và bắt đầu thực hiện các đầu việc được giao trong kỳ (Hạng ${rank} - ${input.totalScore}đ).
⚡ Điểm cần cải thiện: Tỷ lệ hoàn thành và đúng hạn (${onTimeRate}%) cần cải thiện khẩn trương; tránh để nhiệm vụ bị trễ hạn kéo dài ảnh hưởng dự án.
🚀 Lộ trình phát triển: Tham gia buổi kèm cặp 1-1 với Quản lý dự án để rà soát quy trình làm việc và thiết lập lại mục tiêu rõ ràng hơn.`;
}

export type VoiceIntentType =
  | 'COMPLETE_TASK'
  | 'UNCOMPLETE_TASK'
  | 'CREATE_TASK'
  | 'QUERY_SCHEDULE'
  | 'NAVIGATE'
  | 'UNKNOWN';

export interface VoiceCommandTaskData {
  title: string;
  description?: string;
  dueDate?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  category?: 'CORE_PROJECT' | 'RD' | 'OPERATIONS';
  estimatedHours?: number;
}

export interface VoiceCommandUserTask {
  id: string;
  title: string;
  status: string;
  dueDate?: string | null;
  projectName?: string;
}

export interface MultiIntentVoiceResult {
  intent: VoiceIntentType;
  actionMessage: string;
  speechFeedback: string;
  data: {
    targetTaskTitle?: string;
    targetTaskId?: string | null;
    taskData?: VoiceCommandTaskData;
    dateFilter?: string;
    speechResponse?: string;
    path?: string;
    confidence?: number;
    rawText?: string;
  };
}

export interface ProcessVoiceCommandInput {
  transcript: string;
  userId?: string;
  currentDate?: string | Date;
  userTasks?: VoiceCommandUserTask[];
}

export interface VoiceParsedResult {
  intent: 'CREATE_TASK' | 'SUMMARY' | 'FILTER';
  confidence: number;
  data: {
    title?: string;
    assignee?: string;
    deadline?: string; // ISO 8601 string
    date?: string; // YYYY-MM-DD
    dueDate?: string; // YYYY-MM-DD (alias cho date)
    time?: string; // HH:mm
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    filterTarget?: 'ALL' | 'PENDING' | 'PROJECTS' | 'TASKS';
    searchQuery?: string;
  };
}

/**
 * Chuẩn hóa chuỗi tiếng Việt về không dấu chữ thường để đối chiếu từ khóa/tên người dùng.
 */
function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

const NON_ASSIGNEE_WORDS = new Set([
  'toi', 'minh', 'em', 'anh', 'chi', 'ban', 'team', 'nhom', 'doi',
  'cong ty', 'toan cong ty', 'khach hang', 'doi tac', 'he thong', 'pm', 'kh',
]);

function matchUserFromList(candidate: string, userNames?: string[]): string {
  const trimmed = candidate.trim();
  if (!trimmed || !userNames || userNames.length === 0) return trimmed;
  const candFold = stripVietnameseDiacritics(trimmed);

  // 1. Khớp toàn bộ tên (có hoặc không dấu)
  const exact = userNames.find((u) => stripVietnameseDiacritics(u) === candFold);
  if (exact) return exact;

  // 2. Khớp theo tên riêng (từ cuối cùng trong họ tên)
  const byLastToken = userNames.find((u) => {
    const tokens = stripVietnameseDiacritics(u).trim().split(/\s+/);
    return tokens[tokens.length - 1] === candFold;
  });
  return byLastToken || trimmed;
}

function extractAssigneeFromText(
  rawText: string,
  userNames?: string[]
): { assignee?: string; textWithoutAssignee: string } {
  // Các mẫu gán người thực hiện rõ ràng (ưu tiên cụm có động từ giao/phân công/nhờ/assign hoặc hậu tố làm/phụ trách/xử lý)
  const patterns: Array<{ regex: RegExp; stripFullMatch: boolean }> = [
    // "giao cho (anh/chị/bạn) X", "phân công cho (anh/chị/bạn) X", "assign cho X"
    {
      regex: /(?:^|\s)(?:giao\s+cho|phân\s+công\s+cho|phan\s+cong\s+cho|phân\s+công|phan\s+cong|assign\s+cho|assign)\s+(?:(?:anh|chị|chi|bạn|ban)\s+)?(\p{L}+)(?=\s|$|[,.])/iu,
      stripFullMatch: true,
    },
    // "giao (anh/chị/bạn) X (xử lý|làm|phụ trách|cập nhật...)" - yêu cầu tên riêng viết hoa nếu không có "cho"
    {
      regex: /(?:^|\s)[Gg]iao\s+(?:(?:anh|chị|chi|bạn|ban)\s+)?(\p{Lu}\p{Ll}+)(?:\s+(?:xử\s+lý|xu\s+ly|phụ\s+trách|phu\s+trach|làm|lam))?(?=\s|$|[,.])/u,
      stripFullMatch: true,
    },
    // "cho (anh/chị/bạn) X (phụ trách|làm|xử lý)"
    {
      regex: /\s+cho\s+(?:(?:anh|chị|chi|bạn|ban)\s+)?(\p{L}+)\s+(?:phụ\s+trách|phu\s+trach|làm|lam|xử\s+lý|xu\s+ly)(?=\s|$|[,.])/iu,
      stripFullMatch: true,
    },
    // "cho (anh/chị/bạn) X" trước ngày/ưu tiên/cuối câu (vd: "... cho Khoa mức thấp ngày 27/10")
    {
      regex: /\s+cho\s+(?:(?:anh|chị|chi|bạn|ban)\s+)?(\p{Lu}\p{Ll}+)(?=\s+(?:mức|muc|ưu\s+tiên|uu\s+tien|ngày|ngay|vào|vao|lúc|luc|hôm|hom|thứ|thu|gấp|gap|khẩn|khan|quan\s+trọng|quan\s+trong)|$)/u,
      stripFullMatch: true,
    },
    // "nhắc X <động từ>" hoặc "nhờ X <động từ>" ở đầu câu (vd: "Nhắc Hùng sửa lỗi...", "Nhờ Linh gửi...")
    {
      regex: /^(?:[Nn]hắc|[Nn]hac|[Nn]hờ|[Nn]ho)\s+(?:(?:anh|chị|chi|bạn|ban)\s+)?(\p{Lu}\p{Ll}+)(?=\s+\p{Ll})/u,
      stripFullMatch: false,
    },
  ];

  for (const { regex, stripFullMatch } of patterns) {
    const match = rawText.match(regex);
    if (!match || match.index === undefined) continue;

    const rawCandidate = match[1];
    const candFold = stripVietnameseDiacritics(rawCandidate);
    const isCapitalizedName = /^\p{Lu}/u.test(rawCandidate);
    if (
      candFold.length < 2 ||
      (NON_ASSIGNEE_WORDS.has(candFold) && !(candFold === 'minh' && isCapitalizedName))
    ) {
      continue;
    }

    const matchedName = matchUserFromList(rawCandidate, userNames);
    let cleaned = rawText;
    if (stripFullMatch) {
      cleaned = (rawText.slice(0, match.index) + ' ' + rawText.slice(match.index + match[0].length)).trim();
    } else {
      cleaned = rawText.slice(match.index + match[0].length).trim();
    }
    return { assignee: matchedName, textWithoutAssignee: cleaned };
  }

  // Nếu có danh sách userNames nhưng không khớp mẫu rõ ràng, thử khớp trực tiếp tên trong câu
  if (userNames && userNames.length > 0) {
    const folded = stripVietnameseDiacritics(rawText);
    for (const fullName of userNames) {
      const nameFold = stripVietnameseDiacritics(fullName).trim();
      if (!nameFold) continue;
      const escaped = nameFold.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:giao|cho|nho|assign)\\s+(?:(?:anh|chi|ban)\\s+)?${escaped}\\b`, 'i');
      const m = folded.match(re);
      if (m && m.index !== undefined) {
        const cleaned = (rawText.slice(0, m.index) + ' ' + rawText.slice(m.index + m[0].length)).trim();
        return { assignee: fullName, textWithoutAssignee: cleaned };
      }
    }
  }

  return { textWithoutAssignee: rawText };
}

const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

const WEEKDAY_MAP: Record<string, { index: number; label: string }> = {
  Sun: { index: 0, label: 'Chủ Nhật' },
  Mon: { index: 1, label: 'Thứ Hai' },
  Tue: { index: 2, label: 'Thứ Ba' },
  Wed: { index: 3, label: 'Thứ Tư' },
  Thu: { index: 4, label: 'Thứ Năm' },
  Fri: { index: 5, label: 'Thứ Sáu' },
  Sat: { index: 6, label: 'Thứ Bảy' },
};

export interface ReferenceDateInfo {
  year: number;
  month: number;
  day: number;
  dayOfWeekIndex: number;
  dayOfWeek: string;
  isoDate: string;
  tomorrowIsoDate: string;
  dayAfterTomorrowIsoDate: string;
  time: string;
  formattedVi: string;
  promptSentence: string;
}

function addDaysToIsoDate(year: number, month: number, day: number, offsetDays: number): string {
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Dựng thông tin ngày tham chiếu theo múi giờ Việt Nam (Asia/Ho_Chi_Minh)
 * phục vụ prompt AI và bộ phân tích fallback.
 */
export function buildReferenceDateInfo(referenceDate?: Date | string): ReferenceDateInfo {
  let targetDate = referenceDate ? new Date(referenceDate) : new Date();
  if (isNaN(targetDate.getTime())) {
    targetDate = new Date();
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VIETNAM_TIMEZONE,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(targetDate);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '';

  const weekdayInfo = WEEKDAY_MAP[getPart('weekday')] || WEEKDAY_MAP.Mon;
  const year = parseInt(getPart('year'), 10);
  const month = parseInt(getPart('month'), 10);
  const day = parseInt(getPart('day'), 10);
  const hour = getPart('hour').padStart(2, '0');
  const minute = getPart('minute').padStart(2, '0');

  const monthStr = String(month).padStart(2, '0');
  const dayStr = String(day).padStart(2, '0');
  const isoDate = `${year}-${monthStr}-${dayStr}`;
  const formattedVi = `${weekdayInfo.label}, ngày ${dayStr} tháng ${monthStr} năm ${year}`;

  return {
    year,
    month,
    day,
    dayOfWeekIndex: weekdayInfo.index,
    dayOfWeek: weekdayInfo.label,
    isoDate,
    tomorrowIsoDate: addDaysToIsoDate(year, month, day, 1),
    dayAfterTomorrowIsoDate: addDaysToIsoDate(year, month, day, 2),
    time: `${hour}:${minute}`,
    formattedVi,
    promptSentence: `Hôm nay là ${formattedVi}`,
  };
}

/**
 * Helper dự phòng bóc tách bằng Regex tiếng Việt khi Gemini API bận hoặc offline
 */
export function fallbackParseVoiceCommand(
  text: string,
  userNames?: string[],
  referenceDate?: Date | string
): VoiceParsedResult {
  markAiFallback();
  const ref = buildReferenceDateInfo(referenceDate);
  const rawText = text.trim();
  const lower = rawText.toLowerCase();
  const folded = stripVietnameseDiacritics(rawText);

  // Nhận diện từ khóa tạo việc (hỗ trợ cả có dấu, không dấu và viết tắt)
  const hasCreateKeywords =
    /\b(them|tao|lap|nhac|hen|nop|deadline|dl|dat lich|len lich|ghi chu|add|giao|phan cong|nho)\b/i.test(folded) &&
    (!folded.startsWith('bao cao') || /\b(tao|them|lap)\b/i.test(folded));

  // 1. Kiểm tra Ý ĐỊNH: SUMMARY (Tóm tắt, báo cáo lịch trình, ngày X có việc gì)
  const isSummary =
    !hasCreateKeywords &&
    (folded.includes('tom tat') ||
      folded.includes('bao cao') ||
      folded.includes('co viec gi') ||
      folded.includes('co task gi') ||
      folded.includes('tuan nay co gi') ||
      folded.includes('hom nay co gi') ||
      folded.includes('tong quan cong viec') ||
      folded.includes('hom nay lam gi') ||
      folded.includes('lich trinh'));

  if (isSummary) {
    let summaryDate = ref.isoDate;
    const sSlashMatch = folded.match(/(?:ngay\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i);
    const sWordMatch = folded.match(/ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{4}))?/i);
    const sDayOnlyMatch = folded.match(/ngay\s+(\d{1,2})(?!\s*[\/:])(?!\s*thang)/i);

    if (sSlashMatch) {
      const d = parseInt(sSlashMatch[1], 10);
      const m = parseInt(sSlashMatch[2], 10);
      const y = sSlashMatch[3] ? parseInt(sSlashMatch[3], 10) : ref.year;
      summaryDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    } else if (sWordMatch) {
      const d = parseInt(sWordMatch[1], 10);
      const m = parseInt(sWordMatch[2], 10);
      const y = sWordMatch[3] ? parseInt(sWordMatch[3], 10) : ref.year;
      summaryDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    } else if (sDayOnlyMatch) {
      const d = parseInt(sDayOnlyMatch[1], 10);
      summaryDate = `${ref.year}-${String(ref.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    } else if (/\b(ngay mai|hom sau|sang mai|trua mai|chieu mai|toi mai)\b/i.test(folded)) {
      summaryDate = ref.tomorrowIsoDate;
    } else if (folded.includes('ngay kia') || folded.includes('ngay mot')) {
      summaryDate = ref.dayAfterTomorrowIsoDate;
    }

    return {
      intent: 'SUMMARY',
      confidence: 0.98,
      data: {
        title: `Tóm tắt lịch trình ngày ${summaryDate}`,
        date: summaryDate,
      },
    };
  }

  // 2. Kiểm tra Ý ĐỊNH: FILTER (Tìm kiếm, lọc)
  const isPureSearch =
    !hasCreateKeywords &&
    (folded.startsWith('tim') ||
      folded.startsWith('loc') ||
      folded.startsWith('tra cuu') ||
      folded.includes('qua han') ||
      folded.includes('can xu ly') ||
      folded.includes('tre han') ||
      folded.includes('chua xong') ||
      (folded.includes('tat ca') && !folded.includes('tao') && !folded.includes('them')) ||
      ((folded === 'du an' || folded === 'cong viec') && !folded.includes('tao') && !folded.includes('them')));

  if (isPureSearch) {
    let filterTarget: 'ALL' | 'PENDING' | 'PROJECTS' | 'TASKS' = 'ALL';
    if (folded.includes('qua han') || folded.includes('can xu ly') || folded.includes('tre han') || folded.includes('chua xong')) {
      filterTarget = 'PENDING';
    } else if (folded.includes('du an')) {
      filterTarget = 'PROJECTS';
    } else if (folded.includes('cong viec') || folded.includes('task')) {
      filterTarget = 'TASKS';
    }

    const cleanSearch = rawText
      .replace(/^(tìm|lọc|tra cứu|xem|kiểm tra|danh sách)\s+/i, '')
      .replace(/(các|công việc|task|nhiệm vụ)?\s*(quá hạn|cần xử lý|trễ hạn|chưa xong)/gi, '')
      .trim();

    return {
      intent: 'FILTER',
      confidence: 0.92,
      data: {
        filterTarget,
        searchQuery: cleanSearch || rawText,
      },
    };
  }

  // 3. Mặc định hoặc nhận diện Ý ĐỊNH: CREATE_TASK (Tạo/Thêm công việc/Lịch hẹn)
  const currentYear = ref.year;
  const currentMonthIndex = ref.month - 1;
  const now = new Date(ref.year, currentMonthIndex, ref.day, 17, 0, 0);

  let targetDate = new Date(now);
  let hasExplicitDate = false;

  // Bóc tách ngày tháng trên bản không dấu (folded) để hỗ trợ cả có dấu và không dấu
  const slashMatch = folded.match(/(?:vao\s+)?(?:ngay\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i);
  const dmMatch = folded.match(/(?:vao\s+)?ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{4}))?/i);
  const dayOnlyMatch = folded.match(/(?:vao\s+)?ngay\s+(\d{1,2})(?!\s*[\/:])(?!\s*thang)/i);

  if (slashMatch) {
    const day = parseInt(slashMatch[1], 10);
    const month = parseInt(slashMatch[2], 10) - 1;
    const year = slashMatch[3] ? parseInt(slashMatch[3], 10) : currentYear;
    targetDate = new Date(year, month, day);
    hasExplicitDate = true;
  } else if (dmMatch) {
    const day = parseInt(dmMatch[1], 10);
    const month = parseInt(dmMatch[2], 10) - 1;
    const year = dmMatch[3] ? parseInt(dmMatch[3], 10) : currentYear;
    targetDate = new Date(year, month, day);
    hasExplicitDate = true;
  } else if (dayOnlyMatch) {
    const day = parseInt(dayOnlyMatch[1], 10);
    targetDate = new Date(currentYear, currentMonthIndex, day);
    hasExplicitDate = true;
  } else if (/\b(hom nay|toi nay|chieu nay|sang nay)\b/i.test(folded)) {
    targetDate = new Date(now);
    hasExplicitDate = true;
  } else if (/\b(ngay mai|hom sau|sang mai|trua mai|chieu mai|toi mai)\b|\bmai\s+\d{1,2}/i.test(folded)) {
    targetDate = new Date(now);
    targetDate.setDate(targetDate.getDate() + 1);
    hasExplicitDate = true;
  } else if (/\b(ngay kia|ngay mot)\b/i.test(folded)) {
    targetDate = new Date(now);
    targetDate.setDate(targetDate.getDate() + 2);
    hasExplicitDate = true;
  } else {
    // Thứ trong tuần (hỗ trợ cả "thứ tư", "chủ nhật", "T6 tuần sau", không dấu; đặt "bay" trước "ba" để không khớp nhầm)
    const dayOfWeekMatch = folded.match(
      /(?:thu\s+(2|3|4|5|6|7|hai|bay|ba|tu|bon|nam|sau)\b|\b(chu nhat|cn)\b|\bt([2-7])\b)(?:\s+(tuan sau|tuan toi))?/i
    );
    if (dayOfWeekMatch) {
      const dayMap: Record<string, number> = {
        '2': 1, hai: 1,
        '3': 2, ba: 2,
        '4': 3, tu: 3, bon: 3,
        '5': 4, nam: 4,
        '6': 5, sau: 5,
        '7': 6, bay: 6,
        'chu nhat': 0, cn: 0,
      };
      const key = (dayOfWeekMatch[1] || dayOfWeekMatch[2] || dayOfWeekMatch[3] || '').toLowerCase();
      const targetDow = dayMap[key] ?? 1;
      const isNextWeek = !!dayOfWeekMatch[4];
      const currentDow = now.getDay();
      let diff = targetDow - currentDow;
      if (diff <= 0 || isNextWeek) {
        diff += 7;
      }
      targetDate = new Date(now);
      targetDate.setDate(targetDate.getDate() + diff);
      hasExplicitDate = true;
    }
  }

  // Bóc tách giờ (Time): hỗ trợ "4h rưỡi", "10 gio", "12 giờ trưa", "chiều mai 4h rưỡi"
  let targetTime = '09:00';
  let hasExplicitTime = false;
  const leadingPeriodMatch = folded.match(/\b(sang|trua|chieu|toi)\s+(?:mai|hom nay|thu\s+\w+)/i);
  const leadingPeriod = leadingPeriodMatch ? leadingPeriodMatch[1].toLowerCase() : '';

  const timePatterns = [
    /(?:vao\s+luc|luc|hoi)\s*(\d{1,2})\s*(?::|h|gio|g)\s*(\d{1,2}|ruoi)?(?:\s*(phut|sang|trua|chieu|toi))?/i,
    /(\d{1,2}):(\d{2})(?:\s*(phut|sang|trua|chieu|toi))?/i,
    /(?:vao\s+luc|luc)\s*(\d{1,2})\s*(?:gio)?(?:\s*(sang|trua|chieu|toi))?/i,
    /(\d{1,2})\s*(?:gio|h)\s*(\d{1,2}|ruoi)?(?:\s*(phut|sang|trua|chieu|toi))?/i,
  ];

  for (const pat of timePatterns) {
    const tMatch = folded.match(pat);
    if (tMatch) {
      let h = parseInt(tMatch[1], 10);
      const minRaw = (tMatch[2] || '').toLowerCase();
      let m = minRaw === 'ruoi' ? 30 : minRaw ? parseInt(minRaw, 10) : 0;
      const trailingPeriod = (tMatch[3] || '').toLowerCase();
      const period = ['sang', 'trua', 'chieu', 'toi'].includes(trailingPeriod)
        ? trailingPeriod
        : leadingPeriod;

      if (period === 'chieu' && h < 12) h += 12;
      if (period === 'toi' && h < 12) h += 12;
      if (period === 'trua' && h < 11) h += 12;
      if (period === 'sang' && h === 12) h = 0;

      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        targetTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        hasExplicitTime = true;
        break;
      }
    }
  }

  // Bóc tách Mức độ ưu tiên (Priority) - phân biệt "gấp" (urgent) với "gặp" (meet)
  let priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' = 'MEDIUM';
  const hasGapUrgent = /\bgấp\b/i.test(lower) || (/\bgap\b/i.test(folded) && !/\bgặp\b/i.test(lower));
  if (hasGapUrgent || /\b(khan cap|quan trong|qtrong|urgent)\b/i.test(folded)) {
    priority = 'URGENT';
  } else if (/\b(uu tien cao|muc cao|high)\b/i.test(folded)) {
    priority = 'HIGH';
  } else if (/\b(uu tien thap|muc thap|low)\b/i.test(folded)) {
    priority = 'LOW';
  }

  // Bóc tách Người thực hiện (Assignee)
  const { assignee, textWithoutAssignee } = extractAssigneeFromText(rawText, userNames);

  // Bóc tách Tiêu đề (Title): loại bỏ vế ý định phụ, thời gian, độ ưu tiên, cụm động từ mở đầu
  let cleanTitle = textWithoutAssignee
    // Loại bỏ vế phụ của câu đa ý định ở đầu/cuối câu
    .replace(/^(?:xem\s+tóm\s+tắt[^,.;]*?\s+rồi|tìm[^,.;]*?(?:và|sau đó)|tra\s+cứu[^,.;]*?\s+và)\s+/gi, '')
    .replace(/\s+(?:và|đồng thời)\s+(?:tóm tắt|lọc|xem tổng quan|tìm)[^]*$/gi, '')
    // Bỏ cụm thời gian (giờ, phút, buổi, rưỡi)
    .replace(/(?:và\s+)?(?:vào\s+)?(?:lúc|lúc\s+|hồi)\s*\d{1,2}\s*(?::|h|giờ|gio|g)\s*(?:\d{1,2}|rưỡi|ruoi)?(?:\s*(?:phút|phut|sáng|sang|trưa|trua|chiều|chieu|tối|toi))?/gi, '')
    .replace(/(?:và\s+)?\d{1,2}:\d{2}(?:\s*(?:phút|phut|sáng|sang|trưa|trua|chiều|chieu|tối|toi))?/gi, '')
    .replace(/(?:và\s+)?\d{1,2}\s*(?:giờ|gio|h)\s*(?:\d{1,2}|rưỡi|ruoi)?(?:\s*(?:phút|phut|sáng|sang|trưa|trua|chiều|chieu|tối|toi))?/gi, '')
    // Bỏ ngày dạng slash, chữ, ngày DD
    .replace(/(?:trước\s+|vào\s+)?(?:ngày|ngay)\s+\d{1,2}\/\d{1,2}(?:\/\d{4})?/gi, '')
    .replace(/(?:trước\s+|vào\s+)?\d{1,2}\/\d{1,2}(?:\/\d{4})?/gi, '')
    .replace(/(?:trước\s+|vào\s+)?(?:ngày|ngay)\s+\d{1,2}\s+(?:tháng|thang)\s+\d{1,2}(?:\s+(?:năm|nam)\s+\d{4})?/gi, '')
    .replace(/(?:trước\s+|vào\s+)?(?:ngày|ngay)\s+\d{1,2}(?!\s*[\/:])(?!\s*(?:tháng|thang))/gi, '')
    // Bỏ từ chỉ ngày tương đối & thứ trong tuần
    .replace(/(?:ngay\s+)?(?:hôm nay|hom nay|tối nay|toi nay|chiều nay|chieu nay|sáng nay|sang nay|ngày mai|ngay mai|ngày kia|ngay kia|ngày mốt|ngay mot|hôm sau|hom sau|(?:sáng|sang|trưa|trua|chiều|chieu|tối|toi)\s+mai)/gi, '')
    .replace(/(?:sáng|sang|trưa|trua|chiều|chieu|tối|toi)?\s*(?:vào\s+)?(?:(?:thứ|thu)\s+(?:\d+|hai|ba|tư|tu|bốn|bon|năm|nam|sáu|sau|bảy|bay)|chủ nhật|chu nhat|\bt[2-7]\b)(?:\s+(?:tuần sau|tuan sau|tuần tới|tuan toi))?/gi, '')
    .replace(/\bmai\b/gi, '')
    // Bỏ độ ưu tiên (dùng ranh giới khoảng trắng thay cho \b để hỗ trợ đúng tiếng Việt có dấu)
    .replace(/(?:^|\s)(?:ưu tiên cao|uu tien cao|mức cao|muc cao|ưu tiên thấp|uu tien thap|mức thấp|muc thap|khẩn cấp|khan cap|gấp lắm rồi|gấp|quan trọng|quan trong|qtrong|urgent|high|low)(?=\s|$|[,.])/gi, '')
    .replace(/(?<!\bgặp\s)\bgap(?=\s|$|[,.])/gi, '')
    // Bỏ tiền tố hành động mở đầu
    .replace(/^(?:hãy|hay|cần|can|nhớ|nho|vui lòng)\s+/gi, '')
    .replace(/^(?:thêm|them|tạo|tao|add|lập|lap|nhắc|nhac|hẹn|hen|lên|len|đặt|dat|ghi chú|ghi chu|deadline|dl)\s+(?:giùm\s+|hộ\s+|giúp\s+|cho\s+tôi\s+|cho\s+mình\s+|tôi\s+|mình\s+|thêm\s+|cái\s+|hai\s+|nhắc\s+nhở\s+)?(?:lịch\s+hẹn|lịch|lich|công\s+việc|cong\s+viec|việc|viec|task|cv|hẹn|hen|sự\s+kiện|kh)?\s*/gi, '')
    .replace(/^(?:cái\s+task|có\s+buổi|tôi|toi|mình|minh|hãy|hay|cần|can|nhớ|nho|vào\s+ngày|vào|vao|trước|truoc|ngày|ngay|lúc|luc|sáng(?=\s+chạy)|và|là|rằng|về)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    // Bỏ các từ nối thừa ở cuối câu (chạy sau trim để bắt chính xác cuối chuỗi)
    .replace(/(?:\s+(?:vào|vao|và|va|lúc|luc|trước|truoc|ngay|nay|luôn nhé|nhé|nhe|nha|hạn chót|deadline))+$/gi, '')
    .trim();

  cleanTitle = cleanTitle.replace(/^[,.\s:-]+|[,.\s:-]+$/g, '').trim();

  if (!cleanTitle) {
    cleanTitle = 'Công việc thêm bằng giọng nói';
  } else {
    cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
  }

  const yStr = targetDate.getFullYear();
  const mStr = String(targetDate.getMonth() + 1).padStart(2, '0');
  const dStr = String(targetDate.getDate()).padStart(2, '0');
  const dateFormatted = `${yStr}-${mStr}-${dStr}`;

  const [hPart, mPart] = targetTime.split(':').map((num) => parseInt(num, 10) || 0);
  const exactDeadline = new Date(yStr, targetDate.getMonth(), targetDate.getDate(), hPart, mPart, 0);

  return {
    intent: 'CREATE_TASK',
    confidence: hasExplicitDate || hasExplicitTime ? 0.95 : 0.85,
    data: {
      title: cleanTitle,
      ...(assignee ? { assignee } : {}),
      date: dateFormatted,
      time: targetTime,
      deadline: exactDeadline.toISOString(),
      priority,
    },
  };
}

const VALID_VOICE_PRIORITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export function normalizeVoiceParsedResult(
  parsed: Partial<VoiceParsedResult> | null | undefined,
  fallback: VoiceParsedResult
): VoiceParsedResult {
  if (!parsed || !parsed.intent) {
    return fallback;
  }

  const rawData = (parsed.data || {}) as Record<string, any>;
  const resolvedDate =
    (typeof rawData.dueDate === 'string' && rawData.dueDate.trim()) ||
    (typeof rawData.date === 'string' && rawData.date.trim()) ||
    fallback.data.date;

  const rawAssignee = typeof rawData.assignee === 'string' ? rawData.assignee.trim() : '';
  const resolvedAssignee =
    rawAssignee && rawAssignee.toLowerCase() !== 'null' && rawAssignee.toLowerCase() !== 'none'
      ? rawAssignee
      : undefined;

  const rawPriority = typeof rawData.priority === 'string' ? rawData.priority.trim().toUpperCase() : '';
  const resolvedPriority = VALID_VOICE_PRIORITIES.has(rawPriority)
    ? (rawPriority as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')
    : fallback.data.priority;

  const resolvedTitle =
    typeof rawData.title === 'string' && rawData.title.trim() ? rawData.title.trim() : fallback.data.title;

  const resolvedTime =
    typeof rawData.time === 'string' && rawData.time.trim() ? rawData.time.trim() : fallback.data.time;

  return {
    intent: parsed.intent,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : fallback.confidence,
    data: {
      ...fallback.data,
      ...rawData,
      title: resolvedTitle,
      assignee: resolvedAssignee,
      date: resolvedDate,
      dueDate: resolvedDate,
      time: resolvedTime,
      priority: resolvedPriority,
    },
  };
}

/**
 * 8. Phân tích câu lệnh giọng nói thông minh bằng Gemini AI với Fallback tự động
 */
export async function parseVoiceIntent(
  text: string,
  referenceDate?: Date | string
): Promise<VoiceParsedResult> {
  const ref = buildReferenceDateInfo(referenceDate);
  const fallback = fallbackParseVoiceCommand(text, undefined, referenceDate);
  const apiKey = getGeminiApiKey();

  if (!apiKey) {
    return fallback;
  }

  try {
    const nextFridayDiff = 5 - ref.dayOfWeekIndex <= 0 ? 5 - ref.dayOfWeekIndex + 7 : 5 - ref.dayOfWeekIndex;
    const nextFridayIso = addDaysToIsoDate(ref.year, ref.month, ref.day, nextFridayDiff);
    const sampleSummaryIso = addDaysToIsoDate(ref.year, ref.month, ref.day, 6);
    const sampleSummaryDm = `${sampleSummaryIso.slice(8, 10)}/${sampleSummaryIso.slice(5, 7)}`;

    const prompt = `
Bạn là Trợ lý AI phân tích ngôn ngữ tự nhiên (NLP Voice Parser) cho hệ thống lịch làm việc công ty.
Thời điểm hiện tại của hệ thống: ${ref.promptSentence} (múi giờ Asia/Ho_Chi_Minh).

Hãy phân tích câu lệnh bằng giọng nói tiếng Việt sau của người dùng:
"${text}"

YÊU CẦU PHÂN LOẠI Ý ĐỊNH (INTENT) VÀ TRÍCH XUẤT ĐỦ TRƯỜNG:
1. "CREATE_TASK": Người dùng muốn tạo việc, thêm lịch hẹn, nhắc nhở, giao việc, nộp bài, deadline...
   - title: Tên công việc chính ngắn gọn, đã loại bỏ tiền tố lệnh ("tạo việc", "nhắc tôi", "giao cho [tên]..."), thời gian và từ khóa độ ưu tiên.
   - assignee: Tên người thực hiện (ví dụ "Minh", "Lan", "Nguyễn Văn Minh") nếu câu có giao/nhờ/phân công cho ai đó; nếu không có thì trả về null.
   - dueDate & date: Ngày thực hiện định dạng "YYYY-MM-DD". Nếu "hôm nay" -> "${ref.isoDate}", "ngày mai" -> "${ref.tomorrowIsoDate}", "ngày mốt/kia" -> "${ref.dayAfterTomorrowIsoDate}", không nêu ngày -> "${ref.isoDate}".
   - time: Giờ định dạng "HH:mm". Nếu không nêu giờ, mặc định "09:00".
   - deadline: ISO 8601 theo date và time (ví dụ "${ref.tomorrowIsoDate}T15:00:00").
   - priority: "URGENT" (gấp, khẩn cấp, quan trọng), "HIGH" (ưu tiên cao, mức cao), "LOW" (mức thấp, ưu tiên thấp), mặc định "MEDIUM".
2. "SUMMARY": Người dùng muốn xem tóm tắt, báo cáo lịch trình ("tóm tắt công việc ngày ${sampleSummaryIso.slice(8, 10)}", "ngày mai có việc gì", "hôm nay làm gì"). Điền date & dueDate tương ứng, assignee/time/priority để null.
3. "FILTER": Người dùng muốn tìm kiếm hoặc lọc công việc/dự án ("tìm...", "lọc...", "các việc quá hạn", "chưa xong").
   - filterTarget: "PENDING" | "PROJECTS" | "TASKS" | "ALL", searchQuery: từ khóa tìm kiếm sạch.

VÍ DỤ MẪU (FEW-SHOT):
- Input: "Giao cho Lan viết báo cáo tổng kết sprint vào ngày mai lúc 15:00 ưu tiên cao"
  Output: {"intent":"CREATE_TASK","confidence":0.98,"data":{"title":"Viết báo cáo tổng kết sprint","assignee":"Lan","dueDate":"${ref.tomorrowIsoDate}","date":"${ref.tomorrowIsoDate}","time":"15:00","deadline":"${ref.tomorrowIsoDate}T15:00:00","priority":"HIGH","filterTarget":null,"searchQuery":null}}
- Input: "Tạo việc kiểm tra bảo mật OAuth vào thứ sáu tuần sau gấp"
  Output: {"intent":"CREATE_TASK","confidence":0.97,"data":{"title":"Kiểm tra bảo mật OAuth","assignee":null,"dueDate":"${nextFridayIso}","date":"${nextFridayIso}","time":"09:00","deadline":"${nextFridayIso}T09:00:00","priority":"URGENT","filterTarget":null,"searchQuery":null}}
- Input: "Ngày ${sampleSummaryDm} có việc gì"
  Output: {"intent":"SUMMARY","confidence":0.97,"data":{"title":"Tóm tắt lịch trình ngày ${sampleSummaryIso}","assignee":null,"dueDate":"${sampleSummaryIso}","date":"${sampleSummaryIso}","time":null,"deadline":null,"priority":null,"filterTarget":null,"searchQuery":null}}

TRẢ VỀ DUY NHẤT 1 ĐỐI TƯỢNG JSON THEO ĐỊNH DẠNG SAU:
{
  "intent": "CREATE_TASK" | "SUMMARY" | "FILTER",
  "confidence": 0.98,
  "data": {
    "title": "string | null",
    "assignee": "string | null",
    "dueDate": "YYYY-MM-DD | null",
    "date": "YYYY-MM-DD | null",
    "time": "HH:mm | null",
    "deadline": "YYYY-MM-DDTHH:mm:ss | null",
    "priority": "URGENT" | "HIGH" | "MEDIUM" | "LOW" | null,
    "filterTarget": "ALL" | "PENDING" | "PROJECTS" | "TASKS" | null,
    "searchQuery": "string | null"
  }
}
`;

    const { text: textRes } = await generateContentWithFallback(prompt, {
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    });
    const parsed = cleanAndParseJSON<VoiceParsedResult>(textRes);

    return normalizeVoiceParsedResult(parsed, fallback);
  } catch (error: any) {
    console.warn('[Gemini][parseVoiceIntent] Lỗi gọi Gemini API, sử dụng Local Regex Parser:', error?.message);
    return fallback;
  }
}

/**
 * 7. Sinh nhận xét đánh giá hiệu suất cá nhân KPI chuẩn nhân sự thông qua Gemini AI
 */
/**
 * 8.1 Bộ phân tích giọng nói dự phòng thông minh (Rule-based Fallback Voice Engine)
 */
export function fallbackProcessVoiceCommand(
  text: string,
  currentDateInput?: string | Date,
  userTasks: VoiceCommandUserTask[] = []
): MultiIntentVoiceResult {
  markAiFallback();
  const rawText = text.trim();
  const lower = rawText.toLowerCase();

  const baseDate = currentDateInput ? new Date(currentDateInput) : new Date();
  const now = isNaN(baseDate.getTime()) ? new Date() : baseDate;

  // 1. Ý định NAVIGATE (Chuyển trang)
  const isNav =
    lower.startsWith('mở ') ||
    lower.startsWith('vào ') ||
    lower.startsWith('chuyển ') ||
    lower.startsWith('đi tới ') ||
    lower.startsWith('xem ') ||
    lower.includes('trang chủ') ||
    lower.includes('bảng kanban') ||
    lower.includes('bảng việc') ||
    lower.includes('vào kpi');

  if (isNav) {
    if (lower.includes('kanban') || lower.includes('bảng việc') || lower.includes('dự án')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang mở bảng Kanban Dự án',
        speechFeedback: 'Đang chuyển đến bảng Kanban dự án.',
        data: { path: '/projects', rawText, confidence: 0.95 },
      };
    }
    if (lower.includes('kpi') || lower.includes('hiệu suất') || lower.includes('đánh giá')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang mở trang KPI & Đánh giá hiệu suất',
        speechFeedback: 'Đang chuyển đến trang KPI hiệu suất.',
        data: { path: '/kpi', rawText, confidence: 0.95 },
      };
    }
    if (lower.includes('lịch') || lower.includes('calendar')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang mở Lịch làm việc',
        speechFeedback: 'Đang chuyển đến trang Lịch làm việc.',
        data: { path: '/calendar', rawText, confidence: 0.95 },
      };
    }
    if (lower.includes('trang chủ') || lower.includes('dashboard') || lower.includes('bàn làm việc')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang về Trang chủ Dashboard',
        speechFeedback: 'Đang chuyển về trang chủ.',
        data: { path: '/dashboard', rawText, confidence: 0.95 },
      };
    }
    if (lower.includes('việc của tôi') || lower.includes('my work') || lower.includes('cá nhân')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang mở trang Việc Của Tôi',
        speechFeedback: 'Đang mở trang công việc cá nhân của bạn.',
        data: { path: '/my-work', rawText, confidence: 0.95 },
      };
    }
    if (lower.includes('hồ sơ') || lower.includes('profile')) {
      return {
        intent: 'NAVIGATE',
        actionMessage: 'Đang mở Hồ Sơ Cá Nhân',
        speechFeedback: 'Đang mở trang thông tin cá nhân.',
        data: { path: '/profile', rawText, confidence: 0.95 },
      };
    }
  }

  // Helper tìm task gần đúng nhất dựa trên từ khóa
  const findMatchingTask = (query: string, preferredStatus?: 'DONE' | 'NOT_DONE') => {
    if (!userTasks || userTasks.length === 0) return null;
    const cleanQ = query
      .toLowerCase()
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, ' ')
      .replace(/\b(đã|xong|rồi|chưa|hoàn thành|task|công việc|việc|bài|tập|dự án|cho tôi|giúp|với)\b/gi, ' ')
      .trim();
    const tokens = cleanQ.split(/\s+/).filter((w) => w.length >= 2);

    let bestMatch: VoiceCommandUserTask | null = null;
    let maxScore = 0;

    for (const t of userTasks) {
      if (preferredStatus === 'DONE' && t.status !== 'DONE') continue;
      if (preferredStatus === 'NOT_DONE' && t.status === 'DONE') continue;

      const titleLower = t.title.toLowerCase();
      let score = 0;

      if (cleanQ && titleLower.includes(cleanQ)) {
        score += 10;
      }
      for (const tok of tokens) {
        if (titleLower.includes(tok)) score += 3;
      }

      if (score > maxScore) {
        maxScore = score;
        bestMatch = t;
      }
    }

    return maxScore >= 3 ? bestMatch : null;
  };

  // 2. Ý định UNCOMPLETE_TASK (Hủy hoàn thành / Chuyển về chưa xong)
  const isUncomplete =
    lower.includes('chưa xong') ||
    lower.includes('chuyển về chưa xong') ||
    lower.includes('hủy hoàn thành') ||
    lower.includes('chưa hoàn thành') ||
    lower.includes('đánh dấu chưa xong') ||
    lower.includes('chưa xong việc');

  if (isUncomplete) {
    const matched = findMatchingTask(lower, 'DONE') || findMatchingTask(lower);
    const targetTitle = matched ? matched.title : rawText;

    return {
      intent: 'UNCOMPLETE_TASK',
      actionMessage: matched
        ? `Đã chuyển về chưa hoàn thành: "${matched.title}"`
        : `Chuyển về chưa hoàn thành: "${targetTitle}"`,
      speechFeedback: matched
        ? `Đã chuyển công việc ${matched.title} về trạng thái chưa hoàn thành.`
        : `Đã đánh dấu công việc về chưa hoàn thành.`,
      data: {
        targetTaskId: matched ? matched.id : null,
        targetTaskTitle: matched ? matched.title : undefined,
        confidence: matched ? 0.95 : 0.75,
        rawText,
      },
    };
  }

  // 3. Ý định COMPLETE_TASK (Hoàn thành công việc)
  const isComplete =
    lower.includes('hoàn thành') ||
    lower.includes('xong task') ||
    lower.includes('xong việc') ||
    lower.includes('đã làm xong') ||
    lower.includes('làm xong rồi') ||
    lower.includes('xong rồi') ||
    lower.includes('đánh dấu đã hoàn thành') ||
    lower.includes('đánh dấu hoàn thành') ||
    lower.includes('đánh dấu xong');

  if (isComplete) {
    const matched = findMatchingTask(lower, 'NOT_DONE') || findMatchingTask(lower);
    const targetTitle = matched ? matched.title : rawText;

    return {
      intent: 'COMPLETE_TASK',
      actionMessage: matched
        ? `✓ Đã đánh dấu hoàn thành: "${matched.title}"`
        : `✓ Đã đánh dấu hoàn thành: "${targetTitle}"`,
      speechFeedback: matched
        ? `Đã đánh dấu hoàn thành công việc ${matched.title}. Xuất sắc!`
        : `Đã đánh dấu hoàn thành công việc.`,
      data: {
        targetTaskId: matched ? matched.id : null,
        targetTaskTitle: matched ? matched.title : undefined,
        confidence: matched ? 0.95 : 0.75,
        rawText,
      },
    };
  }

  // 4. Ý định QUERY_SCHEDULE (Hỏi lịch trình / deadline)
  const isQuerySchedule =
    lower.includes('hôm nay có') ||
    lower.includes('ngày mai có') ||
    lower.includes('lịch trình') ||
    lower.includes('deadline nào') ||
    lower.includes('có việc gì') ||
    lower.includes('có task nào') ||
    lower.includes('hôm nay làm gì') ||
    lower.includes('xem lịch');

  if (isQuerySchedule) {
    const ref = buildReferenceDateInfo(currentDateInput);
    let dateStr = ref.isoDate;
    if (lower.includes('ngày mai') || lower.includes('mai')) {
      dateStr = ref.tomorrowIsoDate;
    } else if (lower.includes('ngày kia') || lower.includes('ngày mốt')) {
      dateStr = ref.dayAfterTomorrowIsoDate;
    }

    const m = dateStr.slice(5, 7);
    const d = dateStr.slice(8, 10);

    const matchingTasks = userTasks.filter((t) => t.dueDate && t.dueDate.startsWith(dateStr));
    let speechResponse = '';
    if (matchingTasks.length === 0) {
      speechResponse = `Lịch trình ngày ${d} tháng ${m} hiện không có deadline nào. Bạn có thể thảnh thơi hoặc lên kế hoạch mới.`;
    } else {
      const titles = matchingTasks.map((t) => t.title).slice(0, 3).join(', ');
      speechResponse = `Lịch trình ngày ${d} tháng ${m} bạn có ${matchingTasks.length} việc: ${titles}.`;
    }

    return {
      intent: 'QUERY_SCHEDULE',
      actionMessage: `Lịch trình ngày ${dateStr}: ${matchingTasks.length} việc`,
      speechFeedback: speechResponse,
      data: {
        dateFilter: dateStr,
        speechResponse,
        confidence: 0.9,
        rawText,
      },
    };
  }

  // 5. Ý định CREATE_TASK (Thêm việc / Lên lịch hẹn)
  const legacy = fallbackParseVoiceCommand(text, undefined, currentDateInput);
  const taskTitle = legacy.data.title || 'Công việc thêm bằng giọng nói';
  const taskDeadline = legacy.data.deadline || now.toISOString();
  const taskPriority = legacy.data.priority || 'MEDIUM';

  return {
    intent: 'CREATE_TASK',
    actionMessage: `Đã tạo công việc: "${taskTitle}"`,
    speechFeedback: `Đã tạo lịch công việc ${taskTitle} vào danh sách của bạn.`,
    data: {
      taskData: {
        title: taskTitle,
        dueDate: taskDeadline,
        priority: taskPriority,
        category: 'CORE_PROJECT',
        estimatedHours: 2,
      },
      confidence: legacy.confidence,
      rawText,
    },
  };
}

/**
 * 8.2 Huấn luyện Gemini AI NLU phân tích đa ý định giọng nói tiếng Việt tự nhiên
 */
export async function processMultiIntentVoiceCommand(
  input: ProcessVoiceCommandInput
): Promise<MultiIntentVoiceResult> {
  const { transcript, currentDate, userTasks = [] } = input;
  const fallback = fallbackProcessVoiceCommand(transcript, currentDate, userTasks);
  const apiKey = getGeminiApiKey();

  if (!apiKey) {
    return fallback;
  }

  try {
    const ref = buildReferenceDateInfo(currentDate);
    const dateFormatted = ref.isoDate;
    const timeFormatted = ref.time;

    const tasksBrief = userTasks.slice(0, 40).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      dueDate: t.dueDate || null,
      projectName: t.projectName || 'Cá nhân',
    }));

    const prompt = `
Bạn là Trợ lý AI Voice NLU tiếng Việt chuyên sâu cho nền tảng quản trị công việc & lịch trình TaskFlow.
Thời điểm hiện tại của hệ thống: ${ref.promptSentence} lúc ${timeFormatted} (${dateFormatted}). Múi giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7).

CÂU NÓI CỦA NGƯỜI DÙNG:
"${transcript}"

DANH SÁCH CÁC CÔNG VIỆC HIỆN TẠI CỦA NGƯỜI DÙNG (để bạn so khớp khi cần đánh dấu hoặc tóm tắt):
${JSON.stringify(tasksBrief, null, 2)}

BẠN CẦN PHÂN TÍCH VÀ PHÂN LOẠI CHÍNH XÁC VÀO 1 TRONG 5 Ý ĐỊNH (INTENTS):

1. "COMPLETE_TASK":
   - Người dùng muốn đánh dấu hoàn thành công việc/task/bài tập (Ví dụ: "đánh dấu đã hoàn thành bài tập", "xong task thiết kế giao diện rồi", "hoàn thành việc nộp báo cáo", "làm xong việc kiểm thử rồi").
   - Hãy đối chiếu thông minh gần đúng giữa tên công việc trong câu nói và DANH SÁCH CÔNG VIỆC trên để tìm task tương ứng.
   - Trả về: targetTaskId (chuỗi ID của task nếu tìm thấy, hoặc null), targetTaskTitle (tên công việc).
   - actionMessage: "✓ Đã đánh dấu hoàn thành: [Tên task]"
   - speechFeedback: "Đã đánh dấu hoàn thành công việc [Tên task]."

2. "UNCOMPLETE_TASK":
   - Người dùng muốn sửa lại thành chưa hoàn thành (Ví dụ: "chuyển bài tập về chưa xong", "task nộp báo cáo chưa hoàn thành đâu", "đánh dấu chưa xong việc kiểm thử", "hủy hoàn thành task...").
   - Đối chiếu với DANH SÁCH CÔNG VIỆC để tìm task tương ứng.
   - Trả về: targetTaskId (chuỗi ID nếu tìm thấy, hoặc null), targetTaskTitle (tên công việc).
   - actionMessage: "Đã chuyển về chưa hoàn thành: [Tên task]"
   - speechFeedback: "Đã chuyển công việc [Tên task] về trạng thái chưa hoàn thành."

3. "CREATE_TASK":
   - Người dùng muốn thêm công việc, lên lịch hẹn, nhắc nhở (Ví dụ: "nhắc tôi chiều mai 3 giờ họp đồ án", "thêm lịch bảo vệ tốt nghiệp sáng thứ sáu", "tạo task nghiên cứu websocket mức ưu tiên cao", "thêm vào ngày 10 tháng 11 nộp tài liệu").
   - Trả về taskData với:
     * title: Tiêu đề công việc ngắn gọn, súc tích (đã loại bỏ từ nối thời gian và tiền tố tạo việc).
     * description: Mô tả thêm nếu có, hoặc để trống.
     * dueDate: Chuỗi thời gian chuẩn ISO 8601 được tính toán chính xác dựa trên thời điểm hiện tại (${dateFormatted} ${timeFormatted}).
     * priority: "URGENT" (nếu có từ "gấp", "khẩn cấp", "quan trọng"), "HIGH" (ưu tiên cao), "LOW" (ưu tiên thấp), hoặc "MEDIUM" (mặc định).
     * category: "CORE_PROJECT", "RD", hoặc "OPERATIONS" (mặc định "CORE_PROJECT").
     * estimatedHours: Số giờ dự kiến (mặc định 2).
   - actionMessage: "Đã tạo công việc: [Tên task]"
   - speechFeedback: "Đã lên lịch công việc [Tên task] vào [thời gian]."

4. "QUERY_SCHEDULE":
   - Người dùng hỏi lịch trình, deadline (Ví dụ: "hôm nay tôi có những việc gì", "ngày mai có deadline nào không", "lịch trình hôm nay", "tuần này có gì").
   - Trả về dateFilter: ngày theo format "YYYY-MM-DD".
   - Trả về speechResponse: câu trả lời bằng giọng nói thân thiện tóm tắt lịch trình dựa trên các công việc thực tế trong ngày đó.
   - actionMessage: "Lịch trình ngày [YYYY-MM-DD]"
   - speechFeedback: speechResponse

5. "NAVIGATE":
   - Người dùng muốn chuyển trang (Ví dụ: "mở kanban", "vào trang kpi", "về trang chủ", "mở lịch", "vào việc của tôi", "hồ sơ cá nhân").
   - Trả về path:
     * Kanban: "/projects"
     * KPI: "/kpi"
     * Lịch: "/calendar"
     * Trang chủ: "/dashboard"
     * Việc của tôi: "/my-work"
     * Hồ sơ cá nhân: "/profile"
   - actionMessage: "Điều hướng đến [Tên trang]"
   - speechFeedback: "Đang mở [Tên trang]."

TRẢ VỀ DUY NHẤT 1 ĐỐI TƯỢNG JSON THUẦN TÚY THEO CẤU TRÚC:
{
  "intent": "COMPLETE_TASK" | "UNCOMPLETE_TASK" | "CREATE_TASK" | "QUERY_SCHEDULE" | "NAVIGATE" | "UNKNOWN",
  "actionMessage": "Thông báo ngắn gọn",
  "speechFeedback": "Câu phản hồi âm thanh thân thiện tiếng Việt",
  "data": {
    "targetTaskTitle": "string",
    "targetTaskId": "string | null",
    "taskData": {
      "title": "string",
      "description": "string",
      "dueDate": "ISO 8601 string",
      "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
      "category": "CORE_PROJECT" | "RD" | "OPERATIONS",
      "estimatedHours": 2
    },
    "dateFilter": "YYYY-MM-DD",
    "speechResponse": "string",
    "path": "/projects" | "/kpi" | "/calendar" | "/dashboard" | "/my-work" | "/profile"
  }
}
`;

    const { text: textRes } = await generateContentWithFallback(prompt, {
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    });
    const parsed = cleanAndParseJSON<MultiIntentVoiceResult>(textRes);

    if (parsed && parsed.intent) {
      const mergedData = {
        ...fallback.data,
        ...parsed.data,
        rawText: transcript,
      };

      if (
        (parsed.intent === 'COMPLETE_TASK' || parsed.intent === 'UNCOMPLETE_TASK') &&
        !mergedData.targetTaskId &&
        fallback.data.targetTaskId
      ) {
        mergedData.targetTaskId = fallback.data.targetTaskId;
        if (!mergedData.targetTaskTitle && fallback.data.targetTaskTitle) {
          mergedData.targetTaskTitle = fallback.data.targetTaskTitle;
        }
      }

      return {
        intent: parsed.intent,
        actionMessage: parsed.actionMessage || fallback.actionMessage,
        speechFeedback: parsed.speechFeedback || fallback.speechFeedback,
        data: mergedData,
      };
    }

    return fallback;
  } catch (error: any) {
    console.warn('[Gemini][processMultiIntentVoiceCommand] Lỗi gọi Gemini API, dùng Fallback NLU:', error?.message);
    return fallback;
  }
}

function normalizeFeedbackField(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) {
    return val
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => (item.startsWith('-') || /^\d+\./.test(item) ? item : `- ${item}`))
      .join('\n');
  }
  return '';
}

function parseStructuredKpiJson(rawText: string): { strengths: string; weaknesses: string; actionPlan: string } | null {
  let cleaned = (rawText || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const strengths = normalizeFeedbackField(parsed.strengths);
  const weaknesses = normalizeFeedbackField(parsed.weaknesses);
  const actionPlan = normalizeFeedbackField(parsed.actionPlan);

  if (!strengths || !weaknesses || !actionPlan) {
    return null;
  }

  return { strengths, weaknesses, actionPlan };
}

/**
 * Phân tích chỉ số KPI và công việc thực tế bằng Gemini AI -> trả về cấu trúc 3 phần:
 * Điểm mạnh (strengths), Hạn chế (weaknesses), Kế hoạch hành động (actionPlan)
 */
export async function generateKpiStructuredFeedback(
  input: KpiPerformanceInput
): Promise<KpiAiFeedbackResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.error('[Gemini][generateKpiStructuredFeedback] Thiếu GEMINI_API_KEY trong server/.env, dùng Smart Fallback.');
    return generateKpiStructuredFallback(input);
  }

  try {
    const taskSampleText =
      Array.isArray(input.recentTasks) && input.recentTasks.length > 0
        ? JSON.stringify(input.recentTasks.slice(0, 15), null, 2)
        : 'Không có danh sách task chi tiết trong kỳ.';

    const prompt = `
Bạn là Giám đốc Nhân sự (HRBP) kiêm Cố vấn Quản trị Hiệu suất cấp cao tại doanh nghiệp công nghệ TaskFlow AI.
Hãy phân tích bộ chỉ số KPI và dữ liệu công việc thực tế của nhân sự sau đây để đưa ra bản đánh giá chuyên nghiệp, khách quan, mang tính xây dựng và định hướng hành động cụ thể bằng tiếng Việt.

THÔNG TIN NHÂN SỰ & CHỈ SỐ KPI:
- Họ tên: ${input.userName}
- Email: ${input.userEmail || 'Chưa cập nhật'}
- Bộ phận: ${input.departmentName || 'Chưa phân bổ'}
- Vai trò: ${input.role || 'Nhân viên'}
- Kỳ đánh giá: ${input.period}
- Tổng điểm KPI: ${input.totalScore}/100 điểm
- Xếp loại: Hạng ${input.rank}
- Công việc hoàn thành: ${input.completedTasksCount}/${input.totalTasksCount} task (Tỷ lệ: ${input.completionRate}%, Điểm đạt: ${input.taskCompletionScore}/40đ)
- Công việc đúng hạn: ${input.onTimeTasksCount}/${input.completedTasksCount || 0} task hoàn thành (Tỷ lệ: ${input.onTimeRate}%, Điểm đạt: ${input.onTimeScore}/40đ)
- Điểm thưởng định tính Manager: +${input.bonusScore}/20đ
- Số task quá hạn chưa xong: ${input.overdueTasksCount ?? 0}
- Số task đang thực hiện: ${input.inProgressTasksCount ?? 0}

DANH SÁCH CÔNG VIỆC TIÊU BIỂU TRONG KỲ:
${taskSampleText}

YÊU CẦU ĐẦU RA BẮT BUỘC:
Trả về DUY NHẤT một đối tượng JSON thuần túy (không kèm giải thích ngoài JSON) theo đúng 3 trường sau:
{
  "strengths": "Đoạn nhận xét súc tích (2-4 câu) nêu bật các điểm mạnh dựa trực tiếp trên số liệu KPI và công việc thực tế.",
  "weaknesses": "Đoạn nhận xét thẳng thắn, xây dựng (2-3 câu) chỉ ra các hạn chế, điểm nghẽn hoặc rủi ro cần khắc phục (nếu điểm cao thì gợi ý điểm tối ưu như mentoring/chia sẻ tải).",
  "actionPlan": "Kế hoạch hành động cụ thể gồm 2-3 gạch đầu dòng hoặc bước đánh số (1., 2., 3.) có mục tiêu đo lường được cho kỳ tiếp theo."
}

Lưu ý: Không bịa đặt số liệu hoặc tên task không có trong dữ liệu đầu vào. Văn phong tiếng Việt chuẩn mực doanh nghiệp.
`;

    const { text, modelUsed } = await generateContentWithFallback(prompt, {
      useCache: true,
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1000,
        responseMimeType: 'application/json',
      },
    });

    const structured = parseStructuredKpiJson(text);
    if (!structured) {
      console.error('[Gemini][generateKpiStructuredFeedback] JSON trả về không đủ 3 trường, dùng Smart Fallback. Raw text:', text);
      return generateKpiStructuredFallback(input);
    }

    return {
      ...structured,
      source: 'gemini',
      isFallback: false,
      modelUsed,
    };
  } catch (error: any) {
    console.warn(`[Gemini][generateKpiStructuredFeedback] Dùng Smart Fallback: ${String(error?.message || error).split(/\r?\n/)[0]}`);
    return generateKpiStructuredFallback(input);
  }
}

export async function generateKpiPerformanceReview(input: KpiPerformanceInput): Promise<string> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.error('[Gemini][generateKpiPerformanceReview] Thiếu GEMINI_API_KEY trong server/.env, dùng Smart Fallback.');
    return generateKpiFallbackReview(input);
  }

  try {
    const prompt = `
Bạn là Trưởng phòng Nhân sự cấp cao kiêm Cố vấn Hiệu suất nội bộ của hệ thống quản lý TaskFlow.
Hãy phân tích bộ chỉ số KPI sau đây của nhân sự và viết một bản nhận xét hiệu suất cô đọng, chuẩn mực:

THÔNG TIN NHÂN SỰ & CHỈ SỐ KPI:
- Họ tên: ${input.userName}
- Email: ${input.userEmail || 'Chưa cập nhật'}
- Bộ phận: ${input.departmentName || 'Chưa phân bổ'}
- Vị trí / Vai trò: ${input.role || 'Nhân viên'}
- Kỳ đánh giá: ${input.period}
- Tổng điểm KPI: ${input.totalScore}/100 điểm
- Xếp loại Rank: Hạng ${input.rank}
- Công việc hoàn thành: ${input.completedTasksCount}/${input.totalTasksCount} việc (Tỷ lệ: ${input.completionRate}%, Điểm đạt: ${input.taskCompletionScore}/40đ)
- Công việc đúng hạn: ${input.onTimeTasksCount}/${input.completedTasksCount || 1} việc (Tỷ lệ: ${input.onTimeRate}%, Điểm đạt: ${input.onTimeScore}/40đ)
- Điểm thưởng Manager: +${input.bonusScore}/20đ

YÊU CẦU ĐẦU RA BẮT BUỘC:
Viết bản nhận xét ngắn gọn, đúng 3-4 dòng / đoạn súc tích gồm chính xác 3 phần sau:
🌟 Điểm sáng nổi bật: [Nêu ưu điểm lớn nhất dựa trên tỷ lệ hoàn thành/đúng hạn/điểm thưởng thực tế]
⚡ Điểm cần cải thiện: [Nêu khía cạnh cần khắc phục hoặc lưu ý để nâng cao chất lượng]
🚀 Lộ trình phát triển: [Định hướng cụ thể, khích lệ bứt phá trong kỳ tiếp theo]

Văn phong chuẩn mực HR, tích cực, mang tính khích lệ và định hướng hành động. Không chào hỏi dư thừa ngoài 3 phần trên.
`;

    const { text } = await generateContentWithFallback(prompt, {
      generationConfig: { temperature: 0.3, maxOutputTokens: 600 },
      useCache: true,
    });
    if (!text || text.trim() === '') {
      return generateKpiFallbackReview(input);
    }
    return text.trim();
  } catch (error: any) {
    console.error('[Gemini][generateKpiPerformanceReview] Lỗi gọi Gemini API, sử dụng Smart Fallback:', {
      status: error?.status,
      message: error?.message || String(error),
    });
    return generateKpiFallbackReview(input);
  }
}


/**
 * 10. AI CÂN BẰNG TẢI NHÂN SỰ & TỐI ƯU HÓA TÀI NGUYÊN (Workload Balancing & Resource Optimization)
 */
export interface RebalanceMemberInput {
  userId: string;
  name: string;
  email: string;
  avatar?: string | null;
  role?: string;
  departmentName?: string;
  assignedHours: number;
  standardCapacity: number;
  workloadPercent: number;
  status: 'OVERLOADED' | 'BALANCED' | 'UNDERLOADED';
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    estimatedHours: number;
    dueDate?: string | Date | null;
  }>;
  reallocatableTasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    estimatedHours: number;
    dueDate?: string | Date | null;
  }>;
}

export interface RebalanceRecommendation {
  taskId: string;
  taskTitle: string;
  hours: number;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  reason: string;
}

export interface RebalanceResult {
  recommendations: RebalanceRecommendation[];
  summary: string;
}

/**
 * Thuật toán Fallback Cân Bằng Tải ngoại tuyến:
 * Áp dụng giải thuật tham lam (Greedy Load Balancing) để phân bổ task TODO từ người quá tải sang người rảnh rỗi.
 */
export function fallbackRebalanceWorkload(
  members: RebalanceMemberInput[],
  standardCapacity: number = 40
): RebalanceResult {
  markAiFallback();
  const overloadedMembers = members.filter((m) => m.workloadPercent > 100);
  if (overloadedMembers.length === 0) {
    return {
      recommendations: [],
      summary: 'Hiện tại tất cả nhân sự đều ở mức tải an toàn (dưới 100% định mức tiêu chuẩn), chưa cần điều chuyển công việc.',
    };
  }

  // Tạo bản sao để mô phỏng tải động
  const workingMembers = members.map((m) => ({
    userId: m.userId,
    name: m.name,
    assignedHours: m.assignedHours,
    standardCapacity: m.standardCapacity || standardCapacity,
    reallocatableTasks: [...m.reallocatableTasks],
  }));

  const recommendations: RebalanceRecommendation[] = [];

  // Duyệt qua từng người quá tải (sắp xếp giảm dần theo mức độ quá tải)
  const sortedOverloaded = [...workingMembers]
    .filter((m) => (m.assignedHours / m.standardCapacity) * 100 > 100)
    .sort((a, b) => b.assignedHours / b.standardCapacity - a.assignedHours / a.standardCapacity);

  for (const fromUser of sortedOverloaded) {
    // Sắp xếp task TODO theo số giờ giảm dần
    fromUser.reallocatableTasks.sort((a, b) => b.estimatedHours - a.estimatedHours);

    for (const task of fromUser.reallocatableTasks) {
      const currentFromPercent = (fromUser.assignedHours / fromUser.standardCapacity) * 100;
      if (currentFromPercent <= 100) {
        // Người chuyển đã hạ xuống mức an toàn <= 100%
        break;
      }

      const taskHours = typeof task.estimatedHours === 'number' && task.estimatedHours > 0 ? task.estimatedHours : 4;

      // Tìm các ứng viên nhận việc khác fromUser, sắp xếp theo tải tăng dần
      const candidates = workingMembers
        .filter((c) => c.userId !== fromUser.userId)
        .sort((a, b) => {
          const aRatio = a.assignedHours / a.standardCapacity;
          const bRatio = b.assignedHours / b.standardCapacity;
          return aRatio - bRatio;
        });

      // Tìm người nhận mà sau khi cộng task vẫn <= 100%
      let bestCandidate = candidates.find(
        (c) => ((c.assignedHours + taskHours) / c.standardCapacity) * 100 <= 100
      );

      // Nếu không có ai <= 100%, chọn ứng viên rảnh rỗi nhất nếu tải hiện tại < 90%
      if (!bestCandidate && candidates.length > 0 && (candidates[0].assignedHours / candidates[0].standardCapacity) * 100 < 90) {
        bestCandidate = candidates[0];
      }

      if (bestCandidate) {
        const oldFromPercent = Math.round((fromUser.assignedHours / fromUser.standardCapacity) * 100);
        const oldToPercent = Math.round((bestCandidate.assignedHours / bestCandidate.standardCapacity) * 100);

        fromUser.assignedHours -= taskHours;
        bestCandidate.assignedHours += taskHours;

        const newFromPercent = Math.round((fromUser.assignedHours / fromUser.standardCapacity) * 100);
        const newToPercent = Math.round((bestCandidate.assignedHours / bestCandidate.standardCapacity) * 100);

        recommendations.push({
          taskId: task.id,
          taskTitle: task.title,
          hours: taskHours,
          fromUserId: fromUser.userId,
          fromUserName: fromUser.name,
          toUserId: bestCandidate.userId,
          toUserName: bestCandidate.name,
          reason: `Giảm tải cho ${fromUser.name} (${oldFromPercent}% -> ${newFromPercent}%) và tận dụng thời gian trống của ${bestCandidate.name} (${oldToPercent}% -> ${newToPercent}%)`,
        });
      }
    }
  }

  if (recommendations.length === 0) {
    return {
      recommendations: [],
      summary: 'Các nhân sự quá tải không còn công việc ở trạng thái Chờ làm (TODO) hoặc các thành viên khác đã đạt tối đa công suất.',
    };
  }

  return {
    recommendations,
    summary: `Thuật toán AI đã đề xuất điều chuyển tối ưu ${recommendations.length} công việc từ nhân sự quá tải sang các nhân sự có công suất phù hợp, giúp cân bằng hiệu suất làm việc toàn đội ngũ.`,
  };
}

/**
 * Đề xuất Tái Cân bằng Tải bằng Google Gemini AI (kèm Fallback tự động)
 */
export async function rebalanceProjectWorkloadWithGemini(
  members: RebalanceMemberInput[],
  standardCapacity: number = 40
): Promise<RebalanceResult> {
  const overloadedMembers = members.filter((m) => m.workloadPercent > 100);
  if (overloadedMembers.length === 0) {
    return {
      recommendations: [],
      summary: 'Hiện tại tất cả nhân sự đều ở mức tải an toàn (dưới 100% định mức tiêu chuẩn), chưa cần điều chuyển công việc.',
    };
  }

  const todoTasksOfOverloaded = overloadedMembers.flatMap((m) =>
    m.reallocatableTasks.map((t) => ({
      taskId: t.id,
      taskTitle: t.title,
      hours: t.estimatedHours || 4,
      priority: t.priority,
      fromUserId: m.userId,
      fromUserName: m.name,
      dueDate: t.dueDate,
    }))
  );

  if (todoTasksOfOverloaded.length === 0) {
    return {
      recommendations: [],
      summary: 'Các nhân sự quá tải hiện không có công việc nào ở trạng thái Chờ làm (TODO) để có thể tái phân bổ an toàn.',
    };
  }

  try {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      console.warn('[Gemini] Không có GEMINI_API_KEY, kích hoạt thuật toán Fallback Cân Bằng Tải.');
      return fallbackRebalanceWorkload(members, standardCapacity);
    }

    const membersSummary = members.map((m) => ({
      userId: m.userId,
      name: m.name,
      role: m.role || 'Thành viên',
      assignedHours: m.assignedHours,
      standardCapacity: m.standardCapacity || standardCapacity,
      workloadPercent: m.workloadPercent,
      workloadStatus: m.status,
    }));

    const prompt = `
Bạn là Kỹ sư Trưởng kiêm Chuyên gia Điều phối Nhân sự & Tối ưu Tài nguyên (Resource Allocation & Workload Optimization Expert).
Nhiệm vụ của bạn là phân tích dữ liệu tải nhân sự trong sprint/kỳ của dự án và đưa ra phương án TÁI CÂN BẰNG TẢI (AI Workload Rebalance) tối ưu nhất.

THÔNG TIN ĐỊNH MỨC & TẢI NHÂN SỰ DỰ ÁN (Định mức chuẩn: ${standardCapacity}h/sprint):
${JSON.stringify(membersSummary, null, 2)}

DANH SÁCH CÔNG VIỆC TRẠNG THÁI TODO CỦA CÁC NHÂN SỰ ĐANG QUÁ TẢI (> 100%):
${JSON.stringify(todoTasksOfOverloaded, null, 2)}

QUY TẮC ĐIỀU PHỐI BẮT BUỘC:
1. Chỉ điều chuyển các task ở trạng thái TODO từ những người bị OVERLOADED (>100%) sang những người UNDERLOADED (<60%) hoặc BALANCED (60%-100%).
2. Không gán việc khiến người nhận bị đẩy lên mức QUÁ TẢI (>100% định mức ${standardCapacity}h).
3. Đưa % tải của người chuyển về mức an toàn (60% - 100%) nếu có đủ năng lực tiếp nhận.
4. Ưu tiên phân bổ cho những người có % tải thấp nhất hoặc đang rảnh rỗi.
5. Chỉ chọn các taskId và userId có thật trong danh sách được cung cấp.
6. Mỗi mục điều chuyển phải có lý do súc tích, chuyên nghiệp bằng tiếng Việt, nêu rõ mức % tải trước và sau (Ví dụ: "Giảm tải cho Du (130% -> 90%) và tận dụng thời gian trống của Như Lê (45% -> 65%)").

YÊU CẦU ĐẦU RA BẮT BUỘC: Trả về đối tượng JSON thuần túy (không kèm giải thích bên ngoài hay markdown râu ria) theo mẫu:
{
  "recommendations": [
    {
      "taskId": "ID chính xác của task",
      "taskTitle": "Tên công việc",
      "hours": 8,
      "fromUserId": "ID người chuyển",
      "fromUserName": "Tên người chuyển",
      "toUserId": "ID người nhận",
      "toUserName": "Tên người nhận",
      "reason": "Giảm tải cho Du (130% -> 90%) và tận dụng thời gian trống của Như Lê (45% -> 65%)"
    }
  ],
  "summary": "Tóm tắt ngắn gọn 1-2 câu về hiệu quả và tác động của phương án cân bằng tải này"
}
`;

    const generationConfig: GenerationConfig = {
      temperature: 0.2,
      topP: 0.8,
      topK: 40,
      responseMimeType: 'application/json',
    };

    const { text: responseText } = await generateContentWithFallback(prompt, { generationConfig });
    const parsed = cleanAndParseJSON<RebalanceResult>(responseText);

    if (parsed && Array.isArray(parsed.recommendations)) {
      const validRecommendations = parsed.recommendations.filter(
        (r) => r.taskId && r.toUserId && r.fromUserId && r.taskId.trim() !== ''
      );
      return {
        recommendations: validRecommendations,
        summary: parsed.summary || `AI đã đề xuất điều chuyển ${validRecommendations.length} công việc nhằm tối ưu hóa tải dự án.`,
      };
    }

    return fallbackRebalanceWorkload(members, standardCapacity);
  } catch (error: any) {
    console.warn('[Gemini][rebalanceProjectWorkloadWithGemini] Lỗi gọi Gemini API, sử dụng Thuật toán Fallback:', error?.message);
    return fallbackRebalanceWorkload(members, standardCapacity);
  }
}
